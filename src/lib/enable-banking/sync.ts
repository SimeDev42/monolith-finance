import {
  db,
  bankConnections,
  accounts,
  transactions,
  categorizationRules,
  netWorthSnapshots,
  merchantMemory,
  categories,
} from "@/db";
import { eq, inArray } from "drizzle-orm";
import { getAccountBalances, getAccountTransactions } from "./client";
import { toMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { smartCategorizeLocal } from "@/lib/intelligence/learner";
import { findTransferPairIds, isRevolutRoundup } from "@/lib/intelligence/transfers";
import { classifyMerchantWithOllama } from "@/lib/intelligence/ollama";
import { computeNetWorth } from "@/lib/finance/calculations";
import { getEurDkkRate } from "@/lib/finance/fx";

function normalizeCurrency(code?: string): CurrencyCode {
  return code?.toUpperCase() === "EUR" ? "EUR" : "DKK";
}

export async function syncBankConnection(connectionId: number) {
  const conn = await db
    .select()
    .from(bankConnections)
    .where(eq(bankConnections.id, connectionId))
    .get();

  if (!conn) throw new Error("Bank connection not found");

  if (new Date(conn.validUntil).getTime() < Date.now()) {
    await db
      .update(bankConnections)
      .set({ status: "expired", lastError: "PSD2 consent expired. Please re-authorize." })
      .where(eq(bankConnections.id, conn.id));
    return { syncedAccounts: 0, newTransactions: 0, expired: true };
  }

  const linkedAccounts = await db
    .select()
    .from(accounts)
    .where(eq(accounts.connectionId, conn.id));

  const [rules, memory, allCats, history] = await Promise.all([
    db.select().from(categorizationRules),
    db.select().from(merchantMemory),
    db.select().from(categories),
    db
      .select({
        merchant: transactions.merchant,
        description: transactions.description,
        categoryId: transactions.categoryId,
      })
      .from(transactions),
  ]);
  const transferCatId = allCats.find((c) => c.slug === "transfer")?.id ?? null;
  const now = new Date().toISOString();

  // Overlap by 3 days to catch pending -> booked transitions
  const baseDate = conn.lastSyncedAt
    ? new Date(new Date(conn.lastSyncedAt).getTime() - 3 * 24 * 60 * 60 * 1000)
    : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const dateFrom = baseDate.toISOString().slice(0, 10);

  let syncedAccounts = 0;
  let newTransactions = 0;

  for (const acc of linkedAccounts) {
    if (!acc.externalId) continue;

    // 1. Sync Balances
    const balances = await getAccountBalances(acc.externalId);
    const bookedBal =
      balances.find((b) => b.balance_type === "CLBD") ||
      balances.find((b) => b.balance_type === "ITBD") ||
      balances[0];
    const availBal = balances.find((b) => b.balance_type === "XPCD") || bookedBal;

    if (bookedBal?.balance_amount?.amount) {
      const balMinor = toMinorUnits(bookedBal.balance_amount.amount);
      const availMinor = availBal?.balance_amount?.amount
        ? toMinorUnits(availBal.balance_amount.amount)
        : balMinor;

      await db
        .update(accounts)
        .set({
          balance: balMinor,
          availableBalance: availMinor,
          currency: normalizeCurrency(bookedBal.balance_amount.currency || acc.currency),
          updatedAt: now,
        })
        .where(eq(accounts.id, acc.id));
      syncedAccounts++;
    }

    // 2. Sync Transactions
    const ebTxs = await getAccountTransactions(acc.externalId, dateFrom);
    for (const tx of ebTxs) {
      const extId = tx.entry_reference || tx.transaction_id;
      if (!extId || !tx.transaction_amount?.amount) continue;

      let amountMinor = toMinorUnits(tx.transaction_amount.amount);
      if (tx.credit_debit_indicator === "DBIT" && amountMinor > 0) {
        amountMinor = -amountMinor;
      } else if (tx.credit_debit_indicator === "CRDT" && amountMinor < 0) {
        amountMinor = Math.abs(amountMinor);
      }

      const merchant =
        (amountMinor < 0 ? tx.creditor?.name : tx.debtor?.name) ||
        tx.remittance_information?.[0] ||
        "Bank Transaction";
      const description = tx.remittance_information?.join(" ") || "";
      const bookingDate = tx.booking_date || tx.value_date || now.slice(0, 10);
      const status = tx.status?.toUpperCase() === "PDNG" ? "pending" : "booked";
      const txCurrency = normalizeCurrency(tx.transaction_amount.currency || acc.currency);

      const roundup = isRevolutRoundup(
        { amount: amountMinor, currency: txCurrency, merchant, description },
        acc
      );

      let categoryId: number | null = roundup ? transferCatId : null;
      if (!categoryId) {
        const local = smartCategorizeLocal(merchant, description, rules, memory, history);
        categoryId =
          local?.categoryId ??
          (await classifyMerchantWithOllama(merchant, description, allCats));
      }

      const inserted = await db
        .insert(transactions)
        .values({
          accountId: acc.id,
          categoryId,
          externalId: extId,
          amount: amountMinor,
          currency: txCurrency,
          bookingDate,
          valueDate: tx.value_date || null,
          merchant: merchant.slice(0, 120),
          description: description.slice(0, 300),
          status,
          isTransfer: roundup,
          createdAt: now,
        })
        .onConflictDoUpdate({
          target: [transactions.accountId, transactions.externalId],
          set: { status, amount: amountMinor, bookingDate },
        })
        .returning({ id: transactions.id });

      if (inserted.length > 0) newTransactions++;
    }
  }

  // Detect cross-account & EUR <-> DKK internal transfers after sync
  const [allTxs, fx] = await Promise.all([db.select().from(transactions), getEurDkkRate()]);
  const transferIds = Array.from(findTransferPairIds(allTxs, fx.rate));
  if (transferIds.length > 0) {
    await db
      .update(transactions)
      .set({ isTransfer: true, ...(transferCatId ? { categoryId: transferCatId } : {}) })
      .where(inArray(transactions.id, transferIds));
  }

  await db
    .update(bankConnections)
    .set({ lastSyncedAt: now, status: "active", lastError: null })
    .where(eq(bankConnections.id, conn.id));

  await recordDailyNetWorthSnapshot();

  return { syncedAccounts, newTransactions, expired: false };
}

export async function recordDailyNetWorthSnapshot() {
  const allAccounts = await db.select().from(accounts);
  const { rate } = await getEurDkkRate();
  const nwEur = computeNetWorth(allAccounts, "EUR", rate);
  const today = new Date().toISOString().slice(0, 10);

  await db
    .insert(netWorthSnapshots)
    .values({
      date: today,
      totalAssetsEur: nwEur.assets,
      totalLiabilitiesEur: nwEur.liabilities,
      netWorthEur: nwEur.netWorth,
    })
    .onConflictDoUpdate({
      target: netWorthSnapshots.date,
      set: {
        totalAssetsEur: nwEur.assets,
        totalLiabilitiesEur: nwEur.liabilities,
        netWorthEur: nwEur.netWorth,
      },
    });
}
