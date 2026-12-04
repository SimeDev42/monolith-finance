import { describe, expect, it } from "vitest";
import {
  computeMonthlyCategorySummary,
  isWithinMonthRange,
  renderSafeExportMarkdown,
  type SafeExportPayload,
} from "./safe-export";

describe("safe database export helpers", () => {
  it("filters dates and months accurately with isWithinMonthRange", () => {
    expect(isWithinMonthRange("2026-05-14")).toBe(true);
    expect(isWithinMonthRange(null)).toBe(true);

    expect(
      isWithinMonthRange("2026-05-14", { fromMonth: "2026-04", toMonth: "2026-06" })
    ).toBe(true);
    expect(
      isWithinMonthRange("2026-03-31", { fromMonth: "2026-04", toMonth: "2026-06" })
    ).toBe(false);
    expect(
      isWithinMonthRange("2026-07-01", { fromMonth: "2026-04", toMonth: "2026-06" })
    ).toBe(false);
    expect(isWithinMonthRange(null, { fromMonth: "2026-04" })).toBe(false);
    expect(isWithinMonthRange("2026-10", { fromMonth: "2026-10", toMonth: "2026-10" })).toBe(
      true
    );
  });

  it("renders LLM-ready Markdown for selected sections without exposing sensitive keys", () => {
    const payload: SafeExportPayload = {
      exportedAt: "2026-11-30T17:00:00.000Z",
      anonymized: true,
      dateRange: { fromMonth: "2026-01", toMonth: "2026-11" },
      includedSections: [
        "accounts",
        "transactions",
        "budgets",
        "holdings",
        "goals",
        "netWorthSnapshots",
        "documents",
      ],
      accounts: [
        {
          id: 1,
          name: "Main Checking",
          institution: "Danske Bank",
          country: "DK",
          type: "checking",
          currency: "DKK",
          balance: 15250.5,
          availableBalance: 15250.5,
          aprPct: 0.5,
          isManual: true,
          isHidden: false,
          updatedAt: "2026-11-30T10:00:00.000Z",
        },
      ],
      transactions: [
        {
          id: 10,
          bookingDate: "2026-11-15",
          budgetMonth: "2026-11",
          accountName: "Main Checking",
          categoryName: "Groceries",
          amount: -325.75,
          currency: "DKK",
          merchant: "Netto",
          description: "Weekly groceries [REDACTED]",
          notes: "",
          status: "booked",
          isTransfer: false,
          tags: [],
        },
      ],
      budgets: [
        {
          id: 2,
          categoryName: "Groceries",
          monthlyLimit: 3000,
          currency: "DKK",
          rolloverEnabled: false,
          alertThresholdPct: 80,
        },
      ],
      holdings: [
        {
          id: 3,
          accountName: "Brokerage",
          symbol: "VWCE",
          name: "Vanguard FTSE All-World",
          assetClass: "etf",
          quantity: 12,
          costBasis: 105.2,
          currentPrice: 120.5,
          currency: "EUR",
          updatedAt: "2026-11-30T10:00:00.000Z",
        },
      ],
      goals: [
        {
          id: 4,
          name: "Emergency Fund",
          type: "savings",
          targetAmount: 50000,
          currentAmount: 22000,
          currency: "DKK",
          targetDate: "2027-06-01",
          linkedAccountName: "Main Checking",
        },
      ],
      netWorthSnapshots: [
        {
          id: 5,
          date: "2026-11-30",
          totalAssetsEur: 12000,
          totalLiabilitiesEur: 1500,
          netWorthEur: 10500,
        },
      ],
      documents: [
        {
          id: 7,
          title: "November 2026 Payslip",
          docType: "paycheck",
          periodMonth: "2026-11",
          approvedAt: "2026-11-30T11:00:00.000Z",
          approvedHash: "abc123",
          markdown: "# November 2026 Payslip\n\nNet Pay: 18,400.00 DKK",
          structured: { englishTitle: "November 2026 Payslip" },
        },
      ],
    };

    const md = renderSafeExportMarkdown(payload);

    expect(md).toContain("# Monolith Safe Financial Export");
    expect(md).toContain("2026-01 to 2026-11");
    expect(md).toContain("## Accounts");
    expect(md).toContain("| Main Checking | Danske Bank | checking | DKK | 15250.50 | 0.50 |");
    expect(md).toContain("## Transactions");
    expect(md).toContain("| 2026-11-15 | 2026-11 | Main Checking | Groceries | Netto | -325.75 | DKK | Weekly groceries [REDACTED] |");
    expect(md).toContain("## Budgets");
    expect(md).toContain("## Investments & Holdings");
    expect(md).toContain("## Goals");
    expect(md).toContain("## Net Worth History (EUR)");
    expect(md).toContain("## Safe Documents (Vault Approved)");
    expect(md).toContain("### November 2026 Payslip (paycheck · 2026-11)");
    expect(md).not.toContain("iban");
    expect(md).not.toContain("vault_wrapped_dek");
  });

  it("computes monthly income and expenses per category excluding transfers with FX & budgetMonth", () => {
    const summary = computeMonthlyCategorySummary({
      displayCurrency: "DKK",
      eurToDkkRate: 7.5,
      dateRange: { fromMonth: "2026-10", toMonth: "2026-11" },
      categories: [
        { id: 1, name: "Salary", type: "income", budgetGroup: "needs" },
        { id: 2, name: "Groceries", type: "expense", budgetGroup: "needs" },
        { id: 3, name: "Dining", type: "expense", budgetGroup: "wants" },
      ],
      transactions: [
        // November salary (DKK)
        {
          amount: 2000000, // 20,000.00 DKK
          currency: "DKK",
          bookingDate: "2026-10-31",
          budgetMonth: "2026-11", // shifted via budgetMonth override
          isTransfer: false,
          categoryId: 1,
        },
        // November EUR expense converted at 7.5 -> 75.00 DKK
        {
          amount: -1000, // -10.00 EUR
          currency: "EUR",
          bookingDate: "2026-11-12",
          budgetMonth: null,
          isTransfer: false,
          categoryId: 2,
        },
        // November internal transfer (must be excluded)
        {
          amount: -500000,
          currency: "DKK",
          bookingDate: "2026-11-15",
          budgetMonth: null,
          isTransfer: true,
          categoryId: 2,
        },
        // October uncategorized expense
        {
          amount: -15000, // -150.00 DKK
          currency: "DKK",
          bookingDate: "2026-10-05",
          budgetMonth: null,
          isTransfer: false,
          categoryId: null,
        },
        // September transaction outside dateRange (must be excluded)
        {
          amount: -99900,
          currency: "DKK",
          bookingDate: "2026-09-20",
          budgetMonth: null,
          isTransfer: false,
          categoryId: 3,
        },
      ],
    });

    expect(summary.currency).toBe("DKK");
    expect(summary.months).toHaveLength(2);
    // Sorted descending
    expect(summary.months[0].month).toBe("2026-11");
    expect(summary.months[0].totalIncome).toBe(20000);
    expect(summary.months[0].totalExpenses).toBe(75);
    expect(summary.months[0].net).toBe(19925);
    expect(summary.months[0].transactionCount).toBe(2);
    expect(summary.months[0].categories.map((c) => c.categoryName)).toEqual([
      "Salary",
      "Groceries",
    ]);

    expect(summary.months[1].month).toBe("2026-10");
    expect(summary.months[1].totalExpenses).toBe(150);
    expect(summary.months[1].categories[0]).toEqual({
      categoryName: "Uncategorized",
      categoryType: "uncategorized",
      budgetGroup: null,
      income: 0,
      expenses: 150,
      net: -150,
      transactionCount: 1,
    });

    const md = renderSafeExportMarkdown({
      exportedAt: "2026-11-30T23:00:00.000Z",
      anonymized: true,
      dateRange: { fromMonth: "2026-10", toMonth: "2026-11" },
      includedSections: ["monthlyCategorySummary"],
      monthlyCategorySummary: summary,
    });

    expect(md).toContain("## Monthly Income & Expenses by Category (DKK)");
    expect(md).toContain("### Monthly Totals");
    expect(md).toContain("| 2026-11 | 20000.00 | 75.00 | 19925.00 | 2 |");
    expect(md).toContain("### 2026-11");
    expect(md).toContain("| Salary | income | 20000.00 | 0.00 | 20000.00 | 1 |");
    expect(md).toContain("| Groceries | expense | 0.00 | 75.00 | -75.00 | 1 |");
    expect(md).toContain("### 2026-10");
    expect(md).toContain("| Uncategorized | uncategorized | 0.00 | 150.00 | -150.00 | 1 |");
  });
});
