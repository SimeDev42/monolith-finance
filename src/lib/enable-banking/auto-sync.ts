import { db, appSettings, bankConnections } from "@/db";
import { eq, inArray } from "drizzle-orm";
import { isVaultUnlocked } from "@/lib/security/vault";
import {
  getSaxoPublicStatus,
  getValidSaxoAccessToken,
  syncSaxoPortfolio,
} from "@/lib/saxo/sync";
import { syncBankConnection } from "./sync";

export const MIN_AUTO_SYNC_MINUTES = 15;
export const MAX_AUTO_SYNC_MINUTES = 10080; // 7 days
export const DEFAULT_AUTO_SYNC_MINUTES = 360; // 6 hours
export const AUTO_SYNC_PRESETS = [15, 30, 60, 180, 360, 720, 1440] as const;

const KEY_ENABLED = "bank_auto_sync_enabled";
const KEY_INTERVAL_MIN = "bank_auto_sync_interval_min";
const KEY_LAST_RUN_AT = "bank_auto_sync_last_run_at";
const KEY_LAST_RESULT = "bank_auto_sync_last_result";

export interface AutoSyncLastResult {
  ranAt: string;
  syncedConnections: number;
  expiredConnections: number;
  newTransactions: number;
  saxoSyncedAccounts?: number;
  saxoSyncedPositions?: number;
  errors: string[];
}

export interface AutoSyncConfig {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastResult: AutoSyncLastResult | null;
}

const globalForAutoSync = globalThis as unknown as {
  __monolithAutoSyncTimer?: ReturnType<typeof setInterval>;
  __monolithAutoSyncRunning?: boolean;
};

export function normalizeAutoSyncInterval(value: unknown): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_AUTO_SYNC_MINUTES;
  return Math.min(
    MAX_AUTO_SYNC_MINUTES,
    Math.max(MIN_AUTO_SYNC_MINUTES, Math.round(num))
  );
}

export function computeNextAutoSyncAt(
  enabled: boolean,
  intervalMinutes: number,
  lastRunAt: string | null,
  nowMs = Date.now()
): string | null {
  if (!enabled) return null;
  const intervalMs = normalizeAutoSyncInterval(intervalMinutes) * 60_000;
  if (lastRunAt) {
    const lastMs = Date.parse(lastRunAt);
    if (Number.isFinite(lastMs)) {
      return new Date(Math.max(nowMs, lastMs + intervalMs)).toISOString();
    }
  }
  return new Date(nowMs + 60_000).toISOString();
}

export function isAutoSyncDue(
  enabled: boolean,
  intervalMinutes: number,
  lastRunAt: string | null,
  nowMs = Date.now()
): boolean {
  if (!enabled) return false;
  if (!lastRunAt) return true;
  const lastMs = Date.parse(lastRunAt);
  if (!Number.isFinite(lastMs)) return true;
  const intervalMs = normalizeAutoSyncInterval(intervalMinutes) * 60_000;
  return nowMs - lastMs >= intervalMs;
}

async function upsertSetting(key: string, value: string): Promise<void> {
  await db
    .insert(appSettings)
    .values({ key, value })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value },
    });
}

export async function getAutoSyncConfig(): Promise<AutoSyncConfig> {
  const rows = await db
    .select()
    .from(appSettings)
    .where(inArray(appSettings.key, [KEY_ENABLED, KEY_INTERVAL_MIN, KEY_LAST_RUN_AT, KEY_LAST_RESULT]));
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const enabled = map.get(KEY_ENABLED) === "true";
  const intervalMinutes = normalizeAutoSyncInterval(map.get(KEY_INTERVAL_MIN));
  const lastRunAt = map.get(KEY_LAST_RUN_AT) || null;

  let lastResult: AutoSyncLastResult | null = null;
  const rawResult = map.get(KEY_LAST_RESULT);
  if (rawResult) {
    try {
      lastResult = JSON.parse(rawResult) as AutoSyncLastResult;
    } catch {
      lastResult = null;
    }
  }

  return {
    enabled,
    intervalMinutes,
    lastRunAt,
    nextRunAt: computeNextAutoSyncAt(enabled, intervalMinutes, lastRunAt),
    lastResult,
  };
}

export async function saveAutoSyncConfig(input: {
  enabled?: boolean;
  intervalMinutes?: number;
}): Promise<AutoSyncConfig> {
  if (typeof input.enabled === "boolean") {
    await upsertSetting(KEY_ENABLED, input.enabled ? "true" : "false");
  }
  if (input.intervalMinutes !== undefined) {
    const normalized = normalizeAutoSyncInterval(input.intervalMinutes);
    await upsertSetting(KEY_INTERVAL_MIN, String(normalized));
  }
  return getAutoSyncConfig();
}

