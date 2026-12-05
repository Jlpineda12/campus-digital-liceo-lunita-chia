"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { activities, aulaAccommodations, courseUnits, enrollments, quizAttempts } from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { resolveCourseAccess } from "../access";
import type { AulaActionState } from "../actions";
import { sanitizeAulaText } from "../sanitize";
import { evaluateAttemptAnswers, parseLocaleNumber, type ManualGrade } from "./engine";
import { loadQuizQuestions, parseAnswersJson, parseManualGrades, presentedQuestions, syncQuizScore } from "./server";

/**
 * Calificación docente de preguntas abiertas. Al completar la revisión, la nota
 * definitiva se calcula sola y sube a SIGA según la configuración del examen.
 */
export async function gradeQuizAttemptAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const attemptId = formText(formData, "attemptId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(attemptId).success) {
    return { status: "error", message: "Datos inválidos." };
  }
  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "Solo el docente titular puede calificar." };

  const [meta] = await db
    .select({ activityId: quizAttempts.activityId, syncToSiga: activities.syncToSiga })
    .from(quizAttempts)
    .innerJoin(activities, eq(activities.id, quizAttempts.activityId))
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .where(and(eq(quizAttempts.id, attemptId), eq(courseUnits.courseAssignmentId, courseAssignmentId)))
    .limit(1);
  if (!meta) return { status: "error", message: "Intento no encontrado." };

  const questions = await loadQuizQuestions(meta.activityId);
  const { ip } = await getRequestMeta();
  const now = new Date();

  const result = await db
    .transaction(async (tx) => {
      const [row] = await tx.select().from(quizAttempts).where(eq(quizAttempts.id, attemptId)).for("update");
      if (!row?.submittedAt) throw new Error("El estudiante aún no ha enviado este intento.");

      const presented = presentedQuestions(questions, row.questionOrderJson);
      const manual: Record<string, ManualGrade> = parseManualGrades(row.manualGradesJson);
      let changed = 0;
      for (const q of presented) {
        if (q.spec.type !== "ESSAY") continue;
        const rawPoints = formText(formData, `points_${q.id}`);
        if (rawPoints === undefined || rawPoints === null || rawPoints === "") continue;
        const pts = parseLocaleNumber(rawPoints);
        if (pts === null || pts < 0) throw new Error("Los puntos deben ser un número positivo.");
        if (pts > q.points) throw new Error(`Una pregunta vale máximo ${q.points} puntos.`);
        const comment = sanitizeAulaText(formText(formData, `comment_${q.id}`) ?? "").slice(0, 1000);
        manual[q.id] = { points: Math.round(pts * 10) / 10, comment };
        changed += 1;
      }
      if (changed === 0) throw new Error("Escribe los puntos de al menos una pregunta abierta.");

      const evaluation = evaluateAttemptAnswers(presented, parseAnswersJson(row.answersJson), manual);
      const done = evaluation.pendingManual === 0;
      await tx
        .update(quizAttempts)
        .set({
          manualGradesJson: manual,
          autoScore: evaluation.sieeScore,
          finalScore: done ? evaluation.sieeScore : null,
          needsReview: !done,
          reviewedBy: actor.id,
          reviewedAt: now,
        })
        .where(eq(quizAttempts.id, row.id));
      await recordAudit(
        {
          actorUserId: actor.id,
          action: "AULA_QUIZ_ATTEMPT_GRADED",
          entityType: "quiz_attempt",
          entityId: row.id,
          before: { finalScore: row.finalScore },
          after: { finalScore: done ? evaluation.sieeScore : null, pending: evaluation.pendingManual },
          ipAddress: ip,
        },
        tx,
      );

      let synced = false;
      let warning: string | undefined;
      if (done && meta.syncToSiga) {
        const r = await syncQuizScore(tx, {
          activityId: meta.activityId,
          enrollmentId: row.enrollmentId,
          maxScore: 5,
          actorUserId: actor.id,
          ipAddress: ip,
          now,
        });
        synced = r.synced;
        warning = r.warning;
      }
      return { ok: true as const, done, score: evaluation.sieeScore, synced, warning };
    })
    .catch((err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : "No pudimos guardar la calificación." }));

  if (!result.ok) return { status: "error", message: result.message };
  refresh();
  if (!result.done) return { status: "success", message: "Calificación parcial guardada. Faltan preguntas abiertas por calificar." };
  return {
    status: "success",
    message: `Nota definitiva: ${result.score.toFixed(1)}.${result.synced ? " Subida a SIGA." : ""}${result.warning ? ` ${result.warning}` : ""}`,
  };
}

