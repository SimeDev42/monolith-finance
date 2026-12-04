import { NextResponse } from "next/server";
import { desc, inArray } from "drizzle-orm";
import { db, documents } from "@/db";
import { ensureSeeded } from "@/db/seed";
import {
  getPersonalBlocklist,
  scrubDeterministicPii,
  scrubStructuredDataValues,
  sha256Hex,
} from "@/lib/documents/redact";

/**
 * MCP-Safe Vault endpoint: returns ONLY approved, PII-scrubbed English Markdown
 * and structured JSON. Never selects `extractedText` or `originalFilename`.
 */
export async function GET() {
  await ensureSeeded();
  const blocklist = await getPersonalBlocklist();

  const rows = await db
    .select({
      id: documents.id,
      title: documents.title,
      docType: documents.docType,
      periodMonth: documents.periodMonth,
      approvedMarkdown: documents.approvedMarkdown,
      approvedStructuredData: documents.approvedStructuredData,
      approvedHash: documents.approvedHash,
      approvedAt: documents.approvedAt,
    })
    .from(documents)
    .where(inArray(documents.status, ["approved", "analyzed"]))
    .orderBy(desc(documents.approvedAt), desc(documents.id));

  const verifiedDocuments = [];
  for (const row of rows) {
    if (!row.approvedMarkdown || !row.approvedHash) continue;
    const structuredStr = row.approvedStructuredData || "{}";
    const expectedCombinedHash = sha256Hex(`${row.approvedMarkdown}\n${structuredStr}`);
    const expectedLegacyHash = sha256Hex(row.approvedMarkdown);
    if (row.approvedHash !== expectedCombinedHash && row.approvedHash !== expectedLegacyHash) {
      continue;
    }

    let structured: unknown = {};
    try {
      structured = JSON.parse(structuredStr);
    } catch {
      structured = {};
    }
    const safeStructured = scrubStructuredDataValues(structured, blocklist).data;
    const safeMarkdown = scrubDeterministicPii(row.approvedMarkdown, blocklist).text;

    const englishTitle =
      safeStructured &&
      typeof safeStructured === "object" &&
      "englishTitle" in safeStructured &&
      typeof (safeStructured as { englishTitle?: unknown }).englishTitle === "string"
        ? (safeStructured as { englishTitle: string }).englishTitle.trim()
        : "";

    const scrubbedTitle = scrubDeterministicPii(row.title || "", blocklist).text.trim();
    const fallbackTitle = `${row.docType}${row.periodMonth ? ` (${row.periodMonth})` : ""}`;

    verifiedDocuments.push({
      id: row.id,
      title: englishTitle || scrubbedTitle || fallbackTitle,
      docType: row.docType,
      periodMonth: row.periodMonth,
      approvedAt: row.approvedAt,
      approvedHash: row.approvedHash,
      markdown: safeMarkdown,
      structured: safeStructured,
    });
  }

  return NextResponse.json(
    {
      count: verifiedDocuments.length,
      documents: verifiedDocuments,
    },
    {
      headers: {
        "Cache-Control": "no-store, private",
      },
    }
  );
}
