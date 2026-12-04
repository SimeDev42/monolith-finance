import { desc } from "drizzle-orm";
import { accounts, budgets, categories, db, recurringItems, transactions } from "@/db";
import { computeCashFlow, computeNetWorth } from "@/lib/finance/calculations";
import { convertMinorUnits, formatMoney, type CurrencyCode } from "@/lib/finance/currency";
import { getEurDkkRate } from "@/lib/finance/fx";
import { getPersonalBlocklist, scrubDeterministicPii } from "./redact";

/**
 * Builds an anonymized financial context summary from Monolith's SQLite database.
 * Deliberately excludes account names, institutions, IBANs, merchant names, and transaction descriptions.
 */
export async function buildAnonymizedLedgerSummary(displayCurrency: CurrencyCode): Promise<string> {
  const [{ rate }, allAccounts, allCategories, allTxs, allBudgets, allRecurring, blocklist] =
    await Promise.all([
      getEurDkkRate(),
      db.select().from(accounts),
      db.select().from(categories),
      db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
      db.select().from(budgets),
      db.select().from(recurringItems),
      getPersonalBlocklist(),
    ]);

  const nw = computeNetWorth(allAccounts, displayCurrency, rate);

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const currentYm = new Date().toISOString().slice(0, 7);
  const recentTxs = allTxs.filter((t) => t.bookingDate >= thirtyDaysAgo);
  const monthTxs = allTxs.filter((t) => (t.budgetMonth || t.bookingDate.slice(0, 7)) === currentYm);

  const cf30 = computeCashFlow(recentTxs, displayCurrency, rate);
  const cfMonth = computeCashFlow(monthTxs, displayCurrency, rate);

  const catById = new Map(allCategories.map((c) => [c.id, c]));

  // Aggregate spending by category only (no merchant names)
  const catSpend30 = new Map<string, number>();
  for (const t of recentTxs) {
    if (t.isTransfer || t.amount >= 0) continue;
    const catName = (t.categoryId && catById.get(t.categoryId)?.name) || "Uncategorized";
    const amt = Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rate));
    catSpend30.set(catName, (catSpend30.get(catName) || 0) + amt);
  }

  const catSpendMonth = new Map<number, number>();
  for (const t of monthTxs) {
    if (t.isTransfer || t.amount >= 0 || !t.categoryId) continue;
    const amt = Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rate));
    catSpendMonth.set(t.categoryId, (catSpendMonth.get(t.categoryId) || 0) + amt);
  }

  const catLines = Array.from(catSpend30.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, amt]) => `- ${name}: ${formatMoney(amt, displayCurrency)}`)
    .join("\n");

  const budgetLines = allBudgets
    .map((b) => {
      const catName = catById.get(b.categoryId)?.name || "Category";
      const limitConv = convertMinorUnits(b.monthlyLimit, b.currency, displayCurrency, rate);
      const spentConv = catSpendMonth.get(b.categoryId) || 0;
      const pct = limitConv > 0 ? Math.round((spentConv / limitConv) * 100) : 0;
      return `- ${catName}: ${formatMoney(spentConv, displayCurrency)} / ${formatMoney(limitConv, displayCurrency)} (${pct}%)`;
    })
    .join("\n");

  // Aggregate recurring items by type + category only (no item names)
  const recurringTotals = new Map<string, number>();
  for (const r of allRecurring) {
    if (!r.isActive) continue;
    const catName = (r.categoryId && catById.get(r.categoryId)?.name) || "General";
    const key = `${r.type} (${catName}, ${r.cadence})`;
    const amt = convertMinorUnits(r.amount, r.currency, displayCurrency, rate);
    recurringTotals.set(key, (recurringTotals.get(key) || 0) + amt);
  }

  const recurringLines = Array.from(recurringTotals.entries())
    .map(([key, amt]) => `- ${key}: ${formatMoney(amt, displayCurrency, { showSign: true })}`)
    .join("\n");

  const rawSummary = [
    `ANONYMIZED LEDGER SUMMARY (${displayCurrency}, 1 EUR = ${rate.toFixed(4)} DKK):`,
    `- Net Worth: ${formatMoney(nw.netWorth, displayCurrency)} (Total Assets ${formatMoney(nw.assets, displayCurrency)}, Total Liabilities ${formatMoney(nw.liabilities, displayCurrency)})`,
    `- Last 30 Days Cash Flow: Income ${formatMoney(cf30.income, displayCurrency)} | Expenses ${formatMoney(cf30.expenses, displayCurrency)} | Net ${formatMoney(cf30.netSavings, displayCurrency, { showSign: true })} (${cf30.savingsRate}% savings rate)`,
    `- Current Month (${currentYm}) Cash Flow: Income ${formatMoney(cfMonth.income, displayCurrency)} | Expenses ${formatMoney(cfMonth.expenses, displayCurrency)} | Net ${formatMoney(cfMonth.netSavings, displayCurrency, { showSign: true })}`,
    ``,
    `30-DAY SPENDING BY CATEGORY (NO MERCHANTS):`,
    catLines || "- None",
    ``,
    `ACTIVE MONTHLY BUDGETS (${currentYm}):`,
    budgetLines || "- None",
    ``,
    `ACTIVE RECURRING TOTALS BY TYPE & CATEGORY:`,
    recurringLines || "- None",
  ].join("\n");

  return scrubDeterministicPii(rawSummary, blocklist).text;
}
