import { db, appSettings, accounts, categories, transactions, budgets, recurringItems } from "@/db";
import { desc, eq } from "drizzle-orm";
import { computeCashFlow, computeNetWorth } from "@/lib/finance/calculations";
import { convertMinorUnits, formatMoney, type CurrencyCode } from "@/lib/finance/currency";
import { getFxRates } from "@/lib/finance/fx";
import { computeSpendingInsights } from "./insights";

export function normalizeOllamaUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed);
  const candidate = hasScheme ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (!parsed.hostname) return null;
    const cleanPath = parsed.pathname
      .replace(/\/+$/, "")
      .replace(/\/api(?:\/.*)?$/i, "");
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return null;
  }
}

export async function getOllamaConfig() {
  const defaultUrl =
    normalizeOllamaUrl(process.env.OLLAMA_URL || "http://127.0.0.1:11434") ||
    "http://127.0.0.1:11434";

  const [modelRow, urlRow] = await Promise.all([
    db.select().from(appSettings).where(eq(appSettings.key, "ollama_model")).get(),
    db.select().from(appSettings).where(eq(appSettings.key, "ollama_url")).get(),
  ]);

  const savedUrl = urlRow?.value ? normalizeOllamaUrl(urlRow.value) : null;
  const url = savedUrl || defaultUrl;
  const model = modelRow?.value || process.env.OLLAMA_MODEL || "smallthinker:3b";
  return { url, defaultUrl, isCustomUrl: Boolean(savedUrl), model };
}

export async function resolveInstalledOllamaModel(
  url: string,
  preferredModel: string
): Promise<string> {
  try {
    const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return preferredModel;
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models || []).map((m) => m.name);
    if (models.length > 0 && !models.includes(preferredModel)) {
      return models[0];
    }
    return preferredModel;
  } catch {
    return preferredModel;
  }
}

export async function listOllamaModels(): Promise<{
  available: boolean;
  models: string[];
  selectedModel: string;
  url: string;
  defaultUrl: string;
  isCustomUrl: boolean;
}> {
  const { url, defaultUrl, isCustomUrl, model } = await getOllamaConfig();
  try {
    const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) {
      return { available: false, models: [], selectedModel: model, url, defaultUrl, isCustomUrl };
    }
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models || []).map((m) => m.name);
    const selectedModel = models.length > 0 && !models.includes(model) ? models[0] : model;
    return { available: true, models, selectedModel, url, defaultUrl, isCustomUrl };
  } catch {
    return { available: false, models: [], selectedModel: model, url, defaultUrl, isCustomUrl };
  }
}

