import "server-only";
import { randomInt, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import { and, desc, eq, gt, lt } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "@/db";
import { mfaLoginChallenges, sessions, trustedDevices, userPasskeys, users } from "@/db/schema";
import { sendMail } from "@/modules/core/notifications/mailer";
import { keyedHash } from "@/modules/core/security/server-keys";
import { maskEmail } from "@/modules/pagos/mask";
import { getMfaState } from "./mfa";
import { deviceLabel } from "./device-label";
import { mfaRequiredFor } from "./mfa-policy";
import type { Role } from "./roles";
import { getRequestMeta, getSession } from "./session";
import { generateToken, hashToken, isWellFormedToken } from "./tokens";

/**
 * Segundo paso SIN instalar nada (reemplaza al autenticador obligatorio):
 *
 * 1. **Llave de acceso** (WebAuthn / passkey): huella, Face ID o el PIN del mismo
 *    computador o celular. Resistente al phishing; solo guardamos la llave pública.
 * 2. **Código al correo**: 6 dígitos, 10 minutos, un solo uso, máx. 3 envíos.
 * 3. (Opcional, avanzado) la app autenticadora de siempre y sus códigos de recuperación.
 *
 * Además:
 * - **Equipo de confianza**: tras el segundo paso, la persona puede pedir que ese
 *   navegador no lo vuelva a pedir por 30 días.
 * - **Confirmación reciente** (`sessions.elevated_until`): las acciones delicadas
 *   (cuentas de recaudo, restablecer el acceso de otra persona, agregar llaves)
 *   exigen haber pasado el segundo paso hace menos de 10 minutos.
 */

/* ------------------------------ Retos ------------------------------ */

export type ChallengePurpose = "login" | "confirmar" | "llave";

const CHALLENGE_COOKIE: Record<ChallengePurpose, string> = {
  login: "lunita_mfa",
  confirmar: "lunita_confirmar",
  llave: "lunita_llave",
};
export const CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const CHALLENGE_MAX_ATTEMPTS = 5;

export interface Challenge {
  id: string;
  userId: string;
  next: string | null;
  attempts: number;
  emailCodeHash: string | null;
  emailCodeExpiresAt: Date | null;
  emailSentAt: Date | null;
  emailSends: number;
  webauthnChallenge: string | null;
}

function challengeCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: CHALLENGE_TTL_MS / 1000,
  };
}

/** Abre un reto (y descarta el anterior del mismo tipo para esa persona). */
export async function startChallenge(purpose: ChallengePurpose, userId: string, next: string | null): Promise<string> {
  const token = generateToken();
  const id = hashToken(token);
  const { ip } = await getRequestMeta();
  await db.delete(mfaLoginChallenges).where(lt(mfaLoginChallenges.expiresAt, new Date()));
  await db
    .delete(mfaLoginChallenges)
    .where(and(eq(mfaLoginChallenges.userId, userId), eq(mfaLoginChallenges.purpose, purpose)));
  await db.insert(mfaLoginChallenges).values({
    id,
    userId,
    purpose,
    next,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    ipAddress: ip,
  });
  (await cookies()).set(CHALLENGE_COOKIE[purpose], token, challengeCookieOptions());
  return id;
}

