import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db, categories } from "@/db";
import { ensureSeeded } from "@/db/seed";
import { eq } from "drizzle-orm";

const createCategorySchema = z.object({
  name: z.string().min(1).max(60),
  type: z.enum(["income", "expense", "transfer"]).default("expense"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#10b981"),
  budgetGroup: z.enum(["needs", "wants", "savings"]).default("wants"),
});

const patchCategorySchema = z.object({
  id: z.number(),
  name: z.string().min(1).max(60).optional(),
  type: z.enum(["income", "expense", "transfer"]).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  budgetGroup: z.enum(["needs", "wants", "savings"]).optional(),
});

function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `cat-${Date.now()}`
  );
}

export async function GET() {
  await ensureSeeded();
  const list = await db.select().from(categories);
  return NextResponse.json({ categories: list });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = createCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid category" }, { status: 400 });
  }

  let slug = slugify(parsed.data.name);
  const existing = await db.select().from(categories).where(eq(categories.slug, slug)).get();
  if (existing) slug = `${slug}-${Date.now().toString().slice(-4)}`;

  const [created] = await db
    .insert(categories)
    .values({
      name: parsed.data.name.trim(),
      slug,
      type: parsed.data.type,
      color: parsed.data.color,
      icon: "tag",
      budgetGroup: parsed.data.budgetGroup,
    })
    .returning();

  return NextResponse.json({ category: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = patchCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid category update" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updates.name = parsed.data.name.trim();
  if (parsed.data.type !== undefined) updates.type = parsed.data.type;
  if (parsed.data.color !== undefined) updates.color = parsed.data.color;
  if (parsed.data.budgetGroup !== undefined) updates.budgetGroup = parsed.data.budgetGroup;

  const [updated] = await db
    .update(categories)
    .set(updates)
    .where(eq(categories.id, parsed.data.id))
    .returning();

  return NextResponse.json({ category: updated });
}

export async function DELETE(request: NextRequest) {
  const id = Number(request.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await db.delete(categories).where(eq(categories.id, id));
  return NextResponse.json({ ok: true });
}
