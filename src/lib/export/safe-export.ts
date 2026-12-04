import { desc, eq, inArray } from "drizzle-orm";
import {
  accounts,
  appSettings,
  budgets,
  categories,
  categorizationRules,
  db,
  documents,
  fxRates,
  goals,
  holdings,
  merchantMemory,
  netWorthSnapshots,
  recurringItems,
  transactions,
} from "@/db";
import {
  getPersonalBlocklist,
  scrubDeterministicPii,
  scrubStructuredDataValues,
  sha256Hex,
} from "@/lib/documents/redact";
import { getCustomTemplates } from "@/lib/documents/template-store";
import type { CustomTemplatesMap } from "@/lib/documents/templates";
import {
  convertMinorUnits,
  isCurrencyCode,
  type CurrencyCode,
  type FxRatesMap,
} from "@/lib/finance/currency";
import { getFxRates } from "@/lib/finance/fx";

export const EXPORT_SECTION_KEYS = [
  "accounts",
  "transactions",
  "monthlyCategorySummary",
  "categories",
  "budgets",
  "recurringItems",
  "holdings",
  "goals",
  "netWorthSnapshots",
  "documents",
  "rulesAndMemory",
  "settingsAndTemplates",
] as const;

export type ExportSectionKey = (typeof EXPORT_SECTION_KEYS)[number];
export type ExportFormat = "json" | "markdown";

export interface ExportDateRange {
  fromMonth?: string | null;
  toMonth?: string | null;
}

export interface ExportRequestOptions {
  sections: ExportSectionKey[];
  format?: ExportFormat;
  dateRange?: ExportDateRange;
}

export type ExportSectionCounts = Record<ExportSectionKey, number>;

export interface SafeExportAccount {
  id: number;
  name: string;
  institution: string;
  country: string;
  type: string;
  currency: CurrencyCode;
  balance: number;
  availableBalance: number | null;
  aprPct: number;
  isManual: boolean;
  isHidden: boolean;
  updatedAt: string;
}

export interface SafeExportTransaction {
  id: number;
  bookingDate: string;
  budgetMonth: string | null;
  accountName: string | null;
  categoryName: string | null;
  amount: number;
  currency: CurrencyCode;
  merchant: string;
  description: string;
  notes: string;
  status: "booked" | "pending";
  isTransfer: boolean;
  tags: string[];
}

export interface SafeExportBudget {
  id: number;
  categoryName: string | null;
  monthlyLimit: number;
  currency: CurrencyCode;
  rolloverEnabled: boolean;
  alertThresholdPct: number;
}

export interface SafeExportRecurringItem {
  id: number;
  name: string;
  accountName: string | null;
  categoryName: string | null;
  amount: number;
  currency: CurrencyCode;
  cadence: string;
  nextDueDate: string;
  type: string;
  isAutoDetected: boolean;
  isActive: boolean;
}

export interface SafeExportHolding {
  id: number;
  accountName: string | null;
  symbol: string;
  name: string;
  assetClass: string;
  quantity: number;
  costBasis: number;
  currentPrice: number;
  currency: CurrencyCode;
  updatedAt: string;
}

export interface SafeExportGoal {
  id: number;
  name: string;
  type: string;
  targetAmount: number;
  currentAmount: number;
  currency: CurrencyCode;
  targetDate: string | null;
  linkedAccountName: string | null;
}

export interface SafeExportNetWorthSnapshot {
  id: number;
  date: string;
  totalAssetsEur: number;
  totalLiabilitiesEur: number;
  netWorthEur: number;
}

export interface SafeExportDocument {
  id: number;
  title: string;
  docType: string;
  periodMonth: string | null;
  approvedAt: string | null;
  approvedHash: string;
  markdown: string;
  structured: unknown;
}

export interface SafeExportCategoryMonthRow {
  categoryName: string;
  categoryType: string;
  budgetGroup: string | null;
  income: number;
  expenses: number;
  net: number;
  transactionCount: number;
}

export interface SafeExportMonthSummary {
  month: string;
  totalIncome: number;
  totalExpenses: number;
  net: number;
  transactionCount: number;
  categories: SafeExportCategoryMonthRow[];
}