export async function syncAllActiveConnections(connectionId?: number | null) {
  const targetConnections = connectionId
    ? await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId))
    : await db.select().from(bankConnections).where(eq(bankConnections.status, "active"));

  if (targetConnections.length === 0) {
    return {
      totalTargets: 0,
      syncedConnections: 0,
      expiredConnections: 0,
      newTransactions: 0,
      errors: [] as string[],
    };
  }

  let newTransactions = 0;
  let syncedConnections = 0;
  let expiredConnections = 0;
  const errors: string[] = [];

  for (const conn of targetConnections) {
    try {
      const res = await syncBankConnection(conn.id);
      if (res.expired) {
        expiredConnections++;
        errors.push(`${conn.aspspName}: Consent expired`);
      } else {
        syncedConnections++;
        newTransactions += res.newTransactions;
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Sync failed";
      errors.push(`${conn.aspspName}: ${msg}`);
      await db
        .update(bankConnections)
        .set({ lastError: msg })
        .where(eq(bankConnections.id, conn.id));
    }
  }

  return {
    totalTargets: targetConnections.length,
    syncedConnections,
    expiredConnections,
    newTransactions,
    errors,
  };
}

export async function runAutoSyncTick(): Promise<void> {
  if (globalForAutoSync.__monolithAutoSyncRunning || !isVaultUnlocked()) {
    return;
  }

  const cfg = await getAutoSyncConfig();
  if (!cfg.enabled) {
    return;
  }

  const saxoStatus = await getSaxoPublicStatus().catch(() => null);
  const saxoReady = Boolean(saxoStatus?.connected && !saxoStatus.needsReauth);

  // Keep Saxo's sliding refresh token alive even when sync frequency is multi-hour
  if (saxoReady && saxoStatus) {
    const expMs = saxoStatus.accessExpiresAt ? Date.parse(saxoStatus.accessExpiresAt) : 0;
    if (!Number.isFinite(expMs) || Date.now() >= expMs - 5 * 60_000) {
      await getValidSaxoAccessToken().catch((err) => {
        console.error("[auto-sync] Saxo token keep-alive failed:", err);
      });
    }
  }

  if (!isAutoSyncDue(cfg.enabled, cfg.intervalMinutes, cfg.lastRunAt)) {
    return;
  }

  globalForAutoSync.__monolithAutoSyncRunning = true;
  try {
    const activeConns = await db
      .select({ id: bankConnections.id })
      .from(bankConnections)
      .where(eq(bankConnections.status, "active"));

    if (activeConns.length === 0 && !saxoReady) {
      return;
    }

    const ranAt = new Date().toISOString();
    let summary: AutoSyncLastResult = {
      ranAt,
      syncedConnections: 0,
      expiredConnections: 0,
      newTransactions: 0,
      errors: [],
    };

    if (activeConns.length > 0) {
      const res = await syncAllActiveConnections();
      summary = {
        ranAt,
        syncedConnections: res.syncedConnections,
        expiredConnections: res.expiredConnections,
        newTransactions: res.newTransactions,
        errors: res.errors,
      };
    }

    if (saxoReady) {
      try {
        const saxoRes = await syncSaxoPortfolio();
        summary.saxoSyncedAccounts = saxoRes.syncedAccounts;
        summary.saxoSyncedPositions = saxoRes.syncedPositions;
      } catch (saxoErr) {
        const msg = saxoErr instanceof Error ? saxoErr.message : "Sync failed";
        summary.errors.push(`Saxo: ${msg}`);
        console.error("[auto-sync] Background Saxo sync error:", saxoErr);
      }
    }

    await upsertSetting(KEY_LAST_RUN_AT, ranAt);
    await upsertSetting(KEY_LAST_RESULT, JSON.stringify(summary));
  } catch (err) {
    console.error("[auto-sync] Background bank sync error:", err);
  } finally {
    globalForAutoSync.__monolithAutoSyncRunning = false;
  }
}

export function ensureAutoSyncSchedulerStarted(): void {
  if (globalForAutoSync.__monolithAutoSyncTimer) return;

  const timer = setInterval(() => {
    void runAutoSyncTick();
  }, 60_000);
  timer.unref?.();
  globalForAutoSync.__monolithAutoSyncTimer = timer;

  const warmup = setTimeout(() => {
    void runAutoSyncTick();
  }, 15_000);
  warmup.unref?.();
}
