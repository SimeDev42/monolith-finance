import crypto from "node:crypto";
import type Database from "better-sqlite3";

export const ENC_PREFIX = "enc:v1:";
const KDF_SALT_KEY = "vault_kdf_salt";
const KDF_PARAMS_KEY = "vault_kdf_params";
const WRAPPED_DEK_KEY = "vault_wrapped_dek";
const SCHEMA_VERSION_KEY = "vault_schema_version";
export const VAULT_MIGRATION_VERSION = "2";
const SCRYPT_KEYLEN = 32;
const LEGACY_SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024,
};
const MODERN_SCRYPT_OPTIONS: crypto.ScryptOptions = {
  N: 32768,
  r: 8,
  p: 1,
  maxmem: 128 * 1024 * 1024,
};

const globalForVault = globalThis as unknown as {
  __nordicLedgerVaultDek?: Buffer | null;
};

export class VaultLockedError extends Error {
  readonly statusCode = 423;

  constructor(
    message = "Database vault is locked. Enter your dashboard password to unlock."
  ) {
    super(message);
    this.name = "VaultLockedError";
  }
}

export function isEncryptedValue(value: string): boolean {
  return value.startsWith(ENC_PREFIX);
}

export function isVaultUnlocked(): boolean {
  const dek = globalForVault.__nordicLedgerVaultDek;
  return Buffer.isBuffer(dek) && dek.length === 32;
}

function getDek(): Buffer {
  const dek = globalForVault.__nordicLedgerVaultDek;
  if (!Buffer.isBuffer(dek) || dek.length !== 32) {
    throw new VaultLockedError();
  }
  return dek;
}

export function lockVault(): void {
  const dek = globalForVault.__nordicLedgerVaultDek;
  if (Buffer.isBuffer(dek)) {
    dek.fill(0);
  }
  globalForVault.__nordicLedgerVaultDek = null;
}

function deriveKek(
  password: string,
  salt: Buffer,
  options: crypto.ScryptOptions = MODERN_SCRYPT_OPTIONS
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, options, (err, derivedKey) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(Buffer.from(derivedKey));
    });
  });
}

function parseKdfOptions(raw: string | undefined): crypto.ScryptOptions {
  if (!raw) return LEGACY_SCRYPT_OPTIONS;
  try {
    const parsed = JSON.parse(raw) as { N?: unknown; r?: unknown; p?: unknown };
    if (
      typeof parsed.N === "number" &&
      parsed.N >= 16384 &&
      typeof parsed.r === "number" &&
      typeof parsed.p === "number"
    ) {
      return {
        N: parsed.N,
        r: parsed.r,
        p: parsed.p,
        maxmem: 128 * 1024 * 1024,
      };
    }
  } catch {
    // Fall back to legacy params for backwards compatibility
  }
  return LEGACY_SCRYPT_OPTIONS;
}

export function encryptWithKey(plaintext: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("Encryption key must be 32 bytes (AES-256)");
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

export function decryptWithKey(ciphertext: string, key: Buffer): string {
  if (key.length !== 32) {
    throw new Error("Decryption key must be 32 bytes (AES-256)");
  }
  if (!isEncryptedValue(ciphertext)) {
    throw new Error("Invalid encrypted payload prefix");
  }
  const rest = ciphertext.slice(ENC_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted payload");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");

  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error("Invalid encrypted payload framing");
  }

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString("utf8");
}

export function encryptField(plaintext: string): string {
  const dek = getDek();
  if (plaintext === "") {
    return "";
  }
  return encryptWithKey(plaintext, dek);
}

export function decryptField(ciphertext: string): string {
  const dek = getDek();
  if (ciphertext === "") {
    return "";
  }
  if (!isEncryptedValue(ciphertext)) {
    return ciphertext;
  }
  return decryptWithKey(ciphertext, dek);
}

interface TableMigrationSpec {
  table: string;
  pk: string;
  columns: string[];
}

const MIGRATION_SPECS: TableMigrationSpec[] = [
  {
    table: "bank_connections",
    pk: "id",
    columns: ["session_id"],
  },
  {
    table: "accounts",
    pk: "id",
    columns: ["iban", "name", "institution"],
  },
  {
    table: "transactions",
    pk: "id",
    columns: ["merchant", "description", "notes", "tags"],
  },
  {
    table: "tx_suggestions",
    pk: "id",
    columns: ["suggested_merchant", "reason"],
  },
  {
    table: "documents",
    pk: "id",
    columns: [
      "title",
      "original_filename",
      "extracted_text",
      "deterministic_text",
      "redacted_markdown",
      "structured_data",
      "approved_markdown",
      "approved_structured_data",
    ],
  },
  {
    table: "document_analyses",
    pk: "id",
    columns: ["payload_sent", "summary_markdown", "extracted_facts", "suggestions"],
  },
  {
    table: "financial_actions",
    pk: "id",
    columns: ["title", "detail"],
  },
];

