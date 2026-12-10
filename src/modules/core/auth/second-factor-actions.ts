"use server";

import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { EMAIL_2FA_POLICY, MFA_POLICY } from "@/modules/core/security/throttle";
import { requireSession } from "./guards";
import { verifyUserMfa } from "./mfa";
import { canUseMfa } from "./mfa-policy";
import { hasCampusAccess } from "./roles";
import { formText } from "./schemas";
import {
  clearChallenge,
  confirmationPending,
  elevateCurrentSession,
  failChallenge,
  finishPasskeyRegistration,
  forgetTrustedDevices,
  getChallenge,
  getFactorSummary,
  passkeyAuthenticationOptions,
  passkeyRegistrationOptions,
  removePasskey,
  SKIP_PASSKEY_COOKIE,
  TRUSTED_COOKIE,
  sendChallengeEmailCode,
  startChallenge,
  trustCurrentDevice,
  verifyPasskeyForChallenge,
  checkChallengeEmailCode,
  type Challenge,
  type ChallengePurpose,
} from "./second-factor";
import { createSession, getRequestMeta } from "./session";

export interface FactorActionState {
  status: "idle" | "sent" | "success" | "error";
  message?: string;
  /** Correo enmascarado al que llegó el código. */
  sentTo?: string;
}

type PasskeyOptionsResult<T> = { ok: true; options: T } | { ok: false; message: string };

const BLOCKED = "Demasiados intentos. Por seguridad espera 15 minutos e inténtalo de nuevo.";
const WRONG_CODE = "Ese código no es válido o ya venció. Revisa tu correo (también la carpeta de spam) o pide uno nuevo.";
const PASSKEY_FAILED =
  "No pudimos confirmar con la huella, Face ID o PIN. Inténtalo otra vez o usa el código al correo.";

async function throttled(userId: string, ip: string | null) {
  return (await checkThrottle({ action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: userId, ip, policy: MFA_POLICY })).blocked;
}

async function recordFailure(userId: string, ip: string | null, where: string) {
  await recordAudit({ actorUserId: userId, action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: userId, after: { where }, ipAddress: ip });
}

/** Envía (o reenvía) el código de 6 dígitos al correo del dueño del reto. */
async function sendCode(purpose: ChallengePurpose, challenge: Challenge): Promise<FactorActionState> {
  const { ip } = await getRequestMeta();
  const limit = await checkThrottle({
    action: "MFA_EMAIL_CODE_SENT",
    entityType: "mfa",
    entityId: challenge.userId,
    ip,
    policy: EMAIL_2FA_POLICY,
  });
  if (limit.blocked) return { status: "error", message: BLOCKED };
  const res = await sendChallengeEmailCode(purpose, challenge);
  if (!res.ok) {
    const message = {
      "no-email": "Tu cuenta no tiene un correo registrado. Pide a Secretaría que lo agregue.",
      limit: "Ya enviamos 3 códigos. Vuelve a empezar o usa tu huella / Face ID.",
      wait: `Espera ${res.waitSeconds ?? 45} segundos para pedir otro código.`,
      failed: "No pudimos enviar el correo en este momento. Inténtalo en un minuto.",
    }[res.reason];
    return { status: "error", message };
  }
  await recordAudit({
    actorUserId: challenge.userId,
    action: "MFA_EMAIL_CODE_SENT",
    entityType: "mfa",
    entityId: challenge.userId,
    after: { purpose },
    ipAddress: ip,
  });
  return { status: "sent", sentTo: res.masked, message: `Enviamos un código a ${res.masked}. Llega en menos de un minuto.` };
}

/** Código escrito: el del correo, la app autenticadora o uno de recuperación. */
async function checkCode(challenge: Challenge, code: string): Promise<"email" | "totp" | "recovery" | null> {
  if (checkChallengeEmailCode(challenge, code)) return "email";
  const totp = await verifyUserMfa(challenge.userId, code);
  return totp.ok ? totp.method : null;
}

/* =============================== Ingreso =============================== */

async function loginChallengeOrRedirect(): Promise<Challenge> {
  const challenge = await getChallenge("login");
  if (!challenge) redirect("/login?verificacion=vencida");
  return challenge;
}

