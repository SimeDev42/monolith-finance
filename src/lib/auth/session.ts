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
  if (envSecret && envSecret.length >= 16) {
    cachedSecret = new TextEncoder().encode(envSecret);
    return cachedSecret;
  }

  const secretPath = path.join(process.cwd(), "data", ".auth-secret");
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, "utf8").trim();
      if (existing.length >= 32) {
        cachedSecret = new TextEncoder().encode(existing);
        return cachedSecret;
      }
    }
    const dir = path.dirname(secretPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const generated = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    cachedSecret = new TextEncoder().encode(generated);
    return cachedSecret;
  } catch {
    const ephemeral = crypto.randomBytes(32).toString("hex");
    cachedSecret = new TextEncoder().encode(ephemeral);
    return cachedSecret;
  }
}

export async function signSessionToken(): Promise<string> {
  return new SignJWT({ role: "owner" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getAuthSecret());
}

export async function verifySessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try {
    await jwtVerify(token, getAuthSecret());
    return true;
  } catch {
    return false;
  }
}
