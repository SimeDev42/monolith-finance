import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, transactions, accounts, categories, categorizationRules, merchantMemory } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { toMinorUnits } from "@/lib/finance/currency";
import { buildCsvExternalId } from "@/lib/finance/categorizer";
import { normalizeMerchant, smartCategorizeLocal } from "@/lib/intelligence/learner";
import { findTransferPairIds, findTransferPairs, isRevolutRoundup } from "@/lib/intelligence/transfers";
import { classifyMerchantWithOllama } from "@/lib/intelligence/ollama";
import { getEurDkkRate } from "@/lib/finance/fx";
import { getEffectiveMonth, shiftYearMonth } from "@/lib/finance/period";
import { recordDailyNetWorthSnapshot } from "@/lib/enable-banking/sync";

const singleTxSchema = z.object({
  mode: z.literal("single").optional(),
  accountId: z.number(),
  categoryId: z.number().nullable().optional(),
  amountMajor: z.union([z.number(), z.string()]),
  bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  merchant: z.string().min(1),
  description: z.string().optional(),
  isTransfer: z.boolean().optional(),
  status: z.enum(["booked", "pending"]).optional(),
});

const csvImportSchema = z.object({
  mode: z.literal("csv"),
  accountId: z.number(),
  rows: z.array(
    z.object({
      bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      amountMajor: z.union([z.number(), z.string()]),
      merchant: z.string().min(1),
      description: z.string().optional(),
    })
  ),
});

