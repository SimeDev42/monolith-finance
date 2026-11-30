export type CurrencyCode = "EUR" | "DKK";

/** ERM II central parity rate as reliable fallback */
export const DEFAULT_EUR_DKK_RATE = 7.46038;

/**
 * Converts minor units (cents or øre) from `from` currency to `to` currency.
 */
export function convertMinorUnits(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  eurToDkkRate: number = DEFAULT_EUR_DKK_RATE
): number {
  if (from === to) return amountMinor;
  if (from === "EUR" && to === "DKK") {
    return Math.round(amountMinor * eurToDkkRate);
  }
  if (from === "DKK" && to === "EUR") {
    return Math.round(amountMinor / eurToDkkRate);
  }
  return amountMinor;
}

/**
 * Formats minor units (cents / øre) into a localized currency string.
 */
export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode,
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const major = amountMinor / 100;
  const locale = currency === "DKK" ? "da-DK" : "en-IE";

  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    notation: options?.compact ? "compact" : "standard",
    minimumFractionDigits: options?.compact ? 1 : 2,
    maximumFractionDigits: options?.compact ? 1 : 2,
  });

  const formatted = formatter.format(Math.abs(major));
  if (amountMinor < 0) return `-${formatted}`;
  if (options?.showSign && amountMinor > 0) return `+${formatted}`;
  return formatted;
}

/**
 * Parses a major-unit string/number (e.g. "123.45" or "123,45") into minor units (12345).
 */
export function toMinorUnits(value: string | number): number {
  if (typeof value === "number") {
    return Math.round(value * 100);
  }
  const cleaned = value.trim().replace(/\s+/g, "");
  // Handle European comma decimal if no dot or comma comes after dot
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");
  let normalized = cleaned;
  if (lastComma > lastDot) {
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }
  const num = Number.parseFloat(normalized.replace(/[^0-9.-]/g, ""));
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}
