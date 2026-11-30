import { describe, expect, it } from "vitest";
import { normalizeMerchant, smartCategorizeLocal } from "./learner";
import { findTransferPairIds, isRevolutRoundup } from "./transfers";
import { detectRecurringPatterns } from "./recurring-detector";
import { buildLedgerAnalysis } from "./analyzer";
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
});
