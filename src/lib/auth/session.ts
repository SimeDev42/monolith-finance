import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE_NAME = "finance_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

let cachedSecret: Uint8Array | null = null;

export function getAuthSecret(): Uint8Array {
  if (cachedSecret) return cachedSecret;

  const envSecret = process.env.AUTH_SECRET;
  if (envSecret && envSecret.length >= 32) {
    cachedSecret = new TextEncoder().encode(envSecret);
    return cachedSecret;
  }
  if (envSecret && envSecret.length >= 16) {
    console.warn("[auth] AUTH_SECRET is shorter than 32 characters; consider lengthening it.");
    cachedSecret = new TextEncoder().encode(envSecret);
    return cachedSecret;
  }

  const dbPath = process.env.DATABASE_PATH;
  const secretPath =
    dbPath && dbPath !== ":memory:"
      ? path.join(path.dirname(dbPath), ".auth-secret")
      : path.join(process.cwd(), "data", ".auth-secret");
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, "utf8").trim();
      if (existing.length >= 32) {
        cachedSecret = new TextEncoder().encode(existing);
        return cachedSecret;
      }
    }
    const dir = path.dirname(secretPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    cachedSecret = new TextEncoder().encode(generated);
    return cachedSecret;
  } catch (err) {
    console.error("[auth] Failed to persist .auth-secret; sessions will reset on restart:", err);
    const ephemeral = crypto.randomBytes(32).toString("hex");
    cachedSecret = new TextEncoder().encode(ephemeral);
    return cachedSecret;
  }
}

export async function signSessionToken(sessionVersion?: string | null): Promise<string> {
  const payload: Record<string, string> = { role: "owner" };
  if (sessionVersion) {
    payload.sv = sessionVersion;
  }
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifySessionToken(
  token: string | undefined,
  expectedSessionVersion?: string | null
): Promise<boolean> {
  if (!token) return false;
  try {
    const { payload } = await jwtVerify(token, getAuthSecret());
    if (expectedSessionVersion && payload.sv !== expectedSessionVersion) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
