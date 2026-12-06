import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { importSPKI, jwtVerify, decodeProtectedHeader } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import { generateEnableBankingJwt } from "./auth";
import {
  getClientIp,
  getRequestOrigin,
  isHttpsRequest,
  isTrustProxyEnabled,
} from "@/lib/auth/request-origin";

describe("Enable Banking RS256 JWT", () => {
  it("signs a valid RS256 JWT with kid header and expected claims", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

    const token = await generateEnableBankingJwt("test-app-id", privateKey);
    const header = decodeProtectedHeader(token);
    expect(header.alg).toBe("RS256");
    expect(header.typ).toBe("JWT");
    expect(header.kid).toBe("test-app-id");

    const pub = await importSPKI(publicKey, "RS256");
    const { payload } = await jwtVerify(token, pub, {
      issuer: "enablebanking.com",
      audience: "api.enablebanking.com",
    });
    expect(payload.iss).toBe("enablebanking.com");
  });
});

describe("TRUST_PROXY & request origin helpers", () => {
  const prevTrustProxy = process.env.TRUST_PROXY;

  afterEach(() => {
    if (prevTrustProxy === undefined) {
      delete process.env.TRUST_PROXY;
    } else {
      process.env.TRUST_PROXY = prevTrustProxy;
    }
  });

  it("ignores forwarded headers when TRUST_PROXY is disabled", () => {
    delete process.env.TRUST_PROXY;
    const req = new NextRequest("http://0.0.0.0:3000/accounts", {
      headers: {
        host: "localhost:3000",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "finance.example.com",
        "x-forwarded-for": "203.0.113.5",
      },
    });

    expect(isTrustProxyEnabled()).toBe(false);
    expect(isHttpsRequest(req)).toBe(false);
    expect(getRequestOrigin(req)).toBe("http://localhost:3000");
    expect(getClientIp(req, "local")).toBe("local");
  });

  it("honors forwarded proto, host, and IP when TRUST_PROXY=1 or true", () => {
    process.env.TRUST_PROXY = "true";
    const req = new NextRequest("http://127.0.0.1:3000/accounts", {
      headers: {
        host: "127.0.0.1:3000",
        "x-forwarded-proto": "https, http",
        "x-forwarded-host": "finance.example.com",
        "x-forwarded-for": "203.0.113.5, 10.0.0.1",
      },
    });

    expect(isTrustProxyEnabled()).toBe(true);
    expect(isHttpsRequest(req)).toBe(true);
    expect(getRequestOrigin(req)).toBe("https://finance.example.com");
    expect(getClientIp(req, "local")).toBe("203.0.113.5");
  });
});
