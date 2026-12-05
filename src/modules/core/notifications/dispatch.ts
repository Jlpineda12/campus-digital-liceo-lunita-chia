import "server-only";
import { and, asc, eq, gt, inArray, lt, lte, or, sql } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db";
import {
  activities,
  courseAssignments,
  courseUnits,
  notificationDeliveries,
  subjects,
  users,
} from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import { loadGuardianAudience, loadOptedOut, type NotificationAudience } from "./audience";
import type { NotificationCategory } from "./categories";
import { sendMail } from "./mailer";
import { normalizeEmail, resolveRecipients, runWithConcurrency } from "./recipients";
import { renderNotificationEmail, type NotificationPayload } from "./templates";

/** Envíos SMTP simultáneos (con transporte en pool). */
const SEND_CONCURRENCY = 4;
/** Intentos máximos por destinatario antes de dejarlo como FAILED definitivo. */
export const MAX_DELIVERY_ATTEMPTS = 3;

export interface NotificationEvent {
  category: NotificationCategory;
  /** Identificador estable del evento: deduplica destinatarios (`circular:<id>`). */
  eventKey: string;
  entityType: string;
  entityId: string;
  actorUserId: string | null;
  audience: NotificationAudience;
  /** Fuerza el envío aunque el acudiente haya desactivado la categoría. */
  mandatory?: boolean;
  content?: Pick<NotificationPayload, "title" | "subjectName" | "dueDate">;
}

export interface DispatchSummary {
  queued: number;
  sent: number;
  failed: number;
  skipped: number;
}

/** URL pública del Campus para los enlaces del correo (nunca la cabecera `Host`). */
export function campusBaseUrl(): string | null {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) return `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}`;
  if (process.env.NODE_ENV === "production") return null;
  return "http://localhost:3000";
}

/**
 * Encola el aviso para después de responder (no bloquea la Server Action).
 * Si `after` no está disponible (scripts), lo ejecuta en segundo plano igualmente.
 */
export function queueNotification(event: NotificationEvent): void {
  const run = () =>
    dispatchNotification(event).catch((error: unknown) => {
      console.error(`No se pudo procesar la notificación ${event.eventKey}:`, error);
    });
  try {
    after(run);
  } catch {
    void run();
  }
}

/** Resuelve destinatarios, registra la bitácora y envía. Idempotente por `eventKey`. */
export async function dispatchNotification(event: NotificationEvent): Promise<DispatchSummary> {
  const rows = await loadGuardianAudience(event.audience);
  const guardianIds = [...new Set(rows.map((r) => r.guardianId))];
  const optedOut = await loadOptedOut(guardianIds, event.category);
  const { recipients, skipped } = resolveRecipients(rows, {
    category: event.category,
    optedOut,
    mandatory: event.mandatory,
  });

  const content = event.content ?? {};
  const base = {
    eventKey: event.eventKey,
    category: event.category,
    entityType: event.entityType,
    entityId: event.entityId,
    actorUserId: event.actorUserId,
  };

  const pendingRows = recipients.map((r) => ({
    ...base,
    recipientId: r.userId,
    payload: { ...content, recipientName: r.firstName, childFirstNames: r.childFirstNames } satisfies NotificationPayload,
  }));
  const skippedRows = skipped.map((s) => ({
    ...base,
    recipientId: s.userId,
    status: "SKIPPED" as const,
    lastError: s.reason === "NO_EMAIL" ? "Sin correo válido registrado" : "Categoría desactivada por el acudiente",
    payload: { ...content, recipientName: s.firstName, childFirstNames: s.childFirstNames } satisfies NotificationPayload,
  }));

  // Solo se envía a quien no tenía ya una fila para este evento (reintentos y cron idempotentes).
  const inserted =
    pendingRows.length > 0
      ? await db
          .insert(notificationDeliveries)
          .values(pendingRows)
          .onConflictDoNothing()
          .returning({ id: notificationDeliveries.id, recipientId: notificationDeliveries.recipientId })
      : [];
  if (skippedRows.length > 0) {
    await db.insert(notificationDeliveries).values(skippedRows).onConflictDoNothing();
  }

  const emailById = new Map(recipients.map((r) => [r.userId, r.email]));
  const payloadById = new Map(pendingRows.map((r) => [r.recipientId, r.payload]));
  const result = await sendDeliveries(
    event.category,
    inserted.map((row) => ({
      id: row.id,
      email: emailById.get(row.recipientId)!,
      payload: payloadById.get(row.recipientId)!,
      attempts: 0,
    })),
  );

  const summary: DispatchSummary = {
    queued: inserted.length,
    sent: result.sent,
    failed: result.failed,
    skipped: skippedRows.length,
  };

  if (inserted.length > 0 || skippedRows.length > 0) {
    await recordAudit({
      actorUserId: event.actorUserId,
      action: "NOTIFICATION_DISPATCHED",
      entityType: event.entityType,
      entityId: event.entityId,
      after: { category: event.category, eventKey: event.eventKey, ...summary },
    });
  }
  return summary;
}

interface DeliveryJob {
  id: string;
  email: string;
  payload: NotificationPayload;
  attempts: number;
}

