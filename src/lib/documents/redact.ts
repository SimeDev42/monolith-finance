import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { appSettings, db } from "@/db";
import { encryptField, decryptField } from "@/lib/security/vault";
import { getOllamaConfig, resolveInstalledOllamaModel } from "@/lib/intelligence/ollama";
import { convertLayoutTextToBasicMarkdown } from "./extract";
import {
  buildOllamaStructuredSchema,
  getTemplatePromptSpec,
  renderStructuredMarkdown,
  type StructuredDocumentData,
  type StructuredExtraFact,
  type StructuredKeyFigure,
  type StructuredLineItem,
  type TemplateFieldValue,
} from "./templates";
import { getCustomTemplates } from "./template-store";

export type {
  StructuredDocumentData,
  StructuredExtraFact,
  StructuredKeyFigure,
  StructuredLineItem,
  TemplateFieldValue,
};

export interface RedactionLogItem {
  type:
    | "personal_blocklist"
    | "cpr"
    | "codice_fiscale"
    | "iban"
    | "bank_account"
    | "email"
    | "phone"
    | "cvr"
    | "llm_pii";
  placeholder: string;
  count: number;
}

export interface RedactionResult {
  redactedMarkdown: string;
  structuredData: StructuredDocumentData;
  log: RedactionLogItem[];
  usedOllama: boolean;
  model: string;
  warning?: string;
}

export function emptyStructuredDocumentData(params: {
  title: string;
  docType: string;
  periodMonth?: string | null;
}): StructuredDocumentData {
  return {
    englishTitle: params.title,
    docType: params.docType,
    period: params.periodMonth || null,
    currency: null,
    summary: "",
    templateFields: {},
    extraFacts: [],
    keyFigures: [],
    lineItems: [],
    notes: [],
  };
}

export function sha256Hex(text: string): string {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

export async function getPersonalBlocklist(): Promise<string[]> {
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "pii_blocklist"))
    .get();
  if (!row?.value) return [];
  const raw = decryptField(row.value);
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .filter((s) => s.length >= 2);
  } catch {
    return [];
  }
}

export async function savePersonalBlocklist(terms: string[]): Promise<string[]> {
  const normalized = Array.from(
    new Set(
      terms
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  );
  const encrypted = encryptField(JSON.stringify(normalized));
  await db
    .insert(appSettings)
    .values({ key: "pii_blocklist", value: encrypted })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: encrypted },
    });
  return normalized;
}

export async function getRedactionOllamaModel(): Promise<{ url: string; model: string }> {
  const { url, model: defaultModel } = await getOllamaConfig();
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "ollama_redaction_model"))
    .get();
  const preferredModel = row?.value?.trim() || defaultModel;
  const model = await resolveInstalledOllamaModel(url, preferredModel);
  return { url, model };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const REDACTED_TOKEN = "[REDACTED]";

function replaceWithRedacted(
  input: string,
  regex: RegExp,
  type: RedactionLogItem["type"],
  logMap: Map<string, RedactionLogItem>,
  validator?: (match: string) => boolean
): string {
  return input.replace(regex, (match) => {
    if (validator && !validator(match)) {
      return match;
    }

    const logKey = `${type}:${REDACTED_TOKEN}`;
    const existing = logMap.get(logKey);
    if (existing) {
      existing.count += 1;
    } else {
      logMap.set(logKey, { type, placeholder: REDACTED_TOKEN, count: 1 });
    }

    return REDACTED_TOKEN;
  });
}

/**
 * Pass A / Pass C: Deterministic local PII scrubber.
 * Replaces personal blocklist terms, CPR, Codice Fiscale, IBANs, Danish reg+konto,
 * emails, phone numbers, and CVR numbers with `[REDACTED]` while preserving financial figures and dates.
 */
