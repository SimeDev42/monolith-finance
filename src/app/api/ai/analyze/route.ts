import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  db,
  transactions,
  accounts,
  categories,
  categorizationRules,
  merchantMemory,
  dismissedSuggestions,
} from "@/db";
import { eq, inArray, sql } from "drizzle-orm";
import { getFxRates } from "@/lib/finance/fx";
import { findTransferPairIds, isRevolutRoundup } from "@/lib/intelligence/transfers";
import { buildLedgerAnalysis, enrichQuestionsWithOllama } from "@/lib/intelligence/analyzer";
import { shiftYearMonth } from "@/lib/finance/period";
import { isCurrencyCode, type CurrencyCode } from "@/lib/finance/currency";

const answerSchema = z.object({
  action: z.literal("answer"),
  transactionIds: z.array(z.number()).min(1),
  clusterKey: z.string().min(1),
  cleanMerchant: z.string().min(1),
  categoryId: z.number().nullable(),
  notes: z.string().optional(),
  isTransfer: z.boolean().default(false),
  countForNextMonth: z.boolean().optional(),
  rememberRule: z.boolean().default(true),
});

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const action = body?.action;

  if (action === "scan") {
    const displayCurrency: CurrencyCode = isCurrencyCode(body?.displayCurrency)
      ? body.displayCurrency
      : "EUR";
    const useLlm = body?.useLlm !== false;

    const [allTxs, allAccounts, allCats, allRules, allMemory, dismissed, fx] = await Promise.all([
      db.select().from(transactions),
      db.select().from(accounts),
      db.select().from(categories),
      db.select().from(categorizationRules),
      db.select().from(merchantMemory),
      db.select().from(dismissedSuggestions),
      getFxRates(),
    ]);

    const accById = new Map(allAccounts.map((a) => [a.id, a]));
    const transferCatId = allCats.find((c) => c.slug === "transfer")?.id ?? null;

    // 1. Auto-pair internal transfers & mark spare-change roundups
    const pairIds = findTransferPairIds(allTxs, fx.rates);
    const roundupIds = allTxs
      .filter((t) => isRevolutRoundup(t, accById.get(t.accountId)))
      .map((t) => t.id);

    const transferMarked = Array.from(new Set([...pairIds, ...roundupIds]));
    if (transferMarked.length > 0) {
      await db
        .update(transactions)
        .set({ isTransfer: true, ...(transferCatId ? { categoryId: transferCatId } : {}) })
        .where(inArray(transactions.id, transferMarked));
      for (const tx of allTxs) {
        if (transferMarked.includes(tx.id)) tx.isTransfer = true;
      }
    }

    // 2. Scan & cluster remaining ambiguous/uncategorized transactions
    const analysis = buildLedgerAnalysis({
      transactions: allTxs,
      categories: allCats,
      rules: allRules,
      memory: allMemory,
      dismissedKeys: new Set(dismissed.map((d) => d.key)),
      displayCurrency,
      eurToDkkRate: fx.rates,
    });

    // Apply deterministic rule/memory matches immediately
    for (const m of analysis.autoMatched) {
      await db.update(transactions).set({ categoryId: m.categoryId }).where(eq(transactions.id, m.id));
    }

    const questions = useLlm
      ? await enrichQuestionsWithOllama(analysis.questions, allCats)
      : analysis.questions;

    return NextResponse.json({
      autoMatchedCount: analysis.autoMatched.length,
      transfersMarkedCount: transferMarked.length,
      health: analysis.health,
      questions,
      categories: allCats,
    });
  }

  if (action === "answer") {
    const parsed = answerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid answer payload" }, { status: 400 });
    }

    const {
      transactionIds,
      clusterKey,
      cleanMerchant,
      categoryId,
      notes,
      isTransfer,
      countForNextMonth,
      rememberRule,
    } = parsed.data;

    const targetTxs = await db
      .select()
      .from(transactions)
      .where(inArray(transactions.id, transactionIds));

    for (const tx of targetTxs) {
      const updates: Record<string, unknown> = {
        merchant: cleanMerchant.trim(),
        categoryId,
        isTransfer,
      };
      if (notes !== undefined && notes.trim()) {
        updates.notes = notes.trim();
      }
      if (countForNextMonth) {
        updates.budgetMonth = shiftYearMonth(tx.bookingDate.slice(0, 7), 1);
      }
      await db.update(transactions).set(updates).where(eq(transactions.id, tx.id));
    }

    if (rememberRule && categoryId && clusterKey) {
      await db
        .insert(merchantMemory)
        .values({
          normalizedMerchant: clusterKey,
          categoryId,
          hitCount: targetTxs.length,
          lastUsedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: merchantMemory.normalizedMerchant,
          set: {
            categoryId,
            hitCount: sql`${merchantMemory.hitCount} + ${targetTxs.length}`,
            lastUsedAt: new Date().toISOString(),
          },
        });

      // Add a persistent categorization rule if not already present
      const escaped = clusterKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const existingRule = await db
        .select()
        .from(categorizationRules)
        .where(eq(categorizationRules.pattern, escaped))
        .get();
      if (!existingRule) {
        await db.insert(categorizationRules).values({
          pattern: escaped,
          matchField: "both",
          categoryId,
          priority: 25,
          isActive: true,
        });
      }
    }

    return NextResponse.json({ updatedCount: targetTxs.length });
  }

  if (action === "dismiss") {
    const clusterKey = String(body?.clusterKey || "").trim();
    if (!clusterKey) return NextResponse.json({ error: "Missing clusterKey" }, { status: 400 });

    await db
      .insert(dismissedSuggestions)
      .values({ key: `interview:${clusterKey}`, createdAt: new Date().toISOString() })
      .onConflictDoNothing();

    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
