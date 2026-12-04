export const SUPPORTED_CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "DKK",
  "SEK",
  "NOK",
  "CHF",
  "PLN",
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export type FxRatesMap = Record<CurrencyCode, number>;

/** ERM II central parity rate & reliable ECB fallbacks (1 EUR = X currency) */
export const DEFAULT_EUR_DKK_RATE = 7.46038;

export const DEFAULT_FX_RATES: FxRatesMap = {
  EUR: 1,
  USD: 1.08,
  GBP: 0.85,
  DKK: DEFAULT_EUR_DKK_RATE,
  SEK: 11.4,
  NOK: 11.7,
  CHF: 0.94,
  PLN: 4.3,
};

export const CURRENCY_META: Record<CurrencyCode, { label: string; locale: string }> = {
  EUR: { label: "Euro (EUR)", locale: "en-IE" },
  USD: { label: "US Dollar (USD)", locale: "en-US" },
  GBP: { label: "British Pound (GBP)", locale: "en-GB" },
  DKK: { label: "Danish Krone (DKK)", locale: "da-DK" },
  SEK: { label: "Swedish Krona (SEK)", locale: "sv-SE" },
  NOK: { label: "Norwegian Krone (NOK)", locale: "nb-NO" },
  CHF: { label: "Swiss Franc (CHF)", locale: "de-CH" },
  PLN: { label: "Polish Zloty (PLN)", locale: "pl-PL" },
};

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return (
    typeof value === "string" &&
    (SUPPORTED_CURRENCIES as readonly string[]).includes(value)
  );
}

export function normalizeFxTable(rateOrTable?: number | FxRatesMap): FxRatesMap {
  if (typeof rateOrTable === "number") {
    return {
      ...DEFAULT_FX_RATES,
      DKK: rateOrTable > 0 ? rateOrTable : DEFAULT_EUR_DKK_RATE,
    };
  }
  return rateOrTable ?? DEFAULT_FX_RATES;
}

/**
 * Converts minor units (cents / øre / pence) from `from` currency to `to` currency via EUR.
 * Accepts either a full `FxRatesMap` or a single EUR->DKK rate for backwards compatibility.
 */
export function convertMinorUnits(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rateOrTable: number | FxRatesMap = DEFAULT_FX_RATES
): number {
  if (from === to) return amountMinor;
  const rates = normalizeFxTable(rateOrTable);
  const fromRate = rates[from] || DEFAULT_FX_RATES[from] || 1;
  const toRate = rates[to] || DEFAULT_FX_RATES[to] || 1;
  return Math.round((amountMinor / fromRate) * toRate);
}

/**
 * Formats minor units into a localized currency string.
 */
export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode,
  options?: { compact?: boolean; showSign?: boolean }
): string {
  const major = amountMinor / 100;
  const locale = CURRENCY_META[currency]?.locale || "en-US";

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
  const cleaned = value.trim().replace(/\s+/g, "").replace(/[^0-9.,+-]/g, "");
  let normalized = cleaned;
  // Treat comma-grouped integers like "1,234" or "1,234,567" as US thousands separators
  if (/^[+-]?\d{1,3}(,\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/,/g, "");
  } else {
    // Handle European comma decimal if no dot or comma comes after dot
    const lastComma = cleaned.lastIndexOf(",");
    const lastDot = cleaned.lastIndexOf(".");
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = cleaned.replace(/,/g, "");
    }
  }
  const num = Number.parseFloat(normalized.replace(/[^0-9.-]/g, ""));
  if (Number.isNaN(num)) return 0;
  return Math.round(num * 100);
}
