import { boolean, index, jsonb, pgEnum, pgTable, smallint, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./core";
import { createdAt, id, timestamptz } from "./_helpers";

/**
 * Notificaciones por correo a acudientes (circulares, Observador, tareas y avisos).
 *
 * - `notification_preferences`: categorías que el acudiente desactivó (sin fila = activa).
 * - `notification_deliveries`: cola y bitácora de envíos. Una fila por (evento, destinatario);
 *   la llave única evita correos duplicados cuando un acudiente tiene varios hijos afectados
 *   o cuando el recordatorio diario corre dos veces.
 *
 * Ley 1581: el correo solo lleva el aviso y el enlace al Campus. `payload` guarda lo
 * mínimo para volver a componer el mensaje si el envío falla (título y nombres de pila).
 */
export const NOTIFICATION_CATEGORIES = [
  "CIRCULAR",
  "OBSERVER",
  "TASK",
  "TASK_REMINDER",
  "ANNOUNCEMENT",
] as const;
export const NOTIFICATION_STATUSES = ["PENDING", "SENT", "FAILED", "SKIPPED"] as const;

export const notificationCategory = pgEnum("notification_category", NOTIFICATION_CATEGORIES);
export const notificationStatus = pgEnum("notification_status", NOTIFICATION_STATUSES);

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    category: notificationCategory("category").notNull(),
    emailEnabled: boolean("email_enabled").notNull().default(true),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("notification_preferences_user_category_uq").on(t.userId, t.category)],
);

export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: id(),
    /** Identificador del evento, p. ej. `circular:<id>` o `task-reminder:<id>`. */
    eventKey: text("event_key").notNull(),
    category: notificationCategory("category").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    recipientId: uuid("recipient_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Quién originó el evento (docente, Coordinación…); nulo para el recordatorio automático. */
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    status: notificationStatus("status").notNull().default("PENDING"),
    attempts: smallint("attempts").notNull().default(0),
    payload: jsonb("payload").notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    sentAt: timestamptz("sent_at"),
  },
  (t) => [
    uniqueIndex("notification_deliveries_event_recipient_uq").on(t.eventKey, t.recipientId),
    index("notification_deliveries_status_idx").on(t.status, t.createdAt),
    index("notification_deliveries_recipient_idx").on(t.recipientId, t.createdAt),
    index("notification_deliveries_created_idx").on(t.createdAt),
  ],
);
