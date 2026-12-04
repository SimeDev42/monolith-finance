import { NextResponse, type NextRequest } from "next/server";
import { getRequestOrigin, verifyOAuthState } from "@/lib/enable-banking/auth";
import { createBankSession } from "@/lib/enable-banking/client";
import { syncBankConnection } from "@/lib/enable-banking/sync";
import { db, sqlite, bankConnections, accounts } from "@/db";

export async function GET(request: NextRequest) {
  const origin = getRequestOrigin(request);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const errorParam = request.nextUrl.searchParams.get("error");

  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/accounts?eb_error=${encodeURIComponent(errorParam)}`, origin)
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/accounts?eb_error=missing_code_or_state", origin)
    );
  }

  const statePayload = await verifyOAuthState(state);
  if (!statePayload) {
    return NextResponse.redirect(
      new URL("/accounts?eb_error=invalid_state", origin)
    );
  }

  try {
    const session = await createBankSession(code);
    const now = new Date().toISOString();
    const validUntil =
      session.access?.valid_until ||
      new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

    const conn = sqlite.transaction(() => {
      const [insertedConn] = db
        .insert(bankConnections)
        .values({
          sessionId: session.session_id,
          aspspName: statePayload.aspspName,
          aspspCountry: statePayload.aspspCountry,
          status: "active",
          validUntil,
          createdAt: now,
        })
        .returning()
        .all();

      for (const ebAcc of session.accounts || []) {
        const currency = ebAcc.currency?.toUpperCase() === "EUR" ? "EUR" : "DKK";
        const type =
          ebAcc.cash_account_type === "SVGS"
            ? "savings"
            : ebAcc.cash_account_type === "CARD"
            ? "credit"
            : "checking";

        db.insert(accounts)
          .values({
            connectionId: insertedConn.id,
            externalId: ebAcc.uid,
            iban: ebAcc.account_id?.iban || null,
            name: ebAcc.name || `${statePayload.aspspName} ${currency}`,
            institution: statePayload.aspspName,
            country: statePayload.aspspCountry,
            type,
            currency,
            balance: 0,
            isManual: false,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: accounts.externalId,
            set: { connectionId: insertedConn.id, updatedAt: now },
          })
          .run();
      }
      return insertedConn;
    })();

    const syncPromise = syncBankConnection(conn.id).catch((syncErr) => {
      console.error("[enable-banking] Post-connect sync failed:", syncErr);
    });
    await Promise.race([
      syncPromise,
      new Promise((resolve) => setTimeout(resolve, 12_000)),
    ]);

    return NextResponse.redirect(new URL("/accounts?eb_connected=1", origin));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "session_failed";
    return NextResponse.redirect(
      new URL(`/accounts?eb_error=${encodeURIComponent(msg)}`, origin)
    );
  }
}
