export function shiftMonth(ym: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym);
  if (!match) return ym;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const shifted = new Date(Date.UTC(year, monthIdx + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function computeBudgetRolloverMinor(params: {
  monthlyLimitMinor: number;
  prevMonthSpentMinor: number;
  rolloverEnabled: boolean;
}): { rolloverMinor: number; effectiveLimitMinor: number } {
  const base = Math.max(0, Math.round(params.monthlyLimitMinor));
  const prevSpent = Math.max(0, Math.round(params.prevMonthSpentMinor));
  const rolloverMinor = params.rolloverEnabled ? Math.max(0, base - prevSpent) : 0;
  return {
    rolloverMinor,
    effectiveLimitMinor: base + rolloverMinor,
  };
}
