import { describe, expect, it } from "vitest";
import { createLocalCategorizer, normalizeMerchant, smartCategorizeLocal } from "./learner";
import { findTransferPairIds, findTransferPairs, isRevolutRoundup } from "./transfers";
import { detectRecurringPatterns } from "./recurring-detector";
import { computeSpendingInsights } from "./insights";
import { buildLedgerAnalysis } from "./analyzer";
import { normalizeOllamaUrl } from "./ollama";
import { normalizeCsvDate } from "@/lib/finance/csv";

describe("intelligence engine", () => {
  it("normalizes noisy Danish/Italian merchant strings", () => {
    expect(normalizeMerchant("NETTO 2043 KØBENHAVN", "Dankort")).toBe("netto");
    expect(normalizeMerchant("ESSELUNGA S.P.A. MILANO 04")).toBe("esselunga");
  });

  it("learns from merchant memory and token classifier", () => {
    const res = smartCategorizeLocal(
      "Netto Nørrebro",
      "",
      [],
      [{ normalizedMerchant: "netto nørrebro", categoryId: 4, hitCount: 2 }],
      []
    );
    expect(res).toEqual({ categoryId: 4, source: "memory" });

    const history = [
      { merchant: "Espresso House", description: "Coffee", categoryId: 7 },
      { merchant: "Espresso House", description: "Latte", categoryId: 7 },
      { merchant: "Espresso House", description: "Cappuccino", categoryId: 7 },
      { merchant: "Netto", description: "Food", categoryId: 4 },
      { merchant: "Netto", description: "Milk", categoryId: 4 },
    ];
    const nb = smartCategorizeLocal("Espresso House Aarhus", "Latte", [], [], history);
    expect(nb?.categoryId).toBe(7);
    expect(nb?.source).toBe("classifier");
  });

  it("identifies Revolut roundups into Cushion Fund as transfers", () => {
    const cushionAcc = { id: 10, name: "Revolut Cushion Fund" };
    expect(
      isRevolutRoundup(
        { amount: 245, currency: "EUR", merchant: "Spare change", description: "Round-up" },
        cushionAcc
      )
    ).toBe(true);
    // Large salary deposit into a normal account is NOT a roundup
    expect(
      isRevolutRoundup(
        { amount: 150000, currency: "EUR", merchant: "Salary", description: "" },
        { id: 11, name: "Main Checking" }
      )
    ).toBe(false);
  });

  it("pairs cross-currency EUR <-> DKK internal transfers", () => {
    const pairs = findTransferPairIds(
      [
        { id: 1, accountId: 1, amount: -50000, currency: "EUR", bookingDate: "2026-11-10", merchant: "Transfer", description: "" },
        { id: 2, accountId: 2, amount: 373000, currency: "DKK", bookingDate: "2026-11-11", merchant: "From Intesa", description: "" },
        { id: 3, accountId: 1, amount: -2500, currency: "EUR", bookingDate: "2026-11-12", merchant: "Dinner", description: "" },
      ],
      7.46038
    );
    expect(pairs.has(1)).toBe(true);
    expect(pairs.has(2)).toBe(true);
    expect(pairs.has(3)).toBe(false);
  });

  it("detects recurring subscriptions and price hikes while ignoring roundups", () => {
    const detected = detectRecurringPatterns(
      [
        { id: 1, accountId: 1, amount: -9900, currency: "DKK", bookingDate: "2026-09-01", merchant: "Spotify", description: "", isTransfer: false },
        { id: 2, accountId: 1, amount: -9900, currency: "DKK", bookingDate: "2026-10-01", merchant: "Spotify", description: "", isTransfer: false },
        { id: 3, accountId: 1, amount: -11900, currency: "DKK", bookingDate: "2026-11-01", merchant: "Spotify", description: "", isTransfer: false },
        // Revolut roundups should be ignored
        { id: 4, accountId: 2, amount: 150, currency: "EUR", bookingDate: "2026-10-05", merchant: "To Cushion", description: "", isTransfer: false },
        { id: 5, accountId: 2, amount: 210, currency: "EUR", bookingDate: "2026-11-05", merchant: "To Cushion", description: "", isTransfer: false },
      ],
      [
        { id: 1, name: "Danske Checking" },
        { id: 2, name: "Revolut Cushion Fund" },
      ],
      [],
      new Set()
    );

    expect(detected.length).toBe(1);
    expect(detected[0].name).toBe("Spotify");
    expect(detected[0].cadence).toBe("monthly");
    expect(detected[0].priceHikePct).toBe(20);
  });

  it("clusters uncategorized transactions by normalized merchant and parses DK/IT CSV dates", () => {
    expect(normalizeCsvDate("18-11-2026")).toBe("2026-11-18");
    expect(normalizeCsvDate("05/11/2026")).toBe("2026-11-05");

    const analysis = buildLedgerAnalysis({
      transactions: [
        { id: 1, accountId: 1, categoryId: null, amount: -45000, currency: "DKK", bookingDate: "2026-11-02", merchant: "MOBILEPAY * ANDERS JENSEN KØBENHAVN", description: "", isTransfer: false },
        { id: 2, accountId: 1, categoryId: null, amount: -55000, currency: "DKK", bookingDate: "2026-11-10", merchant: "MOBILEPAY * ANDERS JENSEN", description: "", isTransfer: false },
        { id: 3, accountId: 1, categoryId: 4, amount: -12000, currency: "DKK", bookingDate: "2026-11-12", merchant: "Netto", description: "", isTransfer: false },
      ],
      categories: [{ id: 4, name: "Groceries", slug: "groceries", type: "expense" }],
      rules: [],
      memory: [],
      dismissedKeys: new Set(),
      displayCurrency: "DKK",
      eurToDkkRate: 7.46038,
    });

    expect(analysis.health.pctCategorized).toBe(33);
    expect(analysis.questions.length).toBe(1);
    expect(analysis.questions[0].count).toBe(2);
    expect(analysis.questions[0].transactionIds).toEqual([1, 2]);
  });

  it("normalizes and validates local/LAN inference API URLs", () => {
    expect(normalizeOllamaUrl("http://127.0.0.1:11434")).toBe("http://127.0.0.1:11434");
    expect(normalizeOllamaUrl("192.168.1.50:11434")).toBe("http://192.168.1.50:11434");
    expect(normalizeOllamaUrl("mac-studio.local:11434/")).toBe("http://mac-studio.local:11434");
    expect(normalizeOllamaUrl("https://ollama.example.ts.net/api/chat")).toBe(
      "https://ollama.example.ts.net"
    );
    expect(normalizeOllamaUrl("ftp://192.168.1.50:11434")).toBeNull();
    expect(normalizeOllamaUrl("not a url!")).toBeNull();
    expect(normalizeOllamaUrl("   ")).toBeNull();
  });

  it("matches exact same-currency transfers by best date proximity and runs O(N) createLocalCategorizer", () => {
    // 500.00 DKK vs 501.00 DKK should NOT pair under exact same-currency matching
    const sameCurrPairs = findTransferPairs(
      [
        { id: 1, accountId: 1, amount: -50000, currency: "DKK", bookingDate: "2026-11-10", merchant: "Transfer A", description: "" },
        { id: 2, accountId: 2, amount: 50100, currency: "DKK", bookingDate: "2026-11-10", merchant: "Near match", description: "" },
        { id: 3, accountId: 3, amount: 50000, currency: "DKK", bookingDate: "2026-11-11", merchant: "Exact match", description: "" },
      ],
      7.46038
    );
    expect(sameCurrPairs).toHaveLength(1);
    expect(sameCurrPairs[0]).toMatchObject({ outTxId: 1, inTxId: 3 });

    const categorizer = createLocalCategorizer(
      [{ id: 1, pattern: "netto|fotex", matchField: "both", categoryId: 4, priority: 10, isActive: true }],
      [{ normalizedMerchant: "revolut vault", categoryId: 12, hitCount: 3 }],
      [
        { merchant: "Espresso House", description: "Coffee", categoryId: 7 },
        { merchant: "Espresso House", description: "Latte", categoryId: 7 },
        { merchant: "Espresso House", description: "Mocha", categoryId: 7 },
        { merchant: "DSB", description: "Train", categoryId: 5 },
        { merchant: "DSB", description: "Ticket", categoryId: 5 },
      ]
    );
    expect(categorizer.categorize("Netto 204", "")).toEqual({ categoryId: 4, source: "rule" });
    expect(categorizer.categorize("Revolut Vault", "")).toEqual({ categoryId: 12, source: "memory" });
    expect(categorizer.categorize("Espresso House Aarhus", "Coffee")).toEqual({
      categoryId: 7,
      source: "classifier",
    });

    const insights = computeSpendingInsights({
      transactions: [],
      accounts: [],
      categories: [],
      budgets: [],
      displayCurrency: "EUR",
      eurToDkkRate: 7.46038,
    });
    expect(insights.roundupsMonthMinor).toBe(0);
  });

  it("pairs cross-account transfers up to 5 days apart but ignores 6+ day gaps", () => {
    const pairs = findTransferPairIds([
      { id: 1, accountId: 1, amount: -250000, currency: "EUR", bookingDate: "2026-11-27", merchant: "Account Reorg", description: "" },
      { id: 2, accountId: 2, amount: 250000, currency: "EUR", bookingDate: "2026-12-02", merchant: "From Checking", description: "" },
      { id: 3, accountId: 1, amount: -100000, currency: "EUR", bookingDate: "2026-11-01", merchant: "Too Old Out", description: "" },
      { id: 4, accountId: 2, amount: 100000, currency: "EUR", bookingDate: "2026-11-07", merchant: "Too Old In", description: "" },
    ]);
    expect(pairs.has(1)).toBe(true);
    expect(pairs.has(2)).toBe(true);
    expect(pairs.has(3)).toBe(false);
    expect(pairs.has(4)).toBe(false);
  });
});
