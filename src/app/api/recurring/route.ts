import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, recurringItems, accounts, categories, transactions, dismissedSuggestions } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { SUPPORTED_CURRENCIES, toMinorUnits } from "@/lib/finance/currency";
import { detectRecurringPatterns } from "@/lib/intelligence/recurring-detector";

const createRecurringSchema = z.object({
  name: z.string().min(1),
  accountId: z.number().nullable().optional(),
  categoryId: z.number().nullable().optional(),
  amountMajor: z.union([z.number(), z.string()]),
  currency: z.enum(SUPPORTED_CURRENCIES).default("EUR"),
  cadence: z.enum(["weekly", "monthly", "quarterly", "yearly"]).default("monthly"),
  nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  type: z.enum(["bill", "subscription", "income"]),
});

export async function GET() {
  await ensureSeeded();
  const [items, allAccounts, allCategories, allTxs, dismissed] = await Promise.all([
    db.select().from(recurringItems),
    db.select().from(accounts),
    db.select().from(categories),
    db.select().from(transactions),
    db.select().from(dismissedSuggestions),
  ]);

  const detectedPatterns = detectRecurringPatterns(
    allTxs,
    allAccounts,
    items.map((i) => i.name),
    new Set(dismissed.map((d) => d.key))
  );

  return NextResponse.json({
    items: items.sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate)),
    detectedPatterns,
    accounts: allAccounts,
    categories: allCategories,
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createRecurringSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid recurring item" }, { status: 400 });
  }

  let amountMinor = toMinorUnits(parsed.data.amountMajor);
  if (parsed.data.type !== "income" && amountMinor > 0) {
    amountMinor = -amountMinor;
  } else if (parsed.data.type === "income" && amountMinor < 0) {
    amountMinor = Math.abs(amountMinor);
  }

  const [created] = await db
    .insert(recurringItems)
    .values({
      name: parsed.data.name,
      accountId: parsed.data.accountId ?? null,
      categoryId: parsed.data.categoryId ?? null,
      amount: amountMinor,
      currency: parsed.data.currency,
      cadence: parsed.data.cadence,
      nextDueDate: parsed.data.nextDueDate,
      type: parsed.data.type,
      isAutoDetected: false,
      isActive: true,
    })
    .returning();

  return NextResponse.json({ item: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body?.id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const [updated] = await db
    .update(recurringItems)
    .set({ isActive: Boolean(body.isActive) })
    .where(eq(recurringItems.id, Number(body.id)))
    .returning();

  return NextResponse.json({ item: updated });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(recurringItems).where(eq(recurringItems.id, id));
  return NextResponse.json({ ok: true });
}
