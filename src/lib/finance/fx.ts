import { db, fxRates } from "@/db";
import { eq } from "drizzle-orm";
import { DEFAULT_EUR_DKK_RATE } from "./currency";

export async function getEurDkkRate(): Promise<{ rate: number; updatedAt: string }> {
  const row = await db.select().from(fxRates).where(eq(fxRates.pair, "EUR_DKK")).get();
  if (row) {
    return { rate: row.rate, updatedAt: row.updatedAt };
  }
  const now = new Date().toISOString();
  await db
    .insert(fxRates)
    .values({ pair: "EUR_DKK", rate: DEFAULT_EUR_DKK_RATE, updatedAt: now })
    .onConflictDoNothing();
  return { rate: DEFAULT_EUR_DKK_RATE, updatedAt: now };
}

export async function refreshEurDkkRate(): Promise<{ rate: number; updatedAt: string }> {
  try {
    const res = await fetch("https://api.frankfurter.app/latest?from=EUR&to=DKK", {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
    const data = (await res.json()) as { rates?: { DKK?: number } };
    const rate = data?.rates?.DKK;
    if (typeof rate === "number" && rate > 5 && rate < 10) {
      const now = new Date().toISOString();
      await db
        .insert(fxRates)
        .values({ pair: "EUR_DKK", rate, updatedAt: now })
        .onConflictDoUpdate({
          target: fxRates.pair,
          set: { rate, updatedAt: now },
        });
      return { rate, updatedAt: now };
    }
  } catch {
    // Fall back to existing stored rate or ERM II parity
  }
  return getEurDkkRate();
}
