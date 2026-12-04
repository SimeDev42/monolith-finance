import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
  customType,
} from "drizzle-orm/sqlite-core";
import { encryptField, decryptField } from "@/lib/security/vault";
import { SUPPORTED_CURRENCIES } from "@/lib/finance/currency";

const encryptedText = customType<{ data: string; driverData: string }>({
  dataType() {
    return "text";
  },
  toDriver(value: string): string {
    if (value === null || value === undefined) {
      return value as unknown as string;
    }
    return encryptField(value);
  },
  fromDriver(value: string): string {
    if (value === null || value === undefined) {
      return value as unknown as string;
    }
    return decryptField(value);
  },
});

export const bankConnections = sqliteTable("bank_connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: encryptedText("session_id").notNull().unique(),
  aspspName: text("aspsp_name").notNull(),
  aspspCountry: text("aspsp_country").notNull(),
  status: text("status", { enum: ["active", "expired", "revoked", "error"] })
    .notNull()
    .default("active"),
  validUntil: text("valid_until").notNull(),
  lastSyncedAt: text("last_synced_at"),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull(),
});

export const accounts = sqliteTable(
  "accounts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    connectionId: integer("connection_id").references(() => bankConnections.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id").unique(),
    iban: encryptedText("iban"),
    name: encryptedText("name").notNull(),
    institution: encryptedText("institution").notNull().default("Manual"),
    country: text("country").notNull().default("DK"),
    type: text("type", {
      enum: ["checking", "savings", "credit", "investment", "loan", "cash"],
    }).notNull(),
    flowRole: text("flow_role", {
      enum: ["operating", "cushion", "investment", "excluded"],
    }),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    /** Balance in minor units (cents / øre). Negative for credit/loan liabilities. */
    balance: integer("balance").notNull().default(0),
    availableBalance: integer("available_balance"),
    aprBps: integer("apr_bps").default(0), // Annual Percentage Rate in basis points (e.g. 450 = 4.50%)
    isManual: integer("is_manual", { mode: "boolean" }).notNull().default(true),
    isHidden: integer("is_hidden", { mode: "boolean" }).notNull().default(false),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("acc_connection_idx").on(table.connectionId)]
);

export const categories = sqliteTable("categories", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  type: text("type", { enum: ["income", "expense", "transfer"] }).notNull(),
  color: text("color").notNull().default("#64748b"),
  icon: text("icon").notNull().default("tag"),
  budgetGroup: text("budget_group", { enum: ["needs", "wants", "savings"] })
    .notNull()
    .default("wants"),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    categoryId: integer("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    externalId: text("external_id"),
    /** Signed amount in minor units (cents / øre). Positive = inflow, Negative = outflow. */
    amount: integer("amount").notNull(),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES }).notNull(),
    bookingDate: text("booking_date").notNull(), // YYYY-MM-DD
    valueDate: text("value_date"),
    budgetMonth: text("budget_month"), // Optional YYYY-MM override (e.g. split combined SU or shift payday)
    merchant: encryptedText("merchant").notNull(),
    description: encryptedText("description").notNull().default(""),
    status: text("status", { enum: ["booked", "pending"] })
      .notNull()
      .default("booked"),
    isTransfer: integer("is_transfer", { mode: "boolean" }).notNull().default(false),
    notes: encryptedText("notes").notNull().default(""),
    tags: encryptedText("tags").notNull().default("[]"), // JSON array of strings
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("tx_account_external_idx").on(table.accountId, table.externalId),
    index("tx_booking_date_idx").on(table.bookingDate),
    index("tx_category_idx").on(table.categoryId),
    index("tx_budget_month_idx").on(table.budgetMonth),
    index("tx_transfer_date_idx").on(table.isTransfer, table.bookingDate),
  ]
);

export const categorizationRules = sqliteTable(
  "categorization_rules",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    pattern: text("pattern").notNull(),
    matchField: text("match_field", { enum: ["merchant", "description", "both"] })
      .notNull()
      .default("both"),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    priority: integer("priority").notNull().default(100),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [index("rule_category_idx").on(table.categoryId)]
);

export const budgets = sqliteTable(
  "budgets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    /** Monthly limit in minor units */
    monthlyLimit: integer("monthly_limit").notNull(),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    rolloverEnabled: integer("rollover_enabled", { mode: "boolean" })
      .notNull()
      .default(false),
    alertThresholdPct: integer("alert_threshold_pct").notNull().default(80),
  },
  (table) => [uniqueIndex("budget_category_idx").on(table.categoryId)]
);

export const recurringItems = sqliteTable(
  "recurring_items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    accountId: integer("account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
    categoryId: integer("category_id").references(() => categories.id, {
      onDelete: "set null",
    }),
    /** Signed amount in minor units (negative for bills/subscriptions, positive for salary/SU) */
    amount: integer("amount").notNull(),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    cadence: text("cadence", { enum: ["weekly", "monthly", "quarterly", "yearly"] })
      .notNull()
      .default("monthly"),
    nextDueDate: text("next_due_date").notNull(), // YYYY-MM-DD
    type: text("type", { enum: ["bill", "subscription", "income"] }).notNull(),
    isAutoDetected: integer("is_auto_detected", { mode: "boolean" })
      .notNull()
      .default(false),
    isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  },
  (table) => [
    index("rec_account_idx").on(table.accountId),
    index("rec_category_idx").on(table.categoryId),
  ]
);

