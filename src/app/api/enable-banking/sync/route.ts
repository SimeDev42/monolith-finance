import { NextResponse, type NextRequest } from "next/server";
import { syncAllActiveConnections } from "@/lib/enable-banking/auto-sync";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const connectionId = typeof body?.connectionId === "number" ? body.connectionId : null;

  const res = await syncAllActiveConnections(connectionId);

  if (res.totalTargets === 0) {
    return NextResponse.json({
      syncedConnections: 0,
      newTransactions: 0,
      message: "No active Enable Banking connections to sync.",
    });
  }

  const allFailed =
    res.totalTargets > 0 && res.syncedConnections === 0 && res.errors.length > 0;

  return NextResponse.json(
    {
      syncedConnections: res.syncedConnections,
      expiredConnections: res.expiredConnections,
      newTransactions: res.newTransactions,
      errors: res.errors,
    },
    { status: allFailed ? 502 : 200 }
  );
}
