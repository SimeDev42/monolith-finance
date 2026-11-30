import { convertMinorUnits, type CurrencyCode, DEFAULT_EUR_DKK_RATE } from "./currency";

export interface AccountLike {
  type: "checking" | "savings" | "credit" | "investment" | "loan" | "cash";
  balance: number;
  currency: CurrencyCode;
  isHidden?: boolean;
  aprBps?: number | null;
  name?: string;
}

export interface TransactionLike {
  amount: number;
  currency: CurrencyCode;
  isTransfer: boolean;
  bookingDate: string;
  categoryId?: number | null;
}

export function computeNetWorth(
  accounts: AccountLike[],
  displayCurrency: CurrencyCode,
  eurToDkkRate: number = DEFAULT_EUR_DKK_RATE
) {
  let assets = 0;
  let liabilities = 0;

  for (const acc of accounts) {
    if (acc.isHidden) continue;
    const converted = convertMinorUnits(acc.balance, acc.currency, displayCurrency, eurToDkkRate);
    if (acc.type === "credit" || acc.type === "loan") {
      liabilities += Math.abs(converted);
    } else if (converted >= 0) {
      assets += converted;
    } else {
      liabilities += Math.abs(converted);
    }
  }

  return {
    assets,
    liabilities,
    netWorth: assets - liabilities,
  };
}

export function computeCashFlow(
  transactions: TransactionLike[],
  displayCurrency: CurrencyCode,
  eurToDkkRate: number = DEFAULT_EUR_DKK_RATE
) {
  let income = 0;
  let expenses = 0;

  for (const tx of transactions) {
    if (tx.isTransfer) continue;
    const converted = convertMinorUnits(tx.amount, tx.currency, displayCurrency, eurToDkkRate);
    if (converted >= 0) {
      income += converted;
    } else {
      expenses += Math.abs(converted);
    }
  }

  const netSavings = income - expenses;
  const savingsRate = income > 0 ? Math.round((netSavings / income) * 1000) / 10 : 0;

  return {
    income,
    expenses,
    netSavings,
    savingsRate,
  };
}

export interface DebtAccountInput {
  id: number;
  name: string;
  balanceMinor: number; // positive magnitude of debt
  aprBps: number; // e.g. 450 = 4.5%
  currency: CurrencyCode;
}

export interface PayoffSimulationResult {
  strategy: "avalanche" | "snowball";
  monthsToPayoff: number;
  totalInterestPaidMinor: number;
  payoffOrder: string[];
}

/**
 * Simulates debt payoff under Avalanche (highest APR first) or Snowball (smallest balance first).
 */
export function simulateDebtPayoff(
  debts: DebtAccountInput[],
  monthlyBudgetMinor: number,
  strategy: "avalanche" | "snowball",
  displayCurrency: CurrencyCode,
  eurToDkkRate: number = DEFAULT_EUR_DKK_RATE
): PayoffSimulationResult {
  const active = debts
    .map((d) => ({
      id: d.id,
      name: d.name,
      balance: Math.abs(convertMinorUnits(d.balanceMinor, d.currency, displayCurrency, eurToDkkRate)),
      apr: (d.aprBps || 0) / 10000,
    }))
    .filter((d) => d.balance > 0);

  if (active.length === 0 || monthlyBudgetMinor <= 0) {
    return { strategy, monthsToPayoff: 0, totalInterestPaidMinor: 0, payoffOrder: [] };
  }

  const ordered = [...active].sort((a, b) =>
    strategy === "avalanche" ? b.apr - a.apr : a.balance - b.balance
  );

  let months = 0;
  let totalInterest = 0;
  const payoffOrder: string[] = [];
  const maxMonths = 360; // 30 years cap

  while (ordered.some((d) => d.balance > 0) && months < maxMonths) {
    months++;
    let remainingBudget = monthlyBudgetMinor;

    // 1. Accrue monthly interest
    for (const debt of ordered) {
      if (debt.balance <= 0) continue;
      const monthlyInterest = Math.round((debt.balance * debt.apr) / 12);
      debt.balance += monthlyInterest;
      totalInterest += monthlyInterest;
    }

    // 2. Apply payments according to strategy order
    for (const debt of ordered) {
      if (debt.balance <= 0 || remainingBudget <= 0) continue;
      const payment = Math.min(debt.balance, remainingBudget);
      debt.balance -= payment;
      remainingBudget -= payment;
      if (debt.balance === 0 && !payoffOrder.includes(debt.name)) {
        payoffOrder.push(debt.name);
      }
    }
  }

  return {
    strategy,
    monthsToPayoff: months,
    totalInterestPaidMinor: totalInterest,
    payoffOrder,
  };
}
