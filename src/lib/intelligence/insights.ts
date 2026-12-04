import {
  convertMinorUnits,
  formatMoney,
  type CurrencyCode,
  type FxRatesMap,
} from "@/lib/finance/currency";
import { shiftYearMonth } from "@/lib/finance/period";
import { isRevolutRoundup, type TransferAccountLike } from "./transfers";

export interface InsightItem {
  id: string;
  kind: "roundup" | "pace" | "anomaly" | "budget_suggestion" | "uncategorized";
  severity: "info" | "warning" | "positive";
  title: string;
  detail: string;
}

export interface InsightTxLike {
  id: number;
  accountId: number;
  categoryId: number | null;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
  merchant: string;
  description: string;
  isTransfer: boolean;
}

export interface InsightCategoryLike {
  id: number;
  name: string;
  type: "income" | "expense" | "transfer";
}

export interface InsightBudgetLike {
  categoryId: number;
  monthlyLimit: number;
  currency: CurrencyCode;
}

export function computeSpendingInsights(params: {
  transactions: InsightTxLike[];
  accounts: TransferAccountLike[];
  categories: InsightCategoryLike[];
  budgets: InsightBudgetLike[];
  displayCurrency: CurrencyCode;
  eurToDkkRate: number | FxRatesMap;
}): {
  roundupsMonthMinor: number;
  insights: InsightItem[];
  budgetSuggestions: { categoryId: number; categoryName: string; suggestedLimitMinor: number }[];
} {
  const { transactions, accounts, categories, budgets, displayCurrency, eurToDkkRate } = params;
  const accById = new Map(accounts.map((a) => [a.id, a]));
  const catById = new Map(categories.map((c) => [c.id, c]));
  const budgetedCats = new Set(budgets.map((b) => b.categoryId));

  const now = new Date();
  const currentYm = now.toISOString().slice(0, 7);
  const dayOfMonth = now.getUTCDate();
  const paceThresholdMinor = convertMinorUnits(1500, "EUR", displayCurrency, eurToDkkRate);
  const anomalyThresholdMinor = convertMinorUnits(3500, "EUR", displayCurrency, eurToDkkRate);
  const budgetStepMinor = Math.max(
    100,
    convertMinorUnits(1500, "EUR", displayCurrency, eurToDkkRate)
  );

  const insights: InsightItem[] = [];

  // 1. Spare-Change Roundups / Cushion Fund Savings this month
  let roundupsMonthMinor = 0;
  for (const tx of transactions) {
    if (!tx.bookingDate.startsWith(currentYm)) continue;
    const acc = accById.get(tx.accountId);
    if (tx.amount > 0 && isRevolutRoundup(tx, acc)) {
      roundupsMonthMinor += convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate);
    }
  }
  if (roundupsMonthMinor > 0) {
    insights.push({
      id: "roundups-month",
      kind: "roundup",
      severity: "positive",
      title: "Spare-Change Roundups Saved",
      detail: `You've auto-saved ${formatMoney(roundupsMonthMinor, displayCurrency)} into your cushion fund this month.`,
    });
  }

  // 2. Uncategorized count
  const uncategorizedCount = transactions.filter((t) => !t.isTransfer && t.categoryId === null).length;
  if (uncategorizedCount > 0) {
    insights.push({
      id: "uncategorized-txs",
      kind: "uncategorized",
      severity: "info",
      title: `${uncategorizedCount} Uncategorized Transaction${uncategorizedCount > 1 ? "s" : ""}`,
      detail: "Categorizing them teaches Monolith your habits for future syncs.",
    });
  }

  // 3. Category pace comparison (current month up to today vs. prior 3 months same day-of-month)
  const priorMonths: string[] = [];
  for (let i = 1; i <= 3; i++) {
    priorMonths.push(shiftYearMonth(currentYm, -i));
  }

  const currentSpendByCat = new Map<number, number>();
  const priorSpendByCatMonth = new Map<number, Map<string, number>>();
  const fullMonthTotalsByCat = new Map<number, Map<string, number>>();

  for (const tx of transactions) {
    if (tx.isTransfer || tx.amount >= 0 || !tx.categoryId) continue;
    const ym = tx.bookingDate.slice(0, 7);
    const day = Number(tx.bookingDate.slice(8, 10));
    const amt = Math.abs(convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate));

    if (ym === currentYm) {
      currentSpendByCat.set(tx.categoryId, (currentSpendByCat.get(tx.categoryId) || 0) + amt);
    } else if (priorMonths.includes(ym)) {
      if (day <= dayOfMonth) {
        const mMap = priorSpendByCatMonth.get(tx.categoryId) || new Map<string, number>();
        mMap.set(ym, (mMap.get(ym) || 0) + amt);
        priorSpendByCatMonth.set(tx.categoryId, mMap);
      }
      const fMap = fullMonthTotalsByCat.get(tx.categoryId) || new Map<string, number>();
      fMap.set(ym, (fMap.get(ym) || 0) + amt);
      fullMonthTotalsByCat.set(tx.categoryId, fMap);
    }
  }

  for (const [catId, curAmt] of currentSpendByCat.entries()) {
    const mMap = priorSpendByCatMonth.get(catId);
    if (!mMap || mMap.size === 0) continue;
    const avgPace = Array.from(mMap.values()).reduce((a, b) => a + b, 0) / mMap.size;
    if (avgPace > paceThresholdMinor && curAmt > avgPace * 1.25) {
      const pct = Math.round(((curAmt - avgPace) / avgPace) * 100);
      const catName = catById.get(catId)?.name || "Category";
      insights.push({
        id: `pace-${catId}`,
        kind: "pace",
        severity: "warning",
        title: `${catName} pace +${pct}%`,
        detail: `You've spent ${formatMoney(curAmt, displayCurrency)} so far vs. ${formatMoney(Math.round(avgPace), displayCurrency)} typical by day ${dayOfMonth}.`,
      });
    }
  }

  // 4. Anomaly detection (> 2.5x category average in last 30 days)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const txByCat = new Map<number, number[]>();
  for (const tx of transactions) {
    if (tx.isTransfer || tx.amount >= 0 || !tx.categoryId) continue;
    const amt = Math.abs(convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate));
    const arr = txByCat.get(tx.categoryId) || [];
    arr.push(amt);
    txByCat.set(tx.categoryId, arr);
  }

  for (const tx of transactions) {
    if (tx.isTransfer || tx.amount >= 0 || !tx.categoryId || tx.bookingDate < thirtyDaysAgo) continue;
    const arr = txByCat.get(tx.categoryId) || [];
    if (arr.length < 4) continue;
    const avg = arr.reduce((a, b) => a + b, 0) / arr.length;
    const amt = Math.abs(convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate));
    if (amt > avg * 2.5 && amt > anomalyThresholdMinor) {
      insights.push({
        id: `anomaly-${tx.id}`,
        kind: "anomaly",
        severity: "warning",
        title: `Unusual charge: ${tx.merchant}`,
        detail: `${formatMoney(amt, displayCurrency)} on ${tx.bookingDate} is ${(amt / avg).toFixed(1)}× your average ${catById.get(tx.categoryId)?.name || "category"} spend.`,
      });
      break;
    }
  }

  // 5. Smart Budget Suggestions for unbudgeted categories with >= 2 months history
  const budgetSuggestions: { categoryId: number; categoryName: string; suggestedLimitMinor: number }[] = [];
  for (const [catId, mMap] of fullMonthTotalsByCat.entries()) {
    if (budgetedCats.has(catId) || mMap.size < 2) continue;
    const cat = catById.get(catId);
    if (!cat || cat.type !== "expense") continue;
    const vals = Array.from(mMap.values()).sort((a, b) => a - b);
    const median = vals[Math.floor(vals.length / 2)];
    const rounded = Math.ceil(median / budgetStepMinor) * budgetStepMinor;
    if (rounded > 0) {
      budgetSuggestions.push({
        categoryId: catId,
        categoryName: cat.name,
        suggestedLimitMinor: rounded,
      });
    }
  }

  return {
    roundupsMonthMinor,
    insights: insights.slice(0, 6),
    budgetSuggestions: budgetSuggestions.slice(0, 3),
  };
}