export const holdings = sqliteTable(
  "holdings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: integer("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    assetClass: text("asset_class", {
      enum: ["equity", "etf", "crypto", "bond", "real_estate", "cash"],
    }).notNull(),
    quantity: real("quantity").notNull(),
    /** Cost basis per unit in minor units */
    costBasis: integer("cost_basis").notNull(),
    /** Current price per unit in minor units */
    currentPrice: integer("current_price").notNull(),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("holding_account_idx").on(table.accountId)]
);

export const goals = sqliteTable(
  "goals",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    type: text("type", { enum: ["savings", "debt_payoff"] }).notNull(),
    /** Target and current amounts in minor units */
    targetAmount: integer("target_amount").notNull(),
    currentAmount: integer("current_amount").notNull().default(0),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    targetDate: text("target_date"),
    linkedAccountId: integer("linked_account_id").references(() => accounts.id, {
      onDelete: "set null",
    }),
  },
  (table) => [index("goal_account_idx").on(table.linkedAccountId)]
);

export const netWorthSnapshots = sqliteTable(
  "net_worth_snapshots",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(), // YYYY-MM-DD
    /** Stored in EUR minor units for consistent historical trend */
    totalAssetsEur: integer("total_assets_eur").notNull(),
    totalLiabilitiesEur: integer("total_liabilities_eur").notNull(),
    netWorthEur: integer("net_worth_eur").notNull(),
  },
  (table) => [uniqueIndex("nw_date_idx").on(table.date)]
);

export const fxRates = sqliteTable("fx_rates", {
  pair: text("pair").primaryKey(), // e.g., "EUR_DKK"
  rate: real("rate").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const merchantMemory = sqliteTable("merchant_memory", {
  normalizedMerchant: text("normalized_merchant").primaryKey(),
  categoryId: integer("category_id")
    .notNull()
    .references(() => categories.id, { onDelete: "cascade" }),
  hitCount: integer("hit_count").notNull().default(1),
  lastUsedAt: text("last_used_at").notNull(),
});

export const dismissedSuggestions = sqliteTable("dismissed_suggestions", {
  key: text("key").primaryKey(),
  createdAt: text("created_at").notNull(),
});

export const txSuggestions = sqliteTable("tx_suggestions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  transactionId: integer("transaction_id")
    .notNull()
    .unique()
    .references(() => transactions.id, { onDelete: "cascade" }),
  suggestedMerchant: encryptedText("suggested_merchant").notNull(),
  suggestedCategoryId: integer("suggested_category_id").references(() => categories.id, {
    onDelete: "set null",
  }),
  reason: encryptedText("reason").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] })
    .notNull()
    .default("pending"),
  createdAt: text("created_at").notNull(),
});

export const documents = sqliteTable(
  "documents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: encryptedText("title").notNull(),
    docType: text("doc_type", {
      enum: [
        "paycheck",
        "su",
        "rent",
        "invoice",
        "receipt",
        "tax",
        "utility",
        "bank_statement",
        "contract",
        "insurance",
        "other",
      ],
    })
      .notNull()
      .default("other"),
    periodMonth: text("period_month"),
    originalFilename: encryptedText("original_filename").notNull().default(""),
    extractedText: encryptedText("extracted_text").notNull(),
    deterministicText: encryptedText("deterministic_text").notNull().default(""),
    redactedMarkdown: encryptedText("redacted_markdown").notNull().default(""),
    structuredData: encryptedText("structured_data").notNull().default("{}"),
    redactionLog: text("redaction_log").notNull().default("[]"),
    approvedMarkdown: encryptedText("approved_markdown"),
    approvedStructuredData: encryptedText("approved_structured_data"),
    approvedHash: text("approved_hash"),
    approvedAt: text("approved_at"),
    status: text("status", {
      enum: ["extracted", "censored_deterministic", "redacted", "approved", "analyzed"],
    })
      .notNull()
      .default("extracted"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [index("doc_status_period_idx").on(table.status, table.periodMonth)]
);

export const documentAnalyses = sqliteTable("document_analyses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  documentIds: text("document_ids").notNull(), // JSON array of document IDs
  provider: text("provider").notNull().default("gemini"),
  model: text("model").notNull(),
  includedLedgerContext: integer("included_ledger_context", { mode: "boolean" })
    .notNull()
    .default(false),
  payloadSent: encryptedText("payload_sent").notNull(),
  summaryMarkdown: encryptedText("summary_markdown").notNull(),
  extractedFacts: encryptedText("extracted_facts").notNull().default("[]"),
  suggestions: encryptedText("suggestions").notNull().default("[]"),
  createdAt: text("created_at").notNull(),
});

export const financialActions = sqliteTable(
  "financial_actions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    analysisId: integer("analysis_id")
      .notNull()
      .references(() => documentAnalyses.id, { onDelete: "cascade" }),
    title: encryptedText("title").notNull(),
    detail: encryptedText("detail").notNull(),
    category: text("category").notNull().default("general"),
    priority: text("priority", { enum: ["high", "medium", "low"] })
      .notNull()
      .default("medium"),
    estimatedImpactMinor: integer("estimated_impact_minor"),
    currency: text("currency", { enum: SUPPORTED_CURRENCIES })
      .notNull()
      .default("EUR"),
    status: text("status", { enum: ["open", "done", "dismissed"] })
      .notNull()
      .default("open"),
    createdAt: text("created_at").notNull(),
    completedAt: text("completed_at"),
  },
  (table) => [index("action_analysis_idx").on(table.analysisId)]
);
