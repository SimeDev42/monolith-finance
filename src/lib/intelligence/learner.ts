import { matchCategoryRule, type CategorizationRuleLike } from "@/lib/finance/categorizer";

export interface MerchantMemoryLike {
  normalizedMerchant: string;
  categoryId: number;
  hitCount: number;
}

export interface HistoricalTxLike {
  merchant: string;
  description: string;
  categoryId: number | null;
}

const NOISE_TOKENS = new Set([
  "dk",
  "it",
  "aps",
  "as",
  "srl",
  "spa",
  "ab",
  "gmbh",
  "dankort",
  "visa",
  "mastercard",
  "mobilepay",
  "pos",
  "kortkob",
  "kortkøb",
  "københavn",
  "kobenhavn",
  "frederiksberg",
  "aarhus",
  "odense",
  "milano",
  "roma",
  "torino",
]);

/**
 * Normalizes noisy bank merchant strings so "NETTO 2043 KØBENHAVN" and "Netto Nørrebro"
 * map to a consistent key for memory lookup and similarity matching.
 */
export function normalizeMerchant(merchant: string, description: string = ""): string {
  const combined = `${merchant} ${description}`
    .toLowerCase()
    .replace(/[*#@/\\_-]+/g, " ")
    .replace(/\b\d+\b/g, " ")
    .replace(/[^a-zæøåàèéìòù\s]/gi, " ")
    .trim();

  const tokens = combined
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !NOISE_TOKENS.has(t));

  return tokens.slice(0, 3).join(" ") || merchant.toLowerCase().trim();
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-zæøåàèéìòù0-9\s]/gi, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !NOISE_TOKENS.has(t));
}

/**
 * Lightweight local Naive Bayes / token-frequency classifier trained on the user's
 * own past categorized transactions.
 */
export function classifyWithTokenMemory(
  merchant: string,
  description: string,
  historicalTxs: HistoricalTxLike[]
): { categoryId: number; confidence: number } | null {
  const labeled = historicalTxs.filter((t) => t.categoryId !== null);
  if (labeled.length < 5) return null;

  const queryTokens = tokenize(`${merchant} ${description}`);
  if (queryTokens.length === 0) return null;

  const catCounts = new Map<number, number>();
  const tokenCountsByCat = new Map<number, Map<string, number>>();
  const vocab = new Set<string>();

  for (const tx of labeled) {
    const cid = tx.categoryId!;
    catCounts.set(cid, (catCounts.get(cid) || 0) + 1);
    let map = tokenCountsByCat.get(cid);
    if (!map) {
      map = new Map();
      tokenCountsByCat.set(cid, map);
    }
    for (const tok of tokenize(`${tx.merchant} ${tx.description}`)) {
      vocab.add(tok);
      map.set(tok, (map.get(tok) || 0) + 1);
    }
  }

  const totalDocs = labeled.length;
  const vocabSize = Math.max(1, vocab.size);
  let bestCat: number | null = null;
  let bestScore = -Infinity;
  let secondScore = -Infinity;

  for (const [cid, docCount] of catCounts.entries()) {
    const tokMap = tokenCountsByCat.get(cid)!;
    const totalTokensInCat = Array.from(tokMap.values()).reduce((a, b) => a + b, 0);
    let logProb = Math.log(docCount / totalDocs);

    let matchedAny = false;
    for (const qTok of queryTokens) {
      const count = tokMap.get(qTok) || 0;
      if (count > 0) matchedAny = true;
      logProb += Math.log((count + 1) / (totalTokensInCat + vocabSize));
    }
    if (!matchedAny) continue;

    if (logProb > bestScore) {
      secondScore = bestScore;
      bestScore = logProb;
      bestCat = cid;
    } else if (logProb > secondScore) {
      secondScore = logProb;
    }
  }

  if (bestCat === null) return null;
  const margin = secondScore === -Infinity ? 1.5 : bestScore - secondScore;
  const confidence = Math.min(0.99, Math.max(0.4, margin / 3));
  if (confidence < 0.5) return null;

  return { categoryId: bestCat, confidence };
}

/**
 * Multi-tier local smart categorization:
 * 1. Explicit regex rules
 * 2. Learned merchant memory (from user's manual edits)
 * 3. Token-frequency classifier over past categorized transactions
 */
