import { getSaxoConfig } from "./config";

export interface SaxoTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_in: number;
  refresh_token_expires_in?: number;
}

export interface SaxoAccount {
  AccountId: string;
  AccountKey: string;
  ClientKey: string;
  Currency: string;
  DisplayName?: string;
  Active?: boolean;
  AccountType?: string;
}

export interface SaxoBalanceResponse {
  CashBalance?: number;
  TotalValue?: number;
  Currency?: string;
  UnrealizedMarginProfitLoss?: number;
}

export interface SaxoPosition {
  PositionId: string;
  PositionBase?: {
    AccountId?: string;
    AccountKey?: string;
    Amount?: number;
    AssetType?: string;
    OpenPrice?: number;
    Uic?: number;
  };
  PositionView?: {
    CurrentPrice?: number;
    MarketValue?: number;
    ExposureCurrency?: string;
    ProfitLossOnTrade?: number;
  };
  DisplayAndFormat?: {
    Symbol?: string;
    Description?: string;
    Currency?: string;
    Decimals?: number;
  };
}

export function buildSaxoAuthorizeUrl(redirectUri: string, state: string): string {
  const cfg = getSaxoConfig();
  if (!cfg.isConfigured) {
    throw new Error(cfg.configError || "Saxo Bank is not configured.");
  }

  const params = new URLSearchParams({
    response_type: "code",
    client_id: cfg.appKey,
    redirect_uri: redirectUri,
    state,
  });

  return `${cfg.authBaseUrl}/authorize?${params.toString()}`;
}

async function postSaxoToken(params: URLSearchParams): Promise<SaxoTokenResponse> {
  const cfg = getSaxoConfig();
  if (!cfg.isConfigured) {
    throw new Error(cfg.configError || "Saxo Bank is not configured.");
  }

  const res = await fetch(`${cfg.authBaseUrl}/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: params.toString(),
  });

  const data = (await res.json().catch(() => null)) as
    | (SaxoTokenResponse & { error?: string; error_description?: string })
    | null;

  if (!res.ok || !data?.access_token) {
    const detail = data?.error_description || data?.error || `HTTP ${res.status}`;
    throw new Error(`Saxo token request failed: ${detail}`);
  }

  return data;
}

export async function exchangeSaxoCode(
  code: string,
  redirectUri: string
): Promise<SaxoTokenResponse> {
  const cfg = getSaxoConfig();
  return postSaxoToken(
    new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: cfg.appKey,
      client_secret: cfg.appSecret,
      redirect_uri: redirectUri,
    })
  );
}

export async function refreshSaxoToken(refreshToken: string): Promise<SaxoTokenResponse> {
  const cfg = getSaxoConfig();
  return postSaxoToken(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: cfg.appKey,
      client_secret: cfg.appSecret,
    })
  );
}

async function saxoGet<T>(accessToken: string, path: string): Promise<T> {
  const cfg = getSaxoConfig();
  const res = await fetch(`${cfg.gatewayBaseUrl}${path}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Saxo API ${path} failed (${res.status}): ${text.slice(0, 200)}`);
  }
  return JSON.parse(text) as T;
}

export async function getSaxoAccounts(accessToken: string): Promise<SaxoAccount[]> {
  const data = await saxoGet<{ Data?: SaxoAccount[] }>(accessToken, "/port/v1/accounts/me");
  return data.Data || [];
}

export async function getSaxoAccountBalance(
  accessToken: string,
  clientKey: string,
  accountKey: string
): Promise<SaxoBalanceResponse> {
  const qs = new URLSearchParams({
    ClientKey: clientKey,
    AccountKey: accountKey,
  });
  return saxoGet<SaxoBalanceResponse>(accessToken, `/port/v1/balances?${qs.toString()}`);
}

export async function getSaxoClientBalance(accessToken: string): Promise<SaxoBalanceResponse> {
  return saxoGet<SaxoBalanceResponse>(accessToken, "/port/v1/balances/me");
}

export async function getSaxoPositions(accessToken: string): Promise<SaxoPosition[]> {
  const data = await saxoGet<{ Data?: SaxoPosition[] }>(
    accessToken,
    "/port/v1/positions/me?FieldGroups=PositionBase,PositionView,DisplayAndFormat"
  );
  return data.Data || [];
}
