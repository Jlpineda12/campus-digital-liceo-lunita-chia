import "server-only";
import { and, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache } from "react";
import { db } from "@/db";
import { guardianLinks, notificationDeliveries, notificationPreferences, users } from "@/db/schema";
import type { Role } from "@/modules/core/auth/roles";
import type { NotificationCategory } from "./categories";
import { combinePreferences, type PreferenceItem } from "./preferences";

export type { PreferenceItem } from "./preferences";

/** Preferencias de un acudiente (sin fila = categoría activa). */
export const getNotificationPreferences = cache(async (userId: string): Promise<PreferenceItem[]> =>
  getCombinedPreferences([userId]),
);

/** Vista única de las preferencias de varios acudientes (ver `combinePreferences`). */
export async function getCombinedPreferences(userIds: string[]): Promise<PreferenceItem[]> {
  if (userIds.length === 0) return combinePreferences([], []);
  const rows = await db
    .select({
      userId: notificationPreferences.userId,
      category: notificationPreferences.category,
      emailEnabled: notificationPreferences.emailEnabled,
    })
    .from(notificationPreferences)
    .where(inArray(notificationPreferences.userId, userIds));
  return combinePreferences(userIds, rows);
}

export interface PreferenceOwner {
  userId: string;
  firstName: string;
  email: string | null;
}

/**
 * Acudientes cuyas preferencias administra la sesión actual. La familia entra con la
 * cuenta del estudiante, así que para STUDENT son sus acudientes vinculados
 * (`guardian_links`, el id sale de la sesión, nunca del formulario); una cuenta
 * GUARDIAN que aún exista solo administra las suyas.
 */
export const getPreferenceOwners = cache(
  async (actorId: string, role: Role): Promise<PreferenceOwner[]> => {
    if (role === "GUARDIAN") {
      const [row] = await db
        .select({ userId: users.id, firstName: users.firstName, email: users.email })
        .from(users)
        .where(eq(users.id, actorId))
        .limit(1);
      return row ? [row] : [];
    }
    if (role !== "STUDENT") return [];
    return db
      .select({ userId: users.id, firstName: users.firstName, email: users.email })
      .from(guardianLinks)
      .innerJoin(users, eq(users.id, guardianLinks.guardianId))
      .where(eq(guardianLinks.studentId, actorId))
      .orderBy(users.firstName);
  },
);

/** Vigencia del enlace personal de preferencias que va en cada correo. */
export const PREFERENCE_LINK_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PreferenceLinkOwner {
  userId: string;
  firstName: string;
}

/**
 * Resuelve el enlace personal de preferencias (`/avisos/preferencias/<llave>`). La llave
 * es el id aleatorio (UUID v4) de un envío; como las familias entran con el usuario del
 * estudiante, este enlace es la forma de elegir avisos sin sesión de acudiente.
 */
export async function resolvePreferenceLink(token: string): Promise<PreferenceLinkOwner | null> {
  if (!UUID_RE.test(token)) return null;
  const since = new Date(Date.now() - PREFERENCE_LINK_TTL_MS);
  const [row] = await db
    .select({ userId: users.id, firstName: users.firstName, isActive: users.isActive })
    .from(notificationDeliveries)
    .innerJoin(users, eq(users.id, notificationDeliveries.recipientId))
    .where(and(eq(notificationDeliveries.id, token), gte(notificationDeliveries.createdAt, since)))
    .limit(1);
  if (!row || !row.isActive) return null;
  return { userId: row.userId, firstName: row.firstName };
}

export interface RecentDelivery {
  id: string;
  category: NotificationCategory;
  status: "PENDING" | "SENT" | "FAILED" | "SKIPPED";
  createdAt: Date;
  sentAt: Date | null;
  lastError: string | null;
  recipientName: string;
  recipientEmail: string | null;
  actorName: string | null;
}

export interface DeliveryLogPage {
  items: RecentDelivery[];
  totals: Record<RecentDelivery["status"], number>;
  page: number;
  pageSize: number;
  totalItems: number;
}

const recipient = alias(users, "recipient");
const actor = alias(users, "actor");

/** Bitácora paginada en servidor (últimos 30 días) para Rectoría/Secretaría y Coordinación. */
export async function listDeliveryLog(options: {
  page: number;
  pageSize?: number;
  status?: RecentDelivery["status"];
}): Promise<DeliveryLogPage> {
  const pageSize = options.pageSize ?? 25;
  const page = Math.max(1, options.page);
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const where = and(
    gte(notificationDeliveries.createdAt, since),
    options.status ? eq(notificationDeliveries.status, options.status) : undefined,
  );

  const [items, totalsRows] = await Promise.all([
    db
      .select({
        id: notificationDeliveries.id,
        category: notificationDeliveries.category,
        status: notificationDeliveries.status,
        createdAt: notificationDeliveries.createdAt,
        sentAt: notificationDeliveries.sentAt,
        lastError: notificationDeliveries.lastError,
        recipientName: sql<string>`${recipient.firstName} || ' ' || ${recipient.lastName}`,
        recipientEmail: recipient.email,
        actorName: sql<string | null>`case when ${actor.id} is null then null else ${actor.firstName} || ' ' || ${actor.lastName} end`,
      })
      .from(notificationDeliveries)
      .innerJoin(recipient, eq(recipient.id, notificationDeliveries.recipientId))
      .leftJoin(actor, eq(actor.id, notificationDeliveries.actorUserId))
      .where(where)
      .orderBy(desc(notificationDeliveries.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ status: notificationDeliveries.status, total: count() })
      .from(notificationDeliveries)
      .where(gte(notificationDeliveries.createdAt, since))
      .groupBy(notificationDeliveries.status),
  ]);

  const totals: DeliveryLogPage["totals"] = { PENDING: 0, SENT: 0, FAILED: 0, SKIPPED: 0 };
  for (const row of totalsRows) totals[row.status] = Number(row.total);
  const totalItems = options.status
    ? totals[options.status]
    : totals.PENDING + totals.SENT + totals.FAILED + totals.SKIPPED;

  return { items, totals, page, pageSize, totalItems };
}
