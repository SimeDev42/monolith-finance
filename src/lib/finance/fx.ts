import { db, fxRates } from "@/db";
import {
  DEFAULT_FX_RATES,
  SUPPORTED_CURRENCIES,
  type CurrencyCode,
  type FxRatesMap,
} from "./currency";

const NON_EUR_CURRENCIES = SUPPORTED_CURRENCIES.filter((c) => c !== "EUR") as Exclude<
  CurrencyCode,
  "EUR"
>[];

export async function getFxRates(): Promise<{ rates: FxRatesMap; updatedAt: string }> {
  const rows = await db.select().from(fxRates);
  const byPair = new Map(rows.map((r) => [r.pair, r]));
  const rates: FxRatesMap = { ...DEFAULT_FX_RATES };
  let latestUpdated = "";

  const now = new Date().toISOString();
  const missingInserts: { pair: string; rate: number; updatedAt: string }[] = [];

  for (const curr of NON_EUR_CURRENCIES) {
    const pair = `EUR_${curr}`;
    const existing = byPair.get(pair);
    if (existing && typeof existing.rate === "number" && existing.rate > 0) {
      rates[curr] = existing.rate;
      if (existing.updatedAt > latestUpdated) latestUpdated = existing.updatedAt;
    } else {
      missingInserts.push({ pair, rate: DEFAULT_FX_RATES[curr], updatedAt: now });
    }
  }

  if (missingInserts.length > 0) {
    await db.insert(fxRates).values(missingInserts).onConflictDoNothing();
  }

  return { rates, updatedAt: latestUpdated || now };
}

export async function refreshFxRates(): Promise<{ rates: FxRatesMap; updatedAt: string }> {
  try {
    const targets = NON_EUR_CURRENCIES.join(",");
    const res = await fetch(`https://api.frankfurter.app/latest?from=EUR&to=${targets}`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
    const data = (await res.json()) as { rates?: Partial<Record<CurrencyCode, number>> };
    const apiRates = data?.rates;
    if (apiRates && typeof apiRates === "object") {
      const now = new Date().toISOString();
      for (const curr of NON_EUR_CURRENCIES) {
        const rate = apiRates[curr];
        if (typeof rate === "number" && Number.isFinite(rate) && rate > 0 && rate < 10000) {
          const pair = `EUR_${curr}`;
          await db
            .insert(fxRates)
            .values({ pair, rate, updatedAt: now })
            .onConflictDoUpdate({
              target: fxRates.pair,
              set: { rate, updatedAt: now },
            });
        }
      }
    }
  } catch {
    // Fall back to existing stored rates or defaults
  }
  return getFxRates();
}

export async function getEurDkkRate(): Promise<{ rate: number; updatedAt: string }> {
  const { rates, updatedAt } = await getFxRates();
  return { rate: rates.DKK, updatedAt };
}

export async function refreshEurDkkRate(): Promise<{ rate: number; updatedAt: string }> {
  const { rates, updatedAt } = await refreshFxRates();
  return { rate: rates.DKK, updatedAt };
}
