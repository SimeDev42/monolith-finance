import { NextResponse, type NextRequest } from "next/server";
import { db, transactions, categories, recurringItems, appSettings, accounts } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { convertMinorUnits, isCurrencyCode, type CurrencyCode } from "@/lib/finance/currency";
import { getFxRates } from "@/lib/finance/fx";
import { getEffectiveMonth } from "@/lib/finance/period";
import { isRevolutRoundup } from "@/lib/intelligence/transfers";
import { resolveAccountFlowRole, type FlowRole } from "@/lib/finance/account-roles";

export interface MonthlyActualOverride {
  cushionDkk: number | null;
  investDkk: number | null;
}

export interface FlowConfig {
  overrideCurrency?: CurrencyCode;
  investPct: number;
  cushionPct: number;
  groceriesDkk: number;
  fixedOverrideDkk: number | null;
  electricityOverrideDkk: number | null;
  subscriptionsOverrideDkk: number | null;
  workOverrideDkk: number | null;
  suOverrideDkk: number | null;
  monthlyActualOverrides: Record<string, MonthlyActualOverride>;
}

const DEFAULT_FLOW_CONFIG: FlowConfig = {
  overrideCurrency: "DKK",
  investPct: 15,
  cushionPct: 10,
  groceriesDkk: 350,
  fixedOverrideDkk: null,
  electricityOverrideDkk: null,
  subscriptionsOverrideDkk: null,
  workOverrideDkk: null,
  suOverrideDkk: null,
  monthlyActualOverrides: {},
};

