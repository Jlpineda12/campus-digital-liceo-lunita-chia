import "server-only";
import { createHash } from "node:crypto";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { PUBLIC_LOOKUP_POLICY, PUBLIC_UPLOAD_POLICY } from "@/modules/core/security/throttle";

/**
 * Defensas del portal público (sin sesión), donde el radicado + documento
 * hacen de "contraseña":
 *
 * - `guardPublicLookup` va ANTES de buscar el expediente: si esa IP o ese
 *   radicado ya acumulan intentos fallidos, se corta sin consultar la base.
 * - `recordFailedPublicLookup` se llama cuando los datos NO coinciden.
 *   Solo se guardan el radicado probado y la IP (nunca el documento escrito).
 * - `guardPublicUpload` / `recordPublicUpload` limitan cuántos archivos se
 *   pueden subir por expediente e IP, para que nadie llene el disco privado.
 *
 * La "cuenta" de las reglas es el radicado (o la clave que se pase), así que
 * probar muchos documentos contra un mismo radicado se bloquea aunque cambie
 * la IP, y probar muchos radicados desde una IP también.
 */
const LOOKUP_ENTITY = "public_lookup";
const UPLOAD_ENTITY = "public_upload";

function lookupKey(key: string): string {
  return key.trim().toUpperCase().slice(0, 40) || "(vacío)";
}

/**
 * Clave de límite de intentos a partir de un DOCUMENTO de identidad (portal de
 * pagos sin radicado). Ley 1581: el número nunca se guarda en `audit_logs`;
 * se guarda un resumen SHA-256 recortado, suficiente para contar intentos.
 */
export function publicLookupKeyForDocument(document: string): string {
  const normalized = document.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  return `DOC:${createHash("sha256").update(normalized).digest("hex").slice(0, 32)}`;
}

export async function guardPublicLookup(key: string, ip: string | null): Promise<boolean> {
  const decision = await checkThrottle({
    action: "PUBLIC_LOOKUP_FAILED",
    entityType: LOOKUP_ENTITY,
    entityId: lookupKey(key),
    ip,
    policy: PUBLIC_LOOKUP_POLICY,
  });
  return !decision.blocked;
}

export async function recordFailedPublicLookup(key: string, ip: string | null, where: string): Promise<void> {
  await recordAudit({
    actorUserId: null,
    action: "PUBLIC_LOOKUP_FAILED",
    entityType: LOOKUP_ENTITY,
    entityId: lookupKey(key),
    after: { where },
    ipAddress: ip,
  });
}

export async function guardPublicUpload(applicationId: string, ip: string | null): Promise<boolean> {
  const decision = await checkThrottle({
    action: "ADMISSION_DOC_UPLOADED",
    entityType: UPLOAD_ENTITY,
    entityId: applicationId,
    ip,
    policy: PUBLIC_UPLOAD_POLICY,
  });
  return !decision.blocked;
}

export async function recordPublicUpload(
  applicationId: string,
  ip: string | null,
  detail: { kind: "doc" | "pago"; docKey?: string; sizeBytes: number },
): Promise<void> {
  await recordAudit({
    actorUserId: null,
    action: "ADMISSION_DOC_UPLOADED",
    entityType: UPLOAD_ENTITY,
    entityId: applicationId,
    after: detail,
    ipAddress: ip,
  });
}

export const PUBLIC_LOOKUP_BLOCKED_MESSAGE =
  "Demasiados intentos con datos que no coinciden. Espera unos minutos o comunícate con Secretaría.";
export const PUBLIC_UPLOAD_BLOCKED_MESSAGE =
  "Has subido muchos archivos en poco tiempo. Intenta de nuevo más tarde o comunícate con Secretaría.";
