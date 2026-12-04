import { NextResponse, type NextRequest } from "next/server";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, documents } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  extractTextFromFileBuffer,
  type ExtractionEngine,
  PdfExtractionError,
} from "@/lib/documents/extract";
import { redactAndFormatDocumentLocally, type RedactionLogItem } from "@/lib/documents/redact";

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
const MAX_FILE_BYTES = 15 * 1024 * 1024;

const jsonUploadSchema = z.object({
  title: z.string().trim().min(1).max(160),
  docType: z.enum(DOC_TYPES).default("other"),
  periodMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable()
    .optional()
    .or(z.literal("")),
  text: z.string().trim().min(10, "Document text must be at least 10 characters"),
  originalFilename: z.string().trim().optional(),
  autoRedact: z.boolean().default(false),
});

function countRedactions(rawLog: string): number {
  try {
    const parsed = JSON.parse(rawLog) as RedactionLogItem[];
    return Array.isArray(parsed) ? parsed.reduce((sum, item) => sum + (item.count || 0), 0) : 0;
  } catch {
    return 0;
  }
}

function extractEnglishTitle(
  approvedStructuredData: string | null,
  structuredData: string | null
): string | null {
  for (const raw of [approvedStructuredData, structuredData]) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { englishTitle?: unknown };
      if (typeof parsed?.englishTitle === "string" && parsed.englishTitle.trim()) {
        return parsed.englishTitle.trim();
      }
    } catch {
      // Ignore invalid JSON payloads
    }
  }
  return null;
}

export async function GET() {
  await ensureSeeded();
  const rows = await db
    .select({
      id: documents.id,
      title: documents.title,
      docType: documents.docType,
      periodMonth: documents.periodMonth,
      originalFilename: documents.originalFilename,
      structuredData: documents.structuredData,
      approvedStructuredData: documents.approvedStructuredData,
      redactionLog: documents.redactionLog,
      status: documents.status,
      approvedAt: documents.approvedAt,
      createdAt: documents.createdAt,
      updatedAt: documents.updatedAt,
    })
    .from(documents)
    .orderBy(desc(documents.createdAt), desc(documents.id));

  return NextResponse.json({
    documents: rows.map((r) => ({
      id: r.id,
      title: r.title,
      englishTitle: extractEnglishTitle(r.approvedStructuredData, r.structuredData),
      docType: r.docType,
      periodMonth: r.periodMonth,
      originalFilename: r.originalFilename,
      status: r.status,
      approvedAt: r.approvedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      redactionCount: countRedactions(r.redactionLog),
    })),
  });
}

export async function POST(request: NextRequest) {
  await ensureSeeded();
  const contentType = request.headers.get("content-type") || "";

  let title = "";
  let docType: (typeof DOC_TYPES)[number] = "other";
  let periodMonth: string | null = null;
  let originalFilename = "";
  let extractedText = "";
  let extractionEngine: ExtractionEngine | "text" = "text";
  let autoRedact = false;

  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file");
    const rawTitle = String(formData.get("title") || "").trim();
    const rawDocType = String(formData.get("docType") || "other").trim();
    const rawPeriod = String(formData.get("periodMonth") || "").trim();
    autoRedact = String(formData.get("autoRedact") ?? "false") === "true";

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please attach a PDF or text file." }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json({ error: "File exceeds 15 MB limit." }, { status: 400 });
    }

    originalFilename = file.name || "upload";
    const lowerName = originalFilename.toLowerCase();
    const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
    const isImage =
      file.type.startsWith("image/") ||
      /\.(png|jpe?g|webp)$/i.test(lowerName);
    const isText =
      file.type.startsWith("text/") ||
      lowerName.endsWith(".txt") ||
      lowerName.endsWith(".md") ||
      lowerName.endsWith(".csv");

    if (!isPdf && !isImage && !isText) {
      return NextResponse.json(
        { error: "Unsupported file type. Upload a PDF, PNG/JPG/WEBP image, .txt, .md, or .csv file." },
        { status: 400 }
      );
    }

    title =
      rawTitle ||
      originalFilename.replace(/\.[^.]+$/, "").slice(0, 160) ||
      "Uploaded Document";

    if ((DOC_TYPES as readonly string[]).includes(rawDocType)) {
      docType = rawDocType as (typeof DOC_TYPES)[number];
    }

    if (rawPeriod) {
      if (!/^\d{4}-\d{2}$/.test(rawPeriod)) {
        return NextResponse.json({ error: "Period month must be YYYY-MM." }, { status: 400 });
      }
      periodMonth = rawPeriod;
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (isPdf || isImage) {
      try {
        const ext = isPdf
          ? ".pdf"
          : (lowerName.match(/\.(png|jpe?g|webp)$/i)?.[0] || ".png");
        const res = await extractTextFromFileBuffer(buffer, ext);
        extractedText = res.text;
        extractionEngine = res.engine;
      } catch (err) {
        if (err instanceof PdfExtractionError) {
          return NextResponse.json({ error: err.message, code: err.code }, { status: 422 });
        }
        return NextResponse.json({ error: "Failed to extract text from document." }, { status: 422 });
      }
    } else {
      extractedText = buffer.toString("utf8").replace(/\r\n/g, "\n").trim();
      if (!extractedText) {
        return NextResponse.json({ error: "Uploaded text file is empty." }, { status: 422 });
      }
    }
  } else {
    const body = await request.json().catch(() => null);
    const parsed = jsonUploadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid document payload" },
        { status: 400 }
      );
    }
    title = parsed.data.title;
    docType = parsed.data.docType;
    periodMonth = parsed.data.periodMonth ? parsed.data.periodMonth : null;
    originalFilename = parsed.data.originalFilename || "pasted-text.txt";
    extractedText = parsed.data.text.replace(/\r\n/g, "\n").trim();
    autoRedact = parsed.data.autoRedact;
  }

  const now = new Date().toISOString();
  const [inserted] = await db
    .insert(documents)
    .values({
      title,
      docType,
      periodMonth,
      originalFilename,
      extractedText,
      deterministicText: "",
      redactedMarkdown: "",
      structuredData: "{}",
      redactionLog: "[]",
      status: "extracted",
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (!autoRedact) {
    return NextResponse.json({ document: inserted, extractionEngine }, { status: 201 });
  }

  const redaction = await redactAndFormatDocumentLocally({
    extractedText: inserted.extractedText,
    title: inserted.title,
    docType: inserted.docType,
    periodMonth: inserted.periodMonth,
  });

  const [updated] = await db
    .update(documents)
    .set({
      redactedMarkdown: redaction.redactedMarkdown,
      structuredData: JSON.stringify(redaction.structuredData),
      redactionLog: JSON.stringify(redaction.log),
      status: "redacted",
      updatedAt: new Date().toISOString(),
    })
    .where(eq(documents.id, inserted.id))
    .returning();

  return NextResponse.json(
    {
      document: updated,
      usedOllama: redaction.usedOllama,
      redactionModel: redaction.model,
      warning: redaction.warning,
    },
    { status: 201 }
  );
}
