import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, sqlite, categorizationRules, categories, transactions } from "@/db";
import { eq, isNull } from "drizzle-orm";
import { createLocalCategorizer } from "@/lib/intelligence/learner";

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

  try {
    new RegExp(parsed.data.pattern, "i");
  } catch {
    return NextResponse.json({ error: "Invalid regular expression pattern" }, { status: 400 });
  }

  const cat = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, parsed.data.categoryId))
    .get();
  if (!cat) {
    return NextResponse.json({ error: "Category not found" }, { status: 404 });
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

  const localCategorizer = createLocalCategorizer(rules, [], []);

  const updatedCount = sqlite.transaction(() => {
    let count = 0;
    for (const tx of uncategorized) {
      const matched = localCategorizer.categorize(tx.merchant, tx.description);
      if (matched?.source === "rule") {
        db.update(transactions)
          .set({ categoryId: matched.categoryId })
          .where(eq(transactions.id, tx.id))
          .run();
        count++;
      }
    }
    return count;
  })();

  return NextResponse.json({ updatedCount });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(categorizationRules).where(eq(categorizationRules.id, id));
  return NextResponse.json({ ok: true });
}
