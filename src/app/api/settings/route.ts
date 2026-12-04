import { NextResponse, type NextRequest } from "next/server";
import {
  db,
  sqlite,
  appSettings,
  accounts,
  transactions,
  budgets,
  recurringItems,
  holdings,
  goals,
  categories,
  categorizationRules,
  netWorthSnapshots,
  bankConnections,
  merchantMemory,
  dismissedSuggestions,
  txSuggestions,
  documents,
  documentAnalyses,
  financialActions,
} from "@/db";
import { seedReferenceData } from "@/db/seed";
import { eq } from "drizzle-orm";
import { isCurrencyCode, type CurrencyCode } from "@/lib/finance/currency";
import { getFxRates, refreshFxRates } from "@/lib/finance/fx";
import { getEnableBankingConfig } from "@/lib/enable-banking/auth";
import {
  ensureAutoSyncSchedulerStarted,
  getAutoSyncConfig,
  saveAutoSyncConfig,
} from "@/lib/enable-banking/auto-sync";
import {
  hashPasswordAsync,
  rotateSessionVersionInTx,
  upsertPasswordHashInTx,
  verifyDashboardPassword,
} from "@/lib/auth/password";
import { SESSION_COOKIE_NAME, signSessionToken } from "@/lib/auth/session";
import { isVaultUnlocked, rewrapVaultKey } from "@/lib/security/vault";

export async function GET(request: NextRequest) {
  ensureAutoSyncSchedulerStarted();
  const [pref, secPref, fx, bankAutoSync] = await Promise.all([
    db.select().from(appSettings).where(eq(appSettings.key, "display_currency")).get(),
    db.select().from(appSettings).where(eq(appSettings.key, "secondary_currency")).get(),
    getFxRates(),
    getAutoSyncConfig(),
  ]);
  const eb = getEnableBankingConfig();

  if (request.nextUrl.searchParams.get("export") === "json") {
    const dump = {
      exportedAt: new Date().toISOString(),
      accounts: await db.select().from(accounts),
      categories: await db.select().from(categories),
      transactions: await db.select().from(transactions),
      budgets: await db.select().from(budgets),
      recurringItems: await db.select().from(recurringItems),
      holdings: await db.select().from(holdings),
      goals: await db.select().from(goals),
      categorizationRules: await db.select().from(categorizationRules),
    };
    return new NextResponse(JSON.stringify(dump, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="monolith-backup-${new Date().toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "no-store, private",
      },
    });
  }

  const displayCurrency: CurrencyCode = isCurrencyCode(pref?.value) ? pref.value : "EUR";
  const defaultSecondary: CurrencyCode = displayCurrency === "DKK" ? "EUR" : "USD";
  const secondaryCurrency: CurrencyCode = isCurrencyCode(secPref?.value)
    ? secPref.value
    : defaultSecondary;

  return NextResponse.json({
    displayCurrency,
    secondaryCurrency,
    fx: { rate: fx.rates.DKK, updatedAt: fx.updatedAt },
    fxRates: fx.rates,
    enableBanking: {
      configured: eb.isConfigured,
      baseUrl: eb.baseUrl,
      hasAppId: Boolean(eb.appId),
    },
    bankAutoSync,
    envPasswordLocked: Boolean(process.env.DASHBOARD_PASSWORD),
    vaultEncrypted: isVaultUnlocked(),
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const action = body?.action;

  if (action === "set_currency") {
    if (!isCurrencyCode(body.currency)) {
      return NextResponse.json({ error: "Unsupported currency" }, { status: 400 });
    }
    await db
      .insert(appSettings)
      .values({ key: "display_currency", value: body.currency })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: body.currency } });
    return NextResponse.json({ displayCurrency: body.currency });
  }

  if (action === "set_secondary_currency") {
    if (!isCurrencyCode(body.currency)) {
      return NextResponse.json({ error: "Unsupported currency" }, { status: 400 });
    }
    await db
      .insert(appSettings)
      .values({ key: "secondary_currency", value: body.currency })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: body.currency } });
    return NextResponse.json({ secondaryCurrency: body.currency });
  }

  if (action === "set_bank_auto_sync") {
    if (body.enabled !== undefined && typeof body.enabled !== "boolean") {
      return NextResponse.json({ error: "Invalid auto-sync toggle" }, { status: 400 });
    }
    let parsedInterval: number | undefined;
    if (body.intervalMinutes !== undefined) {
      const n = Number(body.intervalMinutes);
      if (!Number.isFinite(n)) {
        return NextResponse.json({ error: "Invalid sync frequency" }, { status: 400 });
      }
      parsedInterval = n;
    }
    const bankAutoSync = await saveAutoSyncConfig({
      enabled: body.enabled,
      intervalMinutes: parsedInterval,
    });
    ensureAutoSyncSchedulerStarted();
    return NextResponse.json({ bankAutoSync });
  }

  if (action === "refresh_fx") {
    const fx = await refreshFxRates();
    return NextResponse.json({
      fx: { rate: fx.rates.DKK, updatedAt: fx.updatedAt },
      fxRates: fx.rates,
    });
  }

  if (action === "change_password") {
    if (process.env.DASHBOARD_PASSWORD) {
      return NextResponse.json(
        { error: "Password is managed by DASHBOARD_PASSWORD in .env.local" },
        { status: 400 }
      );
    }
    if (!isVaultUnlocked()) {
      return NextResponse.json(
        { error: "Database vault is locked. Sign in again to unlock before changing password." },
        { status: 423 }
      );
    }
    const currentPass = String(body.currentPassword || "");
    if (!currentPass) {
      return NextResponse.json(
        { error: "Current password is required" },
        { status: 400 }
      );
    }
    const validCurrent = await verifyDashboardPassword(currentPass);
    if (!validCurrent) {
      return NextResponse.json(
        { error: "Current password is incorrect" },
        { status: 401 }
      );
    }
    const newPass = String(body.password || "");
    if (newPass.length < 8) {
      return NextResponse.json(
        { error: "New password must be at least 8 characters" },
        { status: 400 }
      );
    }

    const newHash = await hashPasswordAsync(newPass);
    let nextSessionVersion = "";
    await rewrapVaultKey(newPass, sqlite, (txDb) => {
      upsertPasswordHashInTx(txDb, newHash);
      nextSessionVersion = rotateSessionVersionInTx(txDb);
    });

    const freshToken = await signSessionToken(nextSessionVersion);
    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.nextUrl.protocol === "https:";
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE_NAME, freshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return res;
  }

  if (action === "clear_data") {
    if (body?.confirm !== "DELETE") {
      return NextResponse.json(
        { error: "Confirmation keyword DELETE is required to wipe all financial data" },
        { status: 400 }
      );
    }
    sqlite.transaction(() => {
      db.delete(financialActions).run();
      db.delete(documentAnalyses).run();
      db.delete(documents).run();
      db.delete(txSuggestions).run();
      db.delete(merchantMemory).run();
      db.delete(dismissedSuggestions).run();
      db.delete(transactions).run();
      db.delete(holdings).run();
      db.delete(goals).run();
      db.delete(recurringItems).run();
      db.delete(budgets).run();
      db.delete(categorizationRules).run();
      db.delete(accounts).run();
      db.delete(bankConnections).run();
      db.delete(categories).run();
      db.delete(netWorthSnapshots).run();
    })();
    await seedReferenceData();
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
