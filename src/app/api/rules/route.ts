import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, categorizationRules, transactions } from "@/db";
import { eq, isNull } from "drizzle-orm";
import { matchCategoryRule } from "@/lib/finance/categorizer";

const createRuleSchema = z.object({
  pattern: z.string().min(1),
  matchField: z.enum(["merchant", "description", "both"]).default("both"),
  categoryId: z.number(),
  priority: z.number().default(100),
});

export async function GET() {
  const rules = await db.select().from(categorizationRules);
  return NextResponse.json({ rules });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid rule" }, { status: 400 });
  }

  const [rule] = await db
    .insert(categorizationRules)
    .values({ ...parsed.data, isActive: true })
    .returning();
  return NextResponse.json({ rule }, { status: 201 });
}

/** Retroactively apply all active rules to uncategorized transactions */
export async function PATCH() {
  const [rules, uncategorized] = await Promise.all([
    db.select().from(categorizationRules),
    db.select().from(transactions).where(isNull(transactions.categoryId)),
  ]);

  let updatedCount = 0;
  for (const tx of uncategorized) {
    const matched = matchCategoryRule(tx.merchant, tx.description, rules);
    if (matched) {
      await db.update(transactions).set({ categoryId: matched }).where(eq(transactions.id, tx.id));
      updatedCount++;
    }
  }

  return NextResponse.json({ updatedCount });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(categorizationRules).where(eq(categorizationRules.id, id));
  return NextResponse.json({ ok: true });
}