export function scrubDeterministicPii(
  text: string,
  blocklist: string[] = []
): { text: string; log: RedactionLogItem[] } {
  let out = text;
  const logMap = new Map<string, RedactionLogItem>();

  // 1. Personal blocklist (longest terms first so full names match before first names)
  const cleanTerms = Array.from(
    new Set(blocklist.map((t) => t.trim()).filter((t) => t.length >= 2))
  ).sort((a, b) => b.length - a.length);

  if (cleanTerms.length > 0) {
    for (const term of cleanTerms) {
      const escaped = escapeRegex(term);
      const boundaryStart = /^[\p{L}\p{N}]/u.test(term) ? "(?<![\\p{L}\\p{N}_])" : "";
      const boundaryEnd = /[\p{L}\p{N}]$/u.test(term) ? "(?![\\p{L}\\p{N}_])" : "";
      const re = new RegExp(`${boundaryStart}${escaped}${boundaryEnd}`, "giu");

      out = out.replace(re, () => {
        const logKey = `personal_blocklist:${REDACTED_TOKEN}`;
        const existing = logMap.get(logKey);
        if (existing) {
          existing.count += 1;
        } else {
          logMap.set(logKey, {
            type: "personal_blocklist",
            placeholder: REDACTED_TOKEN,
            count: 1,
          });
        }
        return REDACTED_TOKEN;
      });
    }
  }

  // 2. Danish CPR (DDMMYY-XXXX or DDMMYY XXXX or 10-digit DDMMYYXXXX)
  // Avoid matching decimal amounts or YYYY-MM-DD dates
  out = replaceWithRedacted(
    out,
    /(?<![\d.,-])(?:0[1-9]|[12]\d|3[01])(?:0[1-9]|1[0-2])\d{2}[-\s]?\d{4}(?![\d.,-])/g,
    "cpr",
    logMap
  );

  // 3. Italian Codice Fiscale (16 alphanumeric chars)
  out = replaceWithRedacted(
    out,
    /\b[A-Z]{6}\d{2}[A-Z]\d{2}[A-Z]\d{3}[A-Z]\b/gi,
    "codice_fiscale",
    logMap
  );

  // 4. IBAN (country prefix + 2 check digits + BBAN, total 15..34 chars, case-insensitive)
  out = replaceWithRedacted(
    out,
    /\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]{4}){2,7}(?:[\s-]?[A-Z0-9]{1,4})?\b/gi,
    "iban",
    logMap,
    (match) => {
      const compact = match.replace(/[\s-]/g, "");
      return compact.length >= 15 && compact.length <= 34;
    }
  );

  // 5. Danish Reg + Kontonummer (4 digits + separator + 7-10 digits)
  out = replaceWithRedacted(
    out,
    /(?<![\d.,-])\d{4}[-\s]\d{7,10}(?![\d.,-])/g,
    "bank_account",
    logMap
  );

  // 6. Email addresses
  out = replaceWithRedacted(
    out,
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    "email",
    logMap
  );

  // 7. Phone numbers (+45 / +39 / 0045 / 0039 and contextual local DK/IT numbers)
  out = replaceWithRedacted(
    out,
    /(?:\+45|\+39|0045|0039)[\s.-]?\d(?:[\s.-]?\d){7,10}\b/g,
    "phone",
    logMap
  );
  out = replaceWithRedacted(
    out,
    /(?<=\b(?:tlf|tel|telefon|mob|mobil|phone|cell)(?:[-\s]*(?:nr\.?|nummer))?[\s.:#-]*)(?:\d{2}(?:[\s.-]?\d{2}){3}|3\d{2}[\s.-]?\d{3}[\s.-]?\d{4})\b/gi,
    "phone",
    logMap
  );

  // 8. Danish CVR / SE numbers (including CVR-nr., CVR nr., SE-nr.)
  out = replaceWithRedacted(
    out,
    /\b(?:CVR|SE)(?:[-\s]*(?:nr\.?|nummer))?[\s.:#-]*\d{8}\b/gi,
    "cvr",
    logMap
  );

  return {
    text: out,
    log: Array.from(logMap.values()),
  };
}

const ANY_BRACKET_PLACEHOLDER_RE =
  /\[(?!\s*\]|[xX]\])(?=[^\]\n]*(?:(?<![A-Za-z0-9])(?:cpr|name|first[\s_-]?name|last[\s_-]?name|full[\s_-]?name|person|company|employer|landlord|tenant|address|street|city|postal|zip|email|mail|phone|tel|mobile|iban|bban|account|konto|reg[\s_-]?nr|cvr|codice|fiscale|tax[\s_-]?id|ssn|passport|user|client|customer|employee|student|holder|recipient|sender|pii|redacted)(?![A-Za-z0-9])|_[0-9]+))[^\]\n]{1,60}\](?!\(|:)/gi;

/**
 * Normalizes PII bracketed placeholders (e.g. [CPR], [NAME_1], [COMPANY_NAME], [Postal Code])
 * into `[REDACTED]`, while preserving currency tags `[DKK]`, `[Page 2]`, Markdown links `[text](url)`, and checkboxes.
 */
export function normalizeRedactedPlaceholders(text: string): string {
  return text.replace(ANY_BRACKET_PLACEHOLDER_RE, REDACTED_TOKEN);
}

/**
 * Recursively normalizes and scrubs PII in arbitrary parsed JSON structured data
 * without corrupting JSON syntax.
 */
export function scrubStructuredDataValues(
  input: unknown,
  blocklist: string[] = []
): { data: unknown; log: RedactionLogItem[] } {
  const logMap = new Map<string, RedactionLogItem>();

  const mergeIn = (items: RedactionLogItem[]) => {
    for (const item of items) {
      const key = `${item.type}:${item.placeholder}`;
      const prev = logMap.get(key);
      if (prev) prev.count += item.count;
      else logMap.set(key, { ...item });
    }
  };

  const walk = (node: unknown): unknown => {
    if (typeof node === "string") {
      const normalized = normalizeRedactedPlaceholders(node);
      const res = scrubDeterministicPii(normalized, blocklist);
      mergeIn(res.log);
      return res.text;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node && typeof node === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        out[k] = walk(v);
      }
      return out;
    }
    return node;
  };

  return { data: walk(input), log: Array.from(logMap.values()) };
}

