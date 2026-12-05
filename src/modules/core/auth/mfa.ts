import "server-only";
import { and, eq, gt, lt } from "drizzle-orm";
import { cookies } from "next/headers";
import QRCode from "qrcode";
import { cache } from "react";
import { db } from "@/db";
import { mfaLoginChallenges, userMfa } from "@/db/schema";
import { openSecret, sealSecret } from "@/modules/core/security/server-keys";
import { generateToken, hashToken, isWellFormedToken } from "./tokens";
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normalizeRecoveryCode,
  otpauthUri,
  totpStep,
  verifyTotp,
} from "./totp";

/**
 * Autenticador TOTP del personal (segundo factor de «posesión»).
 *
 * - El secreto se cifra con AES-256-GCM (llave propia derivada del secreto del
 *   servidor) y el id del usuario como dato autenticado.
 * - Verificación con bloqueo de fila: un mismo código no se acepta dos veces
 *   ni en dos peticiones simultáneas (`lastUsedStep`).
 * - Códigos de recuperación: 10, de un solo uso, guardados como SHA-256.
 */
const SECRET_PURPOSE = "mfa-totp-secret-v1";
export const MFA_LOGIN_COOKIE = "lunita_mfa";
export const MFA_LOGIN_TTL_MS = 5 * 60 * 1000;
export const MFA_LOGIN_MAX_ATTEMPTS = 5;

export interface MfaState {
  enabled: boolean;
  recoveryLeft: number;
}

export const getMfaState = cache(async (userId: string): Promise<MfaState> => {
  const [row] = await db
    .select({ enabledAt: userMfa.enabledAt, codes: userMfa.recoveryCodeHashes })
    .from(userMfa)
    .where(eq(userMfa.userId, userId))
    .limit(1);
  return { enabled: Boolean(row?.enabledAt), recoveryLeft: row?.codes.length ?? 0 };
});

/** Paso 1 de la activación: nuevo secreto (aún sin activar), QR y clave manual. */
export async function beginMfaEnrollment(
  userId: string,
  accountLabel: string,
): Promise<{ manualKey: string; qrSvg: string } | null> {
  const state = await getMfaState(userId);
  if (state.enabled) return null;
  const secret = generateTotpSecret();
  const secretEnc = sealSecret(SECRET_PURPOSE, secret, userId);
  await db
    .insert(userMfa)
    .values({ userId, secretEnc, enabledAt: null, lastUsedStep: 0, recoveryCodeHashes: [] })
    .onConflictDoUpdate({ target: userMfa.userId, set: { secretEnc, enabledAt: null, lastUsedStep: 0, recoveryCodeHashes: [] } });
  const qrSvg = await QRCode.toString(otpauthUri(secret, accountLabel), {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 1,
    width: 200,
    color: { dark: "#0f1747", light: "#ffffff" },
  });
  return { manualKey: secret.replace(/(.{4})/g, "$1 ").trim(), qrSvg };
}

/** Paso 2: el primer código confirma que la app quedó bien configurada. */
export async function confirmMfaEnrollment(userId: string, code: string): Promise<string[] | null> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(userMfa).where(eq(userMfa.userId, userId)).for("update").limit(1);
    if (!row || row.enabledAt) return null;
    const secret = openSecret(SECRET_PURPOSE, row.secretEnc, userId);
    if (!secret) return null;
    const step = verifyTotp(secret, code, { lastUsedStep: row.lastUsedStep });
    if (step === null) return null;
    const recovery = generateRecoveryCodes();
    await tx
      .update(userMfa)
      .set({ enabledAt: new Date(), lastUsedStep: step, recoveryCodeHashes: recovery.map((c) => hashToken(c)) })
      .where(eq(userMfa.userId, userId));
    return recovery;
  });
}

export type MfaCheck = { ok: true; method: "totp" | "recovery" } | { ok: false };

