import { NextResponse, type NextRequest } from "next/server";
import {
  db,
  accounts,
  categories,
  transactions,
  budgets,
  recurringItems,
  goals,
  netWorthSnapshots,
  bankConnections,
  appSettings,
} from "@/db";
import { ensureSeeded } from "@/db/seed";
import { desc, eq } from "drizzle-orm";
import { computeCashFlow, computeNetWorth } from "@/lib/finance/calculations";
import { convertMinorUnits, isCurrencyCode, type CurrencyCode } from "@/lib/finance/currency";
import { getFxRates } from "@/lib/finance/fx";
import { computeSpendingInsights } from "@/lib/intelligence/insights";
import { getEffectiveMonth, shiftYearMonth } from "@/lib/finance/period";
import { resolveAccountFlowRole } from "@/lib/finance/account-roles";

export async function GET(request: NextRequest) {
  await ensureSeeded();

  const currencyParam = request.nextUrl.searchParams.get("currency");
  const monthParam = request.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const isAllTime = monthParam === "all";

  const prefRow = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "display_currency"))
    .get();
  const displayCurrency: CurrencyCode = isCurrencyCode(currencyParam)
    ? currencyParam
    : isCurrencyCode(prefRow?.value)
    ? prefRow.value
    : "EUR";

  const { rates: fxRates, updatedAt: fxUpdatedAt } = await getFxRates();
  const eurToDkkRate = fxRates;

  const [
    allAccounts,
    allCategories,
    allTransactions,
    allBudgets,
    allRecurring,
    allGoals,
    allSnapshots,
    allConnections,
  ] = await Promise.all([
    db.select().from(accounts),
    db.select().from(categories),
    db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
    db.select().from(budgets),
    db.select().from(recurringItems),
    db.select().from(goals),
    db.select().from(netWorthSnapshots),
    db.select().from(bankConnections),
  ]);

  const catById = Object.fromEntries(allCategories.map((c) => [c.id, c]));
  const excludedAccountIds = new Set(
    allAccounts
      .filter((a) => a.isHidden || resolveAccountFlowRole(a) === "excluded")
      .map((a) => a.id)
  );
  const activeTransactions = allTransactions
    .filter((t) => !excludedAccountIds.has(t.accountId))
    .map((t) => ({
      ...t,
      isTransfer:
        t.isTransfer ||
        Boolean(
          t.categoryId &&
            (catById[t.categoryId]?.type === "transfer" ||
              catById[t.categoryId]?.slug === "transfer")
        ),
    }));

  const netWorth = computeNetWorth(allAccounts, displayCurrency, eurToDkkRate);

  const txEffectiveMonth = (t: (typeof activeTransactions)[number]) =>
    getEffectiveMonth(t, t.categoryId ? catById[t.categoryId]?.slug : undefined);

  const periodTxs = isAllTime
    ? activeTransactions
    : activeTransactions.filter((t) => txEffectiveMonth(t) === monthParam);

  const cashFlow30d = computeCashFlow(periodTxs, displayCurrency, eurToDkkRate);

  // Month-over-Month comparison
  const prevMonth = isAllTime ? null : shiftYearMonth(monthParam, -1);
  const prevTxs = prevMonth
    ? activeTransactions.filter((t) => txEffectiveMonth(t) === prevMonth)
    : [];
  const prevCashFlow = prevMonth
    ? computeCashFlow(prevTxs, displayCurrency, eurToDkkRate)
    : null;

  const pctDelta = (cur: number, prev: number) =>
    prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null;

  const mom = prevCashFlow
    ? {
        prevMonth,
        incomeDeltaPct: pctDelta(cashFlow30d.income, prevCashFlow.income),
        expenseDeltaPct: pctDelta(cashFlow30d.expenses, prevCashFlow.expenses),
      }
    : null;

  // Income by Source (for selected period)
  const incomeMap = new Map<string, { categoryId: number | null; name: string; color: string; total: number }>();
  for (const tx of periodTxs) {
    if (tx.isTransfer || tx.amount <= 0) continue;
    const cat = tx.categoryId ? catById[tx.categoryId] : undefined;
    const key = cat ? String(cat.id) : "other";
    const entry = incomeMap.get(key) || {
      categoryId: cat?.id ?? null,
      name: cat?.name || "Other Income",
      color: cat?.color || "#10b981",
      total: 0,
    };
    entry.total += convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate);
    incomeMap.set(key, entry);
  }
  const incomeBySource = Array.from(incomeMap.values())
    .map((item) => ({
      ...item,
      pctOfIncome: cashFlow30d.income > 0 ? Math.round((item.total / cashFlow30d.income) * 100) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // Category spending breakdown (for selected period) + 3-month average comparison
  const priorMonths = isAllTime
    ? []
    : [shiftYearMonth(monthParam, -1), shiftYearMonth(monthParam, -2), shiftYearMonth(monthParam, -3)];

  const priorCatTotals = new Map<number, Map<string, number>>();
  for (const tx of activeTransactions) {
    if (tx.isTransfer || tx.amount >= 0 || !tx.categoryId) continue;
    const ym = txEffectiveMonth(tx);
    if (!priorMonths.includes(ym)) continue;
    const amt = Math.abs(convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate));
    const mMap = priorCatTotals.get(tx.categoryId) || new Map<string, number>();
    mMap.set(ym, (mMap.get(ym) || 0) + amt);
    priorCatTotals.set(tx.categoryId, mMap);
  }

  const catSpendMap = new Map<number, number>();
  for (const tx of periodTxs) {
    if (tx.isTransfer || tx.amount >= 0) continue;
    const key = tx.categoryId ?? 0;
    const amt = Math.abs(convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate));
    catSpendMap.set(key, (catSpendMap.get(key) || 0) + amt);
  }

  const categoryBreakdown = Array.from(catSpendMap.entries())
    .map(([catId, total]) => {
      const mMap = catId > 0 ? priorCatTotals.get(catId) : undefined;
      const avg3m = mMap && mMap.size > 0
        ? Array.from(mMap.values()).reduce((a, b) => a + b, 0) / mMap.size
        : 0;
      const deltaVsAvgPct = avg3m > 0 ? Math.round(((total - avg3m) / avg3m) * 100) : null;
      return {
        categoryId: catId,
        name: catId > 0 ? catById[catId]?.name || "Uncategorized" : "Uncategorized",
        color: catId > 0 ? catById[catId]?.color || "#64748b" : "#64748b",
        total,
        pctOfSpending: cashFlow30d.expenses > 0 ? Math.round((total / cashFlow30d.expenses) * 100) : 0,
        pctOfIncome: cashFlow30d.income > 0 ? Math.round((total / cashFlow30d.income) * 100) : 0,
        deltaVsAvgPct,
      };
    })
    .sort((a, b) => b.total - a.total);

  // Monthly cash flow series (last 6 months)
  const monthlyMap = new Map<string, { month: string; income: number; expenses: number }>();
  for (let i = 5; i >= 0; i--) {
    const ym = shiftYearMonth(isAllTime ? new Date().toISOString().slice(0, 7) : monthParam, -i);
    monthlyMap.set(ym, { month: ym, income: 0, expenses: 0 });
  }
  for (const tx of activeTransactions) {
    if (tx.isTransfer) continue;
    const ym = txEffectiveMonth(tx);
    const bucket = monthlyMap.get(ym);
    if (!bucket) continue;
    const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate);
    if (amt >= 0) bucket.income += amt;
    else bucket.expenses += Math.abs(amt);
  }

  // Budget progress (for selected month, or current month if all-time)
  const budgetMonth = isAllTime ? new Date().toISOString().slice(0, 7) : monthParam;
  const budgetTxs = activeTransactions.filter((t) => txEffectiveMonth(t) === budgetMonth);
  const budgetProgress = allBudgets.map((b) => {
    const spent = budgetTxs
      .filter((t) => !t.isTransfer && t.amount < 0 && t.categoryId === b.categoryId)
      .reduce(
        (acc, t) =>
          acc + Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, eurToDkkRate)),
        0
      );
    const limit = convertMinorUnits(b.monthlyLimit, b.currency, displayCurrency, eurToDkkRate);
    return {
      ...b,
      categoryName: catById[b.categoryId]?.name || "Category",
      categoryColor: catById[b.categoryId]?.color || "#64748b",
      spent,
      limit,
      pct: limit > 0 ? Math.round((spent / limit) * 100) : 0,
    };
  });

  // Net worth history converted to displayCurrency
  const netWorthHistory = allSnapshots
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => ({
      date: s.date,
      assets: convertMinorUnits(s.totalAssetsEur, "EUR", displayCurrency, eurToDkkRate),
      liabilities: convertMinorUnits(s.totalLiabilitiesEur, "EUR", displayCurrency, eurToDkkRate),
      netWorth: convertMinorUnits(s.netWorthEur, "EUR", displayCurrency, eurToDkkRate),
    }));

  const insights = computeSpendingInsights({
    transactions: activeTransactions,
    accounts: allAccounts,
    categories: allCategories,
    budgets: allBudgets,
    displayCurrency,
    eurToDkkRate,
  });

  const totalTxs = periodTxs.filter((t) => !t.isTransfer).length;
  const categorizedTxs = periodTxs.filter((t) => !t.isTransfer && t.categoryId !== null).length;
  const needsInputCount = Math.max(0, totalTxs - categorizedTxs);

  return NextResponse.json({
    selectedMonth: monthParam,
    displayCurrency,
    eurToDkkRate: fxRates.DKK,
    fxRates,
    fxUpdatedAt,
    netWorth,
    cashFlow30d,
    mom,
    incomeBySource,
    insights,
    dataHealth: {
      totalTxs,
      categorizedTxs,
      needsInputCount,
      pctCategorized: totalTxs > 0 ? Math.round((categorizedTxs / totalTxs) * 100) : 100,
    },
    monthlyCashFlow: Array.from(monthlyMap.values()),
    categoryBreakdown,
    budgetProgress,
    netWorthHistory,
    accounts: allAccounts,
    recentTransactions: periodTxs.slice(0, 10),
    upcomingRecurring: allRecurring
      .filter((r) => r.isActive)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
      .slice(0, 6),
    goals: allGoals,
    connections: allConnections,
    categories: allCategories,
  });
}
