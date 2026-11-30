import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";

const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "finance.db");

function ensureDbDirectory(filePath: string) {
  if (filePath === ":memory:") return;
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function bootstrapSchema(sqlite: Database.Database) {
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS bank_connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL UNIQUE,
      aspsp_name TEXT NOT NULL,
      aspsp_country TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      valid_until TEXT NOT NULL,
      last_synced_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      connection_id INTEGER REFERENCES bank_connections(id) ON DELETE SET NULL,
      external_id TEXT UNIQUE,
      iban TEXT,
      name TEXT NOT NULL,
      institution TEXT NOT NULL DEFAULT 'Manual',
      country TEXT NOT NULL DEFAULT 'DK',
      type TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DKK',
      balance INTEGER NOT NULL DEFAULT 0,
      available_balance INTEGER,
      apr_bps INTEGER DEFAULT 0,
      is_manual INTEGER NOT NULL DEFAULT 1,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      icon TEXT NOT NULL DEFAULT 'tag',
      budget_group TEXT NOT NULL DEFAULT 'wants'
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      external_id TEXT,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      value_date TEXT,
      budget_month TEXT,
      merchant TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'booked',
      is_transfer INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS tx_account_external_idx ON transactions(account_id, external_id);

    CREATE TABLE IF NOT EXISTS categorization_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pattern TEXT NOT NULL,
      match_field TEXT NOT NULL DEFAULT 'both',
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      priority INTEGER NOT NULL DEFAULT 100,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      monthly_limit INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DKK',
      rollover_enabled INTEGER NOT NULL DEFAULT 0,
      alert_threshold_pct INTEGER NOT NULL DEFAULT 80
    );
    CREATE UNIQUE INDEX IF NOT EXISTS budget_category_idx ON budgets(category_id);

    CREATE TABLE IF NOT EXISTS recurring_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      amount INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'DKK',
      cadence TEXT NOT NULL DEFAULT 'monthly',
      next_due_date TEXT NOT NULL,
      type TEXT NOT NULL,
      is_auto_detected INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS holdings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      symbol TEXT NOT NULL,
      name TEXT NOT NULL,
      asset_class TEXT NOT NULL,
      quantity REAL NOT NULL,
      cost_basis INTEGER NOT NULL,
      current_price INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'EUR',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      target_amount INTEGER NOT NULL,
      current_amount INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'DKK',
      target_date TEXT,
      linked_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS net_worth_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      total_assets_eur INTEGER NOT NULL,
      total_liabilities_eur INTEGER NOT NULL,
      net_worth_eur INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS nw_date_idx ON net_worth_snapshots(date);

    CREATE TABLE IF NOT EXISTS fx_rates (
      pair TEXT PRIMARY KEY,
      rate REAL NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS merchant_memory (
      normalized_merchant TEXT PRIMARY KEY,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      hit_count INTEGER NOT NULL DEFAULT 1,
      last_used_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dismissed_suggestions (
      key TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tx_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
      suggested_merchant TEXT NOT NULL,
      suggested_category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL
    );
  `);

  // Migration-safe column check for existing SQLite databases
  const txCols = sqlite.prepare("PRAGMA table_info(transactions)").all() as { name: string }[];
  if (!txCols.some((c) => c.name === "budget_month")) {
    sqlite.exec("ALTER TABLE transactions ADD COLUMN budget_month TEXT;");
  }
}

const globalForDb = globalThis as unknown as {
  sqlite?: Database.Database;
  db?: ReturnType<typeof drizzle<typeof schema>>;
};

function createDb() {
  ensureDbDirectory(dbPath);
  const sqlite = new Database(dbPath);
  bootstrapSchema(sqlite);
  return { sqlite, db: drizzle(sqlite, { schema }) };
}

if (!globalForDb.sqlite || !globalForDb.db) {
  const created = createDb();
  globalForDb.sqlite = created.sqlite;
  globalForDb.db = created.db;
}

export const sqlite = globalForDb.sqlite;
export const db = globalForDb.db;
export * from "./schema";
