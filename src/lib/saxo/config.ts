import { SignJWT, jwtVerify } from "jose";
import { getAuthSecret } from "@/lib/auth/session";

export type SaxoEnvironment = "live" | "sim";

export type HoldingAssetClass =
  | "equity"
  | "etf"
  | "crypto"
  | "bond"
  | "real_estate"
  | "cash";

export interface SaxoConfig {
  env: SaxoEnvironment;
  appKey: string;
  appSecret: string;
  authBaseUrl: string;
  gatewayBaseUrl: string;
  redirectUriOverride: string;
  isConfigured: boolean;
  configError: string | null;
}

export function getSaxoConfig(): SaxoConfig {
  const rawEnv = process.env.SAXO_ENV?.trim().toLowerCase();
  const env: SaxoEnvironment = rawEnv === "sim" ? "sim" : "live";
  const appKey = process.env.SAXO_APP_KEY?.trim() || "";
  const appSecret = process.env.SAXO_APP_SECRET?.trim() || "";
  const redirectUriOverride = process.env.SAXO_REDIRECT_URI?.trim() || "";

  const authBaseUrl =
    env === "sim"
      ? "https://sim.logonvalidation.net"
      : "https://live.logonvalidation.net";
  const gatewayBaseUrl =
    env === "sim"
      ? "https://gateway.saxobank.com/sim/openapi"
      : "https://gateway.saxobank.com/openapi";

  let configError: string | null = null;
  if (!appKey && !appSecret) {
    configError =
      "Saxo Bank is not configured in .env (set SAXO_APP_KEY and SAXO_APP_SECRET from developer.saxo).";
  } else if (!appKey) {
    configError = "SAXO_APP_KEY is missing in .env.";
  } else if (!appSecret) {
    configError = "SAXO_APP_SECRET is missing in .env.";
  }

  return {
    env,
    appKey,
    appSecret,
    authBaseUrl,
    gatewayBaseUrl,
    redirectUriOverride,
    isConfigured: Boolean(appKey && appSecret),
    configError,
  };
}

export async function signSaxoOAuthState(payload: { env: SaxoEnvironment }): Promise<string> {
  return new SignJWT({ provider: "saxo", env: payload.env })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("15m")
    .sign(getAuthSecret());
}

export async function verifySaxoOAuthState(
  state: string
): Promise<{ env: SaxoEnvironment } | null> {
  try {
    const { payload } = await jwtVerify(state, getAuthSecret());
    if (payload.provider === "saxo" && (payload.env === "live" || payload.env === "sim")) {
      return { env: payload.env };
    }
    return null;
  } catch {
    return null;
  }
}

export function mapSaxoAssetClass(assetType?: string): HoldingAssetClass {
  const norm = (assetType || "").trim().toLowerCase();
  if (!norm) return "equity";
  if (
    norm === "etf" ||
    norm === "etc" ||
    norm === "etn" ||
    norm === "mutualfund" ||
    norm === "fund"
  ) {
    return "etf";
  }
  if (norm === "bond") return "bond";
  if (norm.includes("crypto")) return "crypto";
  if (norm === "cash" || norm === "fxspot") return "cash";
  return "equity";
}
