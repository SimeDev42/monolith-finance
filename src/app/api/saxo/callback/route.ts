import { NextResponse, type NextRequest } from "next/server";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import { isVaultUnlocked } from "@/lib/security/vault";
import { exchangeSaxoCode } from "@/lib/saxo/client";
import { getSaxoConfig, verifySaxoOAuthState } from "@/lib/saxo/config";
import { saveSaxoTokens, syncSaxoPortfolio } from "@/lib/saxo/sync";

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const errorParam =
    request.nextUrl.searchParams.get("error_description") ||
    request.nextUrl.searchParams.get("error");

  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/wealth?saxo_error=${encodeURIComponent(errorParam)}`, origin)
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/wealth?saxo_error=missing_code_or_state", origin)
    );
  }

  const statePayload = await verifySaxoOAuthState(state);
  if (!statePayload) {
    return NextResponse.redirect(
      new URL("/wealth?saxo_error=invalid_state", origin)
    );
  }

  if (!isVaultUnlocked()) {
    return NextResponse.redirect(
      new URL("/login?reason=vault_locked&next=/wealth", origin)
    );
  }

  const cfg = getSaxoConfig();
  const redirectUri = cfg.redirectUriOverride || `${origin}/api/saxo/callback`;

  try {
    const tokens = await exchangeSaxoCode(code, redirectUri);
    await saveSaxoTokens(tokens, statePayload.env);

    const syncPromise = syncSaxoPortfolio().catch((syncErr) => {
      console.error("[saxo] Post-connect portfolio sync failed:", syncErr);
    });
    await Promise.race([
      syncPromise,
      new Promise((resolve) => setTimeout(resolve, 12_000)),
    ]);

    return NextResponse.redirect(new URL("/wealth?saxo_connected=1", origin));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "saxo_auth_failed";
    return NextResponse.redirect(
      new URL(`/wealth?saxo_error=${encodeURIComponent(msg)}`, origin)
    );
  }
}
