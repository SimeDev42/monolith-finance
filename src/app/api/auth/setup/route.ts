import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sqlite } from "@/db";
import {
  PASSWORD_HASH_KEY,
  hashPasswordAsync,
  isPasswordConfigured,
  rotateSessionVersionInTx,
} from "@/lib/auth/password";
import { checkRateLimit, recordFailedAttempt } from "@/lib/auth/rate-limit";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { initializeOrUnlockVault } from "@/lib/security/vault";

const setupSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function POST(request: NextRequest) {
  const clientKey =
    process.env.TRUST_PROXY === "1"
      ? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "setup"
      : "setup";
  const rl = checkRateLimit(clientKey);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (await isPasswordConfigured()) {
    recordFailedAttempt(clientKey);
    return NextResponse.json({ error: "Password already configured" }, { status: 409 });
  }
  const body = await request.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password" },
      { status: 400 }
    );
  }

  const hashed = await hashPasswordAsync(parsed.data.password);
  let sessionVersion: string;
  try {
    sessionVersion = sqlite.transaction(() => {
      const existing = sqlite
        .prepare("SELECT value FROM app_settings WHERE key = ?")
        .get(PASSWORD_HASH_KEY) as { value?: string } | undefined;
      if (existing?.value) {
        throw new Error("ALREADY_CONFIGURED");
      }
      sqlite
        .prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)")
        .run(PASSWORD_HASH_KEY, hashed);
      return rotateSessionVersionInTx(sqlite);
    })();
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY_CONFIGURED") {
      return NextResponse.json({ error: "Password already configured" }, { status: 409 });
    }
    throw err;
  }

  await initializeOrUnlockVault(parsed.data.password, sqlite);
  const token = await signSessionToken(sessionVersion);
  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" ||
    request.nextUrl.protocol === "https:";

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