const EXTRA_TIME_OPTIONS = [0, 25, 50, 100] as const;

const accommodationSchema = z.object({
  courseAssignmentId: z.uuid(),
  enrollmentId: z.uuid(),
  extraTimePercent: z.coerce.number().int().refine((n) => (EXTRA_TIME_OPTIONS as readonly number[]).includes(n), "Tiempo adicional inválido."),
  extraAttempts: z.coerce.number().int().min(0).max(3),
  note: z.string().trim().max(300, "Nota: máximo 300 caracteres.").default(""),
});

/**
 * Ajustes razonables PIAR (Decreto 1421 de 2017) para un estudiante: tiempo adicional
 * e intentos extra en los cuestionarios. Solo guarda el ajuste, nunca diagnósticos.
 */
export async function setAccommodationAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const parsed = accommodationSchema.safeParse({
    courseAssignmentId: formText(formData, "courseAssignmentId"),
    enrollmentId: formText(formData, "enrollmentId"),
    extraTimePercent: formText(formData, "extraTimePercent") || "0",
    extraAttempts: formText(formData, "extraAttempts") || "0",
    note: formText(formData, "note") ?? "",
  });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos." };
  const data = parsed.data;

  const access = await resolveCourseAccess(actor, data.courseAssignmentId);
  const allowed = access && (access.canManage || actor.role === "ADMIN" || actor.role === "COORDINATOR");
  if (!allowed) return { status: "error", message: "No autorizado para registrar ajustes." };

  const [enr] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(and(eq(enrollments.id, data.enrollmentId), eq(enrollments.groupId, access.course.groupId)))
    .limit(1);
  if (!enr) return { status: "error", message: "El estudiante no pertenece a este grupo." };

  const [before] = await db
    .select({ extraTimePercent: aulaAccommodations.extraTimePercent, extraAttempts: aulaAccommodations.extraAttempts })
    .from(aulaAccommodations)
    .where(eq(aulaAccommodations.enrollmentId, enr.id))
    .limit(1);
  const note = sanitizeAulaText(data.note);
  const clear = data.extraTimePercent === 0 && data.extraAttempts === 0 && !note;
  const { ip } = await getRequestMeta();

  await db.transaction(async (tx) => {
    if (clear) {
      await tx.delete(aulaAccommodations).where(eq(aulaAccommodations.enrollmentId, enr.id));
    } else {
      const values = { extraTimePercent: data.extraTimePercent, extraAttempts: data.extraAttempts, note, updatedBy: actor.id, updatedAt: new Date() };
      await tx
        .insert(aulaAccommodations)
        .values({ enrollmentId: enr.id, ...values })
        .onConflictDoUpdate({ target: aulaAccommodations.enrollmentId, set: values });
    }
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "AULA_ACCOMMODATION_UPDATED",
        entityType: "enrollment",
        entityId: enr.id,
        before: before ?? null,
        // La nota es de uso interno: no se copia a la bitácora.
        after: clear ? null : { extraTimePercent: data.extraTimePercent, extraAttempts: data.extraAttempts, hasNote: Boolean(note) },
        ipAddress: ip,
      },
      tx,
    );
  });
  refresh();
  return { status: "success", message: clear ? "Ajustes retirados." : "Ajustes guardados. Aplican a todos sus cuestionarios." };
}
