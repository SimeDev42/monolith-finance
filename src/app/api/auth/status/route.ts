import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionVersion, isPasswordConfigured } from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { isVaultUnlocked } from "@/lib/security/vault";

export async function GET() {
  const configured = await isPasswordConfigured();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const expectedVersion = await getSessionVersion();
  const authenticated = await verifySessionToken(token, expectedVersion);
  return NextResponse.json({
    configured,
    authenticated,
    vaultUnlocked: isVaultUnlocked(),
  });
}
