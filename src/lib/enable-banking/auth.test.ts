import crypto from "node:crypto";
import { importSPKI, jwtVerify, decodeProtectedHeader } from "jose";
import { describe, expect, it } from "vitest";
import { generateEnableBankingJwt } from "./auth";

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