function getExistingColumns(sqlite: Database.Database, table: string): Set<string> {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function tableExists(sqlite: Database.Database, table: string): boolean {
  const row = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(table) as { name?: string } | undefined;
  return Boolean(row?.name);
}

export function migratePlaintextRowsToEncrypted(
  sqlite: Database.Database,
  dekOverride?: Buffer
): number {
  const dek = dekOverride ?? getDek();
  let migratedFields = 0;

  const run = sqlite.transaction(() => {
    for (const spec of MIGRATION_SPECS) {
      if (!tableExists(sqlite, spec.table)) continue;

      const existingCols = getExistingColumns(sqlite, spec.table);
      const targetCols = spec.columns.filter((col) => existingCols.has(col));
      if (targetCols.length === 0) continue;

      const selectCols = [spec.pk, ...targetCols].join(", ");
      const rows = sqlite
        .prepare(`SELECT ${selectCols} FROM ${spec.table}`)
        .all() as Array<Record<string, unknown>>;

      for (const row of rows) {
        const updates: string[] = [];
        const params: unknown[] = [];

        for (const col of targetCols) {
          const val = row[col];
          if (typeof val === "string" && val.length > 0 && !isEncryptedValue(val)) {
            updates.push(`${col} = ?`);
            params.push(encryptWithKey(val, dek));
            migratedFields += 1;
          }
        }

        if (updates.length > 0) {
          params.push(row[spec.pk]);
          sqlite
            .prepare(`UPDATE ${spec.table} SET ${updates.join(", ")} WHERE ${spec.pk} = ?`)
            .run(...params);
        }
      }
    }

    if (tableExists(sqlite, "app_settings")) {
      const blocklistRow = sqlite
        .prepare("SELECT value FROM app_settings WHERE key = ?")
        .get("pii_blocklist") as { value?: string } | undefined;
      if (
        blocklistRow?.value &&
        blocklistRow.value.length > 0 &&
        !isEncryptedValue(blocklistRow.value)
      ) {
        sqlite
          .prepare("UPDATE app_settings SET value = ? WHERE key = ?")
          .run(encryptWithKey(blocklistRow.value, dek), "pii_blocklist");
        migratedFields += 1;
      }
    }
  });

  run();
  return migratedFields;
}

export async function initializeOrUnlockVault(
  password: string,
  sqlite: Database.Database
): Promise<void> {
  const saltRow = sqlite
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(KDF_SALT_KEY) as { value?: string } | undefined;
  const wrappedRow = sqlite
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(WRAPPED_DEK_KEY) as { value?: string } | undefined;

  if (!saltRow?.value && !wrappedRow?.value) {
    const salt = crypto.randomBytes(16);
    const dek = crypto.randomBytes(32);
    const kek = await deriveKek(password, salt, MODERN_SCRYPT_OPTIONS);
    try {
      const wrappedDek = encryptWithKey(dek.toString("base64url"), kek);
      const kdfParamsJson = JSON.stringify({
        N: MODERN_SCRYPT_OPTIONS.N,
        r: MODERN_SCRYPT_OPTIONS.r,
        p: MODERN_SCRYPT_OPTIONS.p,
      });
      const initTx = sqlite.transaction(() => {
        const upsert = sqlite.prepare(
          `INSERT INTO app_settings (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`
        );
        upsert.run(KDF_SALT_KEY, salt.toString("base64url"));
        upsert.run(KDF_PARAMS_KEY, kdfParamsJson);
        upsert.run(WRAPPED_DEK_KEY, wrappedDek);
        migratePlaintextRowsToEncrypted(sqlite, dek);
        upsert.run(SCHEMA_VERSION_KEY, VAULT_MIGRATION_VERSION);
      });
      initTx();
      globalForVault.__nordicLedgerVaultDek = dek;
    } catch (err) {
      dek.fill(0);
      throw err;
    } finally {
      kek.fill(0);
    }
    return;
  }

  if (!saltRow?.value || !wrappedRow?.value) {
    throw new Error("Vault key metadata is incomplete");
  }

  const kdfParamsRow = sqlite
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(KDF_PARAMS_KEY) as { value?: string } | undefined;
  const schemaVersionRow = sqlite
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(SCHEMA_VERSION_KEY) as { value?: string } | undefined;

  const salt = Buffer.from(saltRow.value, "base64url");
  const kdfOptions = parseKdfOptions(kdfParamsRow?.value);
  const kek = await deriveKek(password, salt, kdfOptions);
  try {
    const dekB64 = decryptWithKey(wrappedRow.value, kek);
    const dek = Buffer.from(dekB64, "base64url");
    if (dek.length !== 32) {
      dek.fill(0);
      throw new Error("Unwrapped vault key has invalid length");
    }
    if (schemaVersionRow?.value !== VAULT_MIGRATION_VERSION) {
      const migrateTx = sqlite.transaction(() => {
        migratePlaintextRowsToEncrypted(sqlite, dek);
        sqlite
          .prepare(
            `INSERT INTO app_settings (key, value) VALUES (?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`
          )
          .run(SCHEMA_VERSION_KEY, VAULT_MIGRATION_VERSION);
      });
      migrateTx();
    }
    globalForVault.__nordicLedgerVaultDek = dek;
  } finally {
    kek.fill(0);
  }
}

export async function rewrapVaultKey(
  newPassword: string,
  sqlite: Database.Database,
  extraTxOps?: (dbConn: Database.Database) => void
): Promise<void> {
  const dek = getDek();
  const salt = crypto.randomBytes(16);
  const kek = await deriveKek(newPassword, salt, MODERN_SCRYPT_OPTIONS);
  const kdfParamsJson = JSON.stringify({
    N: MODERN_SCRYPT_OPTIONS.N,
    r: MODERN_SCRYPT_OPTIONS.r,
    p: MODERN_SCRYPT_OPTIONS.p,
  });
  try {
    const wrappedDek = encryptWithKey(dek.toString("base64url"), kek);
    const tx = sqlite.transaction(() => {
      const upsert = sqlite.prepare(
        `INSERT INTO app_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      );
      upsert.run(KDF_SALT_KEY, salt.toString("base64url"));
      upsert.run(KDF_PARAMS_KEY, kdfParamsJson);
      upsert.run(WRAPPED_DEK_KEY, wrappedDek);
      if (extraTxOps) {
        extraTxOps(sqlite);
      }
    });
    tx();
  } finally {
    kek.fill(0);
  }
}
