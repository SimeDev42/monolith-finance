import { afterEach, describe, expect, it } from "vitest";
import {
  getSaxoConfig,
  mapSaxoAssetClass,
  signSaxoOAuthState,
  verifySaxoOAuthState,
} from "./config";

describe("Saxo OpenAPI config & helpers", () => {
  const prevEnv = process.env.SAXO_ENV;
  const prevKey = process.env.SAXO_APP_KEY;
  const prevSecret = process.env.SAXO_APP_SECRET;

  afterEach(() => {
    if (prevEnv === undefined) delete process.env.SAXO_ENV;
    else process.env.SAXO_ENV = prevEnv;
    if (prevKey === undefined) delete process.env.SAXO_APP_KEY;
    else process.env.SAXO_APP_KEY = prevKey;
    if (prevSecret === undefined) delete process.env.SAXO_APP_SECRET;
    else process.env.SAXO_APP_SECRET = prevSecret;
  });

  it("resolves live vs sim URLs and missing credential diagnostics", () => {
    delete process.env.SAXO_ENV;
    delete process.env.SAXO_APP_KEY;
    delete process.env.SAXO_APP_SECRET;

    const missing = getSaxoConfig();
    expect(missing.env).toBe("live");
    expect(missing.authBaseUrl).toBe("https://live.logonvalidation.net");
    expect(missing.gatewayBaseUrl).toBe("https://gateway.saxobank.com/openapi");
    expect(missing.isConfigured).toBe(false);
    expect(missing.configError).toContain("SAXO_APP_KEY");

    process.env.SAXO_ENV = "sim";
    process.env.SAXO_APP_KEY = "my-app-key";
    process.env.SAXO_APP_SECRET = "my-app-secret";

    const sim = getSaxoConfig();
    expect(sim.env).toBe("sim");
    expect(sim.authBaseUrl).toBe("https://sim.logonvalidation.net");
    expect(sim.gatewayBaseUrl).toBe("https://gateway.saxobank.com/sim/openapi");
    expect(sim.isConfigured).toBe(true);
    expect(sim.configError).toBeNull();
  });

  it("maps Saxo asset types into Monolith holding asset classes", () => {
    expect(mapSaxoAssetClass("Stock")).toBe("equity");
    expect(mapSaxoAssetClass("Etf")).toBe("etf");
    expect(mapSaxoAssetClass("MutualFund")).toBe("etf");
    expect(mapSaxoAssetClass("Bond")).toBe("bond");
    expect(mapSaxoAssetClass("CryptoSpot")).toBe("crypto");
    expect(mapSaxoAssetClass("Cash")).toBe("cash");
    expect(mapSaxoAssetClass(undefined)).toBe("equity");
  });

  it("signs and verifies Saxo OAuth state tokens", async () => {
    const token = await signSaxoOAuthState({ env: "live" });
    const verified = await verifySaxoOAuthState(token);
    expect(verified).toEqual({ env: "live" });
    expect(await verifySaxoOAuthState("invalid.token.value")).toBeNull();
  });
});
