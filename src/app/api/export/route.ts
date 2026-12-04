import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { ensureSeeded } from "@/db/seed";
import {
  EXPORT_SECTION_KEYS,
  buildSafeExportPayload,
  getSafeExportCounts,
  renderSafeExportMarkdown,
} from "@/lib/export/safe-export";

const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

const exportPostSchema = z.object({
  sections: z
    .array(z.enum(EXPORT_SECTION_KEYS))
    .min(1, "Select at least one database section to export"),
  format: z.enum(["json", "markdown"]).default("json"),
  dateRange: z
    .object({
      fromMonth: z.string().regex(monthPattern, "Invalid start month").nullable().optional().or(z.literal("")),
      toMonth: z.string().regex(monthPattern, "Invalid end month").nullable().optional().or(z.literal("")),
    })
    .optional(),
  download: z.boolean().optional(),
});

export async function GET(request: NextRequest) {
  await ensureSeeded();
  const rawFrom = request.nextUrl.searchParams.get("fromMonth")?.trim() || null;
  const rawTo = request.nextUrl.searchParams.get("toMonth")?.trim() || null;

  const fromMonth = rawFrom && monthPattern.test(rawFrom) ? rawFrom : null;
  const toMonth = rawTo && monthPattern.test(rawTo) ? rawTo : null;

  if (fromMonth && toMonth && fromMonth > toMonth) {
    return NextResponse.json({ error: "Start month must be before or equal to end month" }, { status: 400 });
  }

  const counts = await getSafeExportCounts({ fromMonth, toMonth });
  return NextResponse.json(
    { counts },
    { headers: { "Cache-Control": "no-store, private" } }
  );
}

export async function POST(request: NextRequest) {
  await ensureSeeded();
  const body = await request.json().catch(() => null);
  const parsed = exportPostSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid export request" },
      { status: 400 }
    );
  }

  const fromMonth = parsed.data.dateRange?.fromMonth?.trim() || null;
  const toMonth = parsed.data.dateRange?.toMonth?.trim() || null;

  if (fromMonth && toMonth && fromMonth > toMonth) {
    return NextResponse.json(
      { error: "Start month must be before or equal to end month" },
      { status: 400 }
    );
  }

  const payload = await buildSafeExportPayload({
    sections: parsed.data.sections,
    dateRange: { fromMonth, toMonth },
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const ext = parsed.data.format === "markdown" ? "md" : "json";
  const filename = `monolith-safe-export-${dateStamp}.${ext}`;
  const content =
    parsed.data.format === "markdown"
      ? renderSafeExportMarkdown(payload)
      : JSON.stringify(payload, null, 2);

  if (parsed.data.download) {
    return new NextResponse(content, {
      headers: {
        "Content-Type":
          parsed.data.format === "markdown"
            ? "text/markdown; charset=utf-8"
            : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store, private",
      },
    });
  }

  return NextResponse.json(
    {
      format: parsed.data.format,
      filename,
      content,
      stats: {
        sectionsCount: payload.includedSections.length,
        byteLength: Buffer.byteLength(content, "utf8"),
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, private",
      },
    }
  );
}
