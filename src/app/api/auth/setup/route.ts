import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isPasswordConfigured, setDashboardPassword } from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";

const setupSchema = z.object({
  password: z.string().min(4, "Password must be at least 4 characters"),
});

export async function POST(request: NextRequest) {
  if (await isPasswordConfigured()) {
    return NextResponse.json({ error: "Password already configured" }, { status: 409 });
  }
  const body = await request.json().catch(() => null);
  const parsed = setupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid password" }, { status: 400 });
  }

  await setDashboardPassword(parsed.data.password);
  const token = await signSessionToken();

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}