export interface SafeExportMonthlyCategorySummary {
  currency: CurrencyCode;
  eurToDkkRate: number;
  months: SafeExportMonthSummary[];
}

export interface SafeExportPayload {
  exportedAt: string;
  anonymized: true;
  dateRange: {
    fromMonth: string | null;
    toMonth: string | null;
  };
  includedSections: ExportSectionKey[];
  accounts?: SafeExportAccount[];
  categories?: Array<{
    id: number;
    name: string;
    slug: string;
    type: string;
    budgetGroup: string;
  }>;
  transactions?: SafeExportTransaction[];
  monthlyCategorySummary?: SafeExportMonthlyCategorySummary;
  budgets?: SafeExportBudget[];
  recurringItems?: SafeExportRecurringItem[];
  holdings?: SafeExportHolding[];
  goals?: SafeExportGoal[];
  netWorthSnapshots?: SafeExportNetWorthSnapshot[];
  documents?: SafeExportDocument[];
  rulesAndMemory?: {
    categorizationRules: Array<{
      id: number;
      pattern: string;
      matchField: string;
      categoryName: string | null;
      priority: number;
      isActive: boolean;
    }>;
    merchantMemory: Array<{
      normalizedMerchant: string;
      categoryName: string | null;
      hitCount: number;
      lastUsedAt: string;
    }>;
  };
  settingsAndTemplates?: {
    displayCurrency: CurrencyCode;
    fxRates: Array<{ pair: string; rate: number; updatedAt: string }>;
    customTemplates: CustomTemplatesMap;
  };
}

export function isWithinMonthRange(
  monthOrDate: string | null | undefined,
  range?: ExportDateRange
): boolean {
  const from = range?.fromMonth?.trim() || null;
  const to = range?.toMonth?.trim() || null;
  if (!from && !to) return true;
  if (!monthOrDate || !monthOrDate.trim()) return false;

  const month = monthOrDate.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  if (from && month < from) return false;
  if (to && month > to) return false;
  return true;
}

function isApprovedDocumentValid(row: {
  approvedMarkdown: string | null;
  approvedStructuredData: string | null;
  approvedHash: string | null;
}): boolean {
  if (!row.approvedMarkdown || !row.approvedHash) return false;
  const structuredStr = row.approvedStructuredData || "{}";
  const expectedCombinedHash = sha256Hex(`${row.approvedMarkdown}\n${structuredStr}`);
  const expectedLegacyHash = sha256Hex(row.approvedMarkdown);
  return (
    row.approvedHash === expectedCombinedHash ||
    row.approvedHash === expectedLegacyHash
  );
}

export async function getSafeExportCounts(
  range?: ExportDateRange
): Promise<ExportSectionCounts> {
  const [
    acctRows,
    catRows,
    txRows,
    budgetRows,
    recRows,
    holdingRows,
    goalRows,
    nwRows,
    docRows,
    ruleRows,
    memRows,
    fxRows,
    customTemplates,
  ] = await Promise.all([
    db.select({ id: accounts.id }).from(accounts),
    db.select({ id: categories.id }).from(categories),
    db
      .select({
        id: transactions.id,
        bookingDate: transactions.bookingDate,
        budgetMonth: transactions.budgetMonth,
        isTransfer: transactions.isTransfer,
      })
      .from(transactions),
    db.select({ id: budgets.id }).from(budgets),
    db.select({ id: recurringItems.id }).from(recurringItems),
    db.select({ id: holdings.id }).from(holdings),
    db.select({ id: goals.id }).from(goals),
    db.select({ id: netWorthSnapshots.id, date: netWorthSnapshots.date }).from(netWorthSnapshots),
    db
      .select({
        id: documents.id,
        periodMonth: documents.periodMonth,
        approvedMarkdown: documents.approvedMarkdown,
        approvedStructuredData: documents.approvedStructuredData,
        approvedHash: documents.approvedHash,
      })
      .from(documents)
      .where(inArray(documents.status, ["approved", "analyzed"])),
    db.select({ id: categorizationRules.id }).from(categorizationRules),
    db.select({ normalizedMerchant: merchantMemory.normalizedMerchant }).from(merchantMemory),
    db.select({ pair: fxRates.pair }).from(fxRates),
    getCustomTemplates(),
  ]);

  const txCount = txRows.filter((r) =>
    isWithinMonthRange(r.budgetMonth || r.bookingDate, range)
  ).length;
  const summaryMonths = new Set<string>();
  for (const r of txRows) {
    if (r.isTransfer) continue;
    const rawDate = r.budgetMonth || r.bookingDate;
    if (!isWithinMonthRange(rawDate, range)) continue;
    const month = rawDate?.trim().slice(0, 7);
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      summaryMonths.add(month);
    }
  }
  const nwCount = nwRows.filter((r) => isWithinMonthRange(r.date, range)).length;
  const docCount = docRows.filter(
    (r) => isApprovedDocumentValid(r) && isWithinMonthRange(r.periodMonth, range)
  ).length;

  return {
    accounts: acctRows.length,
    categories: catRows.length,
    transactions: txCount,
    monthlyCategorySummary: summaryMonths.size,
    budgets: budgetRows.length,
    recurringItems: recRows.length,
    holdings: holdingRows.length,
    goals: goalRows.length,
    netWorthSnapshots: nwCount,
    documents: docCount,
    rulesAndMemory: ruleRows.length + memRows.length,
    settingsAndTemplates: 1 + fxRows.length + Object.keys(customTemplates).length,
  };
}