function scrubAndNormalizeStructuredData(
  data: StructuredDocumentData,
  blocklist: string[]
): { data: StructuredDocumentData; log: RedactionLogItem[] } {
  const logs: RedactionLogItem[] = [];
  const cleanStr = (val: string | null): string | null => {
    if (val === null) return null;
    const normalized = normalizeRedactedPlaceholders(val);
    const res = scrubDeterministicPii(normalized, blocklist);
    if (res.log.length > 0) logs.push(...res.log);
    return res.text;
  };

  const cleanTemplateFields: Record<string, TemplateFieldValue> = {};
  for (const [key, val] of Object.entries(data.templateFields || {})) {
    if (typeof val === "string") {
      cleanTemplateFields[key] = cleanStr(val);
    } else {
      cleanTemplateFields[key] = val;
    }
  }

  const cleaned: StructuredDocumentData = {
    englishTitle: cleanStr(data.englishTitle) || data.englishTitle,
    docType: cleanStr(data.docType) || data.docType,
    period: cleanStr(data.period),
    currency: cleanStr(data.currency),
    summary: cleanStr(data.summary) || "",
    templateFields: cleanTemplateFields,
    extraFacts: (data.extraFacts || [])
      .map((ef) => ({
        label: cleanStr(ef.label) || ef.label,
        value: cleanStr(ef.value) || ef.value,
      }))
      .filter((ef) => ef.label.trim().length > 0 && ef.value.trim().length > 0),
    keyFigures: (data.keyFigures || []).map((kf) => ({
      ...kf,
      label: cleanStr(kf.label) || kf.label,
      value: cleanStr(kf.value) || kf.value,
      currency: cleanStr(kf.currency),
    })),
    lineItems: (data.lineItems || []).map((li) => ({
      ...li,
      label: cleanStr(li.label) || li.label,
      currency: cleanStr(li.currency),
    })),
    notes: (data.notes || [])
      .map((n) => cleanStr(n) || "")
      .filter((n) => n.trim().length > 0),
  };

  return { data: cleaned, log: logs };
}

