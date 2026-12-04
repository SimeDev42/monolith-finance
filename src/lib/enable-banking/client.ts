import { generateEnableBankingJwt, getEnableBankingConfig } from "./auth";

export interface AspspInfo {
  name: string;
  country: string;
  logo?: string;
  psu_types?: string[];
  maximum_consent_validity?: number;
}

export interface EnableBankingAccount {
  uid: string;
  account_id?: { iban?: string; other?: { identification?: string } };
  name?: string;
  currency?: string;
  cash_account_type?: string;
}

export interface EnableBankingBalance {
  balance_amount?: { amount?: string; currency?: string };
  balance_type?: string;
}

export interface EnableBankingTransaction {
  entry_reference?: string;
  transaction_id?: string;
  booking_date?: string;
  value_date?: string;
  transaction_amount?: { amount?: string; currency?: string };
  credit_debit_indicator?: "CRDT" | "DBIT";
  status?: string;
  creditor?: { name?: string };
  debtor?: { name?: string };
  remittance_information?: string[];
}

async function ebFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const { baseUrl } = getEnableBankingConfig();
  const jwt = await generateEnableBankingJwt();

  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${jwt}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Enable Banking API ${path} failed (${res.status}): ${text}`);
  }
  return (await res.json()) as T;
}

export async function getAspsps(country?: string): Promise<AspspInfo[]> {
  const query = country ? `?country=${encodeURIComponent(country)}` : "";
  const data = await ebFetch<{ aspsps?: AspspInfo[] }>(`/aspsps${query}`);
  return data.aspsps || [];
}

export async function startBankAuth(params: {
  aspspName: string;
  aspspCountry: string;
  redirectUrl: string;
  state: string;
  validDays?: number;
}): Promise<{ url: string }> {
  const validUntil = new Date(
    Date.now() + (params.validDays ?? 90) * 24 * 60 * 60 * 1000
  ).toISOString();

  return ebFetch<{ url: string }>("/auth", {
    method: "POST",
    body: JSON.stringify({
      access: {
        balances: true,
        transactions: true,
        valid_until: validUntil,
      },
      aspsp: {
        name: params.aspspName,
        country: params.aspspCountry,
      },
      psu_type: "personal",
      redirect_url: params.redirectUrl,
      state: params.state,
    }),
  });
}

export async function createBankSession(code: string): Promise<{
  session_id: string;
  accounts: EnableBankingAccount[];
  access?: { valid_until?: string };
}> {
  return ebFetch("/sessions", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export async function getAccountBalances(accountUid: string): Promise<EnableBankingBalance[]> {
  const data = await ebFetch<{ balances?: EnableBankingBalance[] }>(
    `/accounts/${encodeURIComponent(accountUid)}/balances`
  );
  return data.balances || [];
}

export async function getAccountTransactions(
  accountUid: string,
  dateFrom?: string
): Promise<EnableBankingTransaction[]> {
  const all: EnableBankingTransaction[] = [];
  let continuationKey: string | undefined;

  for (let page = 0; page < 50; page++) {
    const params = new URLSearchParams();
    if (dateFrom) params.set("date_from", dateFrom);
    if (continuationKey) params.set("continuation_key", continuationKey);
    const qs = params.toString() ? `?${params.toString()}` : "";

    const data = await ebFetch<{
      transactions?: EnableBankingTransaction[];
      continuation_key?: string;
    }>(`/accounts/${encodeURIComponent(accountUid)}/transactions${qs}`);

    if (data.transactions?.length) {
      all.push(...data.transactions);
    }
    continuationKey = data.continuation_key;
    if (!continuationKey) break;
  }

  if (continuationKey) {
    console.warn(
      `[enable-banking] Transaction pagination reached 50-page limit for account ${accountUid}; older transactions may remain.`
    );
  }

  return all;
}