function toMajor(minorUnits: number): number {
  return Number((minorUnits / 100).toFixed(2));
}

export function computeMonthlyCategorySummary(params: {
  transactions: Array<{
    amount: number;
    currency: CurrencyCode;
    bookingDate: string;
    budgetMonth: string | null;
    isTransfer: boolean;
    categoryId: number | null;
  }>;
  categories: Array<{
    id: number;
    name: string;
    type: string;
    budgetGroup: string;
  }>;
  displayCurrency: CurrencyCode;
  eurToDkkRate: number | FxRatesMap;
  dateRange?: ExportDateRange;
}): SafeExportMonthlyCategorySummary {
  const categoryById = new Map(params.categories.map((c) => [c.id, c]));

  type CatBucket = {
    categoryName: string;
    categoryType: string;
    budgetGroup: string | null;
    incomeMinor: number;
    expensesMinor: number;
    transactionCount: number;
  };

  type MonthBucket = {
    incomeMinor: number;
    expensesMinor: number;
    transactionCount: number;
    categories: Map<string, CatBucket>;
  };

  const monthBuckets = new Map<string, MonthBucket>();

  for (const tx of params.transactions) {
    if (tx.isTransfer) continue;
    const effectiveDate = tx.budgetMonth || tx.bookingDate;
    if (!isWithinMonthRange(effectiveDate, params.dateRange)) continue;
    const month = effectiveDate?.trim().slice(0, 7);
    if (!month || !/^\d{4}-\d{2}$/.test(month)) continue;

    let monthBucket = monthBuckets.get(month);
    if (!monthBucket) {
      monthBucket = {
        incomeMinor: 0,
        expensesMinor: 0,
        transactionCount: 0,
        categories: new Map(),
      };
      monthBuckets.set(month, monthBucket);
    }

    const convertedMinor = convertMinorUnits(
      tx.amount,
      tx.currency,
      params.displayCurrency,
      params.eurToDkkRate
    );

    const cat = tx.categoryId ? categoryById.get(tx.categoryId) : undefined;
    const catKey = cat ? String(cat.id) : "__uncategorized__";
    let catBucket = monthBucket.categories.get(catKey);
    if (!catBucket) {
      catBucket = {
        categoryName: cat?.name ?? "Uncategorized",
        categoryType: cat?.type ?? "uncategorized",
        budgetGroup: cat?.budgetGroup ?? null,
        incomeMinor: 0,
        expensesMinor: 0,
        transactionCount: 0,
      };
      monthBucket.categories.set(catKey, catBucket);
    }

    if (convertedMinor >= 0) {
      monthBucket.incomeMinor += convertedMinor;
      catBucket.incomeMinor += convertedMinor;
    } else {
      const expenseMinor = Math.abs(convertedMinor);
      monthBucket.expensesMinor += expenseMinor;
      catBucket.expensesMinor += expenseMinor;
    }
    monthBucket.transactionCount += 1;
    catBucket.transactionCount += 1;
  }

  const months: SafeExportMonthSummary[] = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, mb]) => {
      const categoriesList: SafeExportCategoryMonthRow[] = Array.from(mb.categories.values())
        .sort((a, b) => {
          const volumeDiff = b.expensesMinor + b.incomeMinor - (a.expensesMinor + a.incomeMinor);
          if (volumeDiff !== 0) return volumeDiff;
          return a.categoryName.localeCompare(b.categoryName);
        })
        .map((c) => ({
          categoryName: c.categoryName,
          categoryType: c.categoryType,
          budgetGroup: c.budgetGroup,
          income: toMajor(c.incomeMinor),
          expenses: toMajor(c.expensesMinor),
          net: toMajor(c.incomeMinor - c.expensesMinor),
          transactionCount: c.transactionCount,
        }));

      return {
        month,
        totalIncome: toMajor(mb.incomeMinor),
        totalExpenses: toMajor(mb.expensesMinor),
        net: toMajor(mb.incomeMinor - mb.expensesMinor),
        transactionCount: mb.transactionCount,
        categories: categoriesList,
      };
    });

  return {
    currency: params.displayCurrency,
    eurToDkkRate:
      typeof params.eurToDkkRate === "number" ? params.eurToDkkRate : params.eurToDkkRate.DKK,
    months,
  };
}

