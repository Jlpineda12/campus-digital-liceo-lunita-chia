"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { MFA_POLICY } from "@/modules/core/security/throttle";
import { requirePermission, requireSession } from "./guards";
import {
  beginMfaEnrollment,
  confirmMfaEnrollment,
  regenerateRecoveryCodes,
  removeMfa,
  verifyUserMfa,
} from "./mfa";
import { canUseMfa } from "./mfa-policy";
import { formText } from "./schemas";
import { confirmationPending, forgetTrustedDevices, getFactorSummary, removeAllPasskeys } from "./second-factor";
import { getRequestMeta, revokeAllUserSessions } from "./session";

export interface MfaActionState {
  status: "idle" | "ready" | "success" | "error";
  message?: string;
  manualKey?: string;
  qrSvg?: string;
  recoveryCodes?: string[];
}

async function mfaThrottle(userId: string, ip: string | null) {
  return checkThrottle({ action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: userId, ip, policy: MFA_POLICY });
}

async function recordMfaFailure(userId: string, ip: string | null, where: string) {
  await recordAudit({ actorUserId: userId, action: "MFA_LOGIN_FAILED", entityType: "mfa", entityId: userId, after: { where }, ipAddress: ip });
}

const BLOCKED = "Demasiados códigos incorrectos. Espera 15 minutos e inténtalo de nuevo.";

/* --------------------------- Configuración --------------------------- */

export async function beginMfaEnrollmentAction(): Promise<MfaActionState> {
  const user = await requireSession();
  if (!canUseMfa(user.role)) return { status: "error", message: "Tu rol no usa autenticador." };
  if (await confirmationPending(user)) return { status: "error", message: "Primero confirma que eres tú." };
  const label = user.email ?? `${user.firstName} ${user.lastName}`;
  const res = await beginMfaEnrollment(user.id, label);
  if (!res) return { status: "error", message: "El autenticador ya está activo." };
  return { status: "ready", manualKey: res.manualKey, qrSvg: res.qrSvg };
}

export async function confirmMfaEnrollmentAction(prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const user = await requireSession();
  if (!canUseMfa(user.role)) return { status: "error", message: "Tu rol no usa autenticador." };
  const { ip } = await getRequestMeta();
  if ((await mfaThrottle(user.id, ip)).blocked) return { ...prev, status: "error", message: BLOCKED };
  const codes = await confirmMfaEnrollment(user.id, formText(formData, "code") ?? "");
  if (!codes) {
    await recordMfaFailure(user.id, ip, "activacion");
    return {
      ...prev,
      status: "ready",
      message: "El código no coincide. Revisa que la hora del celular sea automática y escribe el código actual.",
    };
  }
  await recordAudit({ actorUserId: user.id, action: "MFA_ENABLED", entityType: "mfa", entityId: user.id, ipAddress: ip });
  return { status: "success", recoveryCodes: codes };
}

/** Nuevos códigos de recuperación (invalida los anteriores). Exige un código actual. */
export async function regenerateRecoveryCodesAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const user = await requireSession();
  const { ip } = await getRequestMeta();
  if ((await mfaThrottle(user.id, ip)).blocked) return { status: "error", message: BLOCKED };
  const check = await verifyUserMfa(user.id, formText(formData, "code") ?? "");
  if (!check.ok) {
    await recordMfaFailure(user.id, ip, "recuperacion");
    return { status: "error", message: "Código incorrecto." };
  }
  return { status: "success", recoveryCodes: await regenerateRecoveryCodes(user.id) };
}

/** Desactivar la app (opcional para todos: el segundo paso sigue con llave o correo), con un código actual. */
export async function disableMfaAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const user = await requireSession();
  const { ip } = await getRequestMeta();
  if ((await mfaThrottle(user.id, ip)).blocked) return { status: "error", message: BLOCKED };
  const check = await verifyUserMfa(user.id, formText(formData, "code") ?? "");
  if (!check.ok) {
    await recordMfaFailure(user.id, ip, "desactivar");
    return { status: "error", message: "Código incorrecto." };
  }
  await removeMfa(user.id);
  await recordAudit({ actorUserId: user.id, action: "MFA_DISABLED", entityType: "mfa", entityId: user.id, ipAddress: ip });
  return { status: "success", message: "Autenticador desactivado." };
}

/**
 * Equipo perdido o cambiado: otra persona de administración restablece el
 * segundo paso (llaves de acceso, app autenticadora, equipos recordados) y
 * cierra sus sesiones. Nunca sobre sí misma; exige escribir RESTABLECER y que
 * quien lo hace haya confirmado su identidad hace poco.
 */
export async function resetUserMfaAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const actor = await requirePermission("users.manage");
  const targetId = formText(formData, "userId") ?? "";
  if (!targetId || targetId === actor.id) return { status: "error", message: "No puedes restablecer tu propio acceso." };
  if ((formText(formData, "confirm") ?? "").trim().toUpperCase() !== "RESTABLECER") {
    return { status: "error", message: "Escribe RESTABLECER para confirmar." };
  }
  if (await confirmationPending(actor)) return { status: "error", message: "Primero confirma que eres tú (arriba)." };
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, targetId)).limit(1);
  if (!target || !canUseMfa(target.role)) return { status: "error", message: "Ese usuario no usa segundo paso." };
  const before = await getFactorSummary(target.id);
  const { ip } = await getRequestMeta();
  await removeMfa(target.id);
  await removeAllPasskeys(target.id);
  await forgetTrustedDevices(target.id);
  await revokeAllUserSessions(target.id, { actorUserId: actor.id, reason: "segundo-paso-restablecido", ipAddress: ip });
  await recordAudit({
    actorUserId: actor.id,
    action: "SECOND_FACTOR_RESET_BY_ADMIN",
    entityType: "user",
    entityId: targetId,
    before: { passkeys: before.passkeys, totp: before.totp },
    ipAddress: ip,
  });
  return {
    status: "success",
    message: "Listo. Sus llaves y equipos recordados se borraron; al ingresar recibirá un código en su correo y podrá activar la huella de nuevo.",
  };
}
