export const ACCOUNT_TYPES = [
  "checking",
  "savings",
  "credit",
  "investment",
  "loan",
  "cash",
] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  checking: "Checking",
  savings: "Savings",
  credit: "Credit",
  investment: "Investment",
  loan: "Loan",
  cash: "Cash",
};

export const FLOW_ROLES = [
  "operating",
  "cushion",
  "investment",
  "excluded",
] as const;

export type FlowRole = (typeof FLOW_ROLES)[number];

export const FLOW_ROLE_LABELS: Record<FlowRole, string> = {
  operating: "Operating (Income & Expenses)",
  cushion: "Cushion Fund",
  investment: "Investments",
  excluded: "Excluded from Flow",
};

const VALID_FLOW_ROLES = new Set<string>(FLOW_ROLES);

export function resolveAccountFlowRole(acc: {
  type: string;
  name: string;
  flowRole?: string | null;
}): FlowRole {
  if (acc.flowRole && VALID_FLOW_ROLES.has(acc.flowRole)) {
    return acc.flowRole as FlowRole;
  }
  if (acc.type === "investment") {
    return "investment";
  }
  if (/cushion|vault|pocket/i.test(acc.name)) {
    return "cushion";
  }
  return "operating";
}
