import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, accounts, bankConnections } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { toMinorUnits } from "@/lib/finance/currency";
import { recordDailyNetWorthSnapshot } from "@/lib/enable-banking/sync";

const createSchema = z.object({
  name: z.string().min(1),
  institution: z.string().min(1).default("Manual"),
  country: z.enum(["DK", "IT", "OTHER"]).default("DK"),
  type: z.enum(["checking", "savings", "credit", "investment", "loan", "cash"]),
  currency: z.enum(["EUR", "DKK"]),
  balanceMajor: z.union([z.number(), z.string()]),
  aprPercent: z.number().min(0).max(100).optional(),
  iban: z.string().optional(),
});

const patchSchema = z.object({
  id: z.number(),
  name: z.string().min(1).optional(),
  balanceMajor: z.union([z.number(), z.string()]).optional(),
  isHidden: z.boolean().optional(),
});

export async function GET() {
  await ensureSeeded();
  const [allAccounts, connections] = await Promise.all([
    db.select().from(accounts),
    db.select().from(bankConnections),
  ]);
  return NextResponse.json({ accounts: allAccounts, connections });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid account" }, { status: 400 });
  }

  let balanceMinor = toMinorUnits(parsed.data.balanceMajor);
  if ((parsed.data.type === "loan" || parsed.data.type === "credit") && balanceMinor > 0) {
    balanceMinor = -balanceMinor;
  }

  const now = new Date().toISOString();
  const [created] = await db
    .insert(accounts)
    .values({
      name: parsed.data.name,
      institution: parsed.data.institution,
      country: parsed.data.country,
      type: parsed.data.type,
      currency: parsed.data.currency,
      balance: balanceMinor,
      availableBalance: balanceMinor,
      aprBps: Math.round((parsed.data.aprPercent ?? 0) * 100),
      iban: parsed.data.iban || null,
      isManual: true,
      updatedAt: now,
    })
    .returning();

  await recordDailyNetWorthSnapshot();
  return NextResponse.json({ account: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date().toISOString() };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.isHidden !== undefined) updates.isHidden = parsed.data.isHidden;
  if (parsed.data.balanceMajor !== undefined) {
    const minor = toMinorUnits(parsed.data.balanceMajor);
    updates.balance = minor;
    updates.availableBalance = minor;
  }

  const [updated] = await db
    .update(accounts)
    .set(updates)
    .where(eq(accounts.id, parsed.data.id))
    .returning();

  await recordDailyNetWorthSnapshot();
  return NextResponse.json({ account: updated });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(accounts).where(eq(accounts.id, id));
  await recordDailyNetWorthSnapshot();
  return NextResponse.json({ ok: true });
}
