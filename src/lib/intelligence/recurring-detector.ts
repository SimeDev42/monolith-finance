import { normalizeMerchant } from "./learner";
import { isRevolutRoundup, type TransferAccountLike } from "./transfers";
import type { CurrencyCode } from "@/lib/finance/currency";

export interface RecurringCandidate {
  key: string;
  name: string;
  normalizedMerchant: string;
  amount: number;
  currency: CurrencyCode;
  cadence: "weekly" | "monthly" | "quarterly" | "yearly";
  nextDueDate: string;
  type: "bill" | "subscription" | "income";
  occurrences: number;
  priceHikePct: number | null;
}

export interface TxForRecurring {
  id: number;
  accountId: number;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
  merchant: string;
  description: string;
  isTransfer: boolean;
}

function addDays(isoDate: string, days: number): string {
  const [yStr, mStr, dStr] = isoDate.slice(0, 10).split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const day = Number(dStr);
  if (!y || !m || !day) return isoDate;
  const d = new Date(Date.UTC(y, m - 1, day));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function detectRecurringPatterns(
  txs: TxForRecurring[],
  accounts: TransferAccountLike[],
  existingNames: string[],
  dismissedKeys: Set<string>
): RecurringCandidate[] {
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const existingNorm = new Set(existingNames.map((n) => normalizeMerchant(n)));

  const groups = new Map<string, TxForRecurring[]>();

  for (const tx of txs) {
    if (tx.isTransfer || tx.amount === 0) continue;
    if (isRevolutRoundup(tx, accById.get(tx.accountId))) continue;

    const norm = normalizeMerchant(tx.merchant, tx.description);
    if (!norm || existingNorm.has(norm)) continue;

    const sign = tx.amount >= 0 ? "in" : "out";
    const key = `${norm}:${sign}:${tx.currency}`;
    const list = groups.get(key) || [];
    list.push(tx);
    groups.set(key, list);
  }

  const results: RecurringCandidate[] = [];

  for (const [key, list] of groups.entries()) {
    if (list.length < 2 || dismissedKeys.has(`recurring:${key}`)) continue;

    const sorted = [...list].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const intervals: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const days =
        (new Date(sorted[i].bookingDate).getTime() - new Date(sorted[i - 1].bookingDate).getTime()) /
        (1000 * 60 * 60 * 24);
      if (days >= 4) intervals.push(days);
    }
    if (intervals.length === 0) continue;

    const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    let cadence: RecurringCandidate["cadence"] | null = null;
    let stepDays = 30;
    if (avgInterval >= 5 && avgInterval <= 9) {
      cadence = "weekly";
      stepDays = 7;
    } else if (avgInterval >= 25 && avgInterval <= 35) {
      cadence = "monthly";
      stepDays = 30;
    } else if (avgInterval >= 82 && avgInterval <= 98) {
      cadence = "quarterly";
      stepDays = 90;
    } else if (avgInterval >= 350 && avgInterval <= 380) {
      cadence = "yearly";
      stepDays = 365;
    }
    if (!cadence) continue;

    // Reject irregular spending spikes for expenses (subscriptions have stable amounts)
    const absAmounts = sorted.map((t) => Math.abs(t.amount)).filter((v) => v > 0);
    if (sorted[0].amount < 0 && absAmounts.length >= 3) {
      const minAmt = Math.min(...absAmounts);
      const maxAmt = Math.max(...absAmounts);
      if (minAmt > 0 && maxAmt / minAmt > 2.5) {
        continue;
      }
    }

    const latest = sorted[sorted.length - 1];
    const prevAmounts = sorted.slice(0, -1).map((t) => Math.abs(t.amount));
    const avgPrev = prevAmounts.reduce((a, b) => a + b, 0) / prevAmounts.length;
    const latestAbs = Math.abs(latest.amount);

    let priceHikePct: number | null = null;
    if (avgPrev > 0 && latest.amount < 0 && latestAbs > avgPrev * 1.05) {
      priceHikePct = Math.round(((latestAbs - avgPrev) / avgPrev) * 100);
    }

    results.push({
      key,
      name: latest.merchant,
      normalizedMerchant: normalizeMerchant(latest.merchant, latest.description),
      amount: latest.amount,
      currency: latest.currency,
      cadence,
      nextDueDate: addDays(latest.bookingDate, stepDays),
      type: latest.amount >= 0 ? "income" : "subscription",
      occurrences: sorted.length,
      priceHikePct,
    });
  }

  return results.sort((a, b) => b.occurrences - a.occurrences);
}
