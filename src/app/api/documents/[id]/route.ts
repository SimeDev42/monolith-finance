import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, documents } from "@/db";
import {
  getPersonalBlocklist,
  savePersonalBlocklist,
  scrubDeterministicPii,
  scrubStructuredDataValues,
  sha256Hex,
} from "@/lib/documents/redact";

const DOC_TYPES = [
  "paycheck",
  "su",
  "rent",
  "invoice",
  "receipt",
  "tax",
  "utility",
  "bank_statement",
  "contract",
  "insurance",
  "other",
] as const;

const patchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_extracted"),
    extractedText: z.string().min(1),
  }),
  z.object({
    action: z.literal("update_deterministic"),
    deterministicText: z.string().min(1),
  }),
  z.object({
    action: z.literal("update_redacted"),
    redactedMarkdown: z.string().min(1),
    structuredData: z.string().optional(),
    title: z.string().trim().min(1).max(160).optional(),
    docType: z.enum(DOC_TYPES).optional(),
    periodMonth: z
      .string()
      .regex(/^\d{4}-\d{2}$/)
      .nullable()
      .optional(),
  }),
  z.object({
    action: z.literal("approve"),
    approvedMarkdown: z.string().min(1),
    approvedStructuredData: z.string().optional(),
  }),
  z.object({
    action: z.literal("revoke"),
  }),
  z.object({
    action: z.literal("blocklist_and_rescrub"),
    term: z.string().trim().min(2, "Blocklist term must be at least 2 characters"),
  }),
]);

function normalizeValidJsonString(raw: string | undefined, fallback: string): string | null {
  const candidate = raw !== undefined ? raw : fallback;
  try {
    const parsed = JSON.parse(candidate || "{}");
    return JSON.stringify(parsed);
  } catch {
    return null;
  }
}

export async function GET(
  _request: NextRequest,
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

  return NextResponse.json({ document: doc });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const docId = Number(id);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const existing = await db.select().from(documents).where(eq(documents.id, docId)).get();
  if (!existing) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload" },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const data = parsed.data;

  if (data.action === "update_extracted") {
    const [updated] = await db
      .update(documents)
      .set({
        extractedText: data.extractedText,
        deterministicText: "",
        redactedMarkdown: "",
        structuredData: "{}",
        redactionLog: "[]",
        approvedMarkdown: null,
        approvedStructuredData: null,
        approvedHash: null,
        approvedAt: null,
        status: "extracted",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated });
  }

  if (data.action === "update_deterministic") {
    const [updated] = await db
      .update(documents)
      .set({
        deterministicText: data.deterministicText,
        redactedMarkdown: "",
        structuredData: "{}",
        approvedMarkdown: null,
        approvedStructuredData: null,
        approvedHash: null,
        approvedAt: null,
        status: "censored_deterministic",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated });
  }

  if (data.action === "update_redacted") {
    let nextStructured = existing.structuredData || "{}";
    if (data.structuredData !== undefined) {
      const normalized = normalizeValidJsonString(data.structuredData, "{}");
      if (normalized === null) {
        return NextResponse.json({ error: "Invalid structuredData JSON" }, { status: 400 });
      }
      nextStructured = normalized;
    }

    const [updated] = await db
      .update(documents)
      .set({
        redactedMarkdown: data.redactedMarkdown,
        structuredData: nextStructured,
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.docType !== undefined ? { docType: data.docType } : {}),
        ...(data.periodMonth !== undefined ? { periodMonth: data.periodMonth } : {}),
        approvedMarkdown: null,
        approvedStructuredData: null,
        approvedHash: null,
        approvedAt: null,
        status: "redacted",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated });
  }

  if (data.action === "approve") {
    const cleanApprovedMd = data.approvedMarkdown.trim();
    const cleanApprovedStructured = normalizeValidJsonString(
      data.approvedStructuredData,
      existing.structuredData || "{}"
    );
    if (cleanApprovedStructured === null) {
      return NextResponse.json({ error: "Invalid approvedStructuredData JSON" }, { status: 400 });
    }

    const hash = sha256Hex(`${cleanApprovedMd}\n${cleanApprovedStructured}`);

    const [updated] = await db
      .update(documents)
      .set({
        redactedMarkdown: cleanApprovedMd,
        structuredData: cleanApprovedStructured,
        approvedMarkdown: cleanApprovedMd,
        approvedStructuredData: cleanApprovedStructured,
        approvedHash: hash,
        approvedAt: now,
        status: "approved",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated });
  }

  if (data.action === "revoke") {
    const [updated] = await db
      .update(documents)
      .set({
        approvedMarkdown: null,
        approvedStructuredData: null,
        approvedHash: null,
        approvedAt: null,
        status: existing.redactedMarkdown ? "redacted" : "extracted",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated });
  }

  if (data.action === "blocklist_and_rescrub") {
    const currentList = await getPersonalBlocklist();
    const updatedList = await savePersonalBlocklist([...currentList, data.term]);

    let existingLog: unknown[] = [];
    try {
      const parsedLog = JSON.parse(existing.redactionLog);
      if (Array.isArray(parsedLog)) existingLog = parsedLog;
    } catch {
      existingLog = [];
    }

    if (existing.status === "censored_deterministic") {
      const sourceText = existing.deterministicText || existing.extractedText;
      const scrubbed = scrubDeterministicPii(sourceText, updatedList);
      const mergedLog = [...existingLog, ...scrubbed.log];

      const [updated] = await db
        .update(documents)
        .set({
          deterministicText: scrubbed.text,
          redactionLog: JSON.stringify(mergedLog),
          approvedMarkdown: null,
          approvedStructuredData: null,
          approvedHash: null,
          approvedAt: null,
          status: "censored_deterministic",
          updatedAt: now,
        })
        .where(eq(documents.id, docId))
        .returning();

      return NextResponse.json({ document: updated, piiBlocklist: updatedList });
    }

    const sourceText = existing.redactedMarkdown || existing.deterministicText || existing.extractedText;
    const scrubbedMd = scrubDeterministicPii(sourceText, updatedList);

    let nextStructured = existing.structuredData || "{}";
    let structuredLog: typeof scrubbedMd.log = [];
    try {
      const parsedStructured = JSON.parse(existing.structuredData || "{}");
      const scrubbedStruct = scrubStructuredDataValues(parsedStructured, updatedList);
      nextStructured = JSON.stringify(scrubbedStruct.data);
      structuredLog = scrubbedStruct.log;
    } catch {
      const scrubbedRaw = scrubDeterministicPii(existing.structuredData || "{}", updatedList);
      structuredLog = scrubbedRaw.log;
      try {
        JSON.parse(scrubbedRaw.text);
        nextStructured = scrubbedRaw.text;
      } catch {
        nextStructured = "{}";
      }
    }

    const mergedLog = [...existingLog, ...scrubbedMd.log, ...structuredLog];

    const [updated] = await db
      .update(documents)
      .set({
        redactedMarkdown: scrubbedMd.text,
        structuredData: nextStructured,
        redactionLog: JSON.stringify(mergedLog),
        approvedMarkdown: null,
        approvedStructuredData: null,
        approvedHash: null,
        approvedAt: null,
        status: "redacted",
        updatedAt: now,
      })
      .where(eq(documents.id, docId))
      .returning();

    return NextResponse.json({ document: updated, piiBlocklist: updatedList });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const docId = Number(id);
  if (!Number.isInteger(docId) || docId <= 0) {
    return NextResponse.json({ error: "Invalid document ID" }, { status: 400 });
  }

  const deleted = await db
    .delete(documents)
    .where(eq(documents.id, docId))
    .returning({ id: documents.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
