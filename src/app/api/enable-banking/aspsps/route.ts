import { NextResponse, type NextRequest } from "next/server";
import { getEnableBankingConfig } from "@/lib/enable-banking/auth";
import { getAspsps } from "@/lib/enable-banking/client";

export async function GET(request: NextRequest) {
  const cfg = getEnableBankingConfig();
  if (!cfg.isConfigured) {
    return NextResponse.json({
      configured: false,
      aspsps: [],
      message: "Set ENABLE_BANKING_APP_ID and private key in .env.local to browse live banks.",
    });
  }

  const country = request.nextUrl.searchParams.get("country") || undefined;
  try {
    const aspsps = await getAspsps(country);
    return NextResponse.json({ configured: true, aspsps });
  } catch (err) {
    return NextResponse.json(
      { configured: true, aspsps: [], error: err instanceof Error ? err.message : "Failed to fetch banks" },
      { status: 502 }
    );
  }
}
