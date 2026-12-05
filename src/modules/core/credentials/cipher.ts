import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Cifrado de la contraseña temporal para poder reimprimir las fichas de inicio
 * de año sin guardarla en claro (Ley 1581 / REGLAS.md §3).
 *
 * - AES-256-GCM con IV aleatorio de 12 bytes y etiqueta de autenticación.
 * - El id del usuario va como dato autenticado (AAD): copiar el texto cifrado a
 *   otra fila no sirve para descifrarlo.
 * - La llave se deriva (HKDF-SHA256) de `CREDENTIALS_ENCRYPTION_KEY`, que solo
 *   vive en el servidor. Rotar la llave invalida las fichas pendientes: basta con
 *   «Restablecer contraseña» para emitir nuevas.
 * - El texto cifrado se borra cuando la persona define su propia contraseña.
 */

const VERSION = "v1";
const MIN_SECRET_LENGTH = 32;
const DEV_SECRET = "solo-desarrollo::liceo-lunita::credenciales-temporales::no-usar-en-produccion";

export function deriveCredentialKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "liceo-lunita/credenciales", "temp-password-v1", 32));
}

let cachedKey: Buffer | undefined;
let warned = false;

/** Llave del servidor. En producción es obligatoria; en desarrollo hay una de prueba. */
export function getCredentialKey(): Buffer {
  if (cachedKey) return cachedKey;
  const secret = process.env.CREDENTIALS_ENCRYPTION_KEY?.trim();
  if (secret && secret.length >= MIN_SECRET_LENGTH) {
    cachedKey = deriveCredentialKey(secret);
    return cachedKey;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Falta CREDENTIALS_ENCRYPTION_KEY (mínimo ${MIN_SECRET_LENGTH} caracteres) para emitir credenciales temporales.`,
    );
  }
  if (!warned) {
    warned = true;
    console.warn("⚠ CREDENTIALS_ENCRYPTION_KEY no está definida: se usa una llave de desarrollo.");
  }
  cachedKey = deriveCredentialKey(DEV_SECRET);
  return cachedKey;
}

export function encryptTemporaryPassword(plain: string, userId: string, key: Buffer = getCredentialKey()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(userId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

/** Devuelve la contraseña o `null` si el texto fue alterado, es de otra fila o de otra llave. */
export function decryptTemporaryPassword(
  payload: string,
  userId: string,
  key: Buffer = getCredentialKey(),
): string | null {
  const [version, ivB64, tagB64, ctB64] = payload.split(".");
  if (version !== VERSION || !ivB64 || !tagB64 || ctB64 === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
    decipher.setAAD(Buffer.from(userId, "utf8"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
