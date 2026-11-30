import { NextResponse, type NextRequest } from "next/server";
import {
  db,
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
} from "@/db";
import { seedReferenceData } from "@/db/seed";
import { eq } from "drizzle-orm";
import { getEurDkkRate, refreshEurDkkRate } from "@/lib/finance/fx";
import { getEnableBankingConfig } from "@/lib/enable-banking/auth";
import { setDashboardPassword } from "@/lib/auth/password";

export async function GET(request: NextRequest) {
  const pref = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "display_currency"))
    .get();
  const fx = await getEurDkkRate();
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
        "Content-Disposition": `attachment; filename="finance-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  }

  return NextResponse.json({
    displayCurrency: pref?.value === "EUR" ? "EUR" : "DKK",
    fx,
    enableBanking: {
      configured: eb.isConfigured,
      baseUrl: eb.baseUrl,
      hasAppId: Boolean(eb.appId),
    },
    envPasswordLocked: Boolean(process.env.DASHBOARD_PASSWORD),
  });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const action = body?.action;

  if (action === "set_currency") {
    const currency = body.currency === "EUR" ? "EUR" : "DKK";
    await db
      .insert(appSettings)
      .values({ key: "display_currency", value: currency })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: currency } });
    return NextResponse.json({ displayCurrency: currency });
  }

  if (action === "refresh_fx") {
    const fx = await refreshEurDkkRate();
    return NextResponse.json({ fx });
  }

  if (action === "change_password") {
    if (process.env.DASHBOARD_PASSWORD) {
      return NextResponse.json(
        { error: "Password is managed by DASHBOARD_PASSWORD in .env.local" },
        { status: 400 }
      );
    }
    const newPass = String(body.password || "");
    if (newPass.length < 4) {
      return NextResponse.json({ error: "Password must be at least 4 characters" }, { status: 400 });
    }
    await setDashboardPassword(newPass);
    return NextResponse.json({ ok: true });
  }

  if (action === "clear_data") {
    await db.delete(transactions);
    await db.delete(holdings);
    await db.delete(goals);
    await db.delete(recurringItems);
    await db.delete(budgets);
    await db.delete(categorizationRules);
    await db.delete(accounts);
    await db.delete(bankConnections);
    await db.delete(categories);
    await db.delete(netWorthSnapshots);
    await seedReferenceData();
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
