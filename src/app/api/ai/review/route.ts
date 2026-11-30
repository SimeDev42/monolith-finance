import { NextResponse, type NextRequest } from "next/server";
import { db, txSuggestions, transactions, categories, merchantMemory } from "@/db";
import { desc, eq, sql } from "drizzle-orm";
import { proposeTransactionCleanupsWithOllama } from "@/lib/intelligence/ollama";
import { normalizeMerchant } from "@/lib/intelligence/learner";

export async function GET() {
  const [pending, allTxs] = await Promise.all([
    db.select().from(txSuggestions).where(eq(txSuggestions.status, "pending")),
    db.select().from(transactions),
  ]);
  const txById = new Map(allTxs.map((t) => [t.id, t]));

  const items = pending
    .map((s) => {
      const tx = txById.get(s.transactionId);
      if (!tx) return null;
      return {
        ...s,
        originalMerchant: tx.merchant,
        description: tx.description,
        amount: tx.amount,
        currency: tx.currency,
        bookingDate: tx.bookingDate,
        currentCategoryId: tx.categoryId,
      };
    })
    .filter(Boolean);

  return NextResponse.json({ suggestions: items });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const action = body?.action;

  if (action === "generate") {
    const [allTxs, existingSuggestions, allCats] = await Promise.all([
      db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
      db.select().from(txSuggestions),
      db.select().from(categories),
    ]);

    const seenTxIds = new Set(existingSuggestions.map((s) => s.transactionId));
    const candidates = allTxs
      .filter((t) => !t.isTransfer && !seenTxIds.has(t.id) && (t.categoryId === null || /\d{3,}|dankort|mobilepay|kortkøb|pos/i.test(t.merchant)))
      .slice(0, 12);

    if (candidates.length === 0) {
      return NextResponse.json({ generated: 0, message: "No new transactions need AI review." });
    }

    const proposals = await proposeTransactionCleanupsWithOllama(candidates, allCats);
    const now = new Date().toISOString();

    for (const p of proposals) {
      await db
        .insert(txSuggestions)
        .values({
          transactionId: p.transactionId,
          suggestedMerchant: p.cleanMerchant,
          suggestedCategoryId: p.categoryId,
          reason: p.reason,
          status: "pending",
          createdAt: now,
        })
        .onConflictDoNothing();
    }

    return NextResponse.json({ generated: proposals.length });
  }

  if (action === "approve") {
    const id = Number(body?.id);
    const suggestion = await db.select().from(txSuggestions).where(eq(txSuggestions.id, id)).get();
    if (!suggestion) return NextResponse.json({ error: "Suggestion not found" }, { status: 404 });

    const finalMerchant =
      typeof body?.merchant === "string" && body.merchant.trim()
        ? body.merchant.trim()
        : suggestion.suggestedMerchant;
    const finalCatId =
      body?.categoryId !== undefined
        ? body.categoryId
          ? Number(body.categoryId)
          : null
        : suggestion.suggestedCategoryId;

    const tx = await db.select().from(transactions).where(eq(transactions.id, suggestion.transactionId)).get();
    if (tx) {
      await db
        .update(transactions)
        .set({ merchant: finalMerchant, categoryId: finalCatId })
        .where(eq(transactions.id, tx.id));

      if (finalCatId) {
        const norm = normalizeMerchant(tx.merchant, tx.description);
        if (norm) {
          await db
            .insert(merchantMemory)
            .values({
              normalizedMerchant: norm,
              categoryId: finalCatId,
              hitCount: 1,
              lastUsedAt: new Date().toISOString(),
            })
            .onConflictDoUpdate({
              target: merchantMemory.normalizedMerchant,
              set: {
                categoryId: finalCatId,
                hitCount: sql`${merchantMemory.hitCount} + 1`,
                lastUsedAt: new Date().toISOString(),
              },
            });
        }
      }
    }

    await db.update(txSuggestions).set({ status: "approved" }).where(eq(txSuggestions.id, id));
    return NextResponse.json({ ok: true });
  }

  if (action === "reject") {
    const id = Number(body?.id);
    await db.update(txSuggestions).set({ status: "rejected" }).where(eq(txSuggestions.id, id));
    return NextResponse.json({ ok: true });
  }

  if (action === "approve_all") {
    const pending = await db.select().from(txSuggestions).where(eq(txSuggestions.status, "pending"));
    for (const s of pending) {
      const tx = await db.select().from(transactions).where(eq(transactions.id, s.transactionId)).get();
      if (tx) {
        await db
          .update(transactions)
          .set({ merchant: s.suggestedMerchant, categoryId: s.suggestedCategoryId })
          .where(eq(transactions.id, tx.id));
        if (s.suggestedCategoryId) {
          const norm = normalizeMerchant(tx.merchant, tx.description);
          if (norm) {
            await db
              .insert(merchantMemory)
              .values({
                normalizedMerchant: norm,
                categoryId: s.suggestedCategoryId,
                hitCount: 1,
                lastUsedAt: new Date().toISOString(),
              })
              .onConflictDoUpdate({
                target: merchantMemory.normalizedMerchant,
                set: {
                  categoryId: s.suggestedCategoryId,
                  hitCount: sql`${merchantMemory.hitCount} + 1`,
                  lastUsedAt: new Date().toISOString(),
                },
              });
          }
        }
      }
      await db.update(txSuggestions).set({ status: "approved" }).where(eq(txSuggestions.id, s.id));
    }
    return NextResponse.json({ approved: pending.length });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
