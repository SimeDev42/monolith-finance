import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, budgets, categories, transactions, accounts } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { convertMinorUnits, toMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { getEurDkkRate } from "@/lib/finance/fx";
import { getEffectiveMonth } from "@/lib/finance/period";
import { computeSpendingInsights } from "@/lib/intelligence/insights";

const upsertBudgetSchema = z.object({
  categoryId: z.number(),
  monthlyLimitMajor: z.union([z.number(), z.string()]),
  currency: z.enum(["EUR", "DKK"]).default("DKK"),
  rolloverEnabled: z.boolean().default(false),
  alertThresholdPct: z.number().min(10).max(100).default(80),
});

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const displayCurrency: CurrencyCode =
    request.nextUrl.searchParams.get("currency") === "EUR" ? "EUR" : "DKK";
  const month = request.nextUrl.searchParams.get("month") || new Date().toISOString().slice(0, 7);
  const { rate } = await getEurDkkRate();

  const [allBudgets, allCategories, allTxs, allAccounts] = await Promise.all([
    db.select().from(budgets),
    db.select().from(categories),
    db.select().from(transactions),
    db.select().from(accounts),
  ]);

  const catById = Object.fromEntries(allCategories.map((c) => [c.id, c]));
  const monthTxs = allTxs.filter(
    (t) =>
      !t.isTransfer &&
      getEffectiveMonth(t, t.categoryId ? catById[t.categoryId]?.slug : undefined) === month
  );

  const items = allBudgets.map((b) => {
    const spent = monthTxs
      .filter((t) => t.amount < 0 && t.categoryId === b.categoryId)
      .reduce(
        (sum, t) => sum + Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rate)),
        0
      );
    const limit = convertMinorUnits(b.monthlyLimit, b.currency, displayCurrency, rate);
    return {
      ...b,
      categoryName: catById[b.categoryId]?.name || "Category",
      categoryColor: catById[b.categoryId]?.color || "#64748b",
      budgetGroup: catById[b.categoryId]?.budgetGroup || "wants",
      spent,
      limit,
      pct: limit > 0 ? Math.round((spent / limit) * 100) : 0,
    };
  });

  // 50/30/20 breakdown from actual spending + income
  const monthIncome = monthTxs
    .filter((t) => t.amount > 0)
    .reduce((s, t) => s + convertMinorUnits(t.amount, t.currency, displayCurrency, rate), 0);

  const groupTotals = { needs: 0, wants: 0, savings: 0 };
  for (const t of monthTxs) {
    if (t.amount >= 0 || !t.categoryId) continue;
    const grp = catById[t.categoryId]?.budgetGroup || "wants";
    groupTotals[grp] += Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rate));
  }

  const insightData = computeSpendingInsights({
    transactions: allTxs,
    accounts: allAccounts,
    categories: allCategories,
    budgets: allBudgets,
    displayCurrency,
    eurToDkkRate: rate,
  });

  return NextResponse.json({
    month,
    displayCurrency,
    budgets: items,
    categories: allCategories.filter((c) => c.type === "expense"),
    monthIncome,
    groupTotals,
    budgetSuggestions: insightData.budgetSuggestions,
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = upsertBudgetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid budget payload" }, { status: 400 });
  }

  const limitMinor = Math.abs(toMinorUnits(parsed.data.monthlyLimitMajor));
  const [saved] = await db
    .insert(budgets)
    .values({
      categoryId: parsed.data.categoryId,
      monthlyLimit: limitMinor,
      currency: parsed.data.currency,
      rolloverEnabled: parsed.data.rolloverEnabled,
      alertThresholdPct: parsed.data.alertThresholdPct,
    })
    .onConflictDoUpdate({
      target: budgets.categoryId,
      set: {
        monthlyLimit: limitMinor,
        currency: parsed.data.currency,
        rolloverEnabled: parsed.data.rolloverEnabled,
        alertThresholdPct: parsed.data.alertThresholdPct,
      },
    })
    .returning();

  return NextResponse.json({ budget: saved }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(budgets).where(eq(budgets.id, id));
  return NextResponse.json({ ok: true });
}
