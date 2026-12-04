import crypto from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import {
  ENC_PREFIX,
  VAULT_MIGRATION_VERSION,
  VaultLockedError,
  decryptField,
  decryptWithKey,
  encryptField,
  encryptWithKey,
  initializeOrUnlockVault,
  isEncryptedValue,
  isVaultUnlocked,
  lockVault,
  migratePlaintextRowsToEncrypted,
  rewrapVaultKey,
} from "./vault";

function createTestSqlite(): Database.Database {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      iban TEXT,
      name TEXT NOT NULL,
      institution TEXT NOT NULL DEFAULT 'Manual'
    );
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      merchant TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL DEFAULT '',
      extracted_text TEXT NOT NULL,
      deterministic_text TEXT NOT NULL DEFAULT '',
      redacted_markdown TEXT NOT NULL DEFAULT '',
      structured_data TEXT NOT NULL DEFAULT '{}',
      approved_markdown TEXT,
      approved_structured_data TEXT
    );
  `);
  return sqlite;
}

describe("vault AES-256-GCM encryption", () => {
  afterEach(() => {
    lockVault();
  });

  it("encrypts and decrypts payloads with unique random IVs", () => {
    const key = crypto.randomBytes(32);
    const plaintext = "CPR 010293-1234 • Salary 42.000 DKK";

    const ct1 = encryptWithKey(plaintext, key);
    const ct2 = encryptWithKey(plaintext, key);

    expect(isEncryptedValue(ct1)).toBe(true);
    expect(isEncryptedValue(ct2)).toBe(true);
    expect(ct1).not.toBe(ct2);
    expect(ct1).not.toContain("010293-1234");
    expect(ct1).not.toContain("Salary");

    expect(decryptWithKey(ct1, key)).toBe(plaintext);
    expect(decryptWithKey(ct2, key)).toBe(plaintext);
  });

  it("rejects tampered ciphertext or wrong key", () => {
    const key = crypto.randomBytes(32);
    const wrongKey = crypto.randomBytes(32);
    const ct = encryptWithKey("Sensitive IBAN DK5000400440116243", key);

    expect(() => decryptWithKey(ct, wrongKey)).toThrow();

    const parts = ct.slice(ENC_PREFIX.length).split(":");
    const tamperedData = Buffer.from(parts[2], "base64url");
    tamperedData[0] ^= 0xff;
    const tampered = `${ENC_PREFIX}${parts[0]}:${parts[1]}:${tamperedData.toString("base64url")}`;
    expect(() => decryptWithKey(tampered, key)).toThrow();
  });

  it("enforces VaultLockedError when vault is locked", async () => {
    const sqlite = createTestSqlite();
    await initializeOrUnlockVault("correct-horse-battery", sqlite);
    expect(isVaultUnlocked()).toBe(true);

    const encrypted = encryptField("Net Salary 31,450 DKK");
    expect(isEncryptedValue(encrypted)).toBe(true);
    expect(decryptField(encrypted)).toBe("Net Salary 31,450 DKK");

    lockVault();
    expect(isVaultUnlocked()).toBe(false);
    expect(() => encryptField("secret")).toThrow(VaultLockedError);
    expect(() => decryptField(encrypted)).toThrow(VaultLockedError);
    sqlite.close();
  });

  it("initializes vault, migrates existing plaintext rows atomically, and unlocks", async () => {
    const sqlite = createTestSqlite();
    sqlite
      .prepare("INSERT INTO accounts (iban, name, institution) VALUES (?, ?, ?)")
      .run("DK5000400440116243", "NemKonto", "Danske Bank");
    sqlite
      .prepare("INSERT INTO transactions (merchant, description, notes) VALUES (?, ?, ?)")
      .run("Netto", "Groceries", "Weekend receipt");
    sqlite
      .prepare(
        `INSERT INTO documents (
          title, original_filename, extracted_text, deterministic_text,
          redacted_markdown, structured_data, approved_markdown, approved_structured_data
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        "Lonseddel Jan",
        "lon-jan.pdf",
        "Raw extracted text",
        "Det redacted text",
        "# Paycheck",
        '{"netAmount":25000}',
        "# Approved",
        '{"netAmount":25000}'
      );
    sqlite
      .prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)")
      .run("pii_blocklist", JSON.stringify(["John Doe", "Secret Street 1"]));

    await initializeOrUnlockVault("my-vault-pass", sqlite);

    const rawAccount = sqlite.prepare("SELECT * FROM accounts WHERE id = 1").get() as Record<string, string>;
    const rawTx = sqlite.prepare("SELECT * FROM transactions WHERE id = 1").get() as Record<string, string>;
    const rawDoc = sqlite.prepare("SELECT * FROM documents WHERE id = 1").get() as Record<string, string>;
    const rawBlocklist = sqlite
      .prepare("SELECT value FROM app_settings WHERE key = 'pii_blocklist'")
      .get() as { value: string };

    expect(isEncryptedValue(rawAccount.iban)).toBe(true);
    expect(isEncryptedValue(rawAccount.name)).toBe(true);
    expect(isEncryptedValue(rawTx.merchant)).toBe(true);
    expect(isEncryptedValue(rawDoc.extracted_text)).toBe(true);
    expect(isEncryptedValue(rawDoc.approved_markdown)).toBe(true);
    expect(isEncryptedValue(rawBlocklist.value)).toBe(true);

    expect(rawDoc.extracted_text).not.toContain("Raw extracted");
    expect(decryptField(rawAccount.iban)).toBe("DK5000400440116243");
    expect(decryptField(rawDoc.approved_structured_data)).toBe('{"netAmount":25000}');
    expect(JSON.parse(decryptField(rawBlocklist.value))).toEqual(["John Doe", "Secret Street 1"]);

    // Running migration again is idempotent
    expect(migratePlaintextRowsToEncrypted(sqlite)).toBe(0);

    // Wrong password cannot unlock after locking
    lockVault();
    await expect(initializeOrUnlockVault("wrong-pass", sqlite)).rejects.toThrow();
    expect(isVaultUnlocked()).toBe(false);

    // Correct password unlocks again and decrypts existing data
    await initializeOrUnlockVault("my-vault-pass", sqlite);
    expect(decryptField(rawAccount.name)).toBe("NemKonto");
    sqlite.close();
  });

  it("rewraps DEK on password change without re-encrypting rows", async () => {
    const sqlite = createTestSqlite();
    await initializeOrUnlockVault("initial-pass", sqlite);
    const cipherBefore = encryptField("Rent 8,500 DKK");

    await rewrapVaultKey("updated-pass", sqlite);
    lockVault();

    await expect(initializeOrUnlockVault("initial-pass", sqlite)).rejects.toThrow();
    await initializeOrUnlockVault("updated-pass", sqlite);
    expect(decryptField(cipherBefore)).toBe("Rent 8,500 DKK");
    sqlite.close();
  });

  it("unlocks legacy N=16384 vaults without kdf_params, tracks schema version, and runs extra atomic tx on rewrap", async () => {
    const sqlite = createTestSqlite();
    const legacySalt = crypto.randomBytes(16);
    const dek = crypto.randomBytes(32);
    const legacyKek = crypto.scryptSync("legacy-pass-123", legacySalt, 32, { N: 16384, r: 8, p: 1 });
    const wrappedDek = encryptWithKey(dek.toString("base64url"), Buffer.from(legacyKek));

    sqlite.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)").run("vault_kdf_salt", legacySalt.toString("base64url"));
    sqlite.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?)").run("vault_wrapped_dek", wrappedDek);
    sqlite.prepare("INSERT INTO accounts (iban, name, institution) VALUES (?, ?, ?)").run("DK50", "Test Acc", "Bank");

    await initializeOrUnlockVault("legacy-pass-123", sqlite);
    const versionRow = sqlite
      .prepare("SELECT value FROM app_settings WHERE key = 'vault_schema_version'")
      .get() as { value: string };
    expect(versionRow.value).toBe(VAULT_MIGRATION_VERSION);

    const kdfParamsBefore = sqlite
      .prepare("SELECT value FROM app_settings WHERE key = 'vault_kdf_params'")
      .get() as { value: string } | undefined;
    expect(kdfParamsBefore).toBeUndefined();

    // Rewrap atomically writes password hash + upgrades kdf params in one transaction
    await rewrapVaultKey("stronger-pass-123", sqlite, (txDb) => {
      txDb
        .prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .run("dashboard_password_hash", "v2:salt:hash");
    });

    const hashRow = sqlite
      .prepare("SELECT value FROM app_settings WHERE key = 'dashboard_password_hash'")
      .get() as { value: string };
    const kdfParamsAfter = sqlite
      .prepare("SELECT value FROM app_settings WHERE key = 'vault_kdf_params'")
      .get() as { value: string };
    expect(hashRow.value).toBe("v2:salt:hash");
    expect(JSON.parse(kdfParamsAfter.value).N).toBe(32768);

    lockVault();
    await initializeOrUnlockVault("stronger-pass-123", sqlite);
    expect(isVaultUnlocked()).toBe(true);
    sqlite.close();
  });
});
