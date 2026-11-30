import { describe, expect, it } from "vitest";
import { convertMinorUnits, toMinorUnits } from "./currency";
import { computeCashFlow, computeNetWorth, simulateDebtPayoff } from "./calculations";
import { getEffectiveMonth } from "./period";

describe("currency & minor units", () => {
  it("parses European comma and dot decimals into minor units", () => {
    expect(toMinorUnits("1.234,56")).toBe(123456);
    expect(toMinorUnits("-450.25")).toBe(-45025);
    expect(toMinorUnits(99.9)).toBe(9990);
  });

  it("converts EUR <-> DKK accurately using rate", () => {
    expect(convertMinorUnits(10000, "EUR", "DKK", 7.46038)).toBe(74604);
    expect(convertMinorUnits(74604, "DKK", "EUR", 7.46038)).toBe(10000);
    expect(convertMinorUnits(5000, "DKK", "DKK", 7.46038)).toBe(5000);
  });
});

describe("financial calculations", () => {
  it("computes net worth across EUR and DKK accounts", () => {
    const res = computeNetWorth(
      [
        { type: "checking", balance: 100000, currency: "EUR" }, // €1,000 -> 7,460 DKK
        { type: "savings", balance: 500000, currency: "DKK" }, // 5,000 DKK
        { type: "loan", balance: -200000, currency: "DKK" }, // -2,000 DKK
      ],
      "DKK",
      7.46
    );
    expect(res.assets).toBe(1246000);
    expect(res.liabilities).toBe(200000);
    expect(res.netWorth).toBe(1046000);
  });

  it("excludes internal transfers from cash flow and savings rate", () => {
    const res = computeCashFlow(
      [
        { amount: 100000, currency: "DKK", isTransfer: false, bookingDate: "2026-11-01" },
        { amount: -40000, currency: "DKK", isTransfer: false, bookingDate: "2026-11-02" },
        { amount: -30000, currency: "DKK", isTransfer: true, bookingDate: "2026-11-03" },
      ],
      "DKK",
      7.46
    );
    expect(res.income).toBe(100000);
    expect(res.expenses).toBe(40000);
    expect(res.netSavings).toBe(60000);
    expect(res.savingsRate).toBe(60);
  });

  it("avalanche pays less or equal interest than snowball", () => {
    const debts = [
      { id: 1, name: "Small Low APR", balanceMinor: 100000, aprBps: 200, currency: "DKK" as const },
      { id: 2, name: "Larger High APR", balanceMinor: 300000, aprBps: 1200, currency: "DKK" as const },
    ];
    const avalanche = simulateDebtPayoff(debts, 50000, "avalanche", "DKK");
    const snowball = simulateDebtPayoff(debts, 50000, "snowball", "DKK");

    expect(avalanche.totalInterestPaidMinor).toBeLessThanOrEqual(snowball.totalInterestPaidMinor);
    expect(avalanche.payoffOrder[0]).toBe("Larger High APR");
    expect(snowball.payoffOrder[0]).toBe("Small Low APR");
  });

  it("shifts late-month salary and SU (day 25+) to the incoming month", () => {
    expect(
      getEffectiveMonth(
        { bookingDate: "2026-10-30", amount: 682000, isTransfer: false, merchant: "Udbetaling Danmark" },
        "su-grants"
      )
    ).toBe("2026-11");

    expect(
      getEffectiveMonth(
        { bookingDate: "2026-11-29", amount: 1125000, isTransfer: false, merchant: "Salary" },
        "salary"
      )
    ).toBe("2026-12");

    expect(
      getEffectiveMonth(
        { bookingDate: "2026-11-05", amount: 1364000, isTransfer: false, merchant: "SU" },
        "su-grants"
      )
    ).toBe("2026-11");

    expect(
      getEffectiveMonth(
        { bookingDate: "2026-11-05", amount: 682000, isTransfer: false, budgetMonth: "2026-10" },
        "su-grants"
      )
    ).toBe("2026-10");
  });
});
