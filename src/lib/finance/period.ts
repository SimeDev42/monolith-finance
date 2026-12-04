import { convertMinorUnits, DEFAULT_FX_RATES, type CurrencyCode } from "./currency";

/**
 * Shifts a YYYY-MM string by `delta` months.
 */
export function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return ym;
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * Computes the effective budget/flow month (YYYY-MM) for a transaction.
 * - Explicit `budgetMonth` override always wins.
 * - Salary & benefit payouts received on days 25..31 are automatically attributed to the incoming month (M + 1).
 */
export function getEffectiveMonth(
  tx: {
    bookingDate: string;
    amount: number;
    currency?: CurrencyCode;
    isTransfer: boolean;
    budgetMonth?: string | null;
    merchant?: string;
    description?: string;
  },
  categorySlug?: string
): string {
  if (tx.budgetMonth && /^\d{4}-\d{2}$/.test(tx.budgetMonth)) {
    return tx.budgetMonth;
  }

  const ym = tx.bookingDate.slice(0, 7);
  const day = Number(tx.bookingDate.slice(8, 10));

  if (tx.amount > 0 && !tx.isTransfer && day >= 25) {
    const text = `${tx.merchant || ""} ${tx.description || ""}`;
    const isPaydayIncome =
      categorySlug === "salary" ||
      categorySlug === "su-grants" ||
      /\b(su|løn|salary|payroll|udbetaling danmark|stipendium)\b/i.test(text);
    const largeIncomeThresholdMinor = tx.currency
      ? convertMinorUnits(13500, "EUR", tx.currency, DEFAULT_FX_RATES)
      : 100000;

    if (isPaydayIncome || tx.amount >= largeIncomeThresholdMinor) {
      return shiftYearMonth(ym, 1);
    }
  }

  return ym;
}
