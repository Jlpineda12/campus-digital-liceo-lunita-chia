import "server-only";
import { timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { admissionApplications } from "@/db/schema";
import { keyedHash } from "@/modules/core/security/server-keys";
import { lookupPublicApplication, type AdmissionApplicationDetail } from "./queries";

/**
 * «Ticket» de consulta del expediente público de admisión (`/matriculas`).
 *
 * La familia demuestra UNA vez, por POST (server action), que conoce el
 * radicado + el documento del acudiente. Si coinciden, el servidor deja una
 * cookie httpOnly, SameSite=Strict, de 30 minutos y firmada con HMAC. Desde
 * ahí la página y las descargas (`/api/matriculas/documentos`) se autorizan
 * con esa cookie: el documento NUNCA viaja en la URL (historial, registros
 * del servidor, encabezado Referer).
 *
 * La cookie solo lleva el id de la solicitud y el vencimiento. La firma
 * incluye el documento del acudiente guardado en la base: si Secretaría lo
 * corrige, los tickets anteriores dejan de valer.
 */
export const ADMISSION_LOOKUP_COOKIE = "lunita_expediente";
export const ADMISSION_LOOKUP_TTL_MS = 30 * 60 * 1000;
const PURPOSE = "admission-lookup-ticket-v1";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sign(applicationId: string, expiresAtMs: number, guardianDocNumber: string): string {
  return keyedHash(PURPOSE, `${applicationId}.${expiresAtMs}.${guardianDocNumber}`);
}

interface Ticket {
  applicationId: string;
  expiresAtMs: number;
  mac: string;
}

function parseTicket(raw: string | undefined): Ticket | null {
  if (!raw || raw.length > 200) return null;
  const [version, applicationId, exp, mac] = raw.split(".");
  if (version !== "v1" || !applicationId || !exp || !mac) return null;
  if (!UUID_RE.test(applicationId) || !/^\d{10,16}$/.test(exp) || !/^[0-9a-f]{64}$/.test(mac)) return null;
  const expiresAtMs = Number(exp);
  if (expiresAtMs <= Date.now()) return null;
  return { applicationId, expiresAtMs, mac };
}

function macMatches(ticket: Ticket, guardianDocNumber: string): boolean {
  const expected = Buffer.from(sign(ticket.applicationId, ticket.expiresAtMs, guardianDocNumber));
  const given = Buffer.from(ticket.mac);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

async function readTicket(): Promise<Ticket | null> {
  return parseTicket((await cookies()).get(ADMISSION_LOOKUP_COOKIE)?.value);
}

/** Solo desde una server action (después de verificar radicado + documento). */
export async function issueAdmissionLookupTicket(applicationId: string, guardianDocNumber: string): Promise<void> {
  const expiresAtMs = Date.now() + ADMISSION_LOOKUP_TTL_MS;
  const value = `v1.${applicationId}.${expiresAtMs}.${sign(applicationId, expiresAtMs, guardianDocNumber)}`;
  (await cookies()).set(ADMISSION_LOOKUP_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: ADMISSION_LOOKUP_TTL_MS / 1000,
  });
}

export async function clearAdmissionLookupTicket(): Promise<void> {
  (await cookies()).delete(ADMISSION_LOOKUP_COOKIE);
}

/**
 * ¿La cookie de esta petición autoriza ver archivos de esa solicitud?
 * El llamador pasa el documento del acudiente leído de la base.
 */
export async function lookupTicketAuthorizes(applicationId: string, guardianDocNumber: string): Promise<boolean> {
  const ticket = await readTicket();
  return Boolean(ticket && ticket.applicationId === applicationId && macMatches(ticket, guardianDocNumber));
}

/** Expediente abierto por la cookie vigente (o `null`). Para el render de `/matriculas`. */
export async function getTicketedApplication(): Promise<AdmissionApplicationDetail | null> {
  const ticket = await readTicket();
  if (!ticket) return null;
  const [row] = await db
    .select({
      trackingCode: admissionApplications.trackingCode,
      guardianDocNumber: admissionApplications.guardianDocNumber,
    })
    .from(admissionApplications)
    .where(eq(admissionApplications.id, ticket.applicationId))
    .limit(1);
  if (!row || !macMatches(ticket, row.guardianDocNumber)) return null;
  return lookupPublicApplication(row.trackingCode, row.guardianDocNumber);
}
