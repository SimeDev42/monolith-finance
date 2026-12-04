import { describe, expect, it } from "vitest";
import { convertMinorUnits, isCurrencyCode, toMinorUnits } from "./currency";
import { computeCashFlow, computeNetWorth, simulateDebtPayoff } from "./calculations";
import { computeBudgetRolloverMinor, shiftMonth } from "./budget-rollover";
import { getEffectiveMonth } from "./period";

describe("currency & minor units", () => {
  it("parses European comma and dot decimals into minor units", () => {
    expect(toMinorUnits("1.234,56")).toBe(123456);
    expect(toMinorUnits("1,234")).toBe(123400);
    expect(toMinorUnits("1,234,567")).toBe(123456700);
    expect(toMinorUnits("-450.25")).toBe(-45025);
    expect(toMinorUnits(99.9)).toBe(9990);
  });

  it("converts EUR <-> DKK accurately using rate", () => {
    expect(convertMinorUnits(10000, "EUR", "DKK", 7.46038)).toBe(74604);
    expect(convertMinorUnits(74604, "DKK", "EUR", 7.46038)).toBe(10000);
    expect(convertMinorUnits(5000, "DKK", "DKK", 7.46038)).toBe(5000);
  });

  it("converts cross-currencies accurately via FxRatesMap and validates codes", () => {
    const table = {
      EUR: 1,
      USD: 1.1,
      GBP: 0.85,
      DKK: 7.46038,
      SEK: 11.0,
      NOK: 11.5,
      CHF: 0.95,
      PLN: 4.4,
    };

    expect(convertMinorUnits(11000, "USD", "EUR", table)).toBe(10000);
    expect(convertMinorUnits(11000, "USD", "GBP", table)).toBe(8500);
    expect(convertMinorUnits(11000, "SEK", "PLN", table)).toBe(4400);
    expect(isCurrencyCode("USD")).toBe(true);
    expect(isCurrencyCode("CHF")).toBe(true);
    expect(isCurrencyCode("JPY")).toBe(false);
    expect(isCurrencyCode(null)).toBe(false);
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
    expect(avalanche.capped).toBe(false);

    const capped = simulateDebtPayoff(
      [{ id: 1, name: "Huge Loan", balanceMinor: 100_000_000, aprBps: 1500, currency: "DKK" }],
      1000,
      "avalanche",
      "DKK"
    );
    expect(capped.capped).toBe(true);
    expect(capped.monthsToPayoff).toBe(360);

    const dupNames = simulateDebtPayoff(
      [
        { id: 10, name: "Loan", balanceMinor: 10000, aprBps: 500, currency: "DKK" },
        { id: 11, name: "Loan", balanceMinor: 10000, aprBps: 400, currency: "DKK" },
      ],
      50000,
      "avalanche",
      "DKK"
    );
    expect(dupNames.payoffOrder).toEqual(["Loan", "Loan"]);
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

  it("shifts months across year boundaries and calculates unspent budget rollover", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");

    expect(
      computeBudgetRolloverMinor({
        monthlyLimitMinor: 250_000,
        prevMonthSpentMinor: 180_000,
        rolloverEnabled: true,
      })
    ).toEqual({
      rolloverMinor: 70_000,
      effectiveLimitMinor: 320_000,
    });

    expect(
      computeBudgetRolloverMinor({
        monthlyLimitMinor: 250_000,
        prevMonthSpentMinor: 300_000,
        rolloverEnabled: true,
      })
    ).toEqual({
      rolloverMinor: 0,
      effectiveLimitMinor: 250_000,
    });

    expect(
      computeBudgetRolloverMinor({
        monthlyLimitMinor: 250_000,
        prevMonthSpentMinor: 100_000,
        rolloverEnabled: false,
      })
    ).toEqual({
      rolloverMinor: 0,
      effectiveLimitMinor: 250_000,
    });
  });
});