export async function classifyMerchantWithOllama(
  merchant: string,
  description: string,
  catList: { id: number; slug: string; name: string; type: string }[]
): Promise<number | null> {
  const { url, model: preferredModel } = await getOllamaConfig();
  const model = await resolveInstalledOllamaModel(url, preferredModel);
  const slugs = catList.map((c) => `${c.slug} (${c.name}, ${c.type})`).join(", ");

  try {
    const res = await fetch(`${url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        prompt: `Classify this bank transaction into ONE category slug from [${slugs}]. Reply with ONLY the slug, nothing else.\nMerchant: ${merchant}\nDescription: ${description}`,
        options: { temperature: 0, num_predict: 40 },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { response?: string };
    const text = (data.response || "").toLowerCase().trim();
    const sortedCats = [...catList].sort((a, b) => b.slug.length - a.slug.length);
    const matched = sortedCats.find((c) => {
      const escaped = c.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`\\b${escaped}\\b`, "i").test(text);
    });
    return matched ? matched.id : null;
  } catch {
    return null;
  }
}

export interface TxCleanupProposal {
  transactionId: number;
  cleanMerchant: string;
  categoryId: number | null;
  reason: string;
}

/**
 * Asks the local Ollama model to propose clean merchant names and categories for raw transactions.
 * Suggestions are stored as pending for user approval rather than applied automatically.
 */
export async function proposeTransactionCleanupsWithOllama(
  txs: { id: number; merchant: string; description: string; amount: number; currency: string }[],
  catList: { id: number; slug: string; name: string; type: string }[]
): Promise<TxCleanupProposal[]> {
  if (txs.length === 0) return [];
  const { url, model: preferredModel } = await getOllamaConfig();
  const model = await resolveInstalledOllamaModel(url, preferredModel);
  const slugs = catList.map((c) => `${c.slug} (${c.name}, ${c.type})`).join(", ");
  const catBySlug = new Map(catList.map((c) => [c.slug.toLowerCase(), c.id]));

  const txLines = txs
    .map((t) => `id=${t.id} | amount=${(t.amount / 100).toFixed(2)} ${t.currency} | merchant="${t.merchant}" | desc="${t.description}"`)
    .join("\n");

  const prompt = [
    `Clean up these raw bank transactions and suggest a category slug.`,
    `Allowed category slugs: ${slugs}`,
    `Return ONLY a JSON array of objects with keys: "id" (number), "cleanMerchant" (short readable name, e.g. "Netto", "Spotify", "Esselunga"), "categorySlug" (one of the allowed slugs), "reason" (very short 3-6 word reason).`,
    `Transactions:\n${txLines}`,
  ].join("\n\n");

  try {
    const res = await fetch(`${url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        prompt,
        options: { temperature: 0.1 },
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { response?: string };
    const raw = data.response || "";
    const jsonMatch = raw.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];

    const parsed = JSON.parse(jsonMatch[0]) as Array<{
      id?: number;
      cleanMerchant?: string;
      categorySlug?: string;
      reason?: string;
    }>;

    const validIds = new Set(txs.map((t) => t.id));
    return parsed
      .filter((p) => typeof p.id === "number" && validIds.has(p.id) && typeof p.cleanMerchant === "string")
      .map((p) => ({
        transactionId: p.id!,
        cleanMerchant: p.cleanMerchant!.trim().slice(0, 80),
        categoryId: p.categorySlug ? (catBySlug.get(p.categorySlug.toLowerCase().trim()) ?? null) : null,
        reason: (p.reason || "AI suggestion").slice(0, 120),
      }));
  } catch {
    return [];
  }
}

export async function buildFinancialContextPrompt(displayCurrency: CurrencyCode): Promise<string> {
  const { rates } = await getFxRates();
  const [allAccounts, allCategories, allTxs, allBudgets, allRecurring] = await Promise.all([
    db.select().from(accounts),
    db.select().from(categories),
    db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
    db.select().from(budgets),
    db.select().from(recurringItems),
  ]);

  const nw = computeNetWorth(allAccounts, displayCurrency, rates);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const recentTxs = allTxs.filter((t) => t.bookingDate >= thirtyDaysAgo);
  const cf = computeCashFlow(recentTxs, displayCurrency, rates);
  const insightData = computeSpendingInsights({
    transactions: allTxs,
    accounts: allAccounts,
    categories: allCategories,
    budgets: allBudgets,
    displayCurrency,
    eurToDkkRate: rates,
  });

  const catById = Object.fromEntries(allCategories.map((c) => [c.id, c]));
  const catSpend = new Map<string, number>();
  for (const t of recentTxs) {
    if (t.isTransfer || t.amount >= 0) continue;
    const name = (t.categoryId && catById[t.categoryId]?.name) || "Uncategorized";
    const amt = Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rates));
    catSpend.set(name, (catSpend.get(name) || 0) + amt);
  }

  const accLines = allAccounts
    .map((a) => `- ${a.name} (${a.country}, ${a.type}): ${formatMoney(a.balance, a.currency)}`)
    .join("\n");

  const catLines = Array.from(catSpend.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, amt]) => `- ${name}: ${formatMoney(amt, displayCurrency)}`)
    .join("\n");

  const recentLines = allTxs
    .slice(0, 15)
    .map(
      (t) =>
        `- ${t.bookingDate} | ${t.merchant} | ${formatMoney(t.amount, t.currency, { showSign: true })} | ${(t.categoryId && catById[t.categoryId]?.name) || "Uncategorized"}${t.isTransfer ? " [Transfer]" : ""}`
    )
    .join("\n");

  const recurringLines = allRecurring
    .filter((r) => r.isActive)
    .map((r) => `- ${r.name} (${r.cadence}): ${formatMoney(r.amount, r.currency)} next ${r.nextDueDate}`)
    .join("\n");

  return [
    `You are Monolith AI, a concise, privacy-first personal finance advisor running locally on the user's machine.`,
    `Base Display Currency: ${displayCurrency}.`,
    `Note: Small additions to Cushion/Vault/Pocket accounts are spare-change roundups (micro-savings transfers).`,
    ``,
    `SUMMARY (${displayCurrency}):`,
    `- Net Worth: ${formatMoney(nw.netWorth, displayCurrency)} (Assets ${formatMoney(nw.assets, displayCurrency)}, Debt ${formatMoney(nw.liabilities, displayCurrency)})`,
    `- 30d Income: ${formatMoney(cf.income, displayCurrency)} | 30d Expenses: ${formatMoney(cf.expenses, displayCurrency)} | Savings Rate: ${cf.savingsRate}%`,
    `- Spare-Change Roundups Saved This Month: ${formatMoney(insightData.roundupsMonthMinor, displayCurrency)}`,
    ``,
    `ACCOUNTS:\n${accLines || "None"}`,
    ``,
    `30-DAY SPENDING BY CATEGORY:\n${catLines || "None"}`,
    ``,
    `RECURRING ITEMS:\n${recurringLines || "None"}`,
    ``,
    `RECENT TRANSACTIONS:\n${recentLines || "None"}`,
    ``,
    `Answer using ONLY the numbers above. If data is missing, say so clearly and concisely.`,
  ].join("\n");
}

