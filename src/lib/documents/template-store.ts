import { eq } from "drizzle-orm";
import { appSettings, db } from "@/db";
import {
  DOC_TYPE_KEYS,
  slugifyFieldKey,
  type CustomTemplatesMap,
  type TemplateFieldDef,
} from "./templates";

const CUSTOM_TEMPLATES_KEY = "document_templates";
const VALID_DOC_TYPES = new Set<string>(DOC_TYPE_KEYS);

function sanitizeFieldList(raw: unknown): TemplateFieldDef[] {
  if (!Array.isArray(raw)) return [];
  const usedKeys = new Set<string>();
  const cleaned: TemplateFieldDef[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    if (!label) continue;

    const rawKey = typeof obj.key === "string" ? obj.key.trim() : "";
    let key = rawKey && /^[a-zA-Z][a-zA-Z0-9_]*$/.test(rawKey) && !usedKeys.has(rawKey)
      ? rawKey
      : slugifyFieldKey(label, usedKeys);
    while (usedKeys.has(key)) {
      key = `${key}2`;
    }
    usedKeys.add(key);

    const hint = typeof obj.hint === "string" ? obj.hint.trim() : "";
    cleaned.push({ key, label, hint });
  }

  return cleaned;
}

export function sanitizeCustomTemplatesMap(raw: unknown): CustomTemplatesMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: CustomTemplatesMap = {};

  for (const [docType, fields] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = docType.toLowerCase().trim();
    if (!VALID_DOC_TYPES.has(normalized)) continue;
    const cleanedFields = sanitizeFieldList(fields);
    if (cleanedFields.length > 0) {
      result[normalized] = cleanedFields;
    }
  }

  return result;
}

export async function getCustomTemplates(): Promise<CustomTemplatesMap> {
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, CUSTOM_TEMPLATES_KEY))
    .get();
  if (!row?.value) return {};
  try {
    return sanitizeCustomTemplatesMap(JSON.parse(row.value));
  } catch {
    return {};
  }
}

export async function saveCustomTemplates(
  map: CustomTemplatesMap
): Promise<CustomTemplatesMap> {
  const sanitized = sanitizeCustomTemplatesMap(map);
  await db
    .insert(appSettings)
    .values({
      key: CUSTOM_TEMPLATES_KEY,
      value: JSON.stringify(sanitized),
    })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: JSON.stringify(sanitized) },
    });
  return sanitized;
}
