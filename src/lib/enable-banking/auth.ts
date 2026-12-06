import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SignJWT, importPKCS8, jwtVerify } from "jose";
import { getAuthSecret } from "@/lib/auth/session";
export { getRequestOrigin } from "@/lib/auth/request-origin";

const cachedPemByPath = new Map<string, string>();
const cachedKeyByPemHash = new Map<string, CryptoKey>();
const cachedJwtByKey = new Map<string, { token: string; expiresAtMs: number }>();

function resolvePrivateKeyFile(keyPath: string): string | null {
  const candidates = [
    path.isAbsolute(keyPath) ? keyPath : path.join(process.cwd(), keyPath),
  ];

  // Also check inside the persistent data directory (e.g. ./data/ mounted at /app/data in Docker)
  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "finance.db");
  const dataDirCandidate = path.join(path.dirname(dbPath), path.basename(keyPath));
  if (!candidates.includes(dataDirCandidate)) {
    candidates.push(dataDirCandidate);
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function getEnableBankingConfig() {
  const appId = process.env.ENABLE_BANKING_APP_ID?.trim() || "";
  const baseUrl = (process.env.ENABLE_BANKING_BASE_URL || "https://api.enablebanking.com").replace(/\/$/, "");
  const inlineKey = process.env.ENABLE_BANKING_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  const keyPath = process.env.ENABLE_BANKING_PRIVATE_KEY_PATH?.trim();

  let privateKeyPem = inlineKey || "";
  let keyFileMissing = false;

  if (!privateKeyPem && keyPath) {
    const resolved = resolvePrivateKeyFile(keyPath);
    if (resolved) {
      const cached = cachedPemByPath.get(resolved);
      if (cached) {
        privateKeyPem = cached;
      } else {
        privateKeyPem = fs.readFileSync(resolved, "utf8").trim();
        cachedPemByPath.set(resolved, privateKeyPem);
      }
    } else {
      keyFileMissing = true;
    }
  }

  let configError: string | null = null;
  if (!appId && !privateKeyPem) {
    configError = keyFileMissing
      ? `Enable Banking is not configured: ENABLE_BANKING_APP_ID is missing and private key file "${keyPath}" was not found (for Docker, place it in ./data/ or set ENABLE_BANKING_PRIVATE_KEY).`
      : "Enable Banking is not configured in .env (set ENABLE_BANKING_APP_ID and ENABLE_BANKING_PRIVATE_KEY or ENABLE_BANKING_PRIVATE_KEY_PATH).";
  } else if (!appId) {
    configError = "Enable Banking App ID (ENABLE_BANKING_APP_ID) is missing in .env.";
  } else if (!privateKeyPem) {
    configError = keyFileMissing
      ? `Enable Banking private key file "${keyPath}" was not found. For Docker, place the .pem file inside ./data/, mount it into the container, or set inline ENABLE_BANKING_PRIVATE_KEY in .env.`
      : "Enable Banking private key is missing (set ENABLE_BANKING_PRIVATE_KEY or ENABLE_BANKING_PRIVATE_KEY_PATH in .env).";
  }

  return {
    appId,
    baseUrl,
    privateKeyPem,
    isConfigured: Boolean(appId && privateKeyPem),
    configError,
  };
}

/**
 * Generates (and caches for ~4m) an RS256 JWT for Enable Banking API requests.
 */
export async function generateEnableBankingJwt(
  appId?: string,
  privateKeyPem?: string
): Promise<string> {
  const cfg = getEnableBankingConfig();
  const resolvedAppId = appId ?? cfg.appId;
  const resolvedPem = privateKeyPem ?? cfg.privateKeyPem;

  if (!resolvedAppId || !resolvedPem) {
    throw new Error("Enable Banking credentials are not configured (ENABLE_BANKING_APP_ID / private key).");
  }

  const pemHash = crypto.createHash("sha256").update(resolvedPem, "utf8").digest("hex");
  const cacheKey = `${resolvedAppId}:${pemHash}`;
  const cachedJwt = cachedJwtByKey.get(cacheKey);
  if (cachedJwt && Date.now() < cachedJwt.expiresAtMs) {
    return cachedJwt.token;
  }

  let privateKey = cachedKeyByPemHash.get(pemHash);
  if (!privateKey) {
    privateKey = await importPKCS8(resolvedPem, "RS256");
    cachedKeyByPemHash.set(pemHash, privateKey);
  }

  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    iss: "enablebanking.com",
    aud: "api.enablebanking.com",
    iat: now,
    exp: now + 300,
  })
    .setProtectedHeader({ typ: "JWT", alg: "RS256", kid: resolvedAppId })
    .sign(privateKey);

  cachedJwtByKey.set(cacheKey, {
    token,
    expiresAtMs: Date.now() + 240_000,
  });

  return token;
}

/**
 * Signs an OAuth state token so the public callback route can verify it originated from this app.
 */
export async function signOAuthState(payload: { aspspName: string; aspspCountry: string }): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(getAuthSecret());
}

export async function verifyOAuthState(
  state: string
): Promise<{ aspspName: string; aspspCountry: string } | null> {
  try {
    const { payload } = await jwtVerify(state, getAuthSecret());
    if (typeof payload.aspspName === "string" && typeof payload.aspspCountry === "string") {
      return { aspspName: payload.aspspName, aspspCountry: payload.aspspCountry };
    }
    return null;
  } catch {
    return null;
  }
}
