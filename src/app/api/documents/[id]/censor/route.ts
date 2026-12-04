import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, documents } from "@/db";
import { runDeterministicCensorStep } from "@/lib/documents/redact";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const docId = Number(id);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const doc = await db.select().from(documents).where(eq(documents.id, docId)).get();
  if (!doc) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { extractedText?: unknown } | null;
  const sourceText =
    typeof body?.extractedText === "string" && body.extractedText.trim().length > 0
      ? body.extractedText
      : doc.extractedText;

  const { censoredText, log } = await runDeterministicCensorStep(sourceText);

  const [updated] = await db
    .update(documents)
    .set({
      extractedText: sourceText,
      deterministicText: censoredText,
      redactedMarkdown: "",
      structuredData: "{}",
      redactionLog: JSON.stringify(log),
      approvedMarkdown: null,
      approvedStructuredData: null,
      approvedHash: null,
      approvedAt: null,
      status: "censored_deterministic",
      updatedAt: new Date().toISOString(),
    })
    .where(eq(documents.id, docId))
    .returning();

  return NextResponse.json({
    document: updated,
    redactionLog: log,
  });
}