const patchTxSchema = z.object({
  id: z.number(),
  categoryId: z.number().nullable().optional(),
  isTransfer: z.boolean().optional(),
  notes: z.string().optional(),
  merchant: z.string().min(1).optional(),
  budgetMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  splitPreviousMonth: z.boolean().optional(),
  applyToSimilar: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const [allTxs, allAccounts, allCategories, allRules, fx] = await Promise.all([
    db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
    db.select().from(accounts),
    db.select().from(categories),
    db.select().from(categorizationRules),
    getEurDkkRate(),
  ]);

  const txById = new Map(allTxs.map((t) => [t.id, t]));
  const accById = new Map(allAccounts.map((a) => [a.id, a]));
  const pairs = findTransferPairs(allTxs, fx.rate);
  const transferLinks: Record<
    number,
    { pairIndex: number; peerId: number; peerAccountName: string; direction: "out" | "in"; peerDate: string }
  > = {};

  for (const p of pairs) {
    const outTx = txById.get(p.outTxId);
    const inTx = txById.get(p.inTxId);
    if (!outTx || !inTx) continue;
    transferLinks[p.outTxId] = {
      pairIndex: p.pairIndex,
      peerId: p.inTxId,
      peerAccountName: accById.get(inTx.accountId)?.name || "Account",
      direction: "out",
      peerDate: inTx.bookingDate,
    };
    transferLinks[p.inTxId] = {
      pairIndex: p.pairIndex,
      peerId: p.outTxId,
      peerAccountName: accById.get(outTx.accountId)?.name || "Account",
      direction: "in",
      peerDate: outTx.bookingDate,
    };
  }

  const q = request.nextUrl.searchParams.get("q")?.toLowerCase().trim() || "";
  const accountId = Number(request.nextUrl.searchParams.get("accountId") || "0");
  const categoryId = request.nextUrl.searchParams.get("categoryId");
  const month = request.nextUrl.searchParams.get("month") || "";
  const txType = request.nextUrl.searchParams.get("type") || "all";

  const catById = new Map(allCategories.map((c) => [c.id, c]));

  const filtered = allTxs.filter((tx) => {
    if (accountId && tx.accountId !== accountId) return false;
    if (categoryId === "uncategorized" && tx.categoryId !== null) return false;
    if (categoryId && categoryId !== "uncategorized" && tx.categoryId !== Number(categoryId)) {
      return false;
    }
    if (month && month !== "all") {
      const slug = tx.categoryId ? catById.get(tx.categoryId)?.slug : undefined;
      if (getEffectiveMonth(tx, slug) !== month) return false;
    }
    if (txType === "income" && (tx.isTransfer || tx.amount <= 0)) return false;
    if (txType === "expense" && (tx.isTransfer || tx.amount >= 0)) return false;
    if (txType === "transfer" && !tx.isTransfer) return false;
    if (txType === "needs_review" && (tx.isTransfer || tx.categoryId !== null)) return false;
    if (
      q &&
      !tx.merchant.toLowerCase().includes(q) &&
      !tx.description.toLowerCase().includes(q) &&
      !tx.notes.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  return NextResponse.json({
    transactions: filtered,
    accounts: allAccounts,
    categories: allCategories,
    rules: allRules,
    transferLinks,
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  if (body?.mode === "detect_transfers") {
    const [allTxs, allAccounts, allCats, fx] = await Promise.all([
      db.select().from(transactions),
      db.select().from(accounts),
      db.select().from(categories),
      getEurDkkRate(),
    ]);
    const accById = new Map(allAccounts.map((a) => [a.id, a]));
    const transferCatId = allCats.find((c) => c.slug === "transfer")?.id ?? null;

    const pairIds = findTransferPairIds(allTxs, fx.rate);
    const roundupIds = allTxs
      .filter((t) => isRevolutRoundup(t, accById.get(t.accountId)))
      .map((t) => t.id);

    const allMarked = Array.from(new Set([...pairIds, ...roundupIds]));
    if (allMarked.length > 0) {
      await db
        .update(transactions)
        .set({ isTransfer: true, ...(transferCatId ? { categoryId: transferCatId } : {}) })
        .where(inArray(transactions.id, allMarked));
    }

    return NextResponse.json({
      detectedPairs: pairIds.size / 2,
      detectedRoundups: roundupIds.length,
    });
  }

  const [rules, memory, allCats, history] = await Promise.all([
    db.select().from(categorizationRules),
    db.select().from(merchantMemory),
    db.select().from(categories),
    db.select({ merchant: transactions.merchant, description: transactions.description, categoryId: transactions.categoryId }).from(transactions),
  ]);
  const transferCatId = allCats.find((c) => c.slug === "transfer")?.id ?? null;
  const now = new Date().toISOString();

  if (body?.mode === "csv") {
    const parsed = csvImportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid CSV payload" }, { status: 400 });
    }
    const acc = await db.select().from(accounts).where(eq(accounts.id, parsed.data.accountId)).get();
    if (!acc) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    let imported = 0;
    let skipped = 0;
    const seenKeys = new Map<string, number>();

    for (const row of parsed.data.rows) {
      const amountMinor = toMinorUnits(row.amountMajor);
      const baseKey = `${row.bookingDate}_${amountMinor}_${row.merchant}`;
      const occ = seenKeys.get(baseKey) ?? 0;
      seenKeys.set(baseKey, occ + 1);

      const externalId = buildCsvExternalId(acc.id, row.bookingDate, amountMinor, row.merchant, occ);
      const roundup = isRevolutRoundup(
        { amount: amountMinor, currency: acc.currency, merchant: row.merchant, description: row.description || "" },
        acc
      );

      let catId: number | null = roundup ? transferCatId : null;
      if (!catId) {
        const local = smartCategorizeLocal(row.merchant, row.description || "", rules, memory, history);
        catId = local?.categoryId ?? null;
      }

      const res = await db
        .insert(transactions)
        .values({
          accountId: acc.id,
          categoryId: catId,
          externalId,
          amount: amountMinor,
          currency: acc.currency,
          bookingDate: row.bookingDate,
          merchant: row.merchant.slice(0, 120),
          description: (row.description || "").slice(0, 300),
          status: "booked",
          isTransfer: roundup,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: transactions.id });

      if (res.length > 0) {
        imported++;
        if (acc.isManual) {
          await db
            .update(accounts)
            .set({ balance: sql`${accounts.balance} + ${amountMinor}`, updatedAt: now })
            .where(eq(accounts.id, acc.id));
        }
      } else {
        skipped++;
      }
    }

    if (imported > 0 && acc.isManual) {
      await recordDailyNetWorthSnapshot();
    }

    return NextResponse.json({ imported, skipped }, { status: 201 });
  }

  const parsed = singleTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid transaction" }, { status: 400 });
  }

  const acc = await db.select().from(accounts).where(eq(accounts.id, parsed.data.accountId)).get();
  if (!acc) return NextResponse.json({ error: "Account not found" }, { status: 404 });

  const amountMinor = toMinorUnits(parsed.data.amountMajor);
  const roundup = isRevolutRoundup(
    { amount: amountMinor, currency: acc.currency, merchant: parsed.data.merchant, description: parsed.data.description || "" },
    acc
  );

  let autoCat = parsed.data.categoryId;
  if (autoCat === undefined) {
    if (roundup) {
      autoCat = transferCatId;
    } else {
      const local = smartCategorizeLocal(parsed.data.merchant, parsed.data.description || "", rules, memory, history);
      autoCat = local?.categoryId ?? (await classifyMerchantWithOllama(parsed.data.merchant, parsed.data.description || "", allCats));
    }
  }

  const [created] = await db
    .insert(transactions)
    .values({
      accountId: acc.id,
      categoryId: autoCat,
      amount: amountMinor,
      currency: acc.currency,
      bookingDate: parsed.data.bookingDate,
      merchant: parsed.data.merchant,
      description: parsed.data.description || "",
      status: parsed.data.status || "booked",
      isTransfer: parsed.data.isTransfer ?? roundup,
      createdAt: now,
    })
    .returning();

  if (acc.isManual) {
    await db
      .update(accounts)
      .set({ balance: sql`${accounts.balance} + ${amountMinor}`, updatedAt: now })
      .where(eq(accounts.id, acc.id));
    await recordDailyNetWorthSnapshot();
  }

  return NextResponse.json({ transaction: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = patchTxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const existing = await db
    .select()
    .from(transactions)
    .where(eq(transactions.id, parsed.data.id))
    .get();
  if (!existing) {
    return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  }

  if (parsed.data.splitPreviousMonth) {
    const curEffMonth = getEffectiveMonth(existing);
    const prevMonth = shiftYearMonth(curEffMonth, -1);
    const halfA = Math.round(existing.amount / 2);
    const halfB = existing.amount - halfA;

    const [updated] = await db
      .update(transactions)
      .set({ amount: halfA, budgetMonth: curEffMonth })
      .where(eq(transactions.id, existing.id))
      .returning();

    await db.insert(transactions).values({
      accountId: existing.accountId,
      categoryId: existing.categoryId,
      amount: halfB,
      currency: existing.currency,
      bookingDate: existing.bookingDate,
      budgetMonth: prevMonth,
      merchant: `${existing.merchant} (Prev Month Split)`,
      description: existing.description,
      status: existing.status,
      isTransfer: existing.isTransfer,
      notes: existing.notes,
      createdAt: new Date().toISOString(),
    });

    return NextResponse.json({ transaction: updated, split: true });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.categoryId !== undefined) updates.categoryId = parsed.data.categoryId;
  if (parsed.data.isTransfer !== undefined) updates.isTransfer = parsed.data.isTransfer;
  if (parsed.data.notes !== undefined) updates.notes = parsed.data.notes;
  if (parsed.data.merchant !== undefined) updates.merchant = parsed.data.merchant;
  if (parsed.data.budgetMonth !== undefined) updates.budgetMonth = parsed.data.budgetMonth;

  const [updated] = await db
    .update(transactions)
    .set(updates)
    .where(eq(transactions.id, parsed.data.id))
    .returning();

  let learnedMerchant: string | null = null;
  let updatedSimilarCount = 0;

  if (parsed.data.categoryId) {
    const norm = normalizeMerchant(updated.merchant, updated.description);
    if (norm) {
      learnedMerchant = norm;
      await db
        .insert(merchantMemory)
        .values({
          normalizedMerchant: norm,
          categoryId: parsed.data.categoryId,
          hitCount: 1,
          lastUsedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: merchantMemory.normalizedMerchant,
          set: {
            categoryId: parsed.data.categoryId,
            hitCount: sql`${merchantMemory.hitCount} + 1`,
            lastUsedAt: new Date().toISOString(),
          },
        });

      if (parsed.data.applyToSimilar) {
        const allTxs = await db.select().from(transactions);
        const similarIds = allTxs
          .filter(
            (t) =>
              t.id !== updated.id &&
              normalizeMerchant(t.merchant, t.description) === norm
          )
          .map((t) => t.id);

        if (similarIds.length > 0) {
          await db
            .update(transactions)
            .set({ categoryId: parsed.data.categoryId })
            .where(inArray(transactions.id, similarIds));
          updatedSimilarCount = similarIds.length;
        }
      }
    }
  }

  return NextResponse.json({ transaction: updated, learnedMerchant, updatedSimilarCount });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const existing = await db.select().from(transactions).where(eq(transactions.id, id)).get();
  await db.delete(transactions).where(eq(transactions.id, id));

  if (existing) {
    const acc = await db.select().from(accounts).where(eq(accounts.id, existing.accountId)).get();
    if (acc?.isManual) {
      await db
        .update(accounts)
        .set({
          balance: sql`${accounts.balance} - ${existing.amount}`,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(accounts.id, acc.id));
      await recordDailyNetWorthSnapshot();
    }
  }

  return NextResponse.json({ ok: true });
}