export async function getChallenge(purpose: ChallengePurpose): Promise<Challenge | null> {
  const token = (await cookies()).get(CHALLENGE_COOKIE[purpose])?.value;
  if (!token || !isWellFormedToken(token)) return null;
  const [row] = await db
    .select({
      id: mfaLoginChallenges.id,
      userId: mfaLoginChallenges.userId,
      next: mfaLoginChallenges.next,
      attempts: mfaLoginChallenges.attempts,
      emailCodeHash: mfaLoginChallenges.emailCodeHash,
      emailCodeExpiresAt: mfaLoginChallenges.emailCodeExpiresAt,
      emailSentAt: mfaLoginChallenges.emailSentAt,
      emailSends: mfaLoginChallenges.emailSends,
      webauthnChallenge: mfaLoginChallenges.webauthnChallenge,
    })
    .from(mfaLoginChallenges)
    .where(
      and(
        eq(mfaLoginChallenges.id, hashToken(token)),
        eq(mfaLoginChallenges.purpose, purpose),
        gt(mfaLoginChallenges.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Suma un intento fallido; al quinto el reto se borra. Devuelve `true` si se agotó. */
export async function failChallenge(purpose: ChallengePurpose, challenge: Challenge): Promise<boolean> {
  if (challenge.attempts + 1 >= CHALLENGE_MAX_ATTEMPTS) {
    await clearChallenge(purpose, challenge.id);
    return true;
  }
  await db
    .update(mfaLoginChallenges)
    .set({ attempts: challenge.attempts + 1 })
    .where(eq(mfaLoginChallenges.id, challenge.id));
  return false;
}

export async function clearChallenge(purpose: ChallengePurpose, challengeId?: string): Promise<void> {
  if (challengeId) await db.delete(mfaLoginChallenges).where(eq(mfaLoginChallenges.id, challengeId));
  (await cookies()).delete(CHALLENGE_COOKIE[purpose]);
}

/* --------------------------- Código al correo --------------------------- */

const EMAIL_CODE_PURPOSE = "mfa-email-code-v1";
export const EMAIL_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_RESEND_MS = 45 * 1000;
export const EMAIL_MAX_SENDS = 3;

export type EmailSendResult =
  | { ok: true; masked: string }
  | { ok: false; reason: "no-email" | "limit" | "wait" | "failed"; waitSeconds?: number };

const PURPOSE_TEXT: Record<ChallengePurpose, string> = {
  login: "entrar al Campus Lunita",
  confirmar: "confirmar un cambio en el Campus Lunita",
  llave: "agregar una llave de acceso",
};

export async function sendChallengeEmailCode(purpose: ChallengePurpose, challenge: Challenge): Promise<EmailSendResult> {
  const [user] = await db
    .select({ email: users.email, firstName: users.firstName })
    .from(users)
    .where(eq(users.id, challenge.userId))
    .limit(1);
  if (!user?.email) return { ok: false, reason: "no-email" };
  if (challenge.emailSends >= EMAIL_MAX_SENDS) return { ok: false, reason: "limit" };
  if (challenge.emailSentAt) {
    const elapsed = Date.now() - challenge.emailSentAt.getTime();
    if (elapsed < EMAIL_RESEND_MS) return { ok: false, reason: "wait", waitSeconds: Math.ceil((EMAIL_RESEND_MS - elapsed) / 1000) };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = Date.now();
  await db
    .update(mfaLoginChallenges)
    .set({
      emailCodeHash: keyedHash(EMAIL_CODE_PURPOSE, `${challenge.id}:${code}`),
      emailCodeExpiresAt: new Date(now + EMAIL_CODE_TTL_MS),
      emailSentAt: new Date(now),
      emailSends: challenge.emailSends + 1,
      // El reto dura al menos lo mismo que el código recién enviado.
      expiresAt: new Date(now + EMAIL_CODE_TTL_MS),
    })
    .where(eq(mfaLoginChallenges.id, challenge.id));
  const store = await cookies();
  const token = store.get(CHALLENGE_COOKIE[purpose])?.value;
  if (token) store.set(CHALLENGE_COOKIE[purpose], token, challengeCookieOptions());

  const action = PURPOSE_TEXT[purpose];
  const sent = await sendMail({
    to: user.email,
    subject: "Tu código de verificación · Campus Lunita",
    text:
      `Hola ${user.firstName}:\n\nTu código para ${action} es: ${code}\n\n` +
      "Vence en 10 minutos y sirve una sola vez. Si no fuiste tú, cambia tu contraseña y avisa a Secretaría.\n\n" +
      "Nunca te pediremos este código por teléfono ni por WhatsApp.",
    html:
      `<p>Hola ${escapeHtml(user.firstName)}:</p><p>Tu código para ${action} es:</p>` +
      `<p style="font-size:28px;font-weight:800;letter-spacing:6px;color:#0f1747">${code}</p>` +
      "<p>Vence en 10 minutos y sirve una sola vez. Si no fuiste tú, cambia tu contraseña y avisa a Secretaría.</p>" +
      "<p style=\"color:#555\">Nunca te pediremos este código por teléfono ni por WhatsApp.</p>",
  });
  if (!sent) return { ok: false, reason: "failed" };
  return { ok: true, masked: maskEmail(user.email) };
}

/** Compara en tiempo constante el código del correo del reto (si sigue vigente). */
export function checkChallengeEmailCode(challenge: Challenge, input: string): boolean {
  const code = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(code) || !challenge.emailCodeHash || !challenge.emailCodeExpiresAt) return false;
  if (challenge.emailCodeExpiresAt.getTime() <= Date.now()) return false;
  const expected = Buffer.from(challenge.emailCodeHash, "hex");
  const actual = Buffer.from(keyedHash(EMAIL_CODE_PURPOSE, `${challenge.id}:${code}`), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/* ------------------------- Qué factores tiene ------------------------- */

export interface FactorSummary {
  passkeys: number;
  totp: boolean;
  /** Correo enmascarado (`ca•••@…`) o `null` si no tiene. */
  maskedEmail: string | null;
}

export async function getFactorSummary(userId: string): Promise<FactorSummary> {
  const [[user], keys, totp] = await Promise.all([
    db.select({ email: users.email }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({ id: userPasskeys.id }).from(userPasskeys).where(eq(userPasskeys.userId, userId)),
    getMfaState(userId),
  ]);
  return { passkeys: keys.length, totp: totp.enabled, maskedEmail: user?.email ? maskEmail(user.email) : null };
}

/**
 * ¿Se pide el segundo paso? Siempre para administración (en producción) y para
 * quien ya registró una llave o la app autenticadora.
 */
export function secondFactorRequired(role: Role, f: FactorSummary): boolean {
  return mfaRequiredFor(role) || f.passkeys > 0 || f.totp;
}

export function hasAnyFactor(f: FactorSummary): boolean {
  return f.passkeys > 0 || f.totp || f.maskedEmail !== null;
}

/* --------------------------- Equipos de confianza --------------------------- */

export const TRUSTED_COOKIE = "lunita_equipo";
/** «Ahora no» en la invitación a activar la huella (30 días). */
export const SKIP_PASSKEY_COOKIE = "lunita_llave_luego";
export const TRUSTED_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function isTrustedDevice(userId: string): Promise<boolean> {
  const token = (await cookies()).get(TRUSTED_COOKIE)?.value;
  if (!token || !isWellFormedToken(token)) return false;
  const id = hashToken(token);
  const [row] = await db
    .select({ id: trustedDevices.id })
    .from(trustedDevices)
    .where(and(eq(trustedDevices.id, id), eq(trustedDevices.userId, userId), gt(trustedDevices.expiresAt, new Date())))
    .limit(1);
  if (!row) return false;
  await db.update(trustedDevices).set({ lastUsedAt: new Date() }).where(eq(trustedDevices.id, id));
  return true;
}

export async function trustCurrentDevice(userId: string): Promise<string> {
  const token = generateToken();
  const { userAgent } = await getRequestMeta();
  const label = deviceLabel(userAgent);
  const expiresAt = new Date(Date.now() + TRUSTED_TTL_MS);
  await db.delete(trustedDevices).where(lt(trustedDevices.expiresAt, new Date()));
  await db.insert(trustedDevices).values({ id: hashToken(token), userId, label, expiresAt });
  (await cookies()).set(TRUSTED_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
  return label;
}

export async function listTrustedDevices(userId: string) {
  return db
    .select({ label: trustedDevices.label, createdAt: trustedDevices.createdAt, lastUsedAt: trustedDevices.lastUsedAt })
    .from(trustedDevices)
    .where(and(eq(trustedDevices.userId, userId), gt(trustedDevices.expiresAt, new Date())))
    .orderBy(desc(trustedDevices.createdAt));
}

export async function forgetTrustedDevices(userId: string): Promise<void> {
  await db.delete(trustedDevices).where(eq(trustedDevices.userId, userId));
}

/* ------------------------- Confirmación reciente ------------------------- */

export const ELEVATION_MS = 10 * 60 * 1000;

export async function elevateCurrentSession(): Promise<void> {
  const session = await getSession();
  if (!session) return;
  await db.update(sessions).set({ elevatedUntil: new Date(Date.now() + ELEVATION_MS) }).where(eq(sessions.id, session.id));
}

export async function isSessionElevated(): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const [row] = await db.select({ until: sessions.elevatedUntil }).from(sessions).where(eq(sessions.id, session.id)).limit(1);
  return Boolean(row?.until && row.until.getTime() > Date.now());
}

/**
 * ¿Esta acción delicada debe pedir «Confirma que eres tú» primero? No, si la
 * persona no tiene con qué confirmar (sin correo ni llaves, en desarrollo).
 */
export async function confirmationPending(user: { id: string; role: Role }): Promise<boolean> {
  const f = await getFactorSummary(user.id);
  if (!hasAnyFactor(f)) return false;
  return !(await isSessionElevated());
}

/* ------------------------------ Llaves de acceso ------------------------------ */

async function relyingParty(): Promise<{ rpID: string; origin: string }> {
  const configured = process.env.APP_URL?.trim();
  if (configured && process.env.NODE_ENV === "production") {
    const u = new URL(configured);
    return { rpID: u.hostname, origin: u.origin };
  }
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (process.env.NODE_ENV === "production" ? "https" : "http");
  const u = new URL(`${proto}://${host}`);
  return { rpID: u.hostname, origin: u.origin };
}

export async function listPasskeys(userId: string) {
  return db
    .select({ id: userPasskeys.id, label: userPasskeys.label, createdAt: userPasskeys.createdAt, lastUsedAt: userPasskeys.lastUsedAt })
    .from(userPasskeys)
    .where(eq(userPasskeys.userId, userId))
    .orderBy(desc(userPasskeys.createdAt));
}

export async function removePasskey(userId: string, passkeyId: string): Promise<boolean> {
  const res = await db
    .delete(userPasskeys)
    .where(and(eq(userPasskeys.userId, userId), eq(userPasskeys.id, passkeyId)))
    .returning({ id: userPasskeys.id });
  return res.length > 0;
}

export async function removeAllPasskeys(userId: string): Promise<void> {
  await db.delete(userPasskeys).where(eq(userPasskeys.userId, userId));
}

export async function passkeyRegistrationOptions(user: {
  id: string;
  email: string | null;
  fullName: string;
}): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const { rpID } = await relyingParty();
  const existing = await db
    .select({ id: userPasskeys.id, transports: userPasskeys.transports })
    .from(userPasskeys)
    .where(eq(userPasskeys.userId, user.id));
  const options = await generateRegistrationOptions({
    rpName: "Campus Lunita",
    rpID,
    userName: user.email ?? user.fullName,
    userDisplayName: user.fullName,
    userID: new TextEncoder().encode(user.id),
    attestationType: "none",
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports as AuthenticatorTransportFuture[] })),
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
    preferredAuthenticatorType: "localDevice",
  });
  const challengeId = await startChallenge("llave", user.id, null);
  await db.update(mfaLoginChallenges).set({ webauthnChallenge: options.challenge }).where(eq(mfaLoginChallenges.id, challengeId));
  return options;
}

export async function finishPasskeyRegistration(
  userId: string,
  response: RegistrationResponseJSON,
): Promise<{ ok: true; label: string } | { ok: false }> {
  const challenge = await getChallenge("llave");
  if (!challenge || challenge.userId !== userId || !challenge.webauthnChallenge) return { ok: false };
  await clearChallenge("llave", challenge.id); // un solo uso, salga bien o mal
  const { rpID, origin } = await relyingParty();
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge.webauthnChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) return { ok: false };
  const { credential } = result.registrationInfo;
  const { userAgent } = await getRequestMeta();
  const label = deviceLabel(userAgent);
  await db
    .insert(userPasskeys)
    .values({
      id: credential.id,
      userId,
      publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      counter: credential.counter,
      transports: credential.transports ?? [],
      label,
    })
    .onConflictDoNothing();
  return { ok: true, label };
}

/** Opciones para firmar con una llave del dueño del reto (ingreso o confirmación). */
export async function passkeyAuthenticationOptions(challenge: Challenge): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const creds = await db
    .select({ id: userPasskeys.id, transports: userPasskeys.transports })
    .from(userPasskeys)
    .where(eq(userPasskeys.userId, challenge.userId));
  if (creds.length === 0) return null;
  const { rpID } = await relyingParty();
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: creds.map((c) => ({ id: c.id, transports: c.transports as AuthenticatorTransportFuture[] })),
    userVerification: "required",
  });
  await db.update(mfaLoginChallenges).set({ webauthnChallenge: options.challenge }).where(eq(mfaLoginChallenges.id, challenge.id));
  return options;
}

export async function verifyPasskeyForChallenge(challenge: Challenge, response: AuthenticationResponseJSON): Promise<boolean> {
  const expectedChallenge = challenge.webauthnChallenge;
  if (!expectedChallenge) return false;
  await db.update(mfaLoginChallenges).set({ webauthnChallenge: null }).where(eq(mfaLoginChallenges.id, challenge.id));
  const [cred] = await db
    .select()
    .from(userPasskeys)
    .where(and(eq(userPasskeys.id, response.id), eq(userPasskeys.userId, challenge.userId)))
    .limit(1);
  if (!cred) return false;
  const { rpID, origin } = await relyingParty();
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: cred.id,
      publicKey: isoBase64URL.toBuffer(cred.publicKey),
      counter: cred.counter,
      transports: cred.transports as AuthenticatorTransportFuture[],
    },
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) return false;
  await db
    .update(userPasskeys)
    .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: new Date() })
    .where(eq(userPasskeys.id, cred.id));
  return true;
}
