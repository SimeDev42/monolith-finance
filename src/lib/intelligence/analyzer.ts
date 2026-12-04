import {
  convertMinorUnits,
  formatMoney,
  type CurrencyCode,
  type FxRatesMap,
} from "@/lib/finance/currency";
import type { CategorizationRuleLike } from "@/lib/finance/categorizer";
import { normalizeMerchant, smartCategorizeLocal, type MerchantMemoryLike } from "./learner";
import { getOllamaConfig } from "./ollama";

export interface AnalyzerTx {
  id: number;
  accountId: number;
  categoryId: number | null;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
  merchant: string;
  description: string;
  isTransfer: boolean;
}

export interface AnalyzerCategory {
  id: number;
  name: string;
  slug: string;
  type: "income" | "expense" | "transfer";
}

export interface InterviewQuestion {
  clusterKey: string;
  sampleMerchant: string;
  sampleDescription: string;
  transactionIds: number[];
  count: number;
  totalAmountDisplay: number;
  formattedTotal: string;
  firstDate: string;
  lastDate: string;
  isIncome: boolean;
  hasLateMonthPayday: boolean;
  questionText: string;
  suggestedName: string;
  suggestedCategoryId: number | null;
  suggestedIsTransfer: boolean;
  suggestedReason: string;
}

const CRYPTIC_MERCHANT_RE = /mobilepay|pos\s*\*|kortkøb|dankort|straks|overførsel|ukendt|payment|card\s*\d+/i;

export function buildLedgerAnalysis(params: {
  transactions: AnalyzerTx[];
  categories: AnalyzerCategory[];
  rules: CategorizationRuleLike[];
  memory: MerchantMemoryLike[];
  dismissedKeys: Set<string>;
  displayCurrency: CurrencyCode;
  eurToDkkRate: number | FxRatesMap;
}) {
  const { transactions, categories, rules, memory, dismissedKeys, displayCurrency, eurToDkkRate } = params;

  const autoMatched: { id: number; categoryId: number }[] = [];
  const clusters = new Map<string, AnalyzerTx[]>();
  const historical = transactions.map((t) => ({
    merchant: t.merchant,
    description: t.description,
    categoryId: t.categoryId,
  }));

  let categorizedCount = 0;

  for (const tx of transactions) {
    if (tx.isTransfer) {
      categorizedCount++;
      continue;
    }

    if (tx.categoryId !== null) {
      categorizedCount++;
      const isCryptic = CRYPTIC_MERCHANT_RE.test(tx.merchant);
      if (!isCryptic) continue;
    }

    // Try local auto-categorization for uncategorized items
    if (tx.categoryId === null) {
      const match = smartCategorizeLocal(tx.merchant, tx.description, rules, memory, historical);
      if (match && (match.source === "rule" || match.source === "memory")) {
        autoMatched.push({ id: tx.id, categoryId: match.categoryId });
        categorizedCount++;
        continue;
      }
    }

    const key = normalizeMerchant(tx.merchant, tx.description);
    if (!key || dismissedKeys.has(`interview:${key}`)) continue;

    const list = clusters.get(key) || [];
    list.push(tx);
    clusters.set(key, list);
  }

  const questions: InterviewQuestion[] = [];

  for (const [clusterKey, list] of clusters.entries()) {
    const sorted = [...list].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));
    const totalDisplay = sorted.reduce(
      (sum, t) => sum + convertMinorUnits(t.amount, t.currency, displayCurrency, eurToDkkRate),
      0
    );
    const firstDate = sorted[0].bookingDate;
    const lastDate = sorted[sorted.length - 1].bookingDate;
    const sample = sorted[0];
    const isIncome = totalDisplay > 0;
    const hasLateMonthPayday =
      isIncome && sorted.some((t) => Number(t.bookingDate.slice(8, 10)) >= 25);

    const nbGuess = smartCategorizeLocal(
      sample.merchant,
      sample.description,
      rules,
      memory,
      historical
    );

    const formattedTotal = formatMoney(totalDisplay, displayCurrency, { showSign: true });
    const questionText =
      sorted.length > 1
        ? `We found ${sorted.length} transactions totaling ${formattedTotal} at "${sample.merchant}" (${firstDate} to ${lastDate}). What was this for?`
        : `What was the ${formattedTotal} transaction at "${sample.merchant}" on ${firstDate} for?`;

    questions.push({
      clusterKey,
      sampleMerchant: sample.merchant,
      sampleDescription: sample.description,
      transactionIds: sorted.map((t) => t.id),
      count: sorted.length,
      totalAmountDisplay: totalDisplay,
      formattedTotal,
      firstDate,
      lastDate,
      isIncome,
      hasLateMonthPayday,
      questionText,
      suggestedName: sample.merchant,
      suggestedCategoryId: sample.categoryId ?? nbGuess?.categoryId ?? null,
      suggestedIsTransfer: false,
      suggestedReason: nbGuess ? "Matched similar past transactions" : "Needs your input",
    });
  }

  // Sort by highest financial impact first
  questions.sort((a, b) => Math.abs(b.totalAmountDisplay) - Math.abs(a.totalAmountDisplay));

  const totalTxs = transactions.length;
  const pctCategorized = totalTxs > 0 ? Math.round((categorizedCount / totalTxs) * 100) : 100;

  return {
    autoMatched,
    questions: questions.slice(0, 15),
    health: {
      totalTxs,
      categorizedTxs: categorizedCount,
      uncategorizedCount: Math.max(0, totalTxs - categorizedCount),
      pctCategorized,
    },
    categories,
  };
}

