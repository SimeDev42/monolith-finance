import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, goals, accounts } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";
import { SUPPORTED_CURRENCIES, toMinorUnits } from "@/lib/finance/currency";

const createGoalSchema = z.object({
  name: z.string().min(1),
  type: z.enum(["savings", "debt_payoff"]).default("savings"),
  targetMajor: z.union([z.number(), z.string()]),
  currentMajor: z.union([z.number(), z.string()]).default(0),
  currency: z.enum(SUPPORTED_CURRENCIES).default("EUR"),
  targetDate: z.string().nullable().optional(),
  linkedAccountId: z.number().nullable().optional(),
});

export async function GET() {
  await ensureSeeded();
  const [allGoals, allAccounts] = await Promise.all([
    db.select().from(goals),
    db.select().from(accounts),
  ]);
  return NextResponse.json({ goals: allGoals, accounts: allAccounts });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createGoalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid goal" }, { status: 400 });
  }

  const [created] = await db
    .insert(goals)
    .values({
      name: parsed.data.name,
      type: parsed.data.type,
      targetAmount: Math.abs(toMinorUnits(parsed.data.targetMajor)),
      currentAmount: Math.max(0, toMinorUnits(parsed.data.currentMajor)),
      currency: parsed.data.currency,
      targetDate: parsed.data.targetDate || null,
      linkedAccountId: parsed.data.linkedAccountId ?? null,
    })
    .returning();

  return NextResponse.json({ goal: created }, { status: 201 });
}

const patchGoalSchema = z.object({
  id: z.number(),
  currentMajor: z.union([z.number(), z.string()]),
});

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = patchGoalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid goal update" },
      { status: 400 }
    );
  }

  const [updated] = await db
    .update(goals)
    .set({ currentAmount: Math.max(0, toMinorUnits(parsed.data.currentMajor)) })
    .where(eq(goals.id, parsed.data.id))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }

  return NextResponse.json({ goal: updated });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(goals).where(eq(goals.id, id));
  return NextResponse.json({ ok: true });
}
