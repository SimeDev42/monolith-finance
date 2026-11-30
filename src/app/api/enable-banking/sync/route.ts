import { NextResponse, type NextRequest } from "next/server";
import { db, bankConnections } from "@/db";
import { eq } from "drizzle-orm";
import { syncBankConnection } from "@/lib/enable-banking/sync";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const connectionId = typeof body?.connectionId === "number" ? body.connectionId : null;

  const targetConnections = connectionId
    ? await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId))
    : await db.select().from(bankConnections).where(eq(bankConnections.status, "active"));

  if (targetConnections.length === 0) {
    return NextResponse.json({
      syncedConnections: 0,
      newTransactions: 0,
      message: "No active Enable Banking connections to sync.",
    });
  }

  let newTransactions = 0;
  const errors: string[] = [];

  for (const conn of targetConnections) {
    try {
      const res = await syncBankConnection(conn.id);
      newTransactions += res.newTransactions;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      errors.push(`${conn.aspspName}: ${msg}`);
      await db
        .update(bankConnections)
        .set({ lastError: msg })
        .where(eq(bankConnections.id, conn.id));
    }
  }

  return NextResponse.json({
    syncedConnections: targetConnections.length - errors.length,
    newTransactions,
    errors,
  });
}
