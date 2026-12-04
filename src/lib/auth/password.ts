import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { db, appSettings } from "@/db";
import { eq } from "drizzle-orm";

export const PASSWORD_HASH_KEY = "dashboard_password_hash";
export const SESSION_VERSION_KEY = "session_version";

const PASSWORD_SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 128 * 1024 * 1024,
};

function scryptAsync(
  password: string,
  salt: string,
  options: crypto.ScryptOptions
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, options, (err, derived) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(Buffer.from(derived));
    });
  });
}

export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptAsync(password, salt, PASSWORD_SCRYPT_OPTIONS);
  return `v2:${salt}:${derived.toString("hex")}`;
}

export async function verifyPasswordHashAsync(
  password: string,
  stored: string
): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length === 3 && parts[0] === "v2") {
    const [, salt, keyHex] = parts;
    if (!salt || !keyHex) return false;
    const keyBuf = Buffer.from(keyHex, "hex");
    const derivedBuf = await scryptAsync(password, salt, PASSWORD_SCRYPT_OPTIONS);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  }
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = await scryptAsync(password, salt, { N: 16384, r: 8, p: 1 });
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export async function isPasswordConfigured(): Promise<boolean> {
  if (process.env.DASHBOARD_PASSWORD && process.env.DASHBOARD_PASSWORD.length > 0) {
    return true;
  }
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, PASSWORD_HASH_KEY))
    .get();
  return Boolean(row?.value);
}

export async function setDashboardPassword(password: string): Promise<void> {
  const hashed = await hashPasswordAsync(password);
  await db
    .insert(appSettings)
    .values({ key: PASSWORD_HASH_KEY, value: hashed })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: hashed },
    });
}

export function upsertPasswordHashInTx(sqlite: Database.Database, hashed: string): void {
  sqlite
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(PASSWORD_HASH_KEY, hashed);
}

export async function getSessionVersion(): Promise<string | null> {
  const row = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, SESSION_VERSION_KEY))
    .get();
  return row?.value?.trim() || null;
}

export async function ensureSessionVersion(): Promise<string> {
  const existing = await getSessionVersion();
  if (existing) return existing;
  const next = crypto.randomBytes(16).toString("hex");
  await db
    .insert(appSettings)
    .values({ key: SESSION_VERSION_KEY, value: next })
    .onConflictDoNothing();
  return (await getSessionVersion()) || next;
}

export function rotateSessionVersionInTx(sqlite: Database.Database): string {
  const next = crypto.randomBytes(16).toString("hex");
  sqlite
    .prepare(
      `INSERT INTO app_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    )
    .run(SESSION_VERSION_KEY, next);
  return next;
}

export async function verifyDashboardPassword(password: string): Promise<boolean> {
  const envPass = process.env.DASHBOARD_PASSWORD;
  if (envPass && envPass.length > 0) {
    const a = crypto.createHash("sha256").update(password, "utf8").digest();
    const b = crypto.createHash("sha256").update(envPass, "utf8").digest();
    return crypto.timingSafeEqual(a, b);
  }
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, PASSWORD_HASH_KEY))
    .get();
  if (!row?.value) return false;
  return verifyPasswordHashAsync(password, row.value);
}
