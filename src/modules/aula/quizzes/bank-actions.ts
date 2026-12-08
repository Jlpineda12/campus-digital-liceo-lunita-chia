"use server";

import { and, eq, inArray, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { activities, courseUnits, questionBankItems, quizQuestions } from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { resolveCourseAccess } from "../access";
import type { AulaActionState } from "../actions";
import { courseBankScope, deleteImageIfUnused } from "./server";

/**
 * Banco de preguntas por materia: importar a un cuestionario, guardar una pregunta
 * existente en el banco y retirar ítems propios. Solo docentes titulares del curso.
 */

const MAX_IMPORT = 60;

async function managedQuiz(actorId: string, courseAssignmentId: string, activityId: string) {
  const [act] = await db
    .select({ id: activities.id })
    .from(activities)
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .where(
      and(eq(activities.id, activityId), eq(activities.type, "QUIZ"), eq(courseUnits.courseAssignmentId, courseAssignmentId)),
    )
    .limit(1);
  return act ? { ...act, actorId } : null;
}

/** Copia preguntas del banco al cuestionario (la copia no cambia si luego se edita el banco). */
export async function importBankItemsAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const activityId = formText(formData, "activityId") ?? "";
  const ids = [...new Set(formData.getAll("itemId").map(String))];
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(activityId).success) {
    return { status: "error", message: "Datos inválidos." };
  }
  if (ids.length === 0) return { status: "error", message: "Selecciona al menos una pregunta del banco." };
  if (ids.length > MAX_IMPORT) return { status: "error", message: `Máximo ${MAX_IMPORT} preguntas por vez.` };
  if (!ids.every((id) => z.uuid().safeParse(id).success)) return { status: "error", message: "Selección inválida." };

  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "Solo el docente titular puede editar el cuestionario." };
  const quiz = await managedQuiz(actor.id, courseAssignmentId, activityId);
  const scope = await courseBankScope(courseAssignmentId);
  if (!quiz || !scope) return { status: "error", message: "Cuestionario no encontrado." };

  const items = await db
    .select()
    .from(questionBankItems)
    .where(
      and(
        inArray(questionBankItems.id, ids),
        eq(questionBankItems.subjectId, scope.subjectId),
        or(eq(questionBankItems.isShared, true), eq(questionBankItems.createdBy, actor.id)),
      ),
    );
  if (items.length === 0) return { status: "error", message: "Esas preguntas no están disponibles para tu materia." };

  const already = await db
    .select({ bankItemId: quizQuestions.bankItemId })
    .from(quizQuestions)
    .where(and(eq(quizQuestions.activityId, quiz.id), inArray(quizQuestions.bankItemId, items.map((i) => i.id))));
  const skip = new Set(already.map((a) => a.bankItemId));
  const fresh = items.filter((i) => !skip.has(i.id));
  if (fresh.length === 0) return { status: "error", message: "Esas preguntas ya están en este cuestionario." };

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    const [cnt] = await tx
      .select({ max: sql<number>`coalesce(max(${quizQuestions.displayOrder}), -1)::int` })
      .from(quizQuestions)
      .where(eq(quizQuestions.activityId, quiz.id));
    let order = (cnt?.max ?? -1) + 1;
    // Conserva el orden en que el docente las marcó.
    const byId = new Map(fresh.map((i) => [i.id, i]));
    const ordered = ids.map((id) => byId.get(id)).filter((i): i is (typeof fresh)[number] => Boolean(i));
    await tx.insert(quizQuestions).values(
      ordered.map((i) => ({
        activityId: quiz.id,
        questionType: i.questionType,
        promptSanitized: i.promptSanitized,
        imageStorageKey: i.imageStorageKey,
        imageAlt: i.imageAlt,
        audioStorageKey: i.audioStorageKey,
        audioMaxPlays: i.audioMaxPlays,
        optionsJson: i.optionsJson,
        correctAnswerJson: i.correctAnswerJson,
        points: i.points,
        displayOrder: order++,
        feedbackText: i.feedbackText,
        competency: i.competency,
        difficulty: i.difficulty,
        bankItemId: i.id,
      })),
    );
    await tx
      .update(questionBankItems)
      .set({ timesUsed: sql`${questionBankItems.timesUsed} + 1` })
      .where(inArray(questionBankItems.id, ordered.map((i) => i.id)));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "AULA_QUIZ_QUESTION_SAVED",
        entityType: "quiz",
        entityId: quiz.id,
        after: { importedFromBank: ordered.map((i) => i.id) },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  const skipped = items.length - fresh.length;
  return {
    status: "success",
    message: `${fresh.length} ${fresh.length === 1 ? "pregunta agregada" : "preguntas agregadas"} desde el banco.${
      skipped > 0 ? ` ${skipped} ya estaban en el cuestionario.` : ""
    }`,
  };
}