function mergeLogs(a: RedactionLogItem[], b: RedactionLogItem[]): RedactionLogItem[] {
  const map = new Map<string, RedactionLogItem>();
  for (const item of [...a, ...b]) {
    const key = `${item.type}:${item.placeholder}`;
    const existing = map.get(key);
    if (existing) {
      existing.count = Math.max(existing.count, item.count);
    } else {
      map.set(key, { ...item });
    }
  }
  return Array.from(map.values());
}

/**
 * Counts contextual PII placeholders added by the local Ollama pass that weren't produced
 * by deterministic regexes.
 */
function detectLlmPlaceholders(markdown: string, existingLog: RedactionLogItem[]): RedactionLogItem[] {
  const deterministicTotal = existingLog.reduce((sum, item) => sum + item.count, 0);
  const totalRedactedInMarkdown = (markdown.match(/\[REDACTED\]/g) || []).length;
  const llmAdded = Math.max(0, totalRedactedInMarkdown - deterministicTotal);

  if (llmAdded === 0) return [];
  return [
    {
      type: "llm_pii",
      placeholder: REDACTED_TOKEN,
      count: llmAdded,
    },
  ];
}

function sanitizeStructuredData(
  raw: unknown,
  fallback: StructuredDocumentData
): StructuredDocumentData {
  if (!raw || typeof raw !== "object") return fallback;
  const obj = raw as Record<string, unknown>;
  const validKinds = new Set(["income", "expense", "tax", "deduction", "info"]);

  const templateFields: Record<string, TemplateFieldValue> = {};
  if (obj.templateFields && typeof obj.templateFields === "object" && !Array.isArray(obj.templateFields)) {
    for (const [key, val] of Object.entries(obj.templateFields as Record<string, unknown>)) {
      if (val === null) continue;
      if (typeof val === "string") {
        const trimmed = val.trim();
        if (trimmed) templateFields[key] = trimmed;
      } else if (typeof val === "number" && Number.isFinite(val)) {
        templateFields[key] = val;
      } else if (typeof val === "boolean") {
        templateFields[key] = val;
      }
    }
  }

  const keyFigures: StructuredKeyFigure[] = Array.isArray(obj.keyFigures)
    ? obj.keyFigures
        .filter((k) => k && typeof k === "object")
        .map((k) => {
          const item = k as Record<string, unknown>;
          return {
            label: typeof item.label === "string" ? item.label.trim() : "",
            value: typeof item.value === "string" ? item.value.trim() : "",
            amount: typeof item.amount === "number" && Number.isFinite(item.amount) ? item.amount : null,
            currency: typeof item.currency === "string" && item.currency.trim() ? item.currency.trim() : null,
          };
        })
        .filter((k) => k.label.length > 0)
    : [];

  const lineItems: StructuredLineItem[] = Array.isArray(obj.lineItems)
    ? obj.lineItems
        .filter((li) => li && typeof li === "object")
        .map((li) => {
          const item = li as Record<string, unknown>;
          const kind = typeof item.kind === "string" && validKinds.has(item.kind) ? item.kind : "info";
          return {
            label: typeof item.label === "string" ? item.label.trim() : "",
            amount: typeof item.amount === "number" && Number.isFinite(item.amount) ? item.amount : null,
            currency: typeof item.currency === "string" && item.currency.trim() ? item.currency.trim() : null,
            kind: kind as StructuredLineItem["kind"],
          };
        })
        .filter((li) => li.label.length > 0)
    : [];

  const notes: string[] = Array.isArray(obj.notes)
    ? obj.notes
        .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
        .map((n) => n.trim())
    : [];

  const extraFacts: StructuredExtraFact[] = Array.isArray(obj.extraFacts)
    ? obj.extraFacts
        .filter((ef) => ef && typeof ef === "object")
        .map((ef) => {
          const item = ef as Record<string, unknown>;
          return {
            label: typeof item.label === "string" ? item.label.trim() : "",
            value:
              typeof item.value === "string"
                ? item.value.trim()
                : typeof item.value === "number" && Number.isFinite(item.value)
                ? String(item.value)
                : "",
          };
        })
        .filter((ef) => ef.label.length > 0 && ef.value.length > 0)
        .slice(0, 8)
    : [];

  return {
    englishTitle:
      typeof obj.englishTitle === "string" && obj.englishTitle.trim()
        ? obj.englishTitle.trim()
        : fallback.englishTitle,
    docType:
      typeof obj.docType === "string" && obj.docType.trim()
        ? obj.docType.trim()
        : fallback.docType,
    period:
      typeof obj.period === "string" && obj.period.trim()
        ? obj.period.trim()
        : fallback.period,
    currency:
      typeof obj.currency === "string" && obj.currency.trim()
        ? obj.currency.trim()
        : null,
    summary: typeof obj.summary === "string" ? obj.summary.trim() : "",
    templateFields,
    extraFacts,
    keyFigures,
    lineItems,
    notes,
  };
}

