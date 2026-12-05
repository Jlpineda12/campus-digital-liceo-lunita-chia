import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Autenticador TOTP (RFC 6238 / RFC 4226): Google Authenticator, Microsoft
 * Authenticator, Authy, 1Password… Archivo puro, sin base de datos.
 *
 * - Secreto de 20 bytes (160 bits), SHA-1, 6 dígitos, pasos de 30 s: es el
 *   perfil que aceptan todas las apps.
 * - Se acepta ±1 paso por desfase de reloj y NUNCA un paso igual o anterior al
 *   último usado (anti-repetición, NIST SP 800-63B).
 */
export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32.indexOf(ch);
    if (idx === -1) throw new Error("Secreto base32 inválido.");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_S);
}

/** HOTP (RFC 4226) para un contador; `digits` 6 por defecto. */
export function hotp(secret: Buffer, counter: number, digits: number = TOTP_DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(msg).digest();
  const offset = mac[mac.length - 1]! & 0x0f;
  const bin =
    ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function totpAt(secretB32: string, step: number): string {
  return hotp(base32Decode(secretB32), step);
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Devuelve el paso aceptado o `null`. Recorre siempre las 3 ventanas (tiempo
 * constante) y rechaza pasos ≤ `lastUsedStep` para que un código observado no
 * sirva dos veces.
 */
export function verifyTotp(
  secretB32: string,
  code: string,
  opts: { nowMs?: number; lastUsedStep?: number; window?: number } = {},
): number | null {
  const normalized = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(normalized)) return null;
  const current = totpStep(opts.nowMs);
  const window = opts.window ?? 1;
  const secret = base32Decode(secretB32);
  let matched: number | null = null;
  for (let delta = -window; delta <= window; delta += 1) {
    const step = current + delta;
    if (safeEqual(hotp(secret, step), normalized) && step > (opts.lastUsedStep ?? 0) && matched === null) {
      matched = step;
    }
  }
  return matched;
}

/** URI `otpauth://` que leen las apps al escanear el QR. */
export function otpauthUri(secretB32: string, account: string, issuer = "Liceo Lunita"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretB32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_S),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** 10 códigos de recuperación «XXXX-XXXX» (sin caracteres confundibles). */
export function generateRecoveryCodes(count = 10): string[] {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: count }, () => {
    const bytes = randomBytes(8);
    const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
    return `${chars.slice(0, 4)}-${chars.slice(4)}`;
  });
}

export function normalizeRecoveryCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : "";
}
