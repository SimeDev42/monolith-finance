import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getEnableBankingConfig, getRequestOrigin, signOAuthState } from "@/lib/enable-banking/auth";
import { startBankAuth } from "@/lib/enable-banking/client";

const connectSchema = z.object({
  aspspName: z.string().min(1),
  aspspCountry: z.string().length(2),
});

export async function POST(request: NextRequest) {
  const cfg = getEnableBankingConfig();
  if (!cfg.isConfigured) {
    return NextResponse.json(
      { error: cfg.configError || "Enable Banking is not configured in .env" },
      { status: 400 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = connectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid bank selection" }, { status: 400 });
  }

  const redirectUrl =
    process.env.ENABLE_BANKING_REDIRECT_URL?.trim() ||
    `${getRequestOrigin(request)}/api/enable-banking/callback`;

  const state = await signOAuthState(parsed.data);

  try {
    const { url } = await startBankAuth({
      aspspName: parsed.data.aspspName,
      aspspCountry: parsed.data.aspspCountry,
      redirectUrl,
      state,
    });
    return NextResponse.json({ url });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start bank authorization" },
      { status: 502 }
    );
  }
}
