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
import { eq, inArray, sql } from "drizzle-orm";
import { getAccountBalances, getAccountTransactions } from "./client";
import { isCurrencyCode, toMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { createLocalCategorizer } from "@/lib/intelligence/learner";
import { findTransferPairIds, isRevolutRoundup } from "@/lib/intelligence/transfers";
import { computeNetWorth } from "@/lib/finance/calculations";
import { getFxRates } from "@/lib/finance/fx";

const activeSyncs = new Set<number>();

function normalizeCurrency(code?: string): CurrencyCode {
  const upper = code?.toUpperCase();
  return isCurrencyCode(upper) ? upper : "EUR";
}

export async function syncBankConnection(connectionId: number) {
  if (activeSyncs.has(connectionId)) {
    return { syncedAccounts: 0, newTransactions: 0, expired: false, alreadySyncing: true };
  }
  activeSyncs.add(connectionId);

  try {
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
    const localCategorizer = createLocalCategorizer(rules, memory, history);
    const transferCatId = allCats.find((c) => c.slug === "transfer")?.id ?? null;
    const transferCatIds = new Set(
      allCats.filter((c) => c.type === "transfer" || c.slug === "transfer").map((c) => c.id)
    );
    const now = new Date().toISOString();

    // Overlap by 3 days to catch pending -> booked transitions
    const baseDate = conn.lastSyncedAt
      ? new Date(new Date(conn.lastSyncedAt).getTime() - 3 * 24 * 60 * 60 * 1000)
      : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const dateFrom = baseDate.toISOString().slice(0, 10);

    let syncedAccounts = 0;
    let newTransactions = 0;
    const newlyInsertedIds = new Set<number>();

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

      // 2. Sync Transactions (preload existing externalIds so we count only true inserts)
      const existingExtRows = await db
        .select({ externalId: transactions.externalId })
        .from(transactions)
        .where(eq(transactions.accountId, acc.id));
      const existingExtIds = new Set(
        existingExtRows.map((r) => r.externalId).filter((v): v is string => Boolean(v))
      );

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
          const local = localCategorizer.categorize(merchant, description);
          categoryId = local?.categoryId ?? null;
        }

        const wasNew = !existingExtIds.has(extId);
        const [upserted] = await db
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
            isTransfer: roundup || (categoryId !== null && transferCatIds.has(categoryId)),
            createdAt: now,
          })
          .onConflictDoUpdate({
            target: [transactions.accountId, transactions.externalId],
            set: {
              status,
              // Only update amount for pending -> booked transitions; preserve booked/split amounts
              amount: sql`CASE WHEN ${transactions.status} = 'pending' THEN ${amountMinor} ELSE ${transactions.amount} END`,
              bookingDate,
            },
          })
          .returning({ id: transactions.id });

        if (wasNew && upserted) {
          existingExtIds.add(extId);
          newlyInsertedIds.add(upserted.id);
          newTransactions++;
        }
      }
    }

    // Detect cross-account & FX internal transfers without overwriting manually categorized rows
    const [allTxs, fx] = await Promise.all([db.select().from(transactions), getFxRates()]);
    const transferIdSet = findTransferPairIds(allTxs, fx.rates);
    const transferIds = allTxs
      .filter(
        (t) =>
          transferIdSet.has(t.id) &&
          (newlyInsertedIds.has(t.id) ||
            (!t.isTransfer && (t.categoryId === null || transferCatIds.has(t.categoryId))))
      )
      .map((t) => t.id);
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
  } finally {
    activeSyncs.delete(connectionId);
  }
}

export async function recordDailyNetWorthSnapshot() {
  const allAccounts = await db.select().from(accounts);
  const { rates } = await getFxRates();
  const nwEur = computeNetWorth(allAccounts, "EUR", rates);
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
