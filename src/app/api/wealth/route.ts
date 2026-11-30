import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, holdings, accounts } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { toMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { simulateDebtPayoff } from "@/lib/finance/calculations";
import { getEurDkkRate } from "@/lib/finance/fx";

const createHoldingSchema = z.object({
  accountId: z.number(),
  symbol: z.string().min(1),
  name: z.string().min(1),
  assetClass: z.enum(["equity", "etf", "crypto", "bond", "real_estate", "cash"]),
  quantity: z.number().positive(),
  costBasisMajor: z.union([z.number(), z.string()]),
  currentPriceMajor: z.union([z.number(), z.string()]),
  currency: z.enum(["EUR", "DKK"]).default("EUR"),
});

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const displayCurrency: CurrencyCode =
    request.nextUrl.searchParams.get("currency") === "EUR" ? "EUR" : "DKK";
  const debtBudgetMajor = Number(request.nextUrl.searchParams.get("debtBudget") || "2500");
  const { rate } = await getEurDkkRate();

  const [allHoldings, allAccounts] = await Promise.all([
    db.select().from(holdings),
    db.select().from(accounts),
  ]);

  const debtAccounts = allAccounts.filter(
    (a) => (a.type === "loan" || a.type === "credit") && a.balance < 0
  );

  const debtInputs = debtAccounts.map((a) => ({
    id: a.id,
    name: a.name,
    balanceMinor: Math.abs(a.balance),
    aprBps: a.aprBps || 0,
    currency: a.currency,
  }));

  const monthlyBudgetMinor = Math.max(100, Math.round(debtBudgetMajor * 100));
  const avalanche = simulateDebtPayoff(debtInputs, monthlyBudgetMinor, "avalanche", displayCurrency, rate);
  const snowball = simulateDebtPayoff(debtInputs, monthlyBudgetMinor, "snowball", displayCurrency, rate);

  return NextResponse.json({
    holdings: allHoldings,
    investmentAccounts: allAccounts.filter((a) => a.type === "investment"),
    debtAccounts,
    payoffComparison: { avalanche, snowball },
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createHoldingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid holding" }, { status: 400 });
  }

  const [created] = await db
    .insert(holdings)
    .values({
      accountId: parsed.data.accountId,
      symbol: parsed.data.symbol.toUpperCase(),
      name: parsed.data.name,
      assetClass: parsed.data.assetClass,
      quantity: parsed.data.quantity,
      costBasis: toMinorUnits(parsed.data.costBasisMajor),
      currentPrice: toMinorUnits(parsed.data.currentPriceMajor),
      currency: parsed.data.currency,
      updatedAt: new Date().toISOString(),
    })
    .returning();

  return NextResponse.json({ holding: created }, { status: 201 });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(holdings).where(eq(holdings.id, id));
  return NextResponse.json({ ok: true });
}
