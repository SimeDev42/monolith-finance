import { NextResponse, type NextRequest } from "next/server";
import { getRequestOrigin } from "@/lib/auth/request-origin";
import { buildSaxoAuthorizeUrl } from "@/lib/saxo/client";
import { getSaxoConfig, signSaxoOAuthState } from "@/lib/saxo/config";

export async function POST(request: NextRequest) {
  const cfg = getSaxoConfig();
  if (!cfg.isConfigured) {
    return NextResponse.json(
      { error: cfg.configError || "Saxo Bank is not configured in .env." },
      { status: 400 }
    );
  }

  const redirectUri =
    cfg.redirectUriOverride || `${getRequestOrigin(request)}/api/saxo/callback`;
  const state = await signSaxoOAuthState({ env: cfg.env });

  try {
    const url = buildSaxoAuthorizeUrl(redirectUri, state);
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start Saxo authorization" },
      { status: 502 }
    );
  }
}
