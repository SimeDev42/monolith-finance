import { db, sqlite, appSettings, accounts, holdings } from "@/db";
import { eq, inArray } from "drizzle-orm";
import { decryptField, encryptField, isVaultUnlocked } from "@/lib/security/vault";
import { isCurrencyCode, toMinorUnits, type CurrencyCode } from "@/lib/finance/currency";
import { recordDailyNetWorthSnapshot } from "@/lib/enable-banking/sync";
import {
  getSaxoAccountBalance,
  getSaxoAccounts,
  getSaxoClientBalance,
  getSaxoPositions,
  refreshSaxoToken,
  type SaxoTokenResponse,
} from "./client";
import { getSaxoConfig, mapSaxoAssetClass, type SaxoEnvironment } from "./config";

const SAXO_SETTINGS_KEY = "saxo_connection";
let activeSaxoSync = false;

interface StoredSaxoConnection {
  env: SaxoEnvironment;
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  accountCount: number;
  positionCount: number;
}

export interface SaxoPublicStatus {
  configured: boolean;
  configError: string | null;
  env: SaxoEnvironment;
  connected: boolean;
  needsReauth: boolean;
  accessExpiresAt: string | null;
  refreshExpiresAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
  accountCount: number;
  positionCount: number;
}

function normalizeCurrency(code?: string): CurrencyCode {
  const upper = code?.toUpperCase();
  return isCurrencyCode(upper) ? upper : "EUR";
}

async function readStoredConnection(): Promise<StoredSaxoConnection | null> {
  if (!isVaultUnlocked()) return null;
  const row = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, SAXO_SETTINGS_KEY))
    .get();
  if (!row) return null;

  try {
    const raw = decryptField(row.value);
    return JSON.parse(raw) as StoredSaxoConnection;
  } catch {
    return null;
  }
}

async function writeStoredConnection(conn: StoredSaxoConnection): Promise<void> {
  const encrypted = encryptField(JSON.stringify(conn));
  await db
    .insert(appSettings)
    .values({ key: SAXO_SETTINGS_KEY, value: encrypted })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value: encrypted },
    });
}

export async function saveSaxoTokens(
  tokens: SaxoTokenResponse,
  envOverride?: SaxoEnvironment
): Promise<void> {
  const cfg = getSaxoConfig();
  const existing = await readStoredConnection();
  const nowMs = Date.now();
  const accessExpiresAt = new Date(
    nowMs + Math.max(60, tokens.expires_in || 1200) * 1000
  ).toISOString();
  const refreshExpiresAt = tokens.refresh_token_expires_in
    ? new Date(nowMs + tokens.refresh_token_expires_in * 1000).toISOString()
    : existing?.refreshExpiresAt ?? null;

  await writeStoredConnection({
    env: envOverride ?? cfg.env,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || existing?.refreshToken || "",
    accessExpiresAt,
    refreshExpiresAt,
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    lastError: null,
    accountCount: existing?.accountCount ?? 0,
    positionCount: existing?.positionCount ?? 0,
  });
}

export async function disconnectSaxo(): Promise<void> {
  await db.delete(appSettings).where(eq(appSettings.key, SAXO_SETTINGS_KEY));
}

export async function getSaxoPublicStatus(): Promise<SaxoPublicStatus> {
  const cfg = getSaxoConfig();
  const stored = await readStoredConnection();
  if (!stored) {
    return {
      configured: cfg.isConfigured,
      configError: cfg.configError,
      env: cfg.env,
      connected: false,
      needsReauth: false,
      accessExpiresAt: null,
      refreshExpiresAt: null,
      lastSyncedAt: null,
      lastError: null,
      accountCount: 0,
      positionCount: 0,
    };
  }

  const refreshExpired =
    Boolean(stored.refreshExpiresAt) &&
    Date.parse(stored.refreshExpiresAt as string) <= Date.now();

  return {
    configured: cfg.isConfigured,
    configError: cfg.configError,
    env: stored.env || cfg.env,
    connected: true,
    needsReauth: refreshExpired || (!stored.refreshToken && Date.parse(stored.accessExpiresAt) <= Date.now()),
    accessExpiresAt: stored.accessExpiresAt,
    refreshExpiresAt: stored.refreshExpiresAt,
    lastSyncedAt: stored.lastSyncedAt,
    lastError: stored.lastError,
    accountCount: stored.accountCount,
    positionCount: stored.positionCount,
  };
}

