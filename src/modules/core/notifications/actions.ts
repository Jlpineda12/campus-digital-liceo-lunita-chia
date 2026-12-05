"use server";

import { refresh } from "next/cache";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { notificationPreferences } from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { getRequestMeta } from "@/modules/core/auth/session";
import { NOTIFICATION_CATEGORY_ORDER, isOptionalCategory } from "./categories";
import { retryPendingDeliveries } from "./dispatch";
import { getPreferenceOwners, resolvePreferenceLink } from "./queries";

export interface NotificationActionState {
  status: "idle" | "error" | "success";
  message?: string;
}

/**
 * Guarda qué avisos por correo reciben los acudientes de la familia en sesión. La familia
 * entra con la cuenta del estudiante: las casillas se aplican a todos sus acudientes
 * vinculados. Los ids salen de la sesión (`getPreferenceOwners`), nunca del formulario.
 */
export async function updateNotificationPreferencesAction(
  _prev: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "notifications.preferences")) {
    return { status: "error", message: "Tu cuenta no puede configurar avisos por correo." };
  }
  const owners = await getPreferenceOwners(actor.id, actor.role);
  if (owners.length === 0) {
    return {
      status: "error",
      message: "No hay acudientes vinculados a esta cuenta. Comuníquese con Secretaría para registrarlos.",
    };
  }

  await savePreferences({
    userIds: owners.map((o) => o.userId),
    actorUserId: actor.id,
    formData,
    via: actor.role === "STUDENT" ? "campus (cuenta del estudiante)" : "campus",
  });
  refresh();
  return { status: "success", message: "Preferencias guardadas." };
}

/**
 * Guarda preferencias desde el enlace personal del correo (sin sesión). El destinatario
 * sale de la llave, nunca de un campo editable del formulario.
 */
export async function updatePreferencesByLinkAction(
  _prev: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const token = formData.get("token");
  const owner = typeof token === "string" ? await resolvePreferenceLink(token) : null;
  if (!owner) {
    return { status: "error", message: "El enlace venció o no es válido. Use el enlace de un correo reciente." };
  }
  await savePreferences({ userIds: [owner.userId], actorUserId: null, formData, via: "enlace del correo" });
  refresh();
  return { status: "success", message: "Preferencias guardadas." };
}

async function savePreferences(options: {
  userIds: string[];
  actorUserId: string | null;
  formData: FormData;
  via: string;
}): Promise<void> {
  const { userIds, actorUserId, formData, via } = options;
  const choices = NOTIFICATION_CATEGORY_ORDER.filter(isOptionalCategory).map((category) => ({
    category,
    emailEnabled: formData.get(category) === "on",
  }));
  const now = new Date();
  const values = userIds.flatMap((userId) => choices.map((c) => ({ userId, ...c, updatedAt: now })));
  const after = { ...Object.fromEntries(choices.map((c) => [c.category, c.emailEnabled])), via };

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx
      .insert(notificationPreferences)
      .values(values)
      .onConflictDoUpdate({
        target: [notificationPreferences.userId, notificationPreferences.category],
        set: { emailEnabled: sql`excluded.email_enabled`, updatedAt: sql`excluded.updated_at` },
      });
    for (const userId of userIds) {
      await recordAudit(
        {
          actorUserId,
          action: "NOTIFICATION_PREFERENCES_UPDATED",
          entityType: "user",
          entityId: userId,
          after,
          ipAddress: ip,
        },
        tx,
      );
    }
  });
}

/** Reintenta ahora los correos fallidos o atascados (Rectoría/Secretaría y Coordinación). */
export async function retryFailedDeliveriesAction(): Promise<NotificationActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "notifications.log")) {
    return { status: "error", message: "No tienes permiso para reintentar envíos." };
  }
  const result = await retryPendingDeliveries(200);
  refresh();
  if (result.sent === 0 && result.failed === 0) {
    return { status: "success", message: "No había correos pendientes por reintentar." };
  }
  return {
    status: result.failed > 0 ? "error" : "success",
    message: `Reintento terminado: ${result.sent} enviados, ${result.failed} siguen fallando.`,
  };
}