/** Verifica un código del autenticador o uno de recuperación (formato XXXX-XXXX). */
export async function verifyUserMfa(userId: string, input: string): Promise<MfaCheck> {
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(userMfa).where(eq(userMfa.userId, userId)).for("update").limit(1);
    if (!row?.enabledAt) return { ok: false } as const;
    const digits = input.replace(/\s/g, "");
    if (/^\d{6}$/.test(digits)) {
      const secret = openSecret(SECRET_PURPOSE, row.secretEnc, userId);
      if (!secret) return { ok: false } as const;
      const step = verifyTotp(secret, digits, { lastUsedStep: row.lastUsedStep });
      if (step === null) return { ok: false } as const;
      await tx.update(userMfa).set({ lastUsedStep: step }).where(eq(userMfa.userId, userId));
      return { ok: true, method: "totp" } as const;
    }
    const recovery = normalizeRecoveryCode(input);
    if (!recovery) return { ok: false } as const;
    const hash = hashToken(recovery);
    if (!row.recoveryCodeHashes.includes(hash)) return { ok: false } as const;
    await tx
      .update(userMfa)
      .set({ recoveryCodeHashes: row.recoveryCodeHashes.filter((h) => h !== hash), lastUsedStep: Math.max(row.lastUsedStep, totpStep()) })
      .where(eq(userMfa.userId, userId));
    return { ok: true, method: "recovery" } as const;
  });
}

export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const recovery = generateRecoveryCodes();
  await db
    .update(userMfa)
    .set({ recoveryCodeHashes: recovery.map((c) => hashToken(c)) })
    .where(eq(userMfa.userId, userId));
  return recovery;
}

export async function removeMfa(userId: string): Promise<void> {
  await db.delete(userMfa).where(eq(userMfa.userId, userId));
}

/* ------------------------- Ingreso en dos pasos ------------------------- */

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: MFA_LOGIN_TTL_MS / 1000,
};

/** La contraseña fue correcta: falta el código. Se guarda el reto, no la sesión. */
export async function startMfaLoginChallenge(userId: string, next: string | null, ip: string | null): Promise<void> {
  const token = generateToken();
  await db.delete(mfaLoginChallenges).where(lt(mfaLoginChallenges.expiresAt, new Date()));
  await db.delete(mfaLoginChallenges).where(eq(mfaLoginChallenges.userId, userId));
  await db.insert(mfaLoginChallenges).values({
    id: hashToken(token),
    userId,
    next,
    expiresAt: new Date(Date.now() + MFA_LOGIN_TTL_MS),
    ipAddress: ip,
  });
  (await cookies()).set(MFA_LOGIN_COOKIE, token, cookieOptions);
}

export async function getMfaLoginChallenge(): Promise<{ id: string; userId: string; next: string | null; attempts: number } | null> {
  const token = (await cookies()).get(MFA_LOGIN_COOKIE)?.value;
  if (!token || !isWellFormedToken(token)) return null;
  const [row] = await db
    .select({
      id: mfaLoginChallenges.id,
      userId: mfaLoginChallenges.userId,
      next: mfaLoginChallenges.next,
      attempts: mfaLoginChallenges.attempts,
    })
    .from(mfaLoginChallenges)
    .where(and(eq(mfaLoginChallenges.id, hashToken(token)), gt(mfaLoginChallenges.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

/** Suma un intento fallido; al quinto el reto se borra y hay que volver a la contraseña. */
export async function failMfaLoginChallenge(challengeId: string, attempts: number): Promise<boolean> {
  if (attempts + 1 >= MFA_LOGIN_MAX_ATTEMPTS) {
    await db.delete(mfaLoginChallenges).where(eq(mfaLoginChallenges.id, challengeId));
    (await cookies()).delete(MFA_LOGIN_COOKIE);
    return true;
  }
  await db.update(mfaLoginChallenges).set({ attempts: attempts + 1 }).where(eq(mfaLoginChallenges.id, challengeId));
  return false;
}

export async function clearMfaLoginChallenge(challengeId?: string): Promise<void> {
  if (challengeId) await db.delete(mfaLoginChallenges).where(eq(mfaLoginChallenges.id, challengeId));
  (await cookies()).delete(MFA_LOGIN_COOKIE);
}