/** El segundo paso salió bien: crea la sesión (ya «confirmada») y entra. */
async function completeLogin(challenge: Challenge, method: string, remember: boolean): Promise<never> {
  const { ip } = await getRequestMeta();
  const [user] = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive, mustChangePassword: users.mustChangePassword })
    .from(users)
    .where(eq(users.id, challenge.userId))
    .limit(1);
  await clearChallenge("login", challenge.id);
  if (!user || !user.isActive || !hasCampusAccess(user.role)) redirect("/login");

  await createSession(user.id, { elevated: true });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await recordAudit({
    actorUserId: user.id,
    action: "USER_LOGIN",
    entityType: "user",
    entityId: user.id,
    after: { secondFactor: method, rememberDevice: remember },
    ipAddress: ip,
  });
  if (method === "recovery") {
    await recordAudit({ actorUserId: user.id, action: "MFA_RECOVERY_CODE_USED", entityType: "mfa", entityId: user.id, ipAddress: ip });
  }
  if (remember) {
    const label = await trustCurrentDevice(user.id);
    await recordAudit({ actorUserId: user.id, action: "TRUSTED_DEVICE_ADDED", entityType: "user", entityId: user.id, after: { label }, ipAddress: ip });
  }
  if (user.mustChangePassword) redirect("/cambiar-clave");

  const next = challenge.next ?? "/dashboard";
  // Primera vez con código al correo: invitamos a activar la huella (una vez; «Ahora no» lo pospone 30 días).
  if (method !== "passkey" && canUseMfa(user.role) && !(await cookies()).get(SKIP_PASSKEY_COOKIE)) {
    const summary = await getFactorSummary(user.id);
    if (summary.passkeys === 0) redirect(`/seguridad?bienvenida=1&siguiente=${encodeURIComponent(next)}`);
  }
  redirect(next);
}

export async function loginSendCodeAction(): Promise<FactorActionState> {
  return sendCode("login", await loginChallengeOrRedirect());
}

export async function loginVerifyCodeAction(_prev: FactorActionState, formData: FormData): Promise<FactorActionState> {
  const challenge = await loginChallengeOrRedirect();
  const { ip } = await getRequestMeta();
  if (await throttled(challenge.userId, ip)) {
    await clearChallenge("login", challenge.id);
    return { status: "error", message: BLOCKED };
  }
  const method = await checkCode(challenge, formText(formData, "code") ?? "");
  if (!method) {
    await recordFailure(challenge.userId, ip, "ingreso");
    if (await failChallenge("login", challenge)) redirect("/login?verificacion=intentos");
    return { status: "error", message: WRONG_CODE };
  }
  return completeLogin(challenge, method, formData.get("remember") === "on");
}

export async function loginPasskeyOptionsAction(): Promise<PasskeyOptionsResult<PublicKeyCredentialRequestOptionsJSON>> {
  const challenge = await loginChallengeOrRedirect();
  const options = await passkeyAuthenticationOptions(challenge);
  return options ? { ok: true, options } : { ok: false, message: "No tienes llaves de acceso registradas. Usa el código al correo." };
}

export async function loginPasskeyVerifyAction(response: AuthenticationResponseJSON, remember: boolean): Promise<{ message: string }> {
  const challenge = await loginChallengeOrRedirect();
  const { ip } = await getRequestMeta();
  if (await throttled(challenge.userId, ip)) {
    await clearChallenge("login", challenge.id);
    return { message: BLOCKED };
  }
  if (!(await verifyPasskeyForChallenge(challenge, response))) {
    await recordFailure(challenge.userId, ip, "ingreso-llave");
    if (await failChallenge("login", challenge)) redirect("/login?verificacion=intentos");
    return { message: PASSKEY_FAILED };
  }
  return completeLogin(challenge, "passkey", remember === true);
}

/** «Volver»: descarta el segundo paso y regresa a la contraseña. */
export async function cancelLoginAction(): Promise<void> {
  const challenge = await getChallenge("login");
  await clearChallenge("login", challenge?.id);
  redirect("/login");
}

/* ===================== Confirmar identidad (acciones delicadas) ===================== */

/** Reto de confirmación de la persona con sesión; se crea si no hay uno vigente. */
async function confirmChallenge(create: boolean): Promise<{ userId: string; challenge: Challenge | null }> {
  const user = await requireSession();
  let challenge = await getChallenge("confirmar");
  if (challenge && challenge.userId !== user.id) challenge = null;
  if (!challenge && create) {
    await startChallenge("confirmar", user.id, null);
    challenge = await getChallenge("confirmar");
  }
  return { userId: user.id, challenge };
}

async function confirmed(userId: string, method: string): Promise<FactorActionState> {
  const { ip } = await getRequestMeta();
  await elevateCurrentSession();
  const ch = await getChallenge("confirmar");
  await clearChallenge("confirmar", ch?.id);
  await recordAudit({ actorUserId: userId, action: "IDENTITY_CONFIRMED", entityType: "user", entityId: userId, after: { method }, ipAddress: ip });
  return { status: "success", message: "¡Listo! Confirmamos que eres tú por los próximos 10 minutos." };
}

export async function confirmSendCodeAction(): Promise<FactorActionState> {
  const { challenge } = await confirmChallenge(true);
  if (!challenge) return { status: "error", message: "No pudimos iniciar la confirmación. Recarga la página." };
  return sendCode("confirmar", challenge);
}

