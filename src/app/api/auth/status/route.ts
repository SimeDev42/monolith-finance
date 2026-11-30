import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { isPasswordConfigured } from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";

export async function GET() {
  const configured = await isPasswordConfigured();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = await verifySessionToken(token);
  return NextResponse.json({ configured, authenticated });
}
