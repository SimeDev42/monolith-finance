import { NextResponse, type NextRequest } from "next/server";
import { db, transactions, categories, recurringItems, appSettings, accounts } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { convertMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { getEurDkkRate } from "@/lib/finance/fx";
import { getEffectiveMonth } from "@/lib/finance/period";
import { isRevolutRoundup } from "@/lib/intelligence/transfers";

export interface FlowConfig {
  investPct: number;
  cushionPct: number;
  groceriesDkk: number;
  fixedOverrideDkk: number | null;
  electricityOverrideDkk: number | null;
  subscriptionsOverrideDkk: number | null;
  workOverrideDkk: number | null;
  suOverrideDkk: number | null;
}

const DEFAULT_FLOW_CONFIG: FlowConfig = {
  investPct: 15,
  cushionPct: 10,
  groceriesDkk: 2500,
  fixedOverrideDkk: null,
  electricityOverrideDkk: null,
  subscriptionsOverrideDkk: null,
  workOverrideDkk: null,
  suOverrideDkk: null,
};

async function getFlowConfig(): Promise<FlowConfig> {
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "money_flow_config"))
    .get();
  if (!row) return DEFAULT_FLOW_CONFIG;
  try {
    return { ...DEFAULT_FLOW_CONFIG, ...JSON.parse(row.value) };
  } catch {
    return DEFAULT_FLOW_CONFIG;
  }
}

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const displayCurrency: CurrencyCode =
    request.nextUrl.searchParams.get("currency") === "EUR" ? "EUR" : "DKK";
  const month = request.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);

  const [{ rate }, config, allTxs, allCats, allRecurring, allAccounts] = await Promise.all([
    getEurDkkRate(),
    getFlowConfig(),
    db.select().from(transactions),
    db.select().from(categories),
    db.select().from(recurringItems),
    db.select().from(accounts),
  ]);

  const catById = new Map(allCats.map((c) => [c.id, c]));
  const catBySlug = new Map(allCats.map((c) => [c.slug, c.id]));
  const accById = new Map(allAccounts.map((a) => [a.id, a]));

  const allMonthTxs = allTxs.filter((t) => {
    const slug = t.categoryId ? catById.get(t.categoryId)?.slug : undefined;
    return getEffectiveMonth(t, slug) === month;
  });

  const monthTxs = allMonthTxs.filter((t) => !t.isTransfer);

  let workMinor = 0;
  let suMinor = 0;
  let otherIncomeMinor = 0;
  let fixedMinor = 0;
  let electricityMinor = 0;
  let subscriptionsMinor = 0;
  let groceriesActualMinor = 0;
  let actualInvestMinor = 0;
  let actualCushionMinor = 0;
  const extraCatSpend = new Map<number, number>();
  let uncategorizedExpenseMinor = 0;

  // Count actual cushion fund inflows (including Revolut roundups) & investment transfers
  for (const tx of allMonthTxs) {
    const acc = accById.get(tx.accountId);
    const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, rate);
    if (tx.amount > 0 && isRevolutRoundup(tx, acc)) {
      actualCushionMinor += amt;
    } else if (tx.amount > 0 && acc && /cushion|vault|pocket/i.test(acc.name)) {
      actualCushionMinor += amt;
    } else if (tx.amount > 0 && acc?.type === "investment") {
      actualInvestMinor += amt;
    }
  }

  for (const tx of monthTxs) {
    const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, rate);
    const cat = tx.categoryId ? catById.get(tx.categoryId) : undefined;
    const slug = cat?.slug || "";
    const text = `${tx.merchant} ${tx.description}`.toLowerCase();

    if (amt > 0) {
      const catName = (cat?.name || "").toLowerCase();
      if (slug === "su-grants" || /\bsu\b|udbetaling danmark|stipendium/i.test(text)) {
        suMinor += amt;
      } else if (
        slug === "salary" ||
        /salary|work|løn/i.test(catName) ||
        (!cat && /\b(løn|salary|payroll)\b/i.test(text))
      ) {
        workMinor += amt;
      } else {
        otherIncomeMinor += amt;
      }
    } else if (amt < 0) {
      const absAmt = Math.abs(amt);
      if (slug === "investments") {
        actualInvestMinor += absAmt;
      } else if (/el|electricity|orsted|ørsted|ewii|energi|andel/i.test(text)) {
        electricityMinor += absAmt;
      } else if (slug === "rent" || slug === "utilities" || /husleje|rent|heat|varme|water|vand|internet|laundry|vask/i.test(text)) {
        fixedMinor += absAmt;
      } else if (slug === "subscriptions") {
        subscriptionsMinor += absAmt;
      } else if (slug === "groceries") {
        groceriesActualMinor += absAmt;
      } else if (tx.categoryId) {
        extraCatSpend.set(tx.categoryId, (extraCatSpend.get(tx.categoryId) || 0) + absAmt);
      } else {
        uncategorizedExpenseMinor += absAmt;
      }
    }
  }

  if (subscriptionsMinor === 0) {
    subscriptionsMinor = allRecurring
      .filter((r) => r.isActive && r.type === "subscription" && r.amount < 0)
      .reduce(
        (s, r) => s + Math.abs(convertMinorUnits(r.amount, r.currency, displayCurrency, rate)),
        0
      );
  }

  const dkkToDisplay = (dkkMajor: number) =>
    convertMinorUnits(Math.round(dkkMajor * 100), "DKK", displayCurrency, rate);

  if (config.workOverrideDkk !== null) workMinor = dkkToDisplay(config.workOverrideDkk);
  if (config.suOverrideDkk !== null) suMinor = dkkToDisplay(config.suOverrideDkk);
  if (config.fixedOverrideDkk !== null) fixedMinor = dkkToDisplay(config.fixedOverrideDkk);
  if (config.electricityOverrideDkk !== null) {
    electricityMinor = dkkToDisplay(config.electricityOverrideDkk);
  }
  if (config.subscriptionsOverrideDkk !== null) {
    subscriptionsMinor = dkkToDisplay(config.subscriptionsOverrideDkk);
  }

  const coreSlugs = new Set(["rent", "utilities", "groceries", "subscriptions", "investments"]);
  const extraCategories = allCats
    .filter((c) => c.type === "expense" && !coreSlugs.has(c.slug))
    .map((c) => ({
      categoryId: c.id as number | null,
      name: c.name,
      color: c.color,
      amountMinor: extraCatSpend.get(c.id) || 0,
    }));

  if (uncategorizedExpenseMinor > 0) {
    extraCategories.push({
      categoryId: null,
      name: "Uncategorized",
      color: "#64748b",
      amountMinor: uncategorizedExpenseMinor,
    });
  }

  const extraTotalMinor = extraCategories.reduce((s, c) => s + c.amountMinor, 0);

  const groceriesPlannedMinor = dkkToDisplay(config.groceriesDkk);
  const totalIncome = workMinor + suMinor;

  const investMinor = Math.round((totalIncome * config.investPct) / 100);
  const cushionMinor = Math.round((totalIncome * config.cushionPct) / 100);
  const spendingMinor = Math.max(0, totalIncome - investMinor - cushionMinor);

  const allocatedSpending =
    fixedMinor + groceriesPlannedMinor + electricityMinor + subscriptionsMinor + extraTotalMinor;
  const guiltFreeMinor = Math.max(0, spendingMinor - allocatedSpending);
  const deficitMinor = Math.max(0, allocatedSpending - spendingMinor);

  const actualSpendingMinor = Math.max(
    0,
    totalIncome - actualInvestMinor - actualCushionMinor
  );
  const actualAllocated =
    fixedMinor + groceriesActualMinor + electricityMinor + subscriptionsMinor + extraTotalMinor;
  const actualGuiltFreeMinor = Math.max(0, actualSpendingMinor - actualAllocated);
  const actualDeficitMinor = Math.max(0, actualAllocated - actualSpendingMinor);

  return NextResponse.json({
    month,
    displayCurrency,
    eurToDkkRate: rate,
    config,
    categoryIds: {
      salary: catBySlug.get("salary") ?? null,
      su: catBySlug.get("su-grants") ?? null,
      rent: catBySlug.get("rent") ?? null,
      groceries: catBySlug.get("groceries") ?? null,
      subscriptions: catBySlug.get("subscriptions") ?? null,
    },
    flow: {
      workMinor,
      suMinor,
      otherIncomeMinor,
      totalIncome,
      investMinor,
      cushionMinor,
      spendingMinor,
      fixedMinor,
      groceriesPlannedMinor,
      groceriesActualMinor,
      electricityMinor,
      subscriptionsMinor,
      extraCategories,
      guiltFreeMinor,
      deficitMinor,
    },
    actualFlow: {
      workMinor,
      suMinor,
      otherIncomeMinor,
      totalIncome,
      investMinor: actualInvestMinor,
      cushionMinor: actualCushionMinor,
      spendingMinor: actualSpendingMinor,
      fixedMinor,
      groceriesPlannedMinor: groceriesActualMinor,
      groceriesActualMinor,
      electricityMinor,
      subscriptionsMinor,
      extraCategories,
      guiltFreeMinor: actualGuiltFreeMinor,
      deficitMinor: actualDeficitMinor,
    },
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const current = await getFlowConfig();
  const next: FlowConfig = {
    investPct: typeof body.investPct === "number" ? Math.max(0, Math.min(80, body.investPct)) : current.investPct,
    cushionPct: typeof body.cushionPct === "number" ? Math.max(0, Math.min(80, body.cushionPct)) : current.cushionPct,
    groceriesDkk: typeof body.groceriesDkk === "number" ? Math.max(0, body.groceriesDkk) : current.groceriesDkk,
    fixedOverrideDkk: body.fixedOverrideDkk === null ? null : typeof body.fixedOverrideDkk === "number" ? body.fixedOverrideDkk : current.fixedOverrideDkk,
    electricityOverrideDkk: body.electricityOverrideDkk === null ? null : typeof body.electricityOverrideDkk === "number" ? body.electricityOverrideDkk : current.electricityOverrideDkk,
    subscriptionsOverrideDkk: body.subscriptionsOverrideDkk === null ? null : typeof body.subscriptionsOverrideDkk === "number" ? body.subscriptionsOverrideDkk : current.subscriptionsOverrideDkk,
    workOverrideDkk: body.workOverrideDkk === null ? null : typeof body.workOverrideDkk === "number" ? body.workOverrideDkk : current.workOverrideDkk,
    suOverrideDkk: body.suOverrideDkk === null ? null : typeof body.suOverrideDkk === "number" ? body.suOverrideDkk : current.suOverrideDkk,
  };

  await db
    .insert(appSettings)
    .values({ key: "money_flow_config", value: JSON.stringify(next) })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: JSON.stringify(next) },
    });

  return NextResponse.json({ config: next });
}
