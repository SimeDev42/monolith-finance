import { sqliteTable, text, integer, real, uniqueIndex } from "drizzle-orm/sqlite-core";

export const bankConnections = sqliteTable("bank_connections", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  sessionId: text("session_id").notNull().unique(),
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

export const accounts = sqliteTable("accounts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  connectionId: integer("connection_id").references(() => bankConnections.id, {
    onDelete: "set null",
  }),
  externalId: text("external_id").unique(),
  iban: text("iban"),
  name: text("name").notNull(),
  institution: text("institution").notNull().default("Manual"),
  country: text("country").notNull().default("DK"),
  type: text("type", {
    enum: ["checking", "savings", "credit", "investment", "loan", "cash"],
  }).notNull(),
  currency: text("currency", { enum: ["EUR", "DKK"] })
    .notNull()
    .default("DKK"),
  /** Balance in minor units (cents / øre). Negative for credit/loan liabilities. */
  balance: integer("balance").notNull().default(0),
  availableBalance: integer("available_balance"),
  aprBps: integer("apr_bps").default(0), // Annual Percentage Rate in basis points (e.g. 450 = 4.50%)
  isManual: integer("is_manual", { mode: "boolean" }).notNull().default(true),
  isHidden: integer("is_hidden", { mode: "boolean" }).notNull().default(false),
  updatedAt: text("updated_at").notNull(),
});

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
    currency: text("currency", { enum: ["EUR", "DKK"] }).notNull(),
    bookingDate: text("booking_date").notNull(), // YYYY-MM-DD
    valueDate: text("value_date"),
    budgetMonth: text("budget_month"), // Optional YYYY-MM override (e.g. split combined SU or shift payday)
    merchant: text("merchant").notNull(),
    description: text("description").notNull().default(""),
    status: text("status", { enum: ["booked", "pending"] })
      .notNull()
      .default("booked"),
    isTransfer: integer("is_transfer", { mode: "boolean" }).notNull().default(false),
    notes: text("notes").notNull().default(""),
    tags: text("tags").notNull().default("[]"), // JSON array of strings
    createdAt: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("tx_account_external_idx").on(table.accountId, table.externalId),
  ]
);

export const categorizationRules = sqliteTable("categorization_rules", {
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
});

export const budgets = sqliteTable(
  "budgets",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    categoryId: integer("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    /** Monthly limit in minor units */
    monthlyLimit: integer("monthly_limit").notNull(),
    currency: text("currency", { enum: ["EUR", "DKK"] })
      .notNull()
      .default("DKK"),
    rolloverEnabled: integer("rollover_enabled", { mode: "boolean" })
      .notNull()
      .default(false),
    alertThresholdPct: integer("alert_threshold_pct").notNull().default(80),
  },
  (table) => [uniqueIndex("budget_category_idx").on(table.categoryId)]
);

export const recurringItems = sqliteTable("recurring_items", {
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
  currency: text("currency", { enum: ["EUR", "DKK"] })
    .notNull()
    .default("DKK"),
  cadence: text("cadence", { enum: ["weekly", "monthly", "quarterly", "yearly"] })
    .notNull()
    .default("monthly"),
  nextDueDate: text("next_due_date").notNull(), // YYYY-MM-DD
  type: text("type", { enum: ["bill", "subscription", "income"] }).notNull(),
  isAutoDetected: integer("is_auto_detected", { mode: "boolean" })
    .notNull()
    .default(false),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

export const holdings = sqliteTable("holdings", {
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
  currency: text("currency", { enum: ["EUR", "DKK"] })
    .notNull()
    .default("EUR"),
  updatedAt: text("updated_at").notNull(),
});

export const goals = sqliteTable("goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  type: text("type", { enum: ["savings", "debt_payoff"] }).notNull(),
  /** Target and current amounts in minor units */
  targetAmount: integer("target_amount").notNull(),
  currentAmount: integer("current_amount").notNull().default(0),
  currency: text("currency", { enum: ["EUR", "DKK"] })
    .notNull()
    .default("DKK"),
  targetDate: text("target_date"),
  linkedAccountId: integer("linked_account_id").references(() => accounts.id, {
    onDelete: "set null",
  }),
});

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
  suggestedMerchant: text("suggested_merchant").notNull(),
  suggestedCategoryId: integer("suggested_category_id").references(() => categories.id, {
    onDelete: "set null",
  }),
  reason: text("reason").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] })
    .notNull()
    .default("pending"),
  createdAt: text("created_at").notNull(),
});
