import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { appSettings, db } from "@/db";
import {
  getPersonalBlocklist,
  getRedactionOllamaModel,
  savePersonalBlocklist,
} from "@/lib/documents/redact";
import { getCustomTemplates, saveCustomTemplates } from "@/lib/documents/template-store";
import { DOC_TEMPLATE_FIELDS } from "@/lib/documents/templates";

const templateFieldSchema = z.object({
  key: z.string().trim().optional().default(""),
  label: z.string().trim().min(1),
  hint: z.string().trim().optional().default(""),
});

const updateSettingsSchema = z.object({
  piiBlocklist: z.array(z.string()).optional(),
  redactionModel: z.string().trim().min(1).optional(),
  customTemplates: z.record(z.string(), z.array(templateFieldSchema)).optional(),
  resetDocType: z.string().trim().min(1).optional(),
});

export async function GET() {
  const [piiBlocklist, redactionCfg, customTemplates] = await Promise.all([
    getPersonalBlocklist(),
    getRedactionOllamaModel(),
    getCustomTemplates(),
  ]);

  return NextResponse.json({
    piiBlocklist,
    redactionModel: redactionCfg.model,
    customTemplates,
    defaultTemplates: DOC_TEMPLATE_FIELDS,
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = updateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid document settings payload" }, { status: 400 });
  }

  if (parsed.data.piiBlocklist !== undefined) {
    await savePersonalBlocklist(parsed.data.piiBlocklist);
  }

  if (parsed.data.redactionModel !== undefined) {
    await db
      .insert(appSettings)
      .values({ key: "ollama_redaction_model", value: parsed.data.redactionModel })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: parsed.data.redactionModel },
      });
  }

  if (parsed.data.resetDocType !== undefined) {
    const current = await getCustomTemplates();
    const targetType = parsed.data.resetDocType.toLowerCase().trim();
    delete current[targetType];
    await saveCustomTemplates(current);
  } else if (parsed.data.customTemplates !== undefined) {
    const current = await getCustomTemplates();
    const merged = { ...current, ...parsed.data.customTemplates };
    await saveCustomTemplates(merged);
  }

  const [piiBlocklist, redactionCfg, customTemplates] = await Promise.all([
    getPersonalBlocklist(),
    getRedactionOllamaModel(),
    getCustomTemplates(),
  ]);

  return NextResponse.json({
    piiBlocklist,
    redactionModel: redactionCfg.model,
    customTemplates,
    defaultTemplates: DOC_TEMPLATE_FIELDS,
  });
}