async function callOllamaChat(params: {
  url: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  format?: "json" | Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ ok: true; content: string } | { ok: false; status?: number; errorText: string }> {
  const execute = async (formatValue?: "json" | Record<string, unknown>) => {
    const res = await fetch(`${params.url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: params.model,
        stream: false,
        think: false,
        ...(formatValue ? { format: formatValue } : {}),
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
        options: { temperature: 0.1, num_ctx: 8192, num_predict: 1536 },
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 120000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return { ok: false as const, status: res.status, errorText: errText };
    }

    const data = (await res.json()) as { message?: { content?: string } };
    return { ok: true as const, content: (data.message?.content || "").trim() };
  };

  try {
    const result = await execute(params.format);
    if (
      !result.ok &&
      result.status === 400 &&
      typeof params.format === "object" &&
      params.format !== null
    ) {
      return await execute("json");
    }
    return result;
  } catch (err) {
    return {
      ok: false,
      errorText: err instanceof Error ? err.message : "Ollama unreachable",
    };
  }
}

/**
 * Stage 2 helper: runs deterministic PII censoring (Personal Blocklist + regexes)
 * without invoking any LLM.
 */
export async function runDeterministicCensorStep(sourceText: string): Promise<{
  censoredText: string;
  log: RedactionLogItem[];
}> {
  const blocklist = await getPersonalBlocklist();
  const scrubbed = scrubDeterministicPii(sourceText, blocklist);
  return {
    censoredText: scrubbed.text,
    log: scrubbed.log,
  };
}

/**
 * Template-guided Stage 3 parser:
 * Pass A (deterministic safety scrub) -> Pass B (single focused Ollama English + Template JSON call)
 * -> Pass C (recursive [REDACTED] safety net + standardized English Markdown rendering).
 */
export async function redactAndFormatDocumentLocally(params: {
  extractedText: string;
  preCensoredText?: string | null;
  existingLog?: RedactionLogItem[];
  title: string;
  docType: string;
  periodMonth?: string | null;
}): Promise<RedactionResult> {
  const [blocklist, modelCfg, customTemplates] = await Promise.all([
    getPersonalBlocklist(),
    getRedactionOllamaModel(),
    getCustomTemplates(),
  ]);
  const { url, model } = modelCfg;
  const fallbackStructured = emptyStructuredDocumentData({
    title: params.title,
    docType: params.docType,
    periodMonth: params.periodMonth,
  });

  // Pass A: use user-reviewed Stage 2 text if provided, still enforcing deterministic safety scrub
  const baseInput =
    params.preCensoredText && params.preCensoredText.trim().length > 0
      ? params.preCensoredText
      : params.extractedText;
  const passAScrub = scrubDeterministicPii(baseInput, blocklist);
  const passA = {
    text: passAScrub.text,
    log: mergeLogs(params.existingLog || [], passAScrub.log),
  };

  const templateSpec = getTemplatePromptSpec(params.docType, customTemplates);
  const jsonSchema = buildOllamaStructuredSchema(params.docType, customTemplates);

  const systemPrompt = [
    `You are a fast local privacy redactor, English translator, and structured template extractor for Monolith.`,
    `Extract ONLY the document metadata, template fields, and up to 5 notable extra facts as a 100% English JSON object with ZERO PII.`,
    `Schema:`,
    `{`,
    `  "englishTitle": string (concise English title, e.g. "November 2026 Payslip"),`,
    `  "docType": "${params.docType}",`,
    `  "period": string | null (e.g. "2026-11" or billing period),`,
    `  "currency": string | null (e.g. "DKK" or "EUR"),`,
    `  "summary": string (1 concise English sentence without PII),`,
    `  "templateFields": {`,
    templateSpec,
    `  },`,
    `  "extraFacts": [{ "label": string, "value": string }] (max 5 important figures/dates not covered by templateFields)`,
    `}`,
    `RULES:`,
    `1. 100% ENGLISH: Translate every label, value, and summary into natural English (e.g. "Bruttoløn" -> "Gross Pay", "AM-bidrag" -> "Labor Market Contribution (AM-bidrag)", "Husleje" -> "Base Rent").`,
    `2. ZERO PII: Never output personal names, addresses, cities, postal codes, employers, landlords, CVR, CPR, IBANs, emails, phones, or IDs. Reference any redacted entity ONLY as [REDACTED].`,
    `3. CLEAN NUMBERS: Output numeric values in "templateFields" as plain JSON numbers in major units (e.g. 12460.00, NOT "12.460,00") or null if missing.`,
    `4. STAY CONCISE: Populate "templateFields" accurately and include at most 5 "extraFacts". Return ONLY JSON.`,
  ].join("\n");

  const userPrompt = [
    `Original Title: ${params.title}`,
    `Document Type: ${params.docType}`,
    params.periodMonth ? `Period Hint: ${params.periodMonth}` : null,
    ``,
    `Pre-Censored Document Text:`,
    passA.text.slice(0, 16000),
  ]
    .filter(Boolean)
    .join("\n");

  const passB = await callOllamaChat({
    url,
    model,
    format: jsonSchema,
    systemPrompt,
    userPrompt,
    timeoutMs: 120000,
  });

  if (!passB.ok) {
    const fallbackMd = convertLayoutTextToBasicMarkdown(passA.text, params.title);
    const reason = passB.status
      ? `Ollama (${model}) returned HTTP ${passB.status}${
          passB.errorText ? `: ${passB.errorText.slice(0, 180)}` : ""
        }`
      : `Local Ollama unavailable (${passB.errorText})`;
    return {
      redactedMarkdown: fallbackMd,
      structuredData: fallbackStructured,
      log: passA.log,
      usedOllama: false,
      model,
      warning: `${reason}. Applied deterministic PII scrubbing and basic Markdown formatting — review and translate manually before approving.`,
    };
  }

  let structuredData: StructuredDocumentData = fallbackStructured;
  let parsedOk = false;
  if (passB.content) {
    try {
      const cleanedJson = passB.content
        .replace(/^```(?:json)?\s*\n/i, "")
        .replace(/\n```\s*$/i, "")
        .trim();
      const parsed = JSON.parse(cleanedJson);
      structuredData = sanitizeStructuredData(parsed, fallbackStructured);
      parsedOk = true;
    } catch {
      parsedOk = false;
    }
  }

  if (!parsedOk) {
    const fallbackMd = convertLayoutTextToBasicMarkdown(passA.text, params.title);
    return {
      redactedMarkdown: fallbackMd,
      structuredData: fallbackStructured,
      log: passA.log,
      usedOllama: false,
      model,
      warning: `Local Ollama model (${model}) returned invalid JSON. Applied deterministic scrubbing and basic Markdown formatting.`,
    };
  }

  // Pass C: deterministic safety net + uniform [REDACTED] normalization across all fields
  const scrubbedStructured = scrubAndNormalizeStructuredData(structuredData, blocklist);
  structuredData = scrubbedStructured.data;

  // Deterministically render standardized, clean English Markdown from the typed template
  const renderedMd = renderStructuredMarkdown(structuredData, customTemplates);
  const passCMd = scrubDeterministicPii(normalizeRedactedPlaceholders(renderedMd), blocklist);

  const mergedDeterministic = mergeLogs(passA.log, mergeLogs(passCMd.log, scrubbedStructured.log));
  const llmLog = detectLlmPlaceholders(passCMd.text, mergedDeterministic);

  return {
    redactedMarkdown: passCMd.text,
    structuredData,
    log: mergeLogs(mergedDeterministic, llmLog),
    usedOllama: true,
    model,
  };
}
