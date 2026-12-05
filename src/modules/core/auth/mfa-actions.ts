"use server";

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { users } from "@/db/schema";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { MFA_POLICY } from "@/modules/core/security/throttle";
import { requirePermission, requireSession } from "./guards";
import {
  beginMfaEnrollment,
  clearMfaLoginChallenge,
  confirmMfaEnrollment,
  failMfaLoginChallenge,
  getMfaLoginChallenge,
  getMfaState,
  regenerateRecoveryCodes,
  removeMfa,
  verifyUserMfa,
} from "./mfa";
import { canUseMfa, MFA_REQUIRED_ROLES } from "./mfa-policy";
import { hasCampusAccess } from "./roles";
import { formText } from "./schemas";
import { createSession, getRequestMeta } from "./session";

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

/* ------------------------------ Ingreso ------------------------------ */

/** Segundo paso del ingreso: código del autenticador o de recuperación. */
export async function verifyLoginMfaAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const challenge = await getMfaLoginChallenge();
  if (!challenge) redirect("/login?verificacion=vencida");
  const { ip } = await getRequestMeta();
  if ((await mfaThrottle(challenge.userId, ip)).blocked) {
    await clearMfaLoginChallenge(challenge.id);
    return { status: "error", message: BLOCKED };
  }

  const code = formText(formData, "code") ?? "";
  const result = await verifyUserMfa(challenge.userId, code);
  if (!result.ok) {
    await recordMfaFailure(challenge.userId, ip, "ingreso");
    const exhausted = await failMfaLoginChallenge(challenge.id, challenge.attempts);
    if (exhausted) redirect("/login?verificacion=intentos");
    return { status: "error", message: "El código no es válido o ya se usó. Escribe el que muestra ahora tu app." };
  }

  const [user] = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive, mustChangePassword: users.mustChangePassword })
    .from(users)
    .where(eq(users.id, challenge.userId))
    .limit(1);
  await clearMfaLoginChallenge(challenge.id);
  if (!user || !user.isActive || !hasCampusAccess(user.role)) redirect("/login");

  await createSession(user.id);
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, user.id));
  await recordAudit({
    actorUserId: user.id,
    action: "USER_LOGIN",
    entityType: "user",
    entityId: user.id,
    after: { secondFactor: result.method },
    ipAddress: ip,
  });
  if (result.method === "recovery") {
    await recordAudit({ actorUserId: user.id, action: "MFA_RECOVERY_CODE_USED", entityType: "mfa", entityId: user.id, ipAddress: ip });
  }
  if (user.mustChangePassword) redirect("/cambiar-clave");
  redirect(challenge.next ?? "/dashboard");
}

/** «Volver»: descarta el paso del código y regresa a la contraseña. */
export async function cancelLoginMfaAction(): Promise<void> {
  const challenge = await getMfaLoginChallenge();
  await clearMfaLoginChallenge(challenge?.id);
  redirect("/login");
}

/* --------------------------- Configuración --------------------------- */

export async function beginMfaEnrollmentAction(): Promise<MfaActionState> {
  const user = await requireSession({ allowPendingMfa: true });
  if (!canUseMfa(user.role)) return { status: "error", message: "Tu rol no usa autenticador." };
  const label = user.email ?? `${user.firstName} ${user.lastName}`;
  const res = await beginMfaEnrollment(user.id, label);
  if (!res) return { status: "error", message: "El autenticador ya está activo." };
  return { status: "ready", manualKey: res.manualKey, qrSvg: res.qrSvg };
}

export async function confirmMfaEnrollmentAction(prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const user = await requireSession({ allowPendingMfa: true });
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

/** Desactivar: solo roles donde es opcional, y con un código actual. */
export async function disableMfaAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const user = await requireSession();
  if (MFA_REQUIRED_ROLES.includes(user.role)) {
    return { status: "error", message: "Para tu rol el autenticador es obligatorio. Puedes cambiar de celular volviéndolo a configurar con Secretaría." };
  }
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
 * Celular perdido: otra persona de administración restablece el autenticador
 * (la persona deberá configurarlo de nuevo al ingresar). Nunca sobre sí misma,
 * y quien lo hace confirma con SU propio código.
 */
export async function resetUserMfaAction(_prev: MfaActionState, formData: FormData): Promise<MfaActionState> {
  const actor = await requirePermission("users.manage");
  const targetId = formText(formData, "userId") ?? "";
  if (!targetId || targetId === actor.id) return { status: "error", message: "No puedes restablecer tu propio autenticador." };
  if ((formText(formData, "confirm") ?? "").trim().toUpperCase() !== "RESTABLECER") {
    return { status: "error", message: "Escribe RESTABLECER para confirmar." };
  }
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, targetId)).limit(1);
  if (!target || !canUseMfa(target.role)) return { status: "error", message: "Ese usuario no usa autenticador." };
  if (!(await getMfaState(target.id)).enabled) return { status: "error", message: "Ese usuario no tiene autenticador activo." };
  const { ip } = await getRequestMeta();
  if ((await mfaThrottle(actor.id, ip)).blocked) return { status: "error", message: BLOCKED };
  if ((await getMfaState(actor.id)).enabled) {
    const check = await verifyUserMfa(actor.id, formText(formData, "code") ?? "");
    if (!check.ok) {
      await recordMfaFailure(actor.id, ip, "restablecer-otro");
      return { status: "error", message: "Tu código no es válido." };
    }
  }
  await removeMfa(targetId);
  await recordAudit({ actorUserId: actor.id, action: "MFA_RESET_BY_ADMIN", entityType: "user", entityId: targetId, ipAddress: ip });
  return { status: "success", message: "Autenticador restablecido. La persona lo configurará de nuevo al ingresar." };
}
