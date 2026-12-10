"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { admissionApplications } from "@/db/schema";
import { SIMAT_STATUSES } from "@/db/schema/matriculas";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { sanitizeAulaText } from "@/modules/aula/sanitize";
import { readSimatExtraFields, readSimatFields, SIMAT_EXTRA_KEYS, SIMAT_FIELD_KEYS } from "./simat-schema";
import { getSimatBoard, isSimatReady } from "./simat-queries";

export interface SimatActionState {
  status: "idle" | "success" | "error";
  message?: string;
}

/** Marca el avance del registro en el SIMAT (solo Secretaría). */
export async function updateSimatStatusAction(_prev: SimatActionState, formData: FormData): Promise<SimatActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "simat.export")) return { status: "error", message: "Solo Secretaría gestiona el SIMAT." };

  const parsed = z
    .object({ applicationId: z.uuid(), simatStatus: z.enum(SIMAT_STATUSES), note: z.string().trim().max(240) })
    .safeParse({
      applicationId: formText(formData, "applicationId"),
      simatStatus: formText(formData, "simatStatus"),
      note: sanitizeAulaText(formText(formData, "note") ?? ""),
    });
  if (!parsed.success) return { status: "error", message: "Datos inválidos." };
  const { applicationId, simatStatus, note } = parsed.data;

  const [app] = await db.select().from(admissionApplications).where(eq(admissionApplications.id, applicationId)).limit(1);
  if (!app) return { status: "error", message: "Solicitud no encontrada." };
  if (simatStatus === "REPORTED") {
    if (app.status !== "ENROLLED") {
      return { status: "error", message: "Primero formaliza la matrícula; luego regístrala en el SIMAT." };
    }
    const row = (await getSimatBoard(app.targetYear)).find((r) => r.id === app.id);
    if (row && row.simatErrors.length > 0) {
      return { status: "error", message: `Corrige primero para el SIMAT: ${row.simatErrors.map((e) => e.message).join(" ")}` };
    }
  }
  if (simatStatus === "OBSERVED" && note.length < 5) {
    return { status: "error", message: "Describe la novedad (ej. sigue matriculado en otro colegio)." };
  }

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx
      .update(admissionApplications)
      .set({
        simatStatus,
        simatNote: note,
        simatReportedAt: simatStatus === "REPORTED" ? new Date() : null,
        simatReportedBy: simatStatus === "REPORTED" ? actor.id : null,
        updatedAt: new Date(),
      })
      .where(eq(admissionApplications.id, app.id));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "SIMAT_STATUS_UPDATED",
        entityType: "admission_application",
        entityId: app.id,
        before: { simatStatus: app.simatStatus },
        after: { simatStatus, note },
        ipAddress: ip,
      },
      tx,
    );
  });
  refresh();
  return { status: "success", message: simatStatus === "REPORTED" ? "Marcado como registrado en el SIMAT." : "Estado SIMAT actualizado." };
}

/**
 * Secretaría completa las variables SIMAT que la familia no diligenció. En la
 * bitácora se guardan solo los NOMBRES de los campos cambiados (no los valores
 * sensibles como etnia o discapacidad).
 */
export async function updateSimatDataAction(_prev: SimatActionState, formData: FormData): Promise<SimatActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "simat.export")) return { status: "error", message: "Solo Secretaría gestiona el SIMAT." };
  const applicationId = formText(formData, "applicationId") ?? "";
  if (!z.uuid().safeParse(applicationId).success) return { status: "error", message: "Solicitud inválida." };

  const parsed = readSimatFields(formData);
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos." };
  const extra = readSimatExtraFields(formData);
  if (!extra.success) return { status: "error", message: extra.error.issues[0]?.message ?? "Revisa los datos." };

  const birthDate = formText(formData, "studentBirthDate") ?? "";
  const eps = sanitizeAulaText(formText(formData, "studentEps") ?? "").slice(0, 80);
  const blood = sanitizeAulaText(formText(formData, "studentBloodType") ?? "").toUpperCase().slice(0, 6);

  const [app] = await db.select().from(admissionApplications).where(eq(admissionApplications.id, applicationId)).limit(1);
  if (!app) return { status: "error", message: "Solicitud no encontrada." };

  const next = {
    ...parsed.data,
    ...extra.data,
    studentBirthDate: /^\d{4}-\d{2}-\d{2}$/.test(birthDate) ? birthDate : app.studentBirthDate,
    studentEps: eps || app.studentEps,
    studentBloodType: blood || app.studentBloodType,
  };
  const changed = [...SIMAT_FIELD_KEYS, ...SIMAT_EXTRA_KEYS, "studentBirthDate", "studentEps", "studentBloodType"].filter(
    (k) => (app as Record<string, unknown>)[k] !== (next as Record<string, unknown>)[k],
  );
  if (changed.length === 0) return { status: "success", message: "Sin cambios." };

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx.update(admissionApplications).set({ ...next, updatedAt: new Date() }).where(eq(admissionApplications.id, app.id));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "SIMAT_DATA_UPDATED",
        entityType: "admission_application",
        entityId: app.id,
        after: { fields: changed },
        ipAddress: ip,
      },
      tx,
    );
  });
  refresh();
  return { status: "success", message: "Datos SIMAT guardados." };
}

/**
 * Después de subir el archivo al SIMAT: marca el lote como registrado. Solo
 * aplica a matrículas formalizadas, con datos completos y aún pendientes.
 */
export async function markSimatBatchReportedAction(
  _prev: SimatActionState,
  formData: FormData,
): Promise<SimatActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "simat.export")) return { status: "error", message: "Solo Secretaría gestiona el SIMAT." };
  const ids = formData.getAll("applicationId").filter((v): v is string => typeof v === "string");
  const parsed = z.array(z.uuid()).min(1).max(1000).safeParse(ids);
  if (!parsed.success) return { status: "error", message: "Selecciona al menos un estudiante." };

  const apps = await db
    .select()
    .from(admissionApplications)
    .where(
      and(
        inArray(admissionApplications.id, parsed.data),
        eq(admissionApplications.status, "ENROLLED"),
        eq(admissionApplications.simatStatus, "PENDING"),
      ),
    );
  const years = [...new Set(apps.map((a) => a.targetYear))];
  const boards = (await Promise.all(years.map((y) => getSimatBoard(y)))).flat();
  const readyIds = new Set(boards.filter(isSimatReady).map((r) => r.id));
  const ready = apps.filter((a) => readyIds.has(a.id));
  if (ready.length === 0) return { status: "error", message: "Ninguno de los seleccionados está listo para marcar." };

  const { ip } = await getRequestMeta();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(admissionApplications)
      .set({ simatStatus: "REPORTED", simatReportedAt: now, simatReportedBy: actor.id, updatedAt: now })
      .where(inArray(admissionApplications.id, ready.map((a) => a.id)));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "SIMAT_STATUS_UPDATED",
        entityType: "admission_batch",
        entityId: `${ready.length}`,
        after: { simatStatus: "REPORTED", ids: ready.map((a) => a.id) },
        ipAddress: ip,
      },
      tx,
    );
  });
  refresh();
  const skipped = parsed.data.length - ready.length;
  return {
    status: "success",
    message: `${ready.length} estudiante${ready.length === 1 ? "" : "s"} marcado${ready.length === 1 ? "" : "s"} como registrado${ready.length === 1 ? "" : "s"} en el SIMAT.${skipped > 0 ? ` ${skipped} se omitieron (tienen errores para el SIMAT o no están matriculados).` : ""}`,
  };
}