async function getFlowConfig(): Promise<FlowConfig> {
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "money_flow_config"))
    .get();
  if (!row) return DEFAULT_FLOW_CONFIG;
  try {
    const parsed = JSON.parse(row.value) as Partial<FlowConfig>;
    const rawOverrides =
      parsed.monthlyActualOverrides &&
      typeof parsed.monthlyActualOverrides === "object" &&
      !Array.isArray(parsed.monthlyActualOverrides)
        ? parsed.monthlyActualOverrides
        : {};
    return {
      ...DEFAULT_FLOW_CONFIG,
      ...parsed,
      monthlyActualOverrides: rawOverrides,
    };
  } catch {
    return DEFAULT_FLOW_CONFIG;
  }
}

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const rawCurrency = request.nextUrl.searchParams.get("currency");
  const displayCurrency: CurrencyCode = isCurrencyCode(rawCurrency) ? rawCurrency : "EUR";
  const month = request.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);

  const [{ rates: fxRates }, config, allTxs, allCats, allRecurring, allAccounts] = await Promise.all([
    getFxRates(),
    getFlowConfig(),
    db.select().from(transactions),
    db.select().from(categories),
    db.select().from(recurringItems),
    db.select().from(accounts),
  ]);

  const catById = new Map(allCats.map((c) => [c.id, c]));
  const catBySlug = new Map(allCats.map((c) => [c.slug, c.id]));
  const accById = new Map(allAccounts.map((a) => [a.id, a]));
  const roleByAccountId = new Map<number, FlowRole>(
    allAccounts.map((a) => [a.id, resolveAccountFlowRole(a)])
  );

  const allMonthTxs = allTxs.filter((t) => {
    if (roleByAccountId.get(t.accountId) === "excluded") return false;
    const slug = t.categoryId ? catById.get(t.categoryId)?.slug : undefined;
    return getEffectiveMonth(t, slug) === month;
  });

  const monthTxs = allMonthTxs.filter(
    (t) =>
      !t.isTransfer &&
      !(
        t.categoryId &&
        (catById.get(t.categoryId)?.type === "transfer" ||
          catById.get(t.categoryId)?.slug === "transfer")
      )
  );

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

  // Count net inflows (floored at 0) into cushion & investment role accounts + Revolut roundups
  let cushionNetMinor = 0;
  let investNetMinor = 0;
  let roundupCushionMinor = 0;
  for (const tx of allMonthTxs) {
    const acc = accById.get(tx.accountId);
    const role = roleByAccountId.get(tx.accountId) ?? "operating";
    const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, fxRates);
    if (role === "cushion") {
      cushionNetMinor += amt;
    } else if (role === "investment") {
      investNetMinor += amt;
    } else if (tx.amount > 0 && isRevolutRoundup(tx, acc)) {
      roundupCushionMinor += amt;
    }
  }
  actualCushionMinor = Math.max(0, cushionNetMinor) + roundupCushionMinor;
  actualInvestMinor = Math.max(0, investNetMinor);

  for (const tx of monthTxs) {
    const role = roleByAccountId.get(tx.accountId) ?? "operating";
    if (role !== "operating") continue;
    const amt = convertMinorUnits(tx.amount, tx.currency, displayCurrency, fxRates);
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
      } else if (/\b(el|elregning|electricity|orsted|ørsted|ewii|energi|andel)\b/i.test(text)) {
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
      .reduce((s, r) => {
        const monthlyFactor =
          r.cadence === "weekly"
            ? 52 / 12
            : r.cadence === "quarterly"
            ? 1 / 3
            : r.cadence === "yearly"
            ? 1 / 12
            : 1;
        const converted = Math.abs(convertMinorUnits(r.amount, r.currency, displayCurrency, fxRates));
        return s + Math.round(converted * monthlyFactor);
      }, 0);
  }

  const overrideSourceCurrency: CurrencyCode = isCurrencyCode(config.overrideCurrency)
    ? config.overrideCurrency
    : "DKK";
  const dkkToDisplay = (majorVal: number) =>
    convertMinorUnits(Math.round(majorVal * 100), overrideSourceCurrency, displayCurrency, fxRates);

  if (config.workOverrideDkk !== null) workMinor = dkkToDisplay(config.workOverrideDkk);
  if (config.suOverrideDkk !== null) suMinor = dkkToDisplay(config.suOverrideDkk);
  if (config.fixedOverrideDkk !== null) fixedMinor = dkkToDisplay(config.fixedOverrideDkk);
  if (config.electricityOverrideDkk !== null) {
    electricityMinor = dkkToDisplay(config.electricityOverrideDkk);
  }
  if (config.subscriptionsOverrideDkk !== null) {
    subscriptionsMinor = dkkToDisplay(config.subscriptionsOverrideDkk);
  }

  const monthOverride = config.monthlyActualOverrides?.[month];
  if (typeof monthOverride?.cushionDkk === "number") {
    actualCushionMinor = dkkToDisplay(monthOverride.cushionDkk);
  }
  if (typeof monthOverride?.investDkk === "number") {
    actualInvestMinor = dkkToDisplay(monthOverride.investDkk);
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
  const totalIncome = workMinor + suMinor + otherIncomeMinor;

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

  const accountsByRole: Record<
    FlowRole,
    Array<{ id: number; name: string; institution: string; type: string; flowRole: FlowRole }>
  > = {
    operating: [],
    cushion: [],
    investment: [],
    excluded: [],
  };
  for (const acc of allAccounts) {
    if (acc.isHidden) continue;
    const role = roleByAccountId.get(acc.id) ?? "operating";
    accountsByRole[role].push({
      id: acc.id,
      name: acc.name,
      institution: acc.institution,
      type: acc.type,
      flowRole: role,
    });
  }

  return NextResponse.json({
    month,
    displayCurrency,
    eurToDkkRate: fxRates.DKK,
    fxRates,
    config,
    monthActualOverride: {
      cushionDkk: monthOverride?.cushionDkk ?? null,
      investDkk: monthOverride?.investDkk ?? null,
    },
    accountsByRole,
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
  const nextOverrides = { ...(current.monthlyActualOverrides || {}) };
  if (typeof body.month === "string" && /^\d{4}-\d{2}$/.test(body.month)) {
    if (body.resetMonthOverrides === true) {
      delete nextOverrides[body.month];
    } else if (
      body.actualCushionOverrideDkk !== undefined ||
      body.actualInvestOverrideDkk !== undefined
    ) {
      const existing = nextOverrides[body.month] || { cushionDkk: null, investDkk: null };
      const cushionDkk =
        body.actualCushionOverrideDkk === null
          ? null
          : typeof body.actualCushionOverrideDkk === "number" &&
            Number.isFinite(body.actualCushionOverrideDkk)
          ? Math.max(0, body.actualCushionOverrideDkk)
          : existing.cushionDkk;
      const investDkk =
        body.actualInvestOverrideDkk === null
          ? null
          : typeof body.actualInvestOverrideDkk === "number" &&
            Number.isFinite(body.actualInvestOverrideDkk)
          ? Math.max(0, body.actualInvestOverrideDkk)
          : existing.investDkk;

      if (cushionDkk === null && investDkk === null) {
        delete nextOverrides[body.month];
      } else {
        nextOverrides[body.month] = { cushionDkk, investDkk };
      }
    }
  }

  const nextInvestPct =
    typeof body.investPct === "number"
      ? Math.max(0, Math.min(100, body.investPct))
      : current.investPct;
  const rawCushionPct =
    typeof body.cushionPct === "number"
      ? Math.max(0, Math.min(100, body.cushionPct))
      : current.cushionPct;
  const nextCushionPct = Math.min(rawCushionPct, Math.max(0, 100 - nextInvestPct));

  const next: FlowConfig = {
    overrideCurrency: isCurrencyCode(body.overrideCurrency)
      ? body.overrideCurrency
      : current.overrideCurrency ?? "DKK",
    investPct: nextInvestPct,
    cushionPct: nextCushionPct,
    groceriesDkk: typeof body.groceriesDkk === "number" ? Math.max(0, body.groceriesDkk) : current.groceriesDkk,
    fixedOverrideDkk: body.fixedOverrideDkk === null ? null : typeof body.fixedOverrideDkk === "number" ? body.fixedOverrideDkk : current.fixedOverrideDkk,
    electricityOverrideDkk: body.electricityOverrideDkk === null ? null : typeof body.electricityOverrideDkk === "number" ? body.electricityOverrideDkk : current.electricityOverrideDkk,
    subscriptionsOverrideDkk: body.subscriptionsOverrideDkk === null ? null : typeof body.subscriptionsOverrideDkk === "number" ? body.subscriptionsOverrideDkk : current.subscriptionsOverrideDkk,
    workOverrideDkk: body.workOverrideDkk === null ? null : typeof body.workOverrideDkk === "number" ? body.workOverrideDkk : current.workOverrideDkk,
    suOverrideDkk: body.suOverrideDkk === null ? null : typeof body.suOverrideDkk === "number" ? body.suOverrideDkk : current.suOverrideDkk,
    monthlyActualOverrides: nextOverrides,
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
