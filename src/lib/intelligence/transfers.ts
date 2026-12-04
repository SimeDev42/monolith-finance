import {
  convertMinorUnits,
  DEFAULT_FX_RATES,
  type CurrencyCode,
  type FxRatesMap,
} from "@/lib/finance/currency";

export interface TransferAccountLike {
  id: number;
  name: string;
  institution?: string;
}

export interface TransferTxLike {
  id?: number;
  accountId: number;
  amount: number;
  currency: CurrencyCode;
  bookingDate: string;
  merchant: string;
  description: string;
  isTransfer?: boolean;
}

const ROUNDUP_ACCOUNT_RE = /cushion|vault|pocket|spare|round[\s-]?up/i;
const ROUNDUP_TEXT_RE = /round[\s-]?up|spare[\s-]?change|to\s+cushion|from\s+cushion|cushion\s+fund|to\s+pocket|to\s+vault/i;

/**
 * Detects Revolut spare-change roundups into/out of a Cushion Fund / Vault / Pocket account.
 * Small additions (<= 10 EUR or <= 75 DKK) to a cushion/vault account or with roundup wording
 * are treated as internal micro-savings transfers rather than income or expenses.
 */
export function isRevolutRoundup(
  tx: Pick<TransferTxLike, "amount" | "currency" | "merchant" | "description">,
  account?: TransferAccountLike
): boolean {
  const absAmt = Math.abs(tx.amount);
  const maxMinor = convertMinorUnits(1000, "EUR", tx.currency, DEFAULT_FX_RATES);
  if (absAmt === 0 || absAmt > maxMinor) return false;

  const text = `${tx.merchant} ${tx.description}`;
  if (ROUNDUP_TEXT_RE.test(text)) return true;

  if (account && ROUNDUP_ACCOUNT_RE.test(account.name)) {
    return true;
  }

  return false;
}

export interface TransferPair {
  outTxId: number;
  inTxId: number;
  pairIndex: number;
}

/**
 * Finds pairs of opposite-sign transactions across different accounts within +/- 5 days
 * (supporting both same-currency and multi-currency FX transfers within +/- 2.5% tolerance).
 */
export function findTransferPairs(
  txs: (TransferTxLike & { id: number })[],
  rateOrTable: number | FxRatesMap = DEFAULT_FX_RATES
): TransferPair[] {
  const matched = new Set<number>();
  const pairs: TransferPair[] = [];
  const sorted = [...txs].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    if (matched.has(a.id) || a.amount === 0) continue;

    const aTime = new Date(a.bookingDate).getTime();
    const aEur = convertMinorUnits(a.amount, a.currency, "EUR", rateOrTable);

    let bestCandidate: { idx: number; id: number; amount: number; diffRatio: number; dayDiff: number } | null = null;

    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      if (matched.has(b.id) || b.accountId === a.accountId) continue;

      const bTime = new Date(b.bookingDate).getTime();
      const dayDiff = Math.abs(bTime - aTime) / (1000 * 60 * 60 * 24);
      if (dayDiff > 5) break;

      if ((a.amount > 0 && b.amount > 0) || (a.amount < 0 && b.amount < 0)) continue;

      const bEur = convertMinorUnits(b.amount, b.currency, "EUR", rateOrTable);
      const absA = Math.abs(aEur);
      const absB = Math.abs(bEur);
      if (absA === 0 || absB === 0) continue;

      const diffRatio =
        a.currency === b.currency
          ? a.amount === -b.amount
            ? 0
            : Math.abs(Math.abs(a.amount) - Math.abs(b.amount)) / Math.max(Math.abs(a.amount), Math.abs(b.amount))
          : Math.abs(absA - absB) / Math.max(absA, absB);
      const tolerance = a.currency === b.currency ? 0 : 0.025;
      if (diffRatio <= tolerance) {
        if (
          !bestCandidate ||
          diffRatio < bestCandidate.diffRatio ||
          (diffRatio === bestCandidate.diffRatio && dayDiff < bestCandidate.dayDiff)
        ) {
          bestCandidate = { idx: j, id: b.id, amount: b.amount, diffRatio, dayDiff };
        }
      }
    }

    if (bestCandidate) {
      matched.add(a.id);
      matched.add(bestCandidate.id);
      pairs.push({
        outTxId: a.amount < 0 ? a.id : bestCandidate.id,
        inTxId: a.amount > 0 ? a.id : bestCandidate.id,
        pairIndex: pairs.length + 1,
      });
    }
  }

  return pairs;
}

export function findTransferPairIds(
  txs: (TransferTxLike & { id: number })[],
  rateOrTable: number | FxRatesMap = DEFAULT_FX_RATES
): Set<number> {
  const ids = new Set<number>();
  for (const p of findTransferPairs(txs, rateOrTable)) {
    ids.add(p.outTxId);
    ids.add(p.inTxId);
  }
  return ids;
}