export function smartCategorizeLocal(
  merchant: string,
  description: string,
  rules: CategorizationRuleLike[],
  memory: MerchantMemoryLike[],
  historicalTxs: HistoricalTxLike[]
): { categoryId: number; source: "rule" | "memory" | "classifier" } | null {
  const ruleMatch = matchCategoryRule(merchant, description, rules);
  if (ruleMatch !== null) {
    return { categoryId: ruleMatch, source: "rule" };
  }

  const norm = normalizeMerchant(merchant, description);
  const memMatch = memory.find((m) => m.normalizedMerchant === norm);
  if (memMatch) {
    return { categoryId: memMatch.categoryId, source: "memory" };
  }

  const nbMatch = classifyWithTokenMemory(merchant, description, historicalTxs);
  if (nbMatch) {
    return { categoryId: nbMatch.categoryId, source: "classifier" };
  }

  return null;
}

/**
 * Pre-compiles rules, indexes merchant memory into a Map, and pre-trains the
 * token-frequency classifier once per batch for O(N) categorization speed.
 */
export function createLocalCategorizer(
  rules: CategorizationRuleLike[],
  memory: MerchantMemoryLike[],
  historicalTxs: HistoricalTxLike[]
) {
  const compiledRules = [...rules]
    .filter((r) => r.isActive)
    .sort((a, b) => a.priority - b.priority)
    .map((rule) => {
      let regex: RegExp | null = null;
      try {
        regex = new RegExp(rule.pattern, "i");
      } catch {
        regex = null;
      }
      return { rule, regex, lowerPattern: rule.pattern.toLowerCase() };
    });

  const memoryMap = new Map<string, number>();
  for (const m of memory) {
    memoryMap.set(m.normalizedMerchant, m.categoryId);
  }

  const labeled = historicalTxs.filter((t) => t.categoryId !== null);
  const canClassify = labeled.length >= 5;
  const catCounts = new Map<number, number>();
  const tokenCountsByCat = new Map<number, Map<string, number>>();
  const totalTokensByCat = new Map<number, number>();
  const vocab = new Set<string>();

  if (canClassify) {
    for (const tx of labeled) {
      const cid = tx.categoryId!;
      catCounts.set(cid, (catCounts.get(cid) || 0) + 1);
      let map = tokenCountsByCat.get(cid);
      if (!map) {
        map = new Map();
        tokenCountsByCat.set(cid, map);
      }
      const toks = tokenize(`${tx.merchant} ${tx.description}`);
      totalTokensByCat.set(cid, (totalTokensByCat.get(cid) || 0) + toks.length);
      for (const tok of toks) {
        vocab.add(tok);
        map.set(tok, (map.get(tok) || 0) + 1);
      }
    }
  }

  const totalDocs = labeled.length;
  const vocabSize = Math.max(1, vocab.size);

  return {
    categorize(
      merchant: string,
      description: string
    ): { categoryId: number; source: "rule" | "memory" | "classifier" } | null {
      for (const { rule, regex, lowerPattern } of compiledRules) {
        const target =
          rule.matchField === "merchant"
            ? merchant
            : rule.matchField === "description"
            ? description
            : `${merchant} ${description}`;
        if (regex ? regex.test(target) : target.toLowerCase().includes(lowerPattern)) {
          return { categoryId: rule.categoryId, source: "rule" };
        }
      }

      const norm = normalizeMerchant(merchant, description);
      const memCatId = memoryMap.get(norm);
      if (memCatId !== undefined) {
        return { categoryId: memCatId, source: "memory" };
      }

      if (!canClassify) return null;
      const queryTokens = tokenize(`${merchant} ${description}`);
      if (queryTokens.length === 0) return null;

      let bestCat: number | null = null;
      let bestScore = -Infinity;
      let secondScore = -Infinity;

      for (const [cid, docCount] of catCounts.entries()) {
        const tokMap = tokenCountsByCat.get(cid)!;
        const totalTokensInCat = totalTokensByCat.get(cid) || 0;
        let logProb = Math.log(docCount / totalDocs);

        let matchedAny = false;
        for (const qTok of queryTokens) {
          const count = tokMap.get(qTok) || 0;
          if (count > 0) matchedAny = true;
          logProb += Math.log((count + 1) / (totalTokensInCat + vocabSize));
        }
        if (!matchedAny) continue;

        if (logProb > bestScore) {
          secondScore = bestScore;
          bestScore = logProb;
          bestCat = cid;
        } else if (logProb > secondScore) {
          secondScore = logProb;
        }
      }

      if (bestCat === null) return null;
      const margin = secondScore === -Infinity ? 1.5 : bestScore - secondScore;
      const confidence = Math.min(0.99, Math.max(0.4, margin / 3));
      if (confidence < 0.5) return null;

      return { categoryId: bestCat, source: "classifier" };
    },
  };
}
