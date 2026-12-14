import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionVersion } from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import { isVaultUnlocked } from "@/lib/security/vault";

const PUBLIC_PATHS = [
  "/login",
  "/api/auth/login",
  "/api/auth/setup",
  "/api/auth/status",
  "/api/enable-banking/callback",
  "/api/saxo/callback",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  const origin = getRequestOrigin(request);
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const expectedVersion = await getSessionVersion();
  const isValid = await verifySessionToken(token, expectedVersion);

  if (!isValid) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Allow authenticated users to sign out even if the in-memory vault is locked after a restart.
  if (pathname === "/api/auth/logout") {
    return NextResponse.next();
  }

  if (!isVaultUnlocked()) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          error: "Database vault is locked. Enter your dashboard password to unlock.",
          code: "VAULT_LOCKED",
        },
        { status: 423 }
      );
    }
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("reason", "vault_locked");
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