export async function confirmVerifyCodeAction(_prev: FactorActionState, formData: FormData): Promise<FactorActionState> {
  const { userId, challenge } = await confirmChallenge(false);
  const { ip } = await getRequestMeta();
  if (await throttled(userId, ip)) return { status: "error", message: BLOCKED };
  const code = formText(formData, "code") ?? "";
  // Sin reto (no pidió código al correo) aún sirve la app autenticadora.
  const method = challenge ? await checkCode(challenge, code) : ((await verifyUserMfa(userId, code)).ok ? "totp" : null);
  if (!method) {
    await recordFailure(userId, ip, "confirmar");
    if (challenge && (await failChallenge("confirmar", challenge))) {
      return { status: "error", message: "Demasiados intentos con ese código. Pide uno nuevo." };
    }
    return { status: "error", message: WRONG_CODE };
  }
  return confirmed(userId, method);
}

export async function confirmPasskeyOptionsAction(): Promise<PasskeyOptionsResult<PublicKeyCredentialRequestOptionsJSON>> {
  const { challenge } = await confirmChallenge(true);
  const options = challenge ? await passkeyAuthenticationOptions(challenge) : null;
  return options ? { ok: true, options } : { ok: false, message: "No tienes llaves de acceso registradas. Usa el código al correo." };
}

export async function confirmPasskeyVerifyAction(response: AuthenticationResponseJSON): Promise<FactorActionState> {
  const { userId, challenge } = await confirmChallenge(false);
  const { ip } = await getRequestMeta();
  if (!challenge) return { status: "error", message: "La confirmación venció. Inténtalo de nuevo." };
  if (await throttled(userId, ip)) return { status: "error", message: BLOCKED };
  if (!(await verifyPasskeyForChallenge(challenge, response))) {
    await recordFailure(userId, ip, "confirmar-llave");
    return { status: "error", message: PASSKEY_FAILED };
  }
  return confirmed(userId, "passkey");
}

/* ============================ Llaves de acceso ============================ */

async function staffForKeys() {
  const user = await requireSession();
  if (!canUseMfa(user.role)) return { user, error: "Tu cuenta no usa llaves de acceso." };
  // Agregar o quitar llaves es delicado: exige confirmación reciente (si hay con qué confirmar).
  if (await confirmationPending(user)) return { user, error: "Primero confirma que eres tú." };
  return { user, error: null };
}

export async function passkeyRegisterOptionsAction(): Promise<PasskeyOptionsResult<PublicKeyCredentialCreationOptionsJSON>> {
  const { user, error } = await staffForKeys();
  if (error) return { ok: false, message: error };
  return { ok: true, options: await passkeyRegistrationOptions(user) };
}

export async function passkeyRegisterVerifyAction(response: RegistrationResponseJSON): Promise<FactorActionState> {
  const { user, error } = await staffForKeys();
  if (error) return { status: "error", message: error };
  const res = await finishPasskeyRegistration(user.id, response);
  if (!res.ok) return { status: "error", message: "No se pudo guardar la llave. Inténtalo de nuevo." };
  const { ip } = await getRequestMeta();
  await recordAudit({ actorUserId: user.id, action: "PASSKEY_ADDED", entityType: "user", entityId: user.id, after: { label: res.label }, ipAddress: ip });
  return { status: "success", message: `¡Listo! Desde ahora entras con la huella, Face ID o PIN de este equipo (${res.label}).` };
}

export async function removePasskeyAction(_prev: FactorActionState, formData: FormData): Promise<FactorActionState> {
  const { user, error } = await staffForKeys();
  if (error) return { status: "error", message: error };
  const id = formText(formData, "passkeyId") ?? "";
  if (!(await removePasskey(user.id, id))) return { status: "error", message: "Esa llave ya no existe." };
  const { ip } = await getRequestMeta();
  await recordAudit({ actorUserId: user.id, action: "PASSKEY_REMOVED", entityType: "user", entityId: user.id, ipAddress: ip });
  return { status: "success", message: "Llave quitada. Ese equipo ya no sirve para entrar." };
}

/** Olvidar todos los equipos recordados (no exige confirmación: solo reduce el acceso). */
export async function forgetDevicesAction(): Promise<FactorActionState> {
  const user = await requireSession();
  await forgetTrustedDevices(user.id);
  (await cookies()).delete(TRUSTED_COOKIE);
  const { ip } = await getRequestMeta();
  await recordAudit({ actorUserId: user.id, action: "TRUSTED_DEVICES_FORGOTTEN", entityType: "user", entityId: user.id, ipAddress: ip });
  return { status: "success", message: "Listo: la próxima vez te pediremos el segundo paso en todos tus equipos." };
}

/** «Ahora no» en la invitación a activar la huella: no la repetimos en 30 días. */
export async function skipPasskeyInviteAction(formData: FormData): Promise<void> {
  await requireSession();
  (await cookies()).set(SKIP_PASSKEY_COOKIE, "1", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });
  const next = formText(formData, "siguiente") ?? "/dashboard";
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard");
}
