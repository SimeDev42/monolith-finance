import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { db, documents } from "@/db";
import { redactAndFormatDocumentLocally, type RedactionLogItem } from "@/lib/documents/redact";
import { DOC_TYPE_KEYS, type DocTypeKey } from "@/lib/documents/templates";

const VALID_DOC_TYPES = new Set<string>(DOC_TYPE_KEYS);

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

  const body = (await request.json().catch(() => null)) as {
    deterministicText?: unknown;
    docType?: unknown;
  } | null;

  const editedDeterministic =
    typeof body?.deterministicText === "string" && body.deterministicText.trim().length > 0
      ? body.deterministicText
      : doc.deterministicText;

  const requestedDocType =
    typeof body?.docType === "string" && VALID_DOC_TYPES.has(body.docType.trim())
      ? (body.docType.trim() as DocTypeKey)
      : (doc.docType as DocTypeKey);

  let existingLog: RedactionLogItem[] = [];
  try {
    const parsedLog = JSON.parse(doc.redactionLog);
    if (Array.isArray(parsedLog)) existingLog = parsedLog as RedactionLogItem[];
  } catch {
    existingLog = [];
  }

  const redaction = await redactAndFormatDocumentLocally({
    extractedText: doc.extractedText,
    preCensoredText: editedDeterministic || null,
    existingLog,
    title: doc.title,
    docType: requestedDocType,
    periodMonth: doc.periodMonth,
  });

  const [updated] = await db
    .update(documents)
    .set({
      docType: requestedDocType,
      ...(editedDeterministic ? { deterministicText: editedDeterministic } : {}),
      redactedMarkdown: redaction.redactedMarkdown,
      structuredData: JSON.stringify(redaction.structuredData),
      redactionLog: JSON.stringify(redaction.log),
      approvedMarkdown: null,
      approvedStructuredData: null,
      approvedHash: null,
      approvedAt: null,
      status: "redacted",
      updatedAt: new Date().toISOString(),
    })
    .where(eq(documents.id, docId))
    .returning();

  return NextResponse.json({
    document: updated,
    usedOllama: redaction.usedOllama,
    model: redaction.model,
    warning: redaction.warning,
  });
}