async function sendDeliveries(
  category: NotificationCategory,
  jobs: readonly DeliveryJob[],
): Promise<{ sent: number; failed: number }> {
  const baseUrl = campusBaseUrl();
  let sent = 0;
  let failed = 0;

  await runWithConcurrency(jobs, SEND_CONCURRENCY, async (job) => {
    // La fila de bitácora (UUID aleatorio) sirve de enlace personal de preferencias.
    const message = renderNotificationEmail(category, job.payload, { baseUrl, preferencesToken: job.id });
    let ok = false;
    try {
      ok = await sendMail({ to: job.email, ...message });
    } catch {
      ok = false;
    }
    if (ok) sent++;
    else failed++;
    await db
      .update(notificationDeliveries)
      .set({
        status: ok ? "SENT" : "FAILED",
        attempts: job.attempts + 1,
        sentAt: ok ? new Date() : null,
        lastError: ok ? null : "El servidor de correo rechazó o no recibió el mensaje",
      })
      .where(eq(notificationDeliveries.id, job.id));
  });

  return { sent, failed };
}

/**
 * Reintenta envíos fallidos y los que quedaron PENDING (p. ej. si la función se
 * cortó antes de terminar). Lo llama la tarea programada.
 */
export async function retryPendingDeliveries(limit = 300): Promise<{ sent: number; failed: number }> {
  const stuckBefore = new Date(Date.now() - 10 * 60 * 1000);
  const rows = await db
    .select({
      id: notificationDeliveries.id,
      category: notificationDeliveries.category,
      payload: notificationDeliveries.payload,
      attempts: notificationDeliveries.attempts,
      email: users.email,
      isActive: users.isActive,
    })
    .from(notificationDeliveries)
    .innerJoin(users, eq(users.id, notificationDeliveries.recipientId))
    .where(
      and(
        lt(notificationDeliveries.attempts, MAX_DELIVERY_ATTEMPTS),
        or(
          eq(notificationDeliveries.status, "FAILED"),
          and(eq(notificationDeliveries.status, "PENDING"), lt(notificationDeliveries.createdAt, stuckBefore)),
        ),
      ),
    )
    .orderBy(asc(notificationDeliveries.createdAt))
    .limit(limit);

  const totals = { sent: 0, failed: 0 };
  const byCategory = new Map<NotificationCategory, DeliveryJob[]>();
  const unusable: string[] = [];
  for (const row of rows) {
    const email = normalizeEmail(row.email);
    if (!email || !row.isActive) {
      unusable.push(row.id);
      continue;
    }
    const list = byCategory.get(row.category) ?? [];
    list.push({ id: row.id, email, payload: row.payload as NotificationPayload, attempts: row.attempts });
    byCategory.set(row.category, list);
  }
  if (unusable.length > 0) {
    await db
      .update(notificationDeliveries)
      .set({ status: "SKIPPED", lastError: "Sin correo válido o cuenta inactiva" })
      .where(inArray(notificationDeliveries.id, unusable));
  }
  for (const [category, jobs] of byCategory) {
    const result = await sendDeliveries(category, jobs);
    totals.sent += result.sent;
    totals.failed += result.failed;
  }
  return totals;
}

/** Ventana del recordatorio: tareas que vencen en las próximas 30 h (la tarea corre a diario). */
export const REMINDER_WINDOW_MS = 30 * 60 * 60 * 1000;

/**
 * Recordatorio diario de tareas próximas a vencer: solo a acudientes de estudiantes
 * que aún no han entregado. La llave `task-reminder:<id>` evita repetirlo.
 */
export async function sendDueTaskReminders(now = new Date()): Promise<DispatchSummary & { activities: number }> {
  const until = new Date(now.getTime() + REMINDER_WINDOW_MS);
  const due = await db
    .select({
      id: activities.id,
      title: activities.title,
      dueDate: activities.dueDate,
      courseAssignmentId: courseUnits.courseAssignmentId,
      subjectName: subjects.name,
    })
    .from(activities)
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .innerJoin(courseAssignments, eq(courseAssignments.id, courseUnits.courseAssignmentId))
    .innerJoin(subjects, eq(subjects.id, courseAssignments.subjectId))
    .where(
      and(
        eq(activities.type, "ASSIGNMENT"),
        eq(activities.isPublished, true),
        eq(courseUnits.isPublished, true),
        gt(activities.dueDate, now),
        lte(activities.dueDate, until),
        sql`${activities.dueDate} is not null`,
      ),
    );

  const totals = { queued: 0, sent: 0, failed: 0, skipped: 0, activities: due.length };
  for (const activity of due) {
    const summary = await dispatchNotification({
      category: "TASK_REMINDER",
      eventKey: `task-reminder:${activity.id}`,
      entityType: "activity",
      entityId: activity.id,
      actorUserId: null,
      audience: {
        kind: "course",
        courseAssignmentId: activity.courseAssignmentId,
        excludeSubmittedActivityId: activity.id,
      },
      content: {
        title: activity.title,
        subjectName: activity.subjectName,
        dueDate: activity.dueDate?.toISOString(),
      },
    });
    totals.queued += summary.queued;
    totals.sent += summary.sent;
    totals.failed += summary.failed;
    totals.skipped += summary.skipped;
  }
  return totals;
}
