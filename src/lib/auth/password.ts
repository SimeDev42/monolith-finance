import crypto from "node:crypto";
import { db, appSettings } from "@/db";
import { eq } from "drizzle-orm";

const PASSWORD_HASH_KEY = "dashboard_password_hash";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(":");
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, "hex");
  const derivedBuf = crypto.scryptSync(password, salt, 64);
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
  const hashed = hashPassword(password);
  await db
    .insert(appSettings)
    .values({ key: PASSWORD_HASH_KEY, value: hashed })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: hashed },
    });
}

export async function verifyDashboardPassword(password: string): Promise<boolean> {
  const envPass = process.env.DASHBOARD_PASSWORD;
  if (envPass && envPass.length > 0) {
    const a = Buffer.from(password);
    const b = Buffer.from(envPass);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, PASSWORD_HASH_KEY))
    .get();
  if (!row?.value) return false;
  return verifyPasswordHash(password, row.value);
}
