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
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  } else {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // Ignore chmod errors on unsupported filesystems
    }
  }
}

function safeAddColumn(sqlite: Database.Database, table: string, column: string, definition: string) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (cols.some((c) => c.name === column)) return;
  try {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (!msg.includes("duplicate column name")) {
      throw err;
    }
  }
}

function bootstrapSchema(sqlite: Database.Database) {
  sqlite.pragma("busy_timeout = 10000");
  if (dbPath !== ":memory:") {
    try {
      sqlite.pragma("journal_mode = WAL");
    } catch {
      // Ignore transient lock if another worker is switching journal_mode concurrently
    }
  }

  sqlite.exec(`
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
      flow_role TEXT,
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

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      doc_type TEXT NOT NULL DEFAULT 'other',
      period_month TEXT,
      original_filename TEXT NOT NULL DEFAULT '',
      extracted_text TEXT NOT NULL,
      deterministic_text TEXT NOT NULL DEFAULT '',
      redacted_markdown TEXT NOT NULL DEFAULT '',
      structured_data TEXT NOT NULL DEFAULT '{}',
      redaction_log TEXT NOT NULL DEFAULT '[]',
      approved_markdown TEXT,
      approved_structured_data TEXT,
      approved_hash TEXT,
      approved_at TEXT,
      status TEXT NOT NULL DEFAULT 'extracted',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_analyses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_ids TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'gemini',
      model TEXT NOT NULL,
      included_ledger_context INTEGER NOT NULL DEFAULT 0,
      payload_sent TEXT NOT NULL,
      summary_markdown TEXT NOT NULL,
      extracted_facts TEXT NOT NULL DEFAULT '[]',
      suggestions TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS financial_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id INTEGER NOT NULL REFERENCES document_analyses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      detail TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      priority TEXT NOT NULL DEFAULT 'medium',
      estimated_impact_minor INTEGER,
      currency TEXT NOT NULL DEFAULT 'DKK',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
  `);

  // Migration-safe, worker-concurrency-safe column checks for existing SQLite databases
  safeAddColumn(sqlite, "accounts", "flow_role", "TEXT");
  safeAddColumn(sqlite, "transactions", "budget_month", "TEXT");
  safeAddColumn(sqlite, "documents", "deterministic_text", "TEXT NOT NULL DEFAULT ''");
  safeAddColumn(sqlite, "documents", "structured_data", "TEXT NOT NULL DEFAULT '{}'");
  safeAddColumn(sqlite, "documents", "approved_structured_data", "TEXT");

  // Hot query & foreign-key indexes (created after safeAddColumn guarantees columns exist)
  sqlite.exec(`
    CREATE INDEX IF NOT EXISTS acc_connection_idx ON accounts(connection_id);
    CREATE INDEX IF NOT EXISTS tx_booking_date_idx ON transactions(booking_date);
    CREATE INDEX IF NOT EXISTS tx_category_idx ON transactions(category_id);
    CREATE INDEX IF NOT EXISTS tx_budget_month_idx ON transactions(budget_month);
    CREATE INDEX IF NOT EXISTS tx_transfer_date_idx ON transactions(is_transfer, booking_date);
    CREATE INDEX IF NOT EXISTS rule_category_idx ON categorization_rules(category_id);
    CREATE INDEX IF NOT EXISTS rec_account_idx ON recurring_items(account_id);
    CREATE INDEX IF NOT EXISTS rec_category_idx ON recurring_items(category_id);
    CREATE INDEX IF NOT EXISTS holding_account_idx ON holdings(account_id);
    CREATE INDEX IF NOT EXISTS goal_account_idx ON goals(linked_account_id);
    CREATE INDEX IF NOT EXISTS doc_status_period_idx ON documents(status, period_month);
    CREATE INDEX IF NOT EXISTS action_analysis_idx ON financial_actions(analysis_id);
  `);

  sqlite.exec(`
    UPDATE transactions
    SET is_transfer = 1
    WHERE is_transfer = 0
      AND category_id IN (SELECT id FROM categories WHERE type = 'transfer' OR slug = 'transfer');
  `);
}

const globalForDb = globalThis as unknown as {
  sqlite?: Database.Database;
  db?: ReturnType<typeof drizzle<typeof schema>>;
};

function hardenFilePermissions(filePath: string) {
  if (filePath === ":memory:") return;
  try {
    const candidates = [
      filePath,
      `${filePath}-wal`,
      `${filePath}-shm`,
      path.join(path.dirname(filePath), ".auth-secret"),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        fs.chmodSync(candidate, 0o600);
      }
    }
  } catch {
    // Ignore chmod errors on filesystems that do not support POSIX permissions
  }
}

function createDb() {
  ensureDbDirectory(dbPath);
  const sqlite = new Database(dbPath, { timeout: 10000 });
  bootstrapSchema(sqlite);
  hardenFilePermissions(dbPath);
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