export async function buildSafeExportPayload(options: {
  sections: ExportSectionKey[];
  dateRange?: ExportDateRange;
}): Promise<SafeExportPayload> {
  const selected = new Set(options.sections);
  const blocklist = await getPersonalBlocklist();
  const scrub = (value: string): string => {
    if (!value) return value;
    return scrubDeterministicPii(value, blocklist).text;
  };

  const payload: SafeExportPayload = {
    exportedAt: new Date().toISOString(),
    anonymized: true,
    dateRange: {
      fromMonth: options.dateRange?.fromMonth?.trim() || null,
      toMonth: options.dateRange?.toMonth?.trim() || null,
    },
    includedSections: Array.from(selected),
  };

  const needsCategoryMap =
    selected.has("transactions") ||
    selected.has("monthlyCategorySummary") ||
    selected.has("budgets") ||
    selected.has("recurringItems") ||
    selected.has("rulesAndMemory");
  const needsAccountMap =
    selected.has("transactions") ||
    selected.has("recurringItems") ||
    selected.has("holdings") ||
    selected.has("goals");

  const [acctRows, catRows] = await Promise.all([
    selected.has("accounts") || needsAccountMap
      ? db
          .select({
            id: accounts.id,
            name: accounts.name,
            institution: accounts.institution,
            country: accounts.country,
            type: accounts.type,
            currency: accounts.currency,
            balance: accounts.balance,
            availableBalance: accounts.availableBalance,
            aprBps: accounts.aprBps,
            isManual: accounts.isManual,
            isHidden: accounts.isHidden,
            updatedAt: accounts.updatedAt,
          })
          .from(accounts)
      : Promise.resolve([]),
    selected.has("categories") || needsCategoryMap
      ? db
          .select({
            id: categories.id,
            name: categories.name,
            slug: categories.slug,
            type: categories.type,
            budgetGroup: categories.budgetGroup,
          })
          .from(categories)
      : Promise.resolve([]),
  ]);

  const accountNameById = new Map<number, string>();
  for (const a of acctRows) {
    accountNameById.set(a.id, scrub(a.name));
  }

  const scrubbedCatRows = catRows.map((c) => ({
    ...c,
    name: scrub(c.name),
  }));

  const categoryNameById = new Map<number, string>();
  for (const c of scrubbedCatRows) {
    categoryNameById.set(c.id, c.name);
  }

  if (selected.has("accounts")) {
    payload.accounts = acctRows.map((a) => ({
      id: a.id,
      name: scrub(a.name),
      institution: scrub(a.institution),
      country: a.country,
      type: a.type,
      currency: a.currency,
      balance: Number((a.balance / 100).toFixed(2)),
      availableBalance:
        a.availableBalance !== null ? Number((a.availableBalance / 100).toFixed(2)) : null,
      aprPct: Number(((a.aprBps ?? 0) / 100).toFixed(2)),
      isManual: a.isManual,
      isHidden: a.isHidden,
      updatedAt: a.updatedAt,
    }));
  }

  if (selected.has("categories")) {
    payload.categories = scrubbedCatRows;
  }

  const needsTransactions =
    selected.has("transactions") || selected.has("monthlyCategorySummary");

  const fetchedTxRows = needsTransactions
    ? await db
        .select({
          id: transactions.id,
          accountId: transactions.accountId,
          categoryId: transactions.categoryId,
          amount: transactions.amount,
          currency: transactions.currency,
          bookingDate: transactions.bookingDate,
          budgetMonth: transactions.budgetMonth,
          merchant: transactions.merchant,
          description: transactions.description,
          status: transactions.status,
          isTransfer: transactions.isTransfer,
          notes: transactions.notes,
          tags: transactions.tags,
        })
        .from(transactions)
        .orderBy(desc(transactions.bookingDate), desc(transactions.id))
    : [];

  if (selected.has("transactions")) {
    payload.transactions = fetchedTxRows
      .filter((tx) => isWithinMonthRange(tx.budgetMonth || tx.bookingDate, options.dateRange))
      .map((tx) => {
        let parsedTags: string[] = [];
        try {
          const t = JSON.parse(tx.tags || "[]");
          if (Array.isArray(t)) parsedTags = t.map((v) => scrub(String(v)));
        } catch {
          parsedTags = [];
        }
        return {
          id: tx.id,
          bookingDate: tx.bookingDate,
          budgetMonth: tx.budgetMonth,
          accountName: accountNameById.get(tx.accountId) ?? null,
          categoryName: tx.categoryId ? (categoryNameById.get(tx.categoryId) ?? null) : null,
          amount: Number((tx.amount / 100).toFixed(2)),
          currency: tx.currency,
          merchant: scrub(tx.merchant),
          description: scrub(tx.description),
          notes: scrub(tx.notes),
          status: tx.status,
          isTransfer: tx.isTransfer,
          tags: parsedTags,
        };
      });
  }

  if (selected.has("monthlyCategorySummary")) {
    const [prefRow, fx] = await Promise.all([
      db
        .select({ value: appSettings.value })
        .from(appSettings)
        .where(eq(appSettings.key, "display_currency"))
        .get(),
      getFxRates(),
    ]);
    const displayCurrency: CurrencyCode = isCurrencyCode(prefRow?.value)
      ? prefRow.value
      : "EUR";
    payload.monthlyCategorySummary = computeMonthlyCategorySummary({
      transactions: fetchedTxRows,
      categories: scrubbedCatRows,
      displayCurrency,
      eurToDkkRate: fx.rates,
      dateRange: options.dateRange,
    });
  }

  if (selected.has("budgets")) {
    const budgetRows = await db.select().from(budgets);
    payload.budgets = budgetRows.map((b) => ({
      id: b.id,
      categoryName: categoryNameById.get(b.categoryId) ?? null,
      monthlyLimit: Number((b.monthlyLimit / 100).toFixed(2)),
      currency: b.currency,
      rolloverEnabled: b.rolloverEnabled,
      alertThresholdPct: b.alertThresholdPct,
    }));
  }

  if (selected.has("recurringItems")) {
    const recRows = await db.select().from(recurringItems);
    payload.recurringItems = recRows.map((r) => ({
      id: r.id,
      name: scrub(r.name),
      accountName: r.accountId ? (accountNameById.get(r.accountId) ?? null) : null,
      categoryName: r.categoryId ? (categoryNameById.get(r.categoryId) ?? null) : null,
      amount: Number((r.amount / 100).toFixed(2)),
      currency: r.currency,
      cadence: r.cadence,
      nextDueDate: r.nextDueDate,
      type: r.type,
      isAutoDetected: r.isAutoDetected,
      isActive: r.isActive,
    }));
  }

  if (selected.has("holdings")) {
    const holdingRows = await db.select().from(holdings);
    payload.holdings = holdingRows.map((h) => ({
      id: h.id,
      accountName: accountNameById.get(h.accountId) ?? null,
      symbol: scrub(h.symbol),
      name: scrub(h.name),
      assetClass: h.assetClass,
      quantity: h.quantity,
      costBasis: Number((h.costBasis / 100).toFixed(2)),
      currentPrice: Number((h.currentPrice / 100).toFixed(2)),
      currency: h.currency,
      updatedAt: h.updatedAt,
    }));
  }

  if (selected.has("goals")) {
    const goalRows = await db.select().from(goals);
    payload.goals = goalRows.map((g) => ({
      id: g.id,
      name: scrub(g.name),
      type: g.type,
      targetAmount: Number((g.targetAmount / 100).toFixed(2)),
      currentAmount: Number((g.currentAmount / 100).toFixed(2)),
      currency: g.currency,
      targetDate: g.targetDate,
      linkedAccountName: g.linkedAccountId ? (accountNameById.get(g.linkedAccountId) ?? null) : null,
    }));
  }

  if (selected.has("netWorthSnapshots")) {
    const nwRows = await db
      .select()
      .from(netWorthSnapshots)
      .orderBy(desc(netWorthSnapshots.date));
    payload.netWorthSnapshots = nwRows
      .filter((s) => isWithinMonthRange(s.date, options.dateRange))
      .map((s) => ({
        id: s.id,
        date: s.date,
        totalAssetsEur: Number((s.totalAssetsEur / 100).toFixed(2)),
        totalLiabilitiesEur: Number((s.totalLiabilitiesEur / 100).toFixed(2)),
        netWorthEur: Number((s.netWorthEur / 100).toFixed(2)),
      }));
  }

  if (selected.has("documents")) {
    const docRows = await db
      .select({
        id: documents.id,
        title: documents.title,
        docType: documents.docType,
        periodMonth: documents.periodMonth,
        approvedMarkdown: documents.approvedMarkdown,
        approvedStructuredData: documents.approvedStructuredData,
        approvedHash: documents.approvedHash,
        approvedAt: documents.approvedAt,
      })
      .from(documents)
      .where(inArray(documents.status, ["approved", "analyzed"]))
      .orderBy(desc(documents.approvedAt), desc(documents.id));

    const safeDocs: SafeExportDocument[] = [];
    for (const row of docRows) {
      if (!isApprovedDocumentValid(row)) continue;
      if (!isWithinMonthRange(row.periodMonth, options.dateRange)) continue;
      if (!row.approvedMarkdown || !row.approvedHash) continue;

      let structured: unknown = {};
      try {
        structured = JSON.parse(row.approvedStructuredData || "{}");
      } catch {
        structured = {};
      }
      const safeStructured = scrubStructuredDataValues(structured, blocklist).data;
      const safeMarkdown = scrub(row.approvedMarkdown);
      const englishTitle =
        safeStructured &&
        typeof safeStructured === "object" &&
        "englishTitle" in safeStructured &&
        typeof (safeStructured as { englishTitle?: unknown }).englishTitle === "string"
          ? (safeStructured as { englishTitle: string }).englishTitle.trim()
          : "";

      safeDocs.push({
        id: row.id,
        title: englishTitle || scrub(row.title),
        docType: row.docType,
        periodMonth: row.periodMonth,
        approvedAt: row.approvedAt,
        approvedHash: row.approvedHash,
        markdown: safeMarkdown,
        structured: safeStructured,
      });
    }
    payload.documents = safeDocs;
  }

  if (selected.has("rulesAndMemory")) {
    const [ruleRows, memRows] = await Promise.all([
      db.select().from(categorizationRules),
      db.select().from(merchantMemory),
    ]);
    payload.rulesAndMemory = {
      categorizationRules: ruleRows.map((r) => ({
        id: r.id,
        pattern: scrub(r.pattern),
        matchField: r.matchField,
        categoryName: categoryNameById.get(r.categoryId) ?? null,
        priority: r.priority,
        isActive: r.isActive,
      })),
      merchantMemory: memRows.map((m) => ({
        normalizedMerchant: scrub(m.normalizedMerchant),
        categoryName: categoryNameById.get(m.categoryId) ?? null,
        hitCount: m.hitCount,
        lastUsedAt: m.lastUsedAt,
      })),
    };
  }

  if (selected.has("settingsAndTemplates")) {
    const [prefRow, fxList, customTemplates] = await Promise.all([
      db
        .select({ value: appSettings.value })
        .from(appSettings)
        .where(eq(appSettings.key, "display_currency"))
        .get(),
      db.select().from(fxRates),
      getCustomTemplates(),
    ]);

    payload.settingsAndTemplates = {
      displayCurrency: isCurrencyCode(prefRow?.value) ? prefRow.value : "EUR",
      fxRates: fxList,
      customTemplates: scrubStructuredDataValues(customTemplates, blocklist).data as CustomTemplatesMap,
    };
  }

  return payload;
}

function escapeCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  return String(value).replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function renderMarkdownTable(headers: string[], rows: Array<Array<unknown>>): string[] {
  if (rows.length === 0) return ["_No records in this selection._", ""];
  const lines = [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
  ];
  for (const row of rows) {
    lines.push(`| ${row.map(escapeCell).join(" | ")} |`);
  }
  lines.push("");
  return lines;
}

export function renderSafeExportMarkdown(payload: SafeExportPayload): string {
  const lines: string[] = [
    "# Monolith Safe Financial Export",
    "",
    `- **Exported At:** ${payload.exportedAt}`,
    `- **Privacy Mode:** Anonymized / Safe Only (no IBANs, raw uncensored docs, blocklist, passwords, or keys)`,
    `- **Date Range:** ${
      payload.dateRange.fromMonth || payload.dateRange.toMonth
        ? `${payload.dateRange.fromMonth || "beginning"} to ${payload.dateRange.toMonth || "present"}`
        : "All time"
    }`,
    "",
  ];

  if (payload.accounts) {
    lines.push("## Accounts", "");
    lines.push(
      ...renderMarkdownTable(
        ["Account", "Institution", "Type", "Currency", "Balance", "APR %"],
        payload.accounts.map((a) => [
          a.name,
          a.institution,
          a.type,
          a.currency,
          a.balance.toFixed(2),
          a.aprPct.toFixed(2),
        ])
      )
    );
  }

  if (payload.categories) {
    lines.push("## Categories", "");
    lines.push(
      ...renderMarkdownTable(
        ["Name", "Slug", "Type", "Budget Group"],
        payload.categories.map((c) => [c.name, c.slug, c.type, c.budgetGroup])
      )
    );
  }

  if (payload.transactions) {
    lines.push("## Transactions", "");
    lines.push(
      ...renderMarkdownTable(
        ["Date", "Budget Month", "Account", "Category", "Merchant", "Amount", "Currency", "Description"],
        payload.transactions.map((t) => [
          t.bookingDate,
          t.budgetMonth,
          t.accountName,
          t.categoryName,
          t.merchant,
          t.amount.toFixed(2),
          t.currency,
          t.description || t.notes,
        ])
      )
    );
  }

  if (payload.monthlyCategorySummary) {
    const summary = payload.monthlyCategorySummary;
    lines.push(`## Monthly Income & Expenses by Category (${summary.currency})`, "");
    if (summary.months.length === 0) {
      lines.push("_No non-transfer transactions in this selection._", "");
    } else {
      lines.push("### Monthly Totals", "");
      lines.push(
        ...renderMarkdownTable(
          ["Month", `Income (${summary.currency})`, `Expenses (${summary.currency})`, `Net (${summary.currency})`, "Transactions"],
          summary.months.map((m) => [
            m.month,
            m.totalIncome.toFixed(2),
            m.totalExpenses.toFixed(2),
            m.net.toFixed(2),
            m.transactionCount,
          ])
        )
      );

      for (const m of summary.months) {
        lines.push(`### ${m.month}`, "");
        lines.push(
          ...renderMarkdownTable(
            ["Category", "Type", `Income (${summary.currency})`, `Expenses (${summary.currency})`, `Net (${summary.currency})`, "Transactions"],
            m.categories.map((c) => [
              c.categoryName,
              c.categoryType,
              c.income.toFixed(2),
              c.expenses.toFixed(2),
              c.net.toFixed(2),
              c.transactionCount,
            ])
          )
        );
      }
    }
  }

  if (payload.budgets) {
    lines.push("## Budgets", "");
    lines.push(
      ...renderMarkdownTable(
        ["Category", "Monthly Limit", "Currency", "Rollover", "Alert %"],
        payload.budgets.map((b) => [
          b.categoryName,
          b.monthlyLimit.toFixed(2),
          b.currency,
          b.rolloverEnabled ? "Yes" : "No",
          `${b.alertThresholdPct}%`,
        ])
      )
    );
  }

  if (payload.recurringItems) {
    lines.push("## Recurring Items", "");
    lines.push(
      ...renderMarkdownTable(
        ["Name", "Type", "Cadence", "Amount", "Currency", "Next Due", "Active"],
        payload.recurringItems.map((r) => [
          r.name,
          r.type,
          r.cadence,
          r.amount.toFixed(2),
          r.currency,
          r.nextDueDate,
          r.isActive ? "Yes" : "No",
        ])
      )
    );
  }

  if (payload.holdings) {
    lines.push("## Investments & Holdings", "");
    lines.push(
      ...renderMarkdownTable(
        ["Symbol", "Name", "Asset Class", "Account", "Quantity", "Cost Basis", "Current Price", "Currency"],
        payload.holdings.map((h) => [
          h.symbol,
          h.name,
          h.assetClass,
          h.accountName,
          h.quantity,
          h.costBasis.toFixed(2),
          h.currentPrice.toFixed(2),
          h.currency,
        ])
      )
    );
  }

  if (payload.goals) {
    lines.push("## Goals", "");
    lines.push(
      ...renderMarkdownTable(
        ["Name", "Type", "Current", "Target", "Currency", "Target Date"],
        payload.goals.map((g) => [
          g.name,
          g.type,
          g.currentAmount.toFixed(2),
          g.targetAmount.toFixed(2),
          g.currency,
          g.targetDate,
        ])
      )
    );
  }

  if (payload.netWorthSnapshots) {
    lines.push("## Net Worth History (EUR)", "");
    lines.push(
      ...renderMarkdownTable(
        ["Date", "Assets (EUR)", "Liabilities (EUR)", "Net Worth (EUR)"],
        payload.netWorthSnapshots.map((s) => [
          s.date,
          s.totalAssetsEur.toFixed(2),
          s.totalLiabilitiesEur.toFixed(2),
          s.netWorthEur.toFixed(2),
        ])
      )
    );
  }

  if (payload.documents) {
    lines.push("## Safe Documents (Vault Approved)", "");
    if (payload.documents.length === 0) {
      lines.push("_No approved documents in this selection._", "");
    } else {
      for (const doc of payload.documents) {
        lines.push(`### ${doc.title} (${doc.docType}${doc.periodMonth ? ` · ${doc.periodMonth}` : ""})`, "");
        lines.push(doc.markdown.trim(), "", "---", "");
      }
    }
  }

  if (payload.rulesAndMemory) {
    lines.push("## Categorization Rules & Merchant Memory", "");
    lines.push(
      ...renderMarkdownTable(
        ["Pattern", "Match Field", "Category", "Priority", "Active"],
        payload.rulesAndMemory.categorizationRules.map((r) => [
          r.pattern,
          r.matchField,
          r.categoryName,
          r.priority,
          r.isActive ? "Yes" : "No",
        ])
      )
    );
    lines.push(
      ...renderMarkdownTable(
        ["Normalized Merchant", "Category", "Hits", "Last Used"],
        payload.rulesAndMemory.merchantMemory.map((m) => [
          m.normalizedMerchant,
          m.categoryName,
          m.hitCount,
          m.lastUsedAt,
        ])
      )
    );
  }

  if (payload.settingsAndTemplates) {
    lines.push("## Settings & Custom Templates", "");
    lines.push(`- **Display Currency:** ${payload.settingsAndTemplates.displayCurrency}`);
    for (const fx of payload.settingsAndTemplates.fxRates) {
      lines.push(`- **FX (${fx.pair}):** ${fx.rate} (updated ${fx.updatedAt})`);
    }
    const customTypes = Object.entries(payload.settingsAndTemplates.customTemplates);
    if (customTypes.length > 0) {
      lines.push(
        `- **Customized Document Templates:** ${customTypes
          .map(([k, fields]) => `${k} (${fields?.length ?? 0} fields)`)
          .join(", ")}`
      );
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