/**
 * Optionally enriches top interview questions with clean names & category guesses from local Ollama.
 */
export async function enrichQuestionsWithOllama(
  questions: InterviewQuestion[],
  categories: AnalyzerCategory[]
): Promise<InterviewQuestion[]> {
  if (questions.length === 0) return questions;
  const top = questions.slice(0, 8);
  const { url, model } = await getOllamaConfig();
  const slugs = categories.map((c) => `${c.slug} (${c.name}, ${c.type})`).join(", ");
  const catBySlug = new Map(categories.map((c) => [c.slug.toLowerCase(), c.id]));

  const lines = top
    .map(
      (q, i) =>
        `idx=${i} | merchant="${q.sampleMerchant}" | desc="${q.sampleDescription}" | total=${q.formattedTotal} | count=${q.count}`
    )
    .join("\n");

  const prompt = [
    `Suggest a clean readable name and best category slug for these transaction clusters.`,
    `Allowed slugs: ${slugs}`,
    `Return ONLY a JSON array of objects: {"idx": number, "cleanName": string, "categorySlug": string, "reason": string}.`,
    lines,
  ].join("\n\n");

  try {
    const res = await fetch(`${url}/api/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, prompt, options: { temperature: 0.1 } }),
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return questions;
    const data = (await res.json()) as { response?: string };
    const match = (data.response || "").match(/\[[\s\S]*\]/);
    if (!match) return questions;

    const parsed = JSON.parse(match[0]) as Array<{
      idx?: number;
      cleanName?: string;
      categorySlug?: string;
      reason?: string;
    }>;

    const enriched = [...questions];
    for (const item of parsed) {
      if (typeof item.idx !== "number" || !enriched[item.idx]) continue;
      const target = enriched[item.idx];
      if (typeof item.cleanName === "string" && item.cleanName.trim()) {
        target.suggestedName = item.cleanName.trim().slice(0, 80);
      }
      if (item.categorySlug) {
        const cid = catBySlug.get(item.categorySlug.toLowerCase().trim());
        if (cid) target.suggestedCategoryId = cid;
      }
      if (typeof item.reason === "string" && item.reason.trim()) {
        target.suggestedReason = item.reason.trim().slice(0, 100);
      }
    }
    return enriched;
  } catch {
    return questions;
  }
}
