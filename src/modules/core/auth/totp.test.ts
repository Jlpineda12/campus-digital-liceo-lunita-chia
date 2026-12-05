import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  generateTotpSecret,
  hotp,
  normalizeRecoveryCode,
  otpauthUri,
  totpAt,
  totpStep,
  verifyTotp,
} from "./totp";

// Vectores oficiales RFC 4226 (apéndice D) y RFC 6238 (apéndice B, SHA-1).
const RFC_SECRET = Buffer.from("12345678901234567890", "ascii");

describe("TOTP (RFC 6238)", () => {
  it("HOTP coincide con los vectores del RFC 4226", () => {
    const expected = ["755224", "287082", "359152", "969429", "338314"];
    expected.forEach((code, counter) => assert.equal(hotp(RFC_SECRET, counter), code));
  });

  it("TOTP coincide con el RFC 6238 en T=59 s y T=1111111109 s", () => {
    assert.equal(hotp(RFC_SECRET, totpStep(59_000), 8), "94287082");
    assert.equal(hotp(RFC_SECRET, totpStep(1_111_111_109_000), 8), "07081804");
  });

  it("base32 ida y vuelta", () => {
    const secret = generateTotpSecret();
    assert.equal(secret.length, 32);
    assert.equal(base32Encode(base32Decode(secret)), secret);
  });

  it("acepta ±1 paso de desfase y rechaza códigos ya usados (anti-repetición)", () => {
    const secret = generateTotpSecret();
    const now = 1_800_000_000_000;
    const step = totpStep(now);
    assert.equal(verifyTotp(secret, totpAt(secret, step), { nowMs: now }), step);
    assert.equal(verifyTotp(secret, totpAt(secret, step - 1), { nowMs: now }), step - 1);
    assert.equal(verifyTotp(secret, totpAt(secret, step - 3), { nowMs: now }), null);
    assert.equal(verifyTotp(secret, totpAt(secret, step), { nowMs: now, lastUsedStep: step }), null);
    assert.equal(verifyTotp(secret, "12345", { nowMs: now }), null);
    assert.equal(verifyTotp(secret, "abcdef", { nowMs: now }), null);
  });

  it("URI otpauth para las apps", () => {
    const uri = otpauthUri("JBSWY3DPEHPK3PXP", "carmen@lunita.edu.co");
    assert.ok(uri.startsWith("otpauth://totp/Liceo%20Lunita%3Acarmen%40lunita.edu.co?"));
    assert.ok(uri.includes("secret=JBSWY3DPEHPK3PXP"));
    assert.ok(uri.includes("issuer=Liceo+Lunita"));
  });

  it("códigos de recuperación únicos y normalizables", () => {
    const codes = generateRecoveryCodes();
    assert.equal(new Set(codes).size, 10);
    assert.match(codes[0]!, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(normalizeRecoveryCode(` ${codes[0]!.toLowerCase().replace("-", " ")} `), codes[0]);
    assert.equal(normalizeRecoveryCode("abc"), "");
  });
});

describe("política del autenticador", async () => {
  const { canUseMfa, isMfaEnforced, mfaRequiredFor } = await import("./mfa-policy");
  it("obligatorio para administración en producción, opcional para docentes, no para estudiantes", () => {
    const prod = { NODE_ENV: "production" };
    assert.equal(mfaRequiredFor("ADMIN", prod), true);
    assert.equal(mfaRequiredFor("TEACHER", prod), false);
    assert.equal(canUseMfa("TEACHER"), true);
    assert.equal(canUseMfa("STUDENT"), false);
    assert.equal(canUseMfa("GUARDIAN"), false);
  });
  it("en producción no se puede apagar con la variable", () => {
    assert.equal(isMfaEnforced({ NODE_ENV: "production", MFA_ENFORCEMENT: "off" }), true);
    assert.equal(isMfaEnforced({ NODE_ENV: "development" }), false);
    assert.equal(isMfaEnforced({ NODE_ENV: "development", MFA_ENFORCEMENT: "on" }), true);
  });
});
