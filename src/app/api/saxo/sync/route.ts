import { NextResponse } from "next/server";
import { getSaxoPublicStatus, syncSaxoPortfolio } from "@/lib/saxo/sync";

export async function POST() {
  try {
    const res = await syncSaxoPortfolio();
    const status = await getSaxoPublicStatus();
    return NextResponse.json({
      ...res,
      status,
    });
  } catch (err) {
    const status = await getSaxoPublicStatus().catch(() => null);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Saxo sync failed",
        status,
      },
      { status: 502 }
    );
  }
}
