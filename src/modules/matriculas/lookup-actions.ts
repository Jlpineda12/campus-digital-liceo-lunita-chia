"use server";

import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { normalizeDocumentNumber } from "@/modules/core/users/schemas";
import { findPublicFamily, readPublicDocs } from "@/modules/pagos/public-account";
import {
  guardPublicLookup,
  publicLookupKeyForDocument,
  PUBLIC_LOOKUP_BLOCKED_MESSAGE,
  recordFailedPublicLookup,
} from "./public-guard";
import { clearAdmissionLookupTicket, issueAdmissionLookupTicket } from "./public-lookup";
import { lookupPublicApplication } from "./queries";
import { buildRenewalPrefill, type RenewalPrefill } from "./renewal-prefill";

/**
 * Acciones públicas (sin sesión) de `/matriculas` que reciben documentos de
 * identidad. Todo llega en el cuerpo del POST; la URL nunca los lleva.
 */

export interface AdmissionLookupState {
  status: "idle" | "error";
  message?: string;
  /** Radicado escrito, para no obligar a reescribirlo si algo falla (el documento sí se reescribe). */
  radicado?: string;
}

const LOOKUP_NOT_FOUND =
  "No encontramos una solicitud que coincida con ese código de radicado y documento del acudiente. Verifica los datos o radica una nueva solicitud.";

/**
 * Consulta del expediente: radicado + documento del acudiente. Si coinciden se
 * entrega una cookie httpOnly firmada de 30 min y la página se vuelve a pintar
 * con el expediente (mismo viaje al servidor).
 */
export async function lookupAdmissionAction(
  _prev: AdmissionLookupState,
  formData: FormData,
): Promise<AdmissionLookupState> {
  const radicado = (formText(formData, "radicado") ?? "").trim().toUpperCase().slice(0, 40);
  const guardianDoc = normalizeDocumentNumber(formText(formData, "guardianDoc") ?? "");
  if (!radicado || guardianDoc.length < 5 || guardianDoc.length > 20) {
    return { status: "error", radicado, message: "Escribe el código de radicado y el documento del acudiente (solo números)." };
  }

  const { ip } = await getRequestMeta();
  if (!(await guardPublicLookup(radicado, ip))) {
    return { status: "error", radicado, message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };
  }
  const app = await lookupPublicApplication(radicado, guardianDoc);
  if (!app) {
    await recordFailedPublicLookup(radicado, ip, "matriculas-consulta");
    return { status: "error", radicado, message: LOOKUP_NOT_FOUND };
  }

  await issueAdmissionLookupTicket(app.id, app.guardianDocNumber);
  return { status: "idle" };
}

/** «Cerrar expediente»: borra la cookie (equipos compartidos). */
export async function closeAdmissionLookupAction(): Promise<void> {
  await clearAdmissionLookupTicket();
}

export type RenewalPrefillResult = { ok: true; prefill: RenewalPrefill } | { ok: false; message: string };

const RENEWAL_NOT_FOUND =
  "No encontramos un estudiante activo con esos datos. Revisa los dos documentos: el del estudiante y el del acudiente responsable registrado en la matrícula. También puedes llenar la solicitud sin precargar.";

/**
 * Precarga de renovación sin cuenta de acudiente: documento del estudiante +
 * documento del acudiente responsable financiero (mismo criterio y mismo límite
 * de intentos que el portal de pagos). Devuelve solo datos mínimos; cada
 * hermano se renueva con su propio documento.
 */
export async function prefillRenewalAction(formData: FormData): Promise<RenewalPrefillResult> {
  const docs = readPublicDocs((key) => formText(formData, key) ?? null);
  if (!docs) return { ok: false, message: "Escribe el documento del estudiante y el del acudiente (solo números)." };

  const { ip } = await getRequestMeta();
  // Clave con hash del documento del estudiante: nunca queda el número en audit_logs.
  const key = publicLookupKeyForDocument(docs.student);
  if (!(await guardPublicLookup(key, ip))) return { ok: false, message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };

  const family = await findPublicFamily(docs.student, docs.guardian);
  const prefill = family ? await buildRenewalPrefill(family) : null;
  if (!prefill) {
    await recordFailedPublicLookup(key, ip, "matriculas-renovacion");
    return { ok: false, message: RENEWAL_NOT_FOUND };
  }
  return { ok: true, prefill };
}
