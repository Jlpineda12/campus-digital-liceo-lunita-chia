import { isOptionalCategory, type NotificationCategory } from "./categories";

/**
 * Resolución de destinatarios (archivo puro, probado en `notifications.test.ts`).
 *
 * Recibe las filas acudiente↔estudiante ya filtradas por alcance (grupo, grado, nivel
 * o estudiantes puntuales) y decide a quién se envía: un correo por acudiente aunque
 * tenga varios hijos afectados, sin cuentas inactivas, sin correo válido ni categorías
 * desactivadas (salvo avisos obligatorios).
 */
export interface GuardianAudienceRow {
  guardianId: string;
  guardianEmail: string | null;
  guardianFirstName: string;
  guardianActive: boolean;
  studentId: string;
  studentFirstName: string;
}

export interface ResolvedRecipient {
  userId: string;
  email: string;
  firstName: string;
  /** Nombres de pila de los hijos afectados (sin apellidos ni otros datos del menor). */
  childFirstNames: string[];
}

export type SkipReason = "NO_EMAIL" | "OPTED_OUT";

export interface SkippedRecipient {
  userId: string;
  firstName: string;
  childFirstNames: string[];
  reason: SkipReason;
}

export interface RecipientResolution {
  recipients: ResolvedRecipient[];
  skipped: SkippedRecipient[];
}

export interface ResolveOptions {
  category: NotificationCategory;
  /** Acudientes que desactivaron esta categoría. */
  optedOut: ReadonlySet<string>;
  /** Fuerza el envío aunque la categoría esté desactivada (p. ej. situaciones tipo II/III). */
  mandatory?: boolean;
}

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

/** Normaliza y valida un correo; devuelve `null` si no sirve para enviar. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  const email = raw?.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) return null;
  return email;
}

const collator = new Intl.Collator("es-CO", { sensitivity: "base" });

export function resolveRecipients(
  rows: readonly GuardianAudienceRow[],
  options: ResolveOptions,
): RecipientResolution {
  const byGuardian = new Map<
    string,
    { email: string | null; firstName: string; children: Map<string, string> }
  >();

  for (const row of rows) {
    if (!row.guardianActive) continue;
    let entry = byGuardian.get(row.guardianId);
    if (!entry) {
      entry = { email: normalizeEmail(row.guardianEmail), firstName: row.guardianFirstName.trim(), children: new Map() };
      byGuardian.set(row.guardianId, entry);
    }
    entry.children.set(row.studentId, row.studentFirstName.trim());
  }

  const honorOptOut = isOptionalCategory(options.category) && !options.mandatory;
  const recipients: ResolvedRecipient[] = [];
  const skipped: SkippedRecipient[] = [];

  for (const [userId, entry] of byGuardian) {
    const childFirstNames = [...new Set(entry.children.values())].sort(collator.compare);
    const base = { userId, firstName: entry.firstName, childFirstNames };
    if (!entry.email) {
      skipped.push({ ...base, reason: "NO_EMAIL" });
    } else if (honorOptOut && options.optedOut.has(userId)) {
      skipped.push({ ...base, reason: "OPTED_OUT" });
    } else {
      recipients.push({ ...base, email: entry.email });
    }
  }

  recipients.sort((a, b) => a.email.localeCompare(b.email));
  skipped.sort((a, b) => a.userId.localeCompare(b.userId));
  return { recipients, skipped };
}

/** Las situaciones tipo II y III (Ley 1620) se notifican siempre a la familia. */
export function isMandatoryObserverCategory(category: string): boolean {
  return category === "TYPE_II" || category === "TYPE_III";
}

/** Une nombres en español: «Ana», «Ana y Luis», «Ana, Luis y Sofía». */
export function joinNames(names: readonly string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/** Ejecuta tareas con un máximo de `limit` en paralelo (envío SMTP sin saturar el servidor). */
export async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]!;
      await worker(item);
    }
  });
  await Promise.all(runners);
}
