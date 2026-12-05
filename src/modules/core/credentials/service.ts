import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, isNotNull, isNull, like, or } from "drizzle-orm";
import { userCredentials, users } from "@/db/schema";
import type { DbExecutor } from "@/modules/core/audit/service";
import { hashPassword } from "@/modules/core/auth/password";
import type { PasswordContext } from "@/modules/core/auth/password-policy";
import { decryptTemporaryPassword, encryptTemporaryPassword } from "./cipher";
import { generateTemporaryPassword } from "./temp-password";
import { buildUsernameBase, pickAvailableUsername } from "./username";

/**
 * Emisión de credenciales (usuario + contraseña temporal) por Secretaría.
 *
 * Flujo: al formalizar la matrícula el sistema crea la cuenta del estudiante
 * automáticamente (usuario `nombre.apellido`, grupo y cursos) pero «por
 * aprobar», con una contraseña inutilizable. Secretaría la aprueba en
 * Credenciales: ahí se genera la contraseña temporal que se imprime/exporta.
 *
 * Decisión de seguridad (documentada también en docs/secciones/05):
 * - en `users.password_hash` solo se guarda el hash scrypt, como siempre;
 * - la contraseña temporal se guarda además CIFRADA en `user_credentials`
 *   (ver `cipher.ts`) únicamente para reimprimir/exportar las fichas;
 * - al primer cambio de contraseña (obligatorio al ingresar) o en una
 *   recuperación, el texto cifrado se borra y ya no se puede exportar;
 * - «Restablecer contraseña» emite una nueva y cierra las sesiones abiertas.
 */

export interface TemporaryPassword {
  plain: string;
  hash: string;
}

export async function createTemporaryPassword(context: PasswordContext): Promise<TemporaryPassword> {
  const plain = generateTemporaryPassword(context);
  return { plain, hash: await hashPassword(plain) };
}

/** Usuarios ya tomados que comparten la base (`maria.gomez`, `maria.gomez2`…). */
export async function loadTakenUsernames(executor: DbExecutor, base?: string): Promise<Set<string>> {
  const rows = await executor
    .select({ username: users.username })
    .from(users)
    .where(base ? or(eq(users.username, base), like(users.username, `${base}%`)) : undefined);
  return new Set(rows.map((r) => r.username).filter((u): u is string => Boolean(u)));
}

/** Reserva un usuario libre. Pasa `taken` para reservar varios en lote sin repetir consultas. */
export async function allocateUsername(
  executor: DbExecutor,
  firstName: string,
  lastName: string,
  taken?: Set<string>,
): Promise<string> {
  const base = buildUsernameBase(firstName, lastName);
  const pool = taken ?? (await loadTakenUsernames(executor, base));
  const username = pickAvailableUsername(base, pool);
  pool.add(username);
  return username;
}

/** Guarda (o reemplaza) la contraseña temporal cifrada y reinicia el estado de entrega. */
export async function storeTemporaryCredential(
  executor: DbExecutor,
  options: { userId: string; plain: string; actorUserId: string | null },
): Promise<void> {
  const now = new Date();
  const values = {
    tempPasswordEnc: encryptTemporaryPassword(options.plain, options.userId),
    issuedAt: now,
    issuedBy: options.actorUserId,
    // Emitir la contraseña temporal es dar el acceso (aprobación de Secretaría).
    approvedAt: now,
    approvedBy: options.actorUserId,
    deliveredAt: null,
    deliveredBy: null,
    passwordChangedAt: null,
  };
  await executor
    .insert(userCredentials)
    .values({ userId: options.userId, ...values })
    .onConflictDoUpdate({ target: userCredentials.userId, set: values });
}

/** Hash de una contraseña aleatoria que nadie conoce: la cuenta existe pero no da acceso. */
export async function unusablePasswordHash(): Promise<string> {
  return hashPassword(randomBytes(32).toString("base64url"));
}

/**
 * Cuenta creada automáticamente (matrícula): queda en la bandeja «Por aprobar»
 * de Credenciales. No toca una credencial ya emitida.
 */
export async function queueAccountForApproval(
  executor: DbExecutor,
  options: { userId: string; actorUserId: string | null },
): Promise<void> {
  await executor
    .insert(userCredentials)
    .values({ userId: options.userId, issuedBy: options.actorUserId, approvedAt: null, tempPasswordEnc: null })
    .onConflictDoNothing({ target: userCredentials.userId });
}

/**
 * La persona definió su propia contraseña (primer ingreso o recuperación):
 * se borra la temporal cifrada y ya no se exige cambio.
 */