/** Guarda en el banco de la materia una pregunta que ya está en un cuestionario. */
export async function saveQuestionToBankAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const questionId = formText(formData, "questionId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(questionId).success) {
    return { status: "error", message: "Datos inválidos." };
  }
  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "No autorizado." };
  const scope = await courseBankScope(courseAssignmentId);
  if (!scope) return { status: "error", message: "Curso no encontrado." };

  const [q] = await db
    .select({ question: quizQuestions })
    .from(quizQuestions)
    .innerJoin(activities, eq(activities.id, quizQuestions.activityId))
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .where(and(eq(quizQuestions.id, questionId), eq(courseUnits.courseAssignmentId, courseAssignmentId)))
    .limit(1);
  if (!q) return { status: "error", message: "Pregunta no encontrada." };
  if (q.question.bankItemId) return { status: "error", message: "Esta pregunta ya está en el banco." };

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    const [bank] = await tx
      .insert(questionBankItems)
      .values({
        subjectId: scope.subjectId,
        gradeId: scope.gradeId,
        createdBy: actor.id,
        isShared: true,
        questionType: q.question.questionType,
        promptSanitized: q.question.promptSanitized,
        imageStorageKey: q.question.imageStorageKey,
        imageAlt: q.question.imageAlt,
        audioStorageKey: q.question.audioStorageKey,
        audioMaxPlays: q.question.audioMaxPlays,
        optionsJson: q.question.optionsJson,
        correctAnswerJson: q.question.correctAnswerJson,
        points: q.question.points,
        feedbackText: q.question.feedbackText,
        competency: q.question.competency,
        difficulty: q.question.difficulty,
        timesUsed: 1,
      })
      .returning({ id: questionBankItems.id });
    await tx.update(quizQuestions).set({ bankItemId: bank!.id }).where(eq(quizQuestions.id, questionId));
    await recordAudit(
      { actorUserId: actor.id, action: "AULA_QUESTION_BANK_SAVED", entityType: "question_bank_item", entityId: bank!.id, after: { fromQuestion: questionId }, ipAddress: ip },
      tx,
    );
  });
  refresh();
  return { status: "success", message: "Pregunta guardada en el banco de la materia." };
}

/** Retira del banco una pregunta propia (los cuestionarios que ya la usan conservan su copia). */
export async function deleteBankItemAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const itemId = formText(formData, "itemId") ?? "";
  if (!z.uuid().safeParse(itemId).success) return { status: "error", message: "Datos inválidos." };
  if (actor.role !== "TEACHER" && actor.role !== "ADMIN") return { status: "error", message: "No autorizado." };

  const [item] = await db
    .select({
      id: questionBankItems.id,
      createdBy: questionBankItems.createdBy,
      imageStorageKey: questionBankItems.imageStorageKey,
      audioStorageKey: questionBankItems.audioStorageKey,
    })
    .from(questionBankItems)
    .where(eq(questionBankItems.id, itemId))
    .limit(1);
  if (!item) return { status: "error", message: "Pregunta no encontrada." };
  if (item.createdBy !== actor.id && actor.role !== "ADMIN") {
    return { status: "error", message: "Solo quien creó la pregunta puede retirarla del banco." };
  }
  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx.delete(questionBankItems).where(eq(questionBankItems.id, item.id));
    await recordAudit(
      { actorUserId: actor.id, action: "AULA_QUESTION_BANK_DELETED", entityType: "question_bank_item", entityId: item.id, ipAddress: ip },
      tx,
    );
  });
  await Promise.all([deleteImageIfUnused(item.imageStorageKey), deleteImageIfUnused(item.audioStorageKey)]);
  refresh();
  return { status: "success", message: "Pregunta retirada del banco." };
}
