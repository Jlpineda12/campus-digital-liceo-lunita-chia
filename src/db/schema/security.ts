import { index, integer, pgTable, smallint, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, timestamptz } from "./_helpers";
import { users } from "./core";

/* ---------------------------------------------------------------------------
   Segundo factor de autenticación
   --------------------------------------------------------------------------- */

/**
 * Portal público de pagos — paso 2: código de 6 dígitos enviado al correo del
 * acudiente responsable financiero. Solo se guarda su HMAC; vence a los 10
 * minutos, admite 5 intentos y es de un solo uso.
 */
export const publicPayChallenges = pgTable(
  "public_pay_challenges",
  {
    id: id(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    attempts: smallint("attempts").notNull().default(0),
    expiresAt: timestamptz("expires_at").notNull(),
    consumedAt: timestamptz("consumed_at"),
    ipAddress: text("ip_address"),
    createdAt: createdAt(),
  },
  (t) => [index("public_pay_challenges_student_idx").on(t.studentId, t.createdAt)],
);

/**
 * Portal público de pagos — sesión corta (20 min) después de verificar el
 * código. El token va en una cookie httpOnly; aquí solo su SHA-256. Limitada a
 * UN estudiante: no da acceso al Campus ni a otros hijos.
 */
export const publicPaySessions = pgTable(
  "public_pay_sessions",
  {
    id: text("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamptz("expires_at").notNull(),
    ipAddress: text("ip_address"),
    createdAt: createdAt(),
  },
  (t) => [index("public_pay_sessions_expires_idx").on(t.expiresAt)],
);

/**
 * Autenticador (TOTP, RFC 6238) del personal. El secreto va cifrado con
 * AES-256-GCM; `lastUsedStep` impide reutilizar un código ya aceptado y los
 * códigos de recuperación se guardan como SHA-256 (un solo uso cada uno).
 */
export const userMfa = pgTable("user_mfa", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  secretEnc: text("secret_enc").notNull(),
  /** `null` mientras la persona no confirme el primer código (configuración a medias). */
  enabledAt: timestamptz("enabled_at"),
  lastUsedStep: integer("last_used_step").notNull().default(0),
  recoveryCodeHashes: text("recovery_code_hashes").array().notNull().default([]),
  createdAt: createdAt(),
});

/**
 * Inicio de sesión en dos pasos: la contraseña ya fue correcta y falta el
 * código del autenticador. Vale 5 minutos y 5 intentos; el token va en una
 * cookie httpOnly y aquí solo su SHA-256.
 */
export const mfaLoginChallenges = pgTable(
  "mfa_login_challenges",
  {
    id: text("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    next: text("next"),
    attempts: smallint("attempts").notNull().default(0),
    expiresAt: timestamptz("expires_at").notNull(),
    ipAddress: text("ip_address"),
    createdAt: createdAt(),
  },
  (t) => [index("mfa_login_challenges_user_idx").on(t.userId)],
);

export type MfaRecord = typeof userMfa.$inferSelect;