export async function retireTemporaryCredential(executor: DbExecutor, userId: string): Promise<void> {
  const now = new Date();
  await executor.update(users).set({ mustChangePassword: false }).where(eq(users.id, userId));
  await executor
    .update(userCredentials)
    .set({ tempPasswordEnc: null, passwordChangedAt: now })
    .where(eq(userCredentials.userId, userId));
}

/** Otra vía cambió la contraseña (p. ej. Usuarios y roles): la ficha guardada ya no sirve. */
export async function discardStoredTemporaryPassword(executor: DbExecutor, userId: string): Promise<void> {
  await executor
    .update(userCredentials)
    .set({ tempPasswordEnc: null })
    .where(eq(userCredentials.userId, userId));
}

export function revealTemporaryPassword(userId: string, encrypted: string | null): string | null {
  return encrypted ? decryptTemporaryPassword(encrypted, userId) : null;
}

export interface CredentialSubject {
  id: string;
  firstName: string;
  lastName: string;
  documentNumber: string;
  email: string | null;
  username: string | null;
  lastLoginAt: Date | null;
}

export interface IssuedCredential {
  userId: string;
  username: string;
  /** `null` cuando la persona ya usa el Campus y se conservó su contraseña. */
  temporaryPassword: string | null;
}

/**
 * Asigna usuario (si no tiene) y, si corresponde, una contraseña temporal.
 * - `force`: siempre emite contraseña nueva (acción «Restablecer contraseña»).
 * - sin `force`: solo emite contraseña a quien nunca ha ingresado, para no
 *   reemplazar la clave de alguien que ya usa el Campus.
 * Debe llamarse dentro de una transacción junto con la auditoría.
 */
export async function issueCredential(
  executor: DbExecutor,
  subject: CredentialSubject,
  options: { actorUserId: string; force: boolean; taken?: Set<string>; prepared?: TemporaryPassword },
): Promise<IssuedCredential> {
  const username =
    subject.username ?? (await allocateUsername(executor, subject.firstName, subject.lastName, options.taken));
  const issuePassword = options.force || subject.lastLoginAt === null;

  if (!issuePassword) {
    if (!subject.username) await executor.update(users).set({ username }).where(eq(users.id, subject.id));
    return { userId: subject.id, username, temporaryPassword: null };
  }

  const password = options.prepared ?? (await createTemporaryPassword(subject));
  await executor
    .update(users)
    .set({ username, passwordHash: password.hash, mustChangePassword: true })
    .where(eq(users.id, subject.id));
  await storeTemporaryCredential(executor, {
    userId: subject.id,
    plain: password.plain,
    actorUserId: options.actorUserId,
  });
  return { userId: subject.id, username, temporaryPassword: password.plain };
}

/** Hashea en paralelo (scrypt corre en el pool de hilos de libuv) por tandas. */
export async function prepareTemporaryPasswords(
  subjects: readonly PasswordContext[],
  batchSize = 16,
): Promise<TemporaryPassword[]> {
  const result: TemporaryPassword[] = [];
  for (let i = 0; i < subjects.length; i += batchSize) {
    const batch = subjects.slice(i, i + batchSize);
    result.push(...(await Promise.all(batch.map((s) => createTemporaryPassword(s)))));
  }
  return result;
}

/** URL de ingreso impresa en las fichas (nunca se toma de un dato del usuario). */
export function resolveLoginUrl(requestHost: string | null): string {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  if (configured) return `${configured}/login`;
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) return `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/+$/, "")}/login`;
  const safeHost = requestHost && /^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(requestHost) ? requestHost : "localhost:3000";
  const local = safeHost.startsWith("localhost") || safeHost.startsWith("127.0.0.1");
  return `${local ? "http" : "https"}://${safeHost}/login`;
}

/**
 * Fichas impresas o exportadas: «Pendiente de entregar» → «Entregada». Solo
 * credenciales aprobadas, con contraseña temporal vigente y aún no entregadas.
 */
export async function markCredentialsDelivered(
  executor: DbExecutor,
  userIds: readonly string[],
  actorUserId: string,
): Promise<number> {
  if (userIds.length === 0) return 0;
  const marked = await executor
    .update(userCredentials)
    .set({ deliveredAt: new Date(), deliveredBy: actorUserId })
    .where(
      and(
        inArray(userCredentials.userId, [...userIds]),
        isNotNull(userCredentials.tempPasswordEnc),
        isNotNull(userCredentials.approvedAt),
        isNull(userCredentials.deliveredAt),
      ),
    )
    .returning({ userId: userCredentials.userId });
  return marked.length;
}
