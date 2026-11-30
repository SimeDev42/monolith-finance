export interface CategorizationRuleLike {
  id: number;
  pattern: string;
  matchField: "merchant" | "description" | "both";
  categoryId: number;
  priority: number;
  isActive: boolean;
}

/**
 * Finds the highest-priority matching category ID for a transaction.
 */
export function matchCategoryRule(
  merchant: string,
  description: string,
  rules: CategorizationRuleLike[]
): number | null {
  const sorted = [...rules]
    .filter((r) => r.isActive)
    .sort((a, b) => a.priority - b.priority);

  for (const rule of sorted) {
    const target =
      rule.matchField === "merchant"
        ? merchant
        : rule.matchField === "description"
        ? description
        : `${merchant} ${description}`;

    try {
      const regex = new RegExp(rule.pattern, "i");
      if (regex.test(target)) {
        return rule.categoryId;
      }
    } catch {
      // Fallback to case-insensitive substring match if pattern isn't valid regex
      if (target.toLowerCase().includes(rule.pattern.toLowerCase())) {
        return rule.categoryId;
      }
    }
  }

  return null;
}

/**
 * Generates a deterministic externalId for CSV rows that lack a bank transaction ID,
 * enabling idempotent re-imports without duplicating rows.
 */
export function buildCsvExternalId(
  accountId: number,
  bookingDate: string,
  amountMinor: number,
  merchant: string,
  occurrenceIndex: number = 0
): string {
  const normalizedMerchant = merchant.trim().toLowerCase().replace(/\s+/g, "_").slice(0, 40);
  return `csv_${accountId}_${bookingDate}_${amountMinor}_${normalizedMerchant}_${occurrenceIndex}`;
}
