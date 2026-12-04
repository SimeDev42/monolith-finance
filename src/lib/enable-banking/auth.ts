import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { SignJWT, importPKCS8, jwtVerify } from "jose";
import { getAuthSecret } from "@/lib/auth/session";

const cachedPemByPath = new Map<string, string>();
const cachedKeyByPemHash = new Map<string, CryptoKey>();
const cachedJwtByKey = new Map<string, { token: string; expiresAtMs: number }>();

export function getRequestOrigin(request: NextRequest): string {
  const rawProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const rawHost =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.split(",")[0]?.trim();

  if (rawProto && rawHost && (rawProto === "https" || rawProto === "http")) {
    return `${rawProto}://${rawHost}`;
  }
  return request.nextUrl.origin;
}

export function getEnableBankingConfig() {
  const appId = process.env.ENABLE_BANKING_APP_ID?.trim() || "";
  const baseUrl = (process.env.ENABLE_BANKING_BASE_URL || "https://api.enablebanking.com").replace(/\/$/, "");
  const inlineKey = process.env.ENABLE_BANKING_PRIVATE_KEY?.replace(/\\n/g, "\n").trim();
  const keyPath = process.env.ENABLE_BANKING_PRIVATE_KEY_PATH?.trim();

  let privateKeyPem = inlineKey || "";
  if (!privateKeyPem && keyPath) {
    const resolved = path.isAbsolute(keyPath) ? keyPath : path.join(process.cwd(), keyPath);
    const cached = cachedPemByPath.get(resolved);
    if (cached) {
      privateKeyPem = cached;
    } else if (fs.existsSync(resolved)) {
      privateKeyPem = fs.readFileSync(resolved, "utf8").trim();
      cachedPemByPath.set(resolved, privateKeyPem);
    }
  }

  return {
    appId,
    baseUrl,
    privateKeyPem,
    isConfigured: Boolean(appId && privateKeyPem),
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
