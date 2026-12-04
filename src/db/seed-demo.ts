import { count } from "drizzle-orm";
import {
  accounts,
  budgets,
  categories,
  db,
  documents,
  goals,
  holdings,
  netWorthSnapshots,
  recurringItems,
  sqlite,
  transactions,
} from "./index";
import { ensureSeeded } from "./seed";
import { sha256Hex } from "@/lib/documents/redact";
import { shiftYearMonth } from "@/lib/finance/period";
import { recordDailyNetWorthSnapshot } from "@/lib/enable-banking/sync";

export interface DemoSeedResult {
  seeded: boolean;
  reason?: string;
  counts: {
    accounts: number;
    transactions: number;
    budgets: number;
    recurring: number;
    goals: number;
    holdings: number;
    documents: number;
  };
}

/**
 * Populates the workspace with synthetic multi-currency sample data so first-time
 * open-source users can explore Overview, Money Flow, Budgets, Wealth, and the Vault.
 * Refuses to insert if accounts already exist unless `force` is true.
 */
export async function seedDemoWorkspace(options?: {
  force?: boolean;
}): Promise<DemoSeedResult> {
  await ensureSeeded();

  const [{ value: existingAccounts }] = await db.select({ value: count() }).from(accounts);
  if (existingAccounts > 0 && !options?.force) {
    return {
      seeded: false,
      reason: "Accounts already exist in database.",
      counts: {
        accounts: existingAccounts,
        transactions: 0,
        budgets: 0,
        recurring: 0,
        goals: 0,
        holdings: 0,
        documents: 0,
      },
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const thisMonth = nowIso.slice(0, 7);
  const prevMonth = shiftYearMonth(thisMonth, -1);

  const allCats = await db.select().from(categories);
  const catBySlug = new Map(allCats.map((c) => [c.slug, c.id]));

  const counts = {
    accounts: 0,
    transactions: 0,
    budgets: 0,
    recurring: 0,
    goals: 0,
    holdings: 0,
    documents: 0,
  };

  sqlite.transaction(() => {
    const insertedAccounts = db
      .insert(accounts)
      .values([
        {
          name: "Main Checking",
          institution: "Monolith Bank EU",
          country: "DE",
          type: "checking",
          flowRole: "operating",
          currency: "EUR",
          balance: 485000,
          availableBalance: 485000,
          isManual: true,
          updatedAt: nowIso,
        },
        {
          name: "Emergency Cushion",
          institution: "Vault Savings",
          country: "GB",
          type: "savings",
          flowRole: "cushion",
          currency: "GBP",
          balance: 620000,
          availableBalance: 620000,
          isManual: true,
          updatedAt: nowIso,
        },
        {
          name: "Global ETF Portfolio",
          institution: "Brokerage Direct",
          country: "IE",
          type: "investment",
          flowRole: "investment",
          currency: "EUR",
          balance: 1845000,
          availableBalance: 1845000,
          isManual: true,
          updatedAt: nowIso,
        },
        {
          name: "USD Travel & SaaS Card",
          institution: "Borderless Card",
          country: "US",
          type: "checking",
          flowRole: "operating",
          currency: "USD",
          balance: 112000,
          availableBalance: 112000,
          isManual: true,
          updatedAt: nowIso,
        },
      ])
      .returning()
      .all();

    counts.accounts = insertedAccounts.length;
    const [checking, cushion, broker, usdCard] = insertedAccounts;

    const txRows = [
      // Previous month
      { accountId: checking.id, categoryId: catBySlug.get("salary") ?? null, amount: 345000, currency: "EUR" as const, bookingDate: `${prevMonth}-02`, merchant: "Northwind Tech Payroll", description: "Monthly salary payout", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("su-grants") ?? null, amount: 32000, currency: "EUR" as const, bookingDate: `${prevMonth}-04`, merchant: "Education Grant Office", description: "Monthly study stipend", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("rent") ?? null, amount: -105000, currency: "EUR" as const, bookingDate: `${prevMonth}-03`, merchant: "City Residence Management", description: "Monthly apartment rent", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("utilities") ?? null, amount: -8900, currency: "EUR" as const, bookingDate: `${prevMonth}-06`, merchant: "GreenGrid Energy", description: "Monthly electricity bill", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("groceries") ?? null, amount: -9450, currency: "EUR" as const, bookingDate: `${prevMonth}-08`, merchant: "Aldi Market", description: "Weekly groceries", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("groceries") ?? null, amount: -11200, currency: "EUR" as const, bookingDate: `${prevMonth}-18`, merchant: "Coop Supermarket", description: "Groceries & household", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("subscriptions") ?? null, amount: -1699, currency: "EUR" as const, bookingDate: `${prevMonth}-11`, merchant: "Spotify Duo", description: "Music subscription", isTransfer: false, createdAt: nowIso },
      { accountId: usdCard.id, categoryId: catBySlug.get("subscriptions") ?? null, amount: -2000, currency: "USD" as const, bookingDate: `${prevMonth}-14`, merchant: "OpenAI", description: "ChatGPT subscription", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("dining") ?? null, amount: -4850, currency: "EUR" as const, bookingDate: `${prevMonth}-20`, merchant: "Cornerstone Bistro", description: "Dinner with friends", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("transport") ?? null, amount: -4900, currency: "EUR" as const, bookingDate: `${prevMonth}-10`, merchant: "City Transit Pass", description: "Monthly metro & rail", isTransfer: false, createdAt: nowIso },

      // Current month
      { accountId: checking.id, categoryId: catBySlug.get("salary") ?? null, amount: 345000, currency: "EUR" as const, bookingDate: `${thisMonth}-02`, merchant: "Northwind Tech Payroll", description: "Monthly salary payout", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("su-grants") ?? null, amount: 32000, currency: "EUR" as const, bookingDate: `${thisMonth}-04`, merchant: "Education Grant Office", description: "Monthly study stipend", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("rent") ?? null, amount: -105000, currency: "EUR" as const, bookingDate: `${thisMonth}-03`, merchant: "City Residence Management", description: "Monthly apartment rent", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("utilities") ?? null, amount: -8400, currency: "EUR" as const, bookingDate: `${thisMonth}-05`, merchant: "GreenGrid Energy", description: "Monthly electricity bill", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("utilities") ?? null, amount: -2999, currency: "EUR" as const, bookingDate: `${thisMonth}-07`, merchant: "FiberNet Telecom", description: "Fiber internet", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("groceries") ?? null, amount: -8740, currency: "EUR" as const, bookingDate: `${thisMonth}-06`, merchant: "Aldi Market", description: "Weekly groceries", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("groceries") ?? null, amount: -10320, currency: "EUR" as const, bookingDate: `${thisMonth}-13`, merchant: "Coop Supermarket", description: "Produce & staples", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("dining") ?? null, amount: -1480, currency: "EUR" as const, bookingDate: `${thisMonth}-09`, merchant: "Roastery Coffee", description: "Espresso & pastry", isTransfer: false, createdAt: nowIso },
      { accountId: usdCard.id, categoryId: catBySlug.get("dining") ?? null, amount: -3600, currency: "USD" as const, bookingDate: `${thisMonth}-11`, merchant: "Harbor Ramen", description: "Lunch", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("subscriptions") ?? null, amount: -1699, currency: "EUR" as const, bookingDate: `${thisMonth}-11`, merchant: "Spotify Duo", description: "Music subscription", isTransfer: false, createdAt: nowIso },
      { accountId: usdCard.id, categoryId: catBySlug.get("subscriptions") ?? null, amount: -2000, currency: "USD" as const, bookingDate: `${thisMonth}-14`, merchant: "OpenAI", description: "ChatGPT subscription", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("transport") ?? null, amount: -4900, currency: "EUR" as const, bookingDate: `${thisMonth}-08`, merchant: "City Transit Pass", description: "Monthly metro & rail", isTransfer: false, createdAt: nowIso },
      { accountId: checking.id, categoryId: catBySlug.get("shopping") ?? null, amount: -12900, currency: "EUR" as const, bookingDate: `${thisMonth}-15`, merchant: "Nordic Gear Co", description: "Running shoes", isTransfer: false, createdAt: nowIso },

      // Internal savings & investment transfers
      { accountId: checking.id, categoryId: catBySlug.get("transfer") ?? null, amount: -50000, currency: "EUR" as const, bookingDate: `${thisMonth}-05`, merchant: "Transfer to ETF Portfolio", description: "Monthly DCA", isTransfer: true, createdAt: nowIso },
      { accountId: broker.id, categoryId: catBySlug.get("transfer") ?? null, amount: 50000, currency: "EUR" as const, bookingDate: `${thisMonth}-05`, merchant: "Deposit from Main Checking", description: "Monthly DCA", isTransfer: true, createdAt: nowIso },
      { accountId: cushion.id, categoryId: catBySlug.get("transfer") ?? null, amount: 25000, currency: "GBP" as const, bookingDate: `${thisMonth}-06`, merchant: "Cushion Top-Up", description: "Emergency savings", isTransfer: true, createdAt: nowIso },
      { accountId: cushion.id, categoryId: catBySlug.get("transfer") ?? null, amount: 420, currency: "GBP" as const, bookingDate: `${thisMonth}-12`, merchant: "Spare-Change Roundup", description: "Card roundup", isTransfer: true, createdAt: nowIso },
    ];

    db.insert(transactions).values(txRows).run();
    counts.transactions = txRows.length;

    const budgetRows = [
      { categoryId: catBySlug.get("groceries")!, monthlyLimit: 35000, currency: "EUR" as const, rolloverEnabled: true, alertThresholdPct: 80 },
      { categoryId: catBySlug.get("dining")!, monthlyLimit: 20000, currency: "EUR" as const, rolloverEnabled: false, alertThresholdPct: 80 },
      { categoryId: catBySlug.get("transport")!, monthlyLimit: 10000, currency: "EUR" as const, rolloverEnabled: false, alertThresholdPct: 80 },
      { categoryId: catBySlug.get("shopping")!, monthlyLimit: 25000, currency: "EUR" as const, rolloverEnabled: true, alertThresholdPct: 85 },
    ].filter((b) => Boolean(b.categoryId));

    if (budgetRows.length > 0) {
      db.insert(budgets).values(budgetRows).onConflictDoNothing().run();
      counts.budgets = budgetRows.length;
    }

    const recurringRows = [
      { name: "Apartment Rent", accountId: checking.id, categoryId: catBySlug.get("rent") ?? null, amount: -105000, currency: "EUR" as const, cadence: "monthly" as const, nextDueDate: `${shiftYearMonth(thisMonth, 1)}-03`, type: "bill" as const, isAutoDetected: false, isActive: true },
      { name: "GreenGrid Energy", accountId: checking.id, categoryId: catBySlug.get("utilities") ?? null, amount: -8500, currency: "EUR" as const, cadence: "monthly" as const, nextDueDate: `${shiftYearMonth(thisMonth, 1)}-05`, type: "bill" as const, isAutoDetected: false, isActive: true },
      { name: "Spotify Duo", accountId: checking.id, categoryId: catBySlug.get("subscriptions") ?? null, amount: -1699, currency: "EUR" as const, cadence: "monthly" as const, nextDueDate: `${shiftYearMonth(thisMonth, 1)}-11`, type: "subscription" as const, isAutoDetected: false, isActive: true },
      { name: "Monthly Salary", accountId: checking.id, categoryId: catBySlug.get("salary") ?? null, amount: 345000, currency: "EUR" as const, cadence: "monthly" as const, nextDueDate: `${shiftYearMonth(thisMonth, 1)}-02`, type: "income" as const, isAutoDetected: false, isActive: true },
    ];
    db.insert(recurringItems).values(recurringRows).run();
    counts.recurring = recurringRows.length;

    const goalRows = [
      { name: "6-Month Emergency Cushion", type: "savings" as const, targetAmount: 1000000, currentAmount: 620000, currency: "GBP" as const, targetDate: null, linkedAccountId: cushion.id },
      { name: "Summer Travel Fund", type: "savings" as const, targetAmount: 250000, currentAmount: 112000, currency: "USD" as const, targetDate: null, linkedAccountId: usdCard.id },
    ];
    db.insert(goals).values(goalRows).run();
    counts.goals = goalRows.length;

    const holdingRows = [
      { accountId: broker.id, symbol: "VWCE.DE", name: "Vanguard FTSE All-World UCITS ETF", assetClass: "etf" as const, quantity: 95, costBasis: 10850, currentPrice: 12940, currency: "EUR" as const, updatedAt: nowIso },
      { accountId: broker.id, symbol: "EUNL.DE", name: "iShares Core MSCI World UCITS ETF", assetClass: "etf" as const, quantity: 62, costBasis: 8420, currentPrice: 9930, currency: "EUR" as const, updatedAt: nowIso },
    ];
    db.insert(holdings).values(holdingRows).run();
    counts.holdings = holdingRows.length;

    const sampleMarkdown = [
      "# Monthly Payslip Summary",
      "",
      "- **Employer:** `[EMPLOYER]`",
      `- **Period:** ${thisMonth}`,
      "- **Gross Pay:** 4,600.00 EUR",
      "- **Income Tax & Social:** -1,150.00 EUR",
      "- **Net Payout:** 3,450.00 EUR",
    ].join("\n");

    const sampleStructured = JSON.stringify({
      englishTitle: `Sample Payslip (${thisMonth})`,
      docType: "paycheck",
      period: thisMonth,
      currency: "EUR",
      summary: "Anonymized sample payslip showing gross-to-net salary breakdown.",
      templateFields: {
        employer: "[EMPLOYER]",
        grossPay: 4600,
        taxWithheld: 1150,
        netPay: 3450,
      },
      extraFacts: [],
      keyFigures: [
        { label: "Gross Pay", value: "4,600.00 EUR", amount: 4600, currency: "EUR" },
        { label: "Net Pay", value: "3,450.00 EUR", amount: 3450, currency: "EUR" },
      ],
      lineItems: [],
      notes: ["Sample Vault document generated with synthetic placeholders."],
    });

    const approvedHash = sha256Hex(`${sampleMarkdown}\n${sampleStructured}`);
    db.insert(documents)
      .values({
        title: `Sample Payslip (${thisMonth})`,
        docType: "paycheck",
        periodMonth: thisMonth,
        originalFilename: "sample-payslip.pdf",
        extractedText: sampleMarkdown,
        deterministicText: sampleMarkdown,
        redactedMarkdown: sampleMarkdown,
        structuredData: sampleStructured,
        redactionLog: JSON.stringify([{ type: "EMPLOYER", placeholder: "[EMPLOYER]", count: 1 }]),
        approvedMarkdown: sampleMarkdown,
        approvedStructuredData: sampleStructured,
        approvedHash,
        approvedAt: nowIso,
        status: "approved",
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run();
    counts.documents = 1;

    // Seed 3 months of net worth trend history
    const m2 = shiftYearMonth(thisMonth, -2);
    const snapshots = [
      { date: `${m2}-28`, totalAssetsEur: 2810000, totalLiabilitiesEur: 0, netWorthEur: 2810000 },
      { date: `${prevMonth}-28`, totalAssetsEur: 2985000, totalLiabilitiesEur: 0, netWorthEur: 2985000 },
    ];
    db.insert(netWorthSnapshots).values(snapshots).onConflictDoNothing().run();
  })();

  await recordDailyNetWorthSnapshot();

  return { seeded: true, counts };
}