export async function chatWithFinanceAssistant(
  messages: { role: "user" | "assistant"; content: string }[],
  displayCurrency: CurrencyCode
): Promise<{ reply: string; model: string; available: boolean }> {
  const { url, model: preferredModel } = await getOllamaConfig();
  const model = await resolveInstalledOllamaModel(url, preferredModel);
  const systemPrompt = await buildFinancialContextPrompt(displayCurrency);

  try {
    const res = await fetch(`${url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [{ role: "system", content: systemPrompt }, ...messages.slice(-8)],
        options: { temperature: 0.2 },
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      let detail = "";
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson?.error) detail = ` — ${errJson.error}`;
      } catch {}
      return {
        available: false,
        model,
        reply: `Local Ollama model (${model}) returned HTTP ${res.status}${detail}. Make sure Ollama is running.`,
      };
    }

    const data = (await res.json()) as { message?: { content?: string } };
    return {
      available: true,
      model,
      reply: data.message?.content?.trim() || "No response from local model.",
    };
  } catch {
    return {
      available: false,
      model,
      reply: `Could not reach Ollama at ${url}. Start it with \`ollama serve\` (model: ${model}).`,
    };
  }
}

export async function streamChatWithFinanceAssistant(
  messages: { role: "user" | "assistant"; content: string }[],
  displayCurrency: CurrencyCode,
  signal?: AbortSignal
): Promise<
  | { ok: true; model: string; stream: ReadableStream<Uint8Array> }
  | { ok: false; model: string; error: string }
> {
  const { url, model: preferredModel } = await getOllamaConfig();
  const model = await resolveInstalledOllamaModel(url, preferredModel);
  const systemPrompt = await buildFinancialContextPrompt(displayCurrency);

  try {
    const combinedSignal = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(90000)])
      : AbortSignal.timeout(90000);

    const res = await fetch(`${url}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        messages: [{ role: "system", content: systemPrompt }, ...messages.slice(-8)],
        options: { temperature: 0.2 },
      }),
      signal: combinedSignal,
    });

    if (!res.ok || !res.body) {
      let detail = "";
      try {
        const errJson = (await res.json()) as { error?: string };
        if (errJson?.error) detail = ` — ${errJson.error}`;
      } catch {}
      return {
        ok: false,
        model,
        error: `Local Ollama model (${model}) returned HTTP ${res.status}${detail}. Make sure Ollama is running.`,
      };
    }

    const upstream = res.body;
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const reader = upstream.getReader();
        let buffer = "";
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newlineIdx = buffer.indexOf("\n");
            while (newlineIdx !== -1) {
              const line = buffer.slice(0, newlineIdx).trim();
              buffer = buffer.slice(newlineIdx + 1);
              if (line) {
                try {
                  const chunk = JSON.parse(line) as {
                    message?: { content?: string };
                    done?: boolean;
                  };
                  const text = chunk.message?.content;
                  if (text) {
                    controller.enqueue(encoder.encode(text));
                  }
                } catch {
                  // Ignore malformed partial NDJSON line
                }
              }
              newlineIdx = buffer.indexOf("\n");
            }
          }
          const trailing = buffer.trim();
          if (trailing) {
            try {
              const chunk = JSON.parse(trailing) as { message?: { content?: string } };
              if (chunk.message?.content) {
                controller.enqueue(encoder.encode(chunk.message.content));
              }
            } catch {
              // Ignore incomplete trailing chunk
            }
          }
          controller.close();
        } catch (err) {
          controller.error(err);
        } finally {
          reader.releaseLock();
        }
      },
      cancel() {
        upstream.cancel().catch(() => {});
      },
    });

    return { ok: true, model, stream };
  } catch {
    return {
      ok: false,
      model,
      error: `Could not reach Ollama at ${url}. Start it with \`ollama serve\` (model: ${model}).`,
    };
  }
}
