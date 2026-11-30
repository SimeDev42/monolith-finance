import { NextResponse, type NextRequest } from "next/server";
import { verifyOAuthState } from "@/lib/enable-banking/auth";
import { createBankSession } from "@/lib/enable-banking/client";
import { syncBankConnection } from "@/lib/enable-banking/sync";
import { db, bankConnections, accounts } from "@/db";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const errorParam = request.nextUrl.searchParams.get("error");

  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/accounts?eb_error=${encodeURIComponent(errorParam)}`, request.url)
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      new URL("/accounts?eb_error=missing_code_or_state", request.url)
    );
  }

  const statePayload = await verifyOAuthState(state);
  if (!statePayload) {
    return NextResponse.redirect(
      new URL("/accounts?eb_error=invalid_state", request.url)
    );
  }

  try {
    const session = await createBankSession(code);
    const now = new Date().toISOString();
    const validUntil =
      session.access?.valid_until ||
      new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();

    const [conn] = await db
      .insert(bankConnections)
      .values({
        sessionId: session.session_id,
        aspspName: statePayload.aspspName,
        aspspCountry: statePayload.aspspCountry,
        status: "active",
        validUntil,
        createdAt: now,
      })
      .returning();

    for (const ebAcc of session.accounts || []) {
      const currency = ebAcc.currency?.toUpperCase() === "EUR" ? "EUR" : "DKK";
      const type =
        ebAcc.cash_account_type === "SVGS"
          ? "savings"
          : ebAcc.cash_account_type === "CARD"
          ? "credit"
          : "checking";

      await db
        .insert(accounts)
        .values({
          connectionId: conn.id,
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
          set: { connectionId: conn.id, updatedAt: now },
        });
    }

    await syncBankConnection(conn.id);
    return NextResponse.redirect(new URL("/accounts?eb_connected=1", request.url));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "session_failed";
    return NextResponse.redirect(
      new URL(`/accounts?eb_error=${encodeURIComponent(msg)}`, request.url)
    );
  }
}
