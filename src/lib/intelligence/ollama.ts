import { db, appSettings, accounts, categories, transactions, budgets, recurringItems } from "@/db";
import { desc, eq } from "drizzle-orm";
import { computeCashFlow, computeNetWorth } from "@/lib/finance/calculations";
import { convertMinorUnits, formatMoney, type CurrencyCode } from "@/lib/finance/currency";
import { getEurDkkRate } from "@/lib/finance/fx";
import { computeSpendingInsights } from "./insights";

export async function getOllamaConfig() {
  const url = (process.env.OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
  const settingRow = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "ollama_model"))
    .get();
  const model = settingRow?.value || process.env.OLLAMA_MODEL || "smallthinker:3b";
  return { url, model };
}

export async function listOllamaModels(): Promise<{ available: boolean; models: string[]; selectedModel: string }> {
  const { url, model } = await getOllamaConfig();
  try {
    const res = await fetch(`${url}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return { available: false, models: [], selectedModel: model };
    const data = (await res.json()) as { models?: { name: string }[] };
    const models = (data.models || []).map((m) => m.name);
    return { available: true, models, selectedModel: model };
  } catch {
    return { available: false, models: [], selectedModel: model };
  }
}

export async function classifyMerchantWithOllama(
  merchant: string,
  description: string,
  catList: { id: number; slug: string; name: string; type: string }[]
): Promise<number | null> {
  const { url, model } = await getOllamaConfig();
  const slugs = catList.map((c) => `${c.slug} (${c.name}, ${c.type})`).join(", ");

  try {
    const res = await fetch(`${url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        prompt: `Classify this bank transaction into ONE category slug from [${slugs}]. Reply with ONLY the slug, nothing else.\nMerchant: ${merchant}\nDescription: ${description}`,
        options: { temperature: 0, num_predict: 20 },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { response?: string };
    const text = (data.response || "").toLowerCase().trim();
    const matched = catList.find((c) => text.includes(c.slug));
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
  const { url, model } = await getOllamaConfig();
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
  const { rate } = await getEurDkkRate();
  const [allAccounts, allCategories, allTxs, allBudgets, allRecurring] = await Promise.all([
    db.select().from(accounts),
    db.select().from(categories),
    db.select().from(transactions).orderBy(desc(transactions.bookingDate), desc(transactions.id)),
    db.select().from(budgets),
    db.select().from(recurringItems),
  ]);

  const nw = computeNetWorth(allAccounts, displayCurrency, rate);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const recentTxs = allTxs.filter((t) => t.bookingDate >= thirtyDaysAgo);
  const cf = computeCashFlow(recentTxs, displayCurrency, rate);
  const insightData = computeSpendingInsights({
    transactions: allTxs,
    accounts: allAccounts,
    categories: allCategories,
    budgets: allBudgets,
    displayCurrency,
    eurToDkkRate: rate,
  });

  const catById = Object.fromEntries(allCategories.map((c) => [c.id, c]));
  const catSpend = new Map<string, number>();
  for (const t of recentTxs) {
    if (t.isTransfer || t.amount >= 0) continue;
    const name = (t.categoryId && catById[t.categoryId]?.name) || "Uncategorized";
    const amt = Math.abs(convertMinorUnits(t.amount, t.currency, displayCurrency, rate));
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
    `You are NordicLedger AI, a concise, helpful personal finance advisor for a user studying/working in Denmark (DKK) with accounts in Italy (EUR).`,
    `FX Rate: 1 EUR = ${rate.toFixed(4)} DKK. Display currency: ${displayCurrency}.`,
    `Note: Small additions to Cushion/Vault/Pocket accounts are Revolut spare-change roundups (micro-savings transfers).`,
    ``,
    `SUMMARY (${displayCurrency}):`,
    `- Net Worth: ${formatMoney(nw.netWorth, displayCurrency)} (Assets ${formatMoney(nw.assets, displayCurrency)}, Debt ${formatMoney(nw.liabilities, displayCurrency)})`,
    `- 30d Income: ${formatMoney(cf.income, displayCurrency)} | 30d Expenses: ${formatMoney(cf.expenses, displayCurrency)} | Savings Rate: ${cf.savingsRate}%`,
    `- Revolut Roundups Saved This Month: ${formatMoney(insightData.roundupsMonthMinor, displayCurrency)}`,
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
  const { url, model } = await getOllamaConfig();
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
      return {
        available: false,
        model,
        reply: `Local Ollama model (${model}) returned HTTP ${res.status}. Make sure Ollama is running.`,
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
