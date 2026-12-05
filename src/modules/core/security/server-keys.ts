import "server-only";
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto";
import { getCredentialKey } from "@/modules/core/credentials/cipher";

/**
 * Llaves del servidor por propósito, derivadas (HKDF-SHA256) del secreto raíz
 * `CREDENTIALS_ENCRYPTION_KEY`. Cada uso tiene su propia llave: comprometer una
 * no sirve para las demás.
 */
const cache = new Map<string, Buffer>();

export function deriveServerKey(purpose: string): Buffer {
  let key = cache.get(purpose);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", getCredentialKey(), "liceo-lunita/server-keys", purpose, 32));
    cache.set(purpose, key);
  }
  return key;
}

/** HMAC-SHA256 (hex) con la llave del propósito: para códigos cortos (OTP). */
export function keyedHash(purpose: string, value: string): string {
  return createHmac("sha256", deriveServerKey(purpose)).update(value).digest("hex");
}

/** AES-256-GCM con dato autenticado (p. ej. el id del usuario dueño). */
export function sealSecret(purpose: string, plain: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveServerKey(purpose), iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function openSecret(purpose: string, payload: string, aad: string): string | null {
  const [version, iv, tag, ct] = payload.split(".");
  if (version !== "v1" || !iv || !tag || ct === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", deriveServerKey(purpose), Buffer.from(iv, "base64url"));
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
