import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sqlite } from "@/db";
import {
  ensureSessionVersion,
  isPasswordConfigured,
  verifyDashboardPassword,
} from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { checkRateLimit, clearAttempts, recordFailedAttempt } from "@/lib/auth/rate-limit";
import { initializeOrUnlockVault } from "@/lib/security/vault";
import { ensureAutoSyncSchedulerStarted } from "@/lib/enable-banking/auto-sync";

const loginSchema = z.object({
  password: z.string().min(1),
});

function getClientKey(request: NextRequest): string {
  if (process.env.TRUST_PROXY === "1") {
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return "local";
}

export async function POST(request: NextRequest) {
  const clientKey = getClientKey(request);
  const rl = checkRateLimit(clientKey);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  if (!(await isPasswordConfigured())) {
    return NextResponse.json({ error: "Password not configured yet" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Password is required" }, { status: 400 });
  }

  const valid = await verifyDashboardPassword(parsed.data.password);
  if (!valid) {
    recordFailedAttempt(clientKey);
    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  }

  clearAttempts(clientKey);
  try {
    await initializeOrUnlockVault(parsed.data.password, sqlite);
    ensureAutoSyncSchedulerStarted();
  } catch {
    return NextResponse.json(
      {
        error:
          "Password verified, but unlocking the encrypted database vault failed. If DASHBOARD_PASSWORD was changed in .env.local, restore the previous password to unlock and change it in Settings.",
      },
      { status: 409 }
    );
  }

  const sessionVersion = await ensureSessionVersion();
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