export async function getValidSaxoAccessToken(): Promise<string> {
  const stored = await readStoredConnection();
  if (!stored) {
    throw new Error("Saxo Bank account is not connected.");
  }

  const accessExpMs = Date.parse(stored.accessExpiresAt);
  if (Number.isFinite(accessExpMs) && Date.now() < accessExpMs - 60_000) {
    return stored.accessToken;
  }

  if (!stored.refreshToken) {
    await writeStoredConnection({
      ...stored,
      lastError: "Saxo session expired. Please reconnect your Saxo account.",
    });
    throw new Error("Saxo session expired. Please reconnect your Saxo account.");
  }

  try {
    const refreshed = await refreshSaxoToken(stored.refreshToken);
    await saveSaxoTokens(refreshed, stored.env);
    return refreshed.access_token;
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "Saxo session expired. Please reconnect your Saxo account.";
    await writeStoredConnection({
      ...stored,
      lastError: msg,
    });
    throw new Error("Saxo session expired. Please reconnect your Saxo account.");
  }
}

export async function syncSaxoPortfolio(): Promise<{
  syncedAccounts: number;
  syncedPositions: number;
  alreadySyncing?: boolean;
}> {
  if (activeSaxoSync) {
    return { syncedAccounts: 0, syncedPositions: 0, alreadySyncing: true };
  }

  activeSaxoSync = true;
  try {
    const token = await getValidSaxoAccessToken();
    const [saxoAccountsRaw, positions] = await Promise.all([
      getSaxoAccounts(token),
      getSaxoPositions(token),
    ]);

    const saxoAccounts = saxoAccountsRaw.filter((a) => a.Active !== false);
    if (saxoAccounts.length === 0) {
      const current = await readStoredConnection();
      if (current) {
        await writeStoredConnection({
          ...current,
          lastSyncedAt: new Date().toISOString(),
          lastError: null,
          accountCount: 0,
          positionCount: 0,
        });
      }
      return { syncedAccounts: 0, syncedPositions: 0 };
    }

    const balancesByAccountKey = new Map<
      string,
      { totalMinor: number; cashMinor: number; currency: CurrencyCode }
    >();

    for (const acc of saxoAccounts) {
      let bal;
      try {
        bal = await getSaxoAccountBalance(token, acc.ClientKey, acc.AccountKey);
      } catch {
        bal = await getSaxoClientBalance(token);
      }
      const currency = normalizeCurrency(bal.Currency || acc.Currency);
      const totalVal = typeof bal.TotalValue === "number" ? bal.TotalValue : bal.CashBalance || 0;
      const cashVal = typeof bal.CashBalance === "number" ? bal.CashBalance : 0;
      balancesByAccountKey.set(acc.AccountKey, {
        totalMinor: toMinorUnits(totalVal),
        cashMinor: toMinorUnits(cashVal),
        currency,
      });
    }

    const now = new Date().toISOString();
    const syncedAccountIds: number[] = [];
    let syncedPositions = 0;

    sqlite.transaction(() => {
      const localIdBySaxoKey = new Map<string, number>();
      const currencyBySaxoKey = new Map<string, CurrencyCode>();

      for (const acc of saxoAccounts) {
        const bal = balancesByAccountKey.get(acc.AccountKey);
        const currency = bal?.currency ?? normalizeCurrency(acc.Currency);
        const externalId = `saxo:${acc.AccountKey}`;
        const displayName = acc.DisplayName?.trim() || `Saxo ${acc.AccountId}`;

        const [upserted] = db
          .insert(accounts)
          .values({
            connectionId: null,
            externalId,
            iban: null,
            name: displayName,
            institution: "Saxo Bank",
            country: "DK",
            type: "investment",
            flowRole: "investment",
            currency,
            balance: bal?.totalMinor ?? 0,
            availableBalance: bal?.cashMinor ?? 0,
            isManual: false,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: accounts.externalId,
            set: {
              name: displayName,
              institution: "Saxo Bank",
              type: "investment",
              flowRole: "investment",
              currency,
              balance: bal?.totalMinor ?? 0,
              availableBalance: bal?.cashMinor ?? 0,
              updatedAt: now,
            },
          })
          .returning({ id: accounts.id })
          .all();

        if (upserted) {
          syncedAccountIds.push(upserted.id);
          localIdBySaxoKey.set(acc.AccountKey, upserted.id);
          localIdBySaxoKey.set(acc.AccountId, upserted.id);
          currencyBySaxoKey.set(acc.AccountKey, currency);
          currencyBySaxoKey.set(acc.AccountId, currency);
        }
      }

      if (syncedAccountIds.length > 0) {
        db.delete(holdings)
          .where(inArray(holdings.accountId, syncedAccountIds))
          .run();
      }

      const fallbackAccId = syncedAccountIds[0];
      for (const pos of positions) {
        const quantity = Math.abs(Number(pos.PositionBase?.Amount || 0));
        if (!Number.isFinite(quantity) || quantity <= 0) continue;

        const keyRef = pos.PositionBase?.AccountKey || pos.PositionBase?.AccountId || "";
        const targetAccId = (keyRef && localIdBySaxoKey.get(keyRef)) || fallbackAccId;
        if (!targetAccId) continue;

        const accCurrency = (keyRef && currencyBySaxoKey.get(keyRef)) || "EUR";
        const posCurrency = normalizeCurrency(
          pos.DisplayAndFormat?.Currency || pos.PositionView?.ExposureCurrency || accCurrency
        );
        const symbol = (
          pos.DisplayAndFormat?.Symbol ||
          (pos.PositionBase?.Uic ? `UIC-${pos.PositionBase.Uic}` : "SAXO")
        ).toUpperCase();
        const name = pos.DisplayAndFormat?.Description?.trim() || symbol;
        const openPrice = Number(pos.PositionBase?.OpenPrice || 0);
        const costBasis = toMinorUnits(Number.isFinite(openPrice) ? openPrice : 0);

        const viewPrice = Number(pos.PositionView?.CurrentPrice || 0);
        const marketVal = Number(pos.PositionView?.MarketValue || 0);
        const currentPrice =
          Number.isFinite(viewPrice) && viewPrice > 0
            ? toMinorUnits(viewPrice)
            : Number.isFinite(marketVal) && marketVal !== 0
            ? toMinorUnits(Math.abs(marketVal) / quantity)
            : costBasis;

        db.insert(holdings)
          .values({
            accountId: targetAccId,
            symbol,
            name,
            assetClass: mapSaxoAssetClass(pos.PositionBase?.AssetType),
            quantity,
            costBasis,
            currentPrice,
            currency: posCurrency,
            updatedAt: now,
          })
          .run();
        syncedPositions++;
      }
    })();

    await recordDailyNetWorthSnapshot();

    const updatedConn = await readStoredConnection();
    if (updatedConn) {
      await writeStoredConnection({
        ...updatedConn,
        lastSyncedAt: now,
        lastError: null,
        accountCount: syncedAccountIds.length,
        positionCount: syncedPositions,
      });
    }

    return {
      syncedAccounts: syncedAccountIds.length,
      syncedPositions,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Saxo sync failed";
    const current = await readStoredConnection();
    if (current) {
      await writeStoredConnection({
        ...current,
        lastError: msg,
      });
    }
    throw err;
  } finally {
    activeSaxoSync = false;
  }
}
