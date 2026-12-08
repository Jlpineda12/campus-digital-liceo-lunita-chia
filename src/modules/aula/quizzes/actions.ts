"use server";

import { randomInt } from "node:crypto";
import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import {
  activities,
  courseUnits,
  questionBankItems,
  quizAttempts,
  quizQuestions,
  quizSettings,
  sieeCompetencies,
  sieeGradeColumns,
} from "@/db/schema";
import { QUIZ_GRADE_POLICIES, QUIZ_REVIEW_MODES } from "@/db/schema/aula";
import { SIEE_DIMENSIONS } from "@/db/schema/siga";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { remainingWeight } from "@/modules/siga/siee-grades/calculator";
import { ensureCompetencies } from "@/modules/siga/siee-grades/queries";
import { resolveCourseAccess } from "../access";
import type { AulaActionState } from "../actions";
import { createLinkedSieeColumn } from "../grade-sync/sync";
import { sanitizeAulaText } from "../sanitize";
import { AUDIO_MIMES, deletePrivateAulaFile, IMAGE_MIMES, MAX_AUDIO_FILE_BYTES, MAX_IMAGE_FILE_BYTES, savePrivateAulaFile } from "../storage";
import { buildAttemptLayout, computeAttemptDeadline, isBeforeDeadline, specToStorage } from "./engine";
import { validateQuestionInput } from "./question-schema";
import {
  attemptDeadline,
  courseBankScope,
  deleteImageIfUnused,
  finalizeAttempt,
  loadAccommodation,
  loadQuizQuestions,
  loadQuizSettings,
  parseAnswersJson,
  syncQuizScore,
} from "./server";

/* ---------------------------------------------------------------------------
   Utilidades
   --------------------------------------------------------------------------- */

const BOGOTA_OFFSET = "-05:00";

/** `YYYY-MM-DDTHH:mm` (o solo fecha → fin del día) en hora de Colombia. */
function parseLocalDateTime(raw: string | undefined, endOfDay: boolean): Date | null | "invalid" {
  const v = (raw ?? "").trim();
  if (!v) return null;
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T${endOfDay ? "23:59" : "00:00"}` : v;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(iso)) return "invalid";
  const d = new Date(`${iso}:00${BOGOTA_OFFSET}`);
  return Number.isNaN(d.getTime()) ? "invalid" : d;
}

const randomFn = () => randomInt(0, 2 ** 31) / 2 ** 31;

async function findQuiz(activityId: string, courseAssignmentId: string) {
  const [act] = await db
    .select({
      id: activities.id,
      title: activities.title,
      unitId: activities.unitId,
      periodId: courseUnits.periodId,
      dueDate: activities.dueDate,
      timeLimitMinutes: activities.timeLimitMinutes,
      maxAttempts: activities.maxAttempts,
      syncToSiga: activities.syncToSiga,
      maxScore: activities.maxScore,
      isPublished: activities.isPublished,
    })
    .from(activities)
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .where(
      and(
        eq(activities.id, activityId),
        eq(activities.type, "QUIZ"),
        eq(courseUnits.courseAssignmentId, courseAssignmentId),
      ),
    )
    .limit(1);
  return act ?? null;
}

const checkbox = (formData: FormData, name: string) => formData.get(name) === "on";

/* ---------------------------------------------------------------------------
   Configuración del examen (creación y edición)
   --------------------------------------------------------------------------- */

const settingsSchema = z.object({
  title: z.string({ error: "Escribe un título." }).trim().min(3, "Título: mínimo 3 caracteres.").max(120),
  instructions: z.string().trim().max(2000).default(""),
  opensAt: z.string().trim().default(""),
  closesAt: z.string().trim().default(""),
  timeLimitMinutes: z.coerce.number().int().min(0).max(240, "Máximo 240 minutos."),
  maxAttempts: z.coerce.number().int().min(1).max(5, "Máximo 5 intentos."),
  drawCount: z.coerce.number().int().min(0).max(200),
  maxFocusLosses: z.coerce.number().int().min(0).max(20, "Máximo 20 salidas."),
  secondsPerQuestion: z.coerce
    .number()
    .int()
    .refine((n) => n === 0 || (n >= 10 && n <= 600), "El tiempo por pregunta va de 10 segundos a 10 minutos."),
  reviewMode: z.enum(QUIZ_REVIEW_MODES),
  gradePolicy: z.enum(QUIZ_GRADE_POLICIES),
  sieeDimension: z.enum(SIEE_DIMENSIONS).optional(),
  weightPercent: z.coerce.number().min(1, "El porcentaje mínimo es 1%.").max(100).optional(),
});

function readSettings(formData: FormData) {
  const syncToSiga = checkbox(formData, "syncToSiga");
  const parsed = settingsSchema.safeParse({
    title: formText(formData, "title"),
    instructions: formText(formData, "instructions") ?? "",
    opensAt: formText(formData, "opensAt") ?? "",
    closesAt: formText(formData, "closesAt") ?? formText(formData, "dueDate") ?? "",
    timeLimitMinutes: formText(formData, "timeLimitMinutes") || "0",
    maxAttempts: formText(formData, "maxAttempts") || "1",
    drawCount: formText(formData, "drawCount") || "0",
    maxFocusLosses: formText(formData, "maxFocusLosses") || "0",
    secondsPerQuestion: formText(formData, "secondsPerQuestion") || "0",
    reviewMode: formText(formData, "reviewMode") || "IMMEDIATE",
    gradePolicy: formText(formData, "gradePolicy") || "BEST",
    sieeDimension: syncToSiga ? formText(formData, "sieeDimension") || undefined : undefined,
    weightPercent: syncToSiga ? formText(formData, "weightPercent")?.replace(",", ".") || undefined : undefined,
  });
  if (!parsed.success) return { ok: false as const, message: parsed.error.issues[0]?.message ?? "Revisa la configuración." };

  const opensAt = parseLocalDateTime(parsed.data.opensAt, false);
  const closesAt = parseLocalDateTime(parsed.data.closesAt, true);
  if (opensAt === "invalid" || closesAt === "invalid") return { ok: false as const, message: "Fecha u hora inválida." };
  if (opensAt && closesAt && closesAt <= opensAt) {
    return { ok: false as const, message: "El cierre debe ser posterior a la apertura." };
  }
  if (syncToSiga && (!parsed.data.sieeDimension || !parsed.data.weightPercent)) {
    return { ok: false as const, message: "Para subir la nota a SIGA elige el tipo de nota y su porcentaje." };
  }
  return {
    ok: true as const,
    value: {
      ...parsed.data,
      title: sanitizeAulaText(parsed.data.title),
      instructions: sanitizeAulaText(parsed.data.instructions),
      opensAt,
      closesAt,
      syncToSiga,
      shuffleQuestions: checkbox(formData, "shuffleQuestions"),
      shuffleOptions: checkbox(formData, "shuffleOptions"),
      examMode: checkbox(formData, "examMode"),
      lockNavigation: checkbox(formData, "lockNavigation") || parsed.data.secondsPerQuestion > 0,
      maxFocusLosses: parsed.data.maxFocusLosses > 0 ? parsed.data.maxFocusLosses : null,
      secondsPerQuestion: parsed.data.secondsPerQuestion > 0 ? parsed.data.secondsPerQuestion : null,
      drawCount: parsed.data.drawCount > 0 ? parsed.data.drawCount : null,
    },
  };
}

/** Crea un cuestionario o examen con su configuración (y vínculo opcional a SIGA). */
export async function createQuizAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const unitId = formText(formData, "unitId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success) return { status: "error", message: "Curso inválido." };
  if (!z.uuid().safeParse(unitId).success) return { status: "error", message: "Selecciona una unidad." };

  // Valores por defecto razonables cuando el formulario rápido no envía todo.
  if (!formData.has("shuffleOptions")) formData.set("shuffleOptions", "on");
  if (!formData.get("timeLimitMinutes")) formData.set("timeLimitMinutes", "20");
  const s = readSettings(formData);
  if (!s.ok) return { status: "error", message: s.message };
  const input = s.value;

  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "Solo el docente titular puede crear cuestionarios." };

  const [unit] = await db
    .select({ id: courseUnits.id, periodId: courseUnits.periodId })
    .from(courseUnits)
    .where(and(eq(courseUnits.id, unitId), eq(courseUnits.courseAssignmentId, courseAssignmentId)))
    .limit(1);
  if (!unit) return { status: "error", message: "La unidad no pertenece a este curso." };

  if (input.syncToSiga) await ensureCompetencies(courseAssignmentId, unit.periodId, access.course.assessmentMode);
  const { ip } = await getRequestMeta();

  const result = await db
    .transaction(async (tx) => {
      const [created] = await tx
        .insert(activities)
        .values({
          unitId: unit.id,
          type: "QUIZ",
          title: input.title,
          instructionsSanitized: input.instructions,
          dueDate: input.closesAt,
          timeLimitMinutes: input.timeLimitMinutes > 0 ? input.timeLimitMinutes : null,
          maxAttempts: input.maxAttempts,
          syncToSiga: input.syncToSiga,
          isPublished: true,
        })
        .returning({ id: activities.id });

      await tx.insert(quizSettings).values({
        activityId: created!.id,
        opensAt: input.opensAt,
        shuffleQuestions: input.shuffleQuestions,
        shuffleOptions: input.shuffleOptions,
        drawCount: input.drawCount,
        reviewMode: input.reviewMode,
        examMode: input.examMode,
        lockNavigation: input.lockNavigation,
        maxFocusLosses: input.maxFocusLosses,
        secondsPerQuestion: input.secondsPerQuestion,
        gradePolicy: input.gradePolicy,
      });

      if (input.syncToSiga && input.sieeDimension && input.weightPercent) {
        const linked = await createLinkedSieeColumn(tx, {
          activityId: created!.id,
          courseAssignmentId,
          periodId: unit.periodId,
          dimension: input.sieeDimension,
          title: input.title,
          weightPercent: input.weightPercent,
          actorUserId: actor.id,
          ipAddress: ip,
        });
        if (!linked.ok) throw new Error(linked.message);
      }

      await recordAudit(
        {
          actorUserId: actor.id,
          action: "AULA_ACTIVITY_CREATED",
          entityType: "quiz",
          entityId: created!.id,
          after: {
            title: input.title,
            timeLimitMinutes: input.timeLimitMinutes,
            syncToSiga: input.syncToSiga,
            dimension: input.sieeDimension ?? null,
            weightPercent: input.weightPercent ?? null,
            gradePolicy: input.gradePolicy,
          },
          ipAddress: ip,
        },
        tx,
      );
      return { ok: true as const };
    })
    .catch((err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : "No pudimos crear el cuestionario." }));

  if (!result.ok) return { status: "error", message: result.message };
  refresh();
  return { status: "success", message: `Cuestionario «${input.title}» creado. Ábrelo para agregar sus preguntas.` };
}

/**
 * Edita la configuración del examen, incluida la nota que sube a SIGA: tipo de nota
 * (dimensión SIEE), porcentaje y qué intento cuenta. Al activar o cambiar el vínculo,
 * vuelve a subir las notas ya calificadas para que la planilla quede al día.
 */
export async function updateQuizSettingsAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const activityId = formText(formData, "activityId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(activityId).success) {
    return { status: "error", message: "Datos inválidos." };
  }
  const s = readSettings(formData);
  if (!s.ok) return { status: "error", message: s.message };
  const input = s.value;

  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "Solo el docente titular puede configurar el examen." };
  const quiz = await findQuiz(activityId, courseAssignmentId);
  if (!quiz) return { status: "error", message: "Cuestionario no encontrado." };

  if (input.syncToSiga) await ensureCompetencies(courseAssignmentId, quiz.periodId, access.course.assessmentMode);
  const before = await loadQuizSettings(activityId);
  const { ip } = await getRequestMeta();
  const now = new Date();

  const result = await db
    .transaction(async (tx) => {
      await tx
        .update(activities)
        .set({
          title: input.title,
          instructionsSanitized: input.instructions,
          dueDate: input.closesAt,
          timeLimitMinutes: input.timeLimitMinutes > 0 ? input.timeLimitMinutes : null,
          maxAttempts: input.maxAttempts,
          syncToSiga: input.syncToSiga,
        })
        .where(eq(activities.id, activityId));

      const settingsValues = {
        opensAt: input.opensAt,
        shuffleQuestions: input.shuffleQuestions,
        shuffleOptions: input.shuffleOptions,
        drawCount: input.drawCount,
        reviewMode: input.reviewMode,
        examMode: input.examMode,
        lockNavigation: input.lockNavigation,
        maxFocusLosses: input.maxFocusLosses,
        secondsPerQuestion: input.secondsPerQuestion,
        gradePolicy: input.gradePolicy,
        updatedAt: now,
      };
      await tx
        .insert(quizSettings)
        .values({ activityId, ...settingsValues })
        .onConflictDoUpdate({ target: quizSettings.activityId, set: settingsValues });

      let sigaNote = "";
      let resync = false;
      if (input.syncToSiga && input.sieeDimension && input.weightPercent) {
        const [column] = await tx
          .select({ id: sieeGradeColumns.id, competencyId: sieeGradeColumns.competencyId, weightPercent: sieeGradeColumns.weightPercent })
          .from(sieeGradeColumns)
          .where(eq(sieeGradeColumns.linkedActivityId, activityId))
          .limit(1);

        if (!column) {
          const linked = await createLinkedSieeColumn(tx, {
            activityId,
            courseAssignmentId,
            periodId: quiz.periodId,
            dimension: input.sieeDimension,
            title: input.title,
            weightPercent: input.weightPercent,
            actorUserId: actor.id,
            ipAddress: ip,
          });
          if (!linked.ok) throw new Error(linked.message);
          resync = true;
          sigaNote = " Se creó la columna en la planilla SIGA.";
        } else {
          const [competency] = await tx
            .select({ id: sieeCompetencies.id })
            .from(sieeCompetencies)
            .where(
              and(
                eq(sieeCompetencies.courseAssignmentId, courseAssignmentId),
                eq(sieeCompetencies.periodId, quiz.periodId),
                eq(sieeCompetencies.dimension, input.sieeDimension),
              ),
            )
            .limit(1);
          if (!competency) throw new Error("No encontramos ese tipo de nota en la planilla de este periodo.");
          const siblings = await tx
            .select({ weightPercent: sieeGradeColumns.weightPercent })
            .from(sieeGradeColumns)
            .where(and(eq(sieeGradeColumns.competencyId, competency.id), ne(sieeGradeColumns.id, column.id)));
          const available = remainingWeight(siblings);
          if (input.weightPercent > available) {
            throw new Error(`En ese tipo de nota solo queda ${available}% disponible en la planilla SIGA.`);
          }
          if (column.competencyId !== competency.id || Number(column.weightPercent) !== input.weightPercent) {
            await tx
              .update(sieeGradeColumns)
              .set({ competencyId: competency.id, weightPercent: input.weightPercent, title: input.title.slice(0, 60) })
              .where(eq(sieeGradeColumns.id, column.id));
            sigaNote = " Planilla SIGA actualizada.";
          }
          resync = !quiz.syncToSiga || before.gradePolicy !== input.gradePolicy;
        }
      } else if (quiz.syncToSiga && !input.syncToSiga) {
        sigaNote = " Las notas ya subidas se conservan en SIGA; las nuevas ya no se sincronizarán.";
      }

      let resynced = 0;
      if (resync) {
        const enrollmentsWithScores = await tx
          .selectDistinct({ enrollmentId: quizAttempts.enrollmentId })
          .from(quizAttempts)
          .where(and(eq(quizAttempts.activityId, activityId), isNotNull(quizAttempts.finalScore)));
        for (const e of enrollmentsWithScores) {
          const r = await syncQuizScore(tx, {
            activityId,
            enrollmentId: e.enrollmentId,
            maxScore: 5,
            actorUserId: actor.id,
            ipAddress: ip,
            now,
            policy: input.gradePolicy,
          });
          if (r.synced) resynced += 1;
        }
      }

      await recordAudit(
        {
          actorUserId: actor.id,
          action: "AULA_QUIZ_SETTINGS_UPDATED",
          entityType: "quiz",
          entityId: activityId,
          before: { ...before, syncToSiga: quiz.syncToSiga, timeLimitMinutes: quiz.timeLimitMinutes, maxAttempts: quiz.maxAttempts },
          after: {
            ...input,
            instructions: undefined,
            opensAt: input.opensAt?.toISOString() ?? null,
            closesAt: input.closesAt?.toISOString() ?? null,
          },
          ipAddress: ip,
        },
        tx,
      );
      return { ok: true as const, sigaNote: resynced > 0 ? `${sigaNote} ${resynced} nota(s) subidas a SIGA.` : sigaNote };
    })
    .catch((err: unknown) => ({ ok: false as const, message: err instanceof Error ? err.message : "No pudimos guardar la configuración." }));

  if (!result.ok) return { status: "error", message: result.message };
  refresh();
  return { status: "success", message: `Configuración guardada.${result.sigaNote}` };
}

/* ---------------------------------------------------------------------------
   Preguntas
   --------------------------------------------------------------------------- */

/**
 * Agrega una pregunta de cualquiera de los 9 tipos (imagen opcional validada por
 * magic bytes en almacenamiento privado). Opcionalmente la guarda también en el banco.
 */
export async function addQuizQuestionAction(formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const activityId = formText(formData, "activityId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(activityId).success) {
    return { status: "error", message: "Datos inválidos." };
  }

  let rawSpec: unknown;
  try {
    rawSpec = JSON.parse(formText(formData, "specJson") ?? "null");
  } catch {
    return { status: "error", message: "Respuestas con formato inválido." };
  }
  const v = validateQuestionInput(
    {
      prompt: formText(formData, "prompt"),
      points: formText(formData, "points") || "1",
      feedback: formText(formData, "feedback") ?? "",
      competency: formText(formData, "competency") ?? "",
      difficulty: formText(formData, "difficulty") || "MEDIO",
    },
    rawSpec,
  );
  if (!v.ok) return { status: "error", message: v.message };
  const q = v.value;

  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "Solo el docente titular puede editar preguntas." };
  const quiz = await findQuiz(activityId, courseAssignmentId);
  if (!quiz) return { status: "error", message: "Cuestionario no encontrado." };

  let imageStorageKey: string | null = null;
  const rawImage = formData.get("questionImage");
  if (rawImage instanceof File && rawImage.size > 0) {
    const stored = await savePrivateAulaFile({
      folder: "quiz-images",
      file: rawImage,
      allowedMimes: IMAGE_MIMES,
      maxBytes: MAX_IMAGE_FILE_BYTES,
    });
    if (!stored.ok) return { status: "error", message: stored.message };
    imageStorageKey = stored.storageKey;
  }
  let audioStorageKey: string | null = null;
  const rawAudio = formData.get("questionAudio");
  if (rawAudio instanceof File && rawAudio.size > 0) {
    const stored = await savePrivateAulaFile({
      folder: "quiz-audio",
      file: rawAudio,
      allowedMimes: AUDIO_MIMES,
      maxBytes: MAX_AUDIO_FILE_BYTES,
    });
    if (!stored.ok) {
      await deletePrivateAulaFile(imageStorageKey);
      return { status: "error", message: stored.message };
    }
    audioStorageKey = stored.storageKey;
  }
  const audioMaxPlays = audioStorageKey ? Math.min(10, Math.max(0, Number.parseInt(formText(formData, "audioMaxPlays") ?? "0", 10) || 0)) : 0;
  const imageAlt = sanitizeAulaText(formText(formData, "imageAlt") ?? "").slice(0, 240);
  const saveToBank = checkbox(formData, "saveToBank");
  const scope = saveToBank ? await courseBankScope(access.course.courseAssignmentId) : null;
  const storage = specToStorage(q.spec);
  const { ip } = await getRequestMeta();

  await db.transaction(async (tx) => {
    let bankItemId: string | null = null;
    if (saveToBank && scope) {
      const [bank] = await tx
        .insert(questionBankItems)
        .values({
          subjectId: scope.subjectId,
          gradeId: scope.gradeId,
          createdBy: actor.id,
          isShared: !checkbox(formData, "bankPrivate"),
          questionType: q.spec.type,
          promptSanitized: q.prompt,
          imageStorageKey,
          imageAlt,
          audioStorageKey,
          audioMaxPlays,
          optionsJson: storage.optionsJson,
          correctAnswerJson: storage.correctAnswerJson,
          points: q.points,
          feedbackText: q.feedback,
          competency: q.competency,
          difficulty: q.difficulty,
          timesUsed: 1,
        })
        .returning({ id: questionBankItems.id });
      bankItemId = bank!.id;
    }

    const [cnt] = await tx
      .select({ max: sql<number>`coalesce(max(${quizQuestions.displayOrder}), -1)::int` })
      .from(quizQuestions)
      .where(eq(quizQuestions.activityId, quiz.id));
    const [created] = await tx
      .insert(quizQuestions)
      .values({
        activityId: quiz.id,
        questionType: q.spec.type,
        promptSanitized: q.prompt,
        imageStorageKey,
        imageAlt,
        audioStorageKey,
        audioMaxPlays,
        optionsJson: storage.optionsJson,
        correctAnswerJson: storage.correctAnswerJson,
        points: q.points,
        displayOrder: (cnt?.max ?? -1) + 1,
        feedbackText: q.feedback,
        competency: q.competency,
        difficulty: q.difficulty,
        bankItemId,
      })
      .returning({ id: quizQuestions.id });

    await recordAudit(
      {
        actorUserId: actor.id,
        action: "AULA_QUIZ_QUESTION_SAVED",
        entityType: "quiz_question",
        entityId: created!.id,
        after: { activityId: quiz.id, questionType: q.spec.type, points: q.points, hasImage: Boolean(imageStorageKey), hasAudio: Boolean(audioStorageKey), bankItemId },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message: saveToBank ? "Pregunta agregada y guardada en el banco de la materia." : "Pregunta agregada al cuestionario.",
  };
}

/** Elimina una pregunta (y su imagen privada si ya nadie la usa). Solo docente titular. */
export async function deleteQuizQuestionAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId");
  const questionId = formText(formData, "questionId");
  if (!courseAssignmentId || !questionId || !z.uuid().safeParse(questionId).success) {
    return { status: "error", message: "Parámetros inválidos." };
  }
  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canManage) return { status: "error", message: "No autorizado." };

  const [q] = await db
    .select({
      id: quizQuestions.id,
      imageStorageKey: quizQuestions.imageStorageKey,
      audioStorageKey: quizQuestions.audioStorageKey,
      activityId: quizQuestions.activityId,
    })
    .from(quizQuestions)
    .innerJoin(activities, eq(activities.id, quizQuestions.activityId))
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .where(and(eq(quizQuestions.id, questionId), eq(courseUnits.courseAssignmentId, courseAssignmentId)))
    .limit(1);
  if (!q) return { status: "error", message: "Pregunta no encontrada." };

  const { ip } = await getRequestMeta();
  await db.transaction(async (tx) => {
    await tx.delete(quizQuestions).where(eq(quizQuestions.id, q.id));
    await recordAudit(
      { actorUserId: actor.id, action: "AULA_QUIZ_QUESTION_DELETED", entityType: "quiz_question", entityId: q.id, before: { activityId: q.activityId }, ipAddress: ip },
      tx,
    );
  });
  await Promise.all([deleteImageIfUnused(q.imageStorageKey), deleteImageIfUnused(q.audioStorageKey)]);
  refresh();
  return { status: "success", message: "Pregunta eliminada." };
}

/* ---------------------------------------------------------------------------
   Intentos del estudiante
   --------------------------------------------------------------------------- */

/**
 * Inicia un intento: verifica ventana de apertura/cierre e intentos (con ajustes PIAR),
 * sortea y baraja la versión del estudiante y fija la hora límite en el reloj del servidor.
 */
export async function startQuizAttemptAction(_prev: AulaActionState, formData: FormData): Promise<AulaActionState> {
  const actor = await requireSession();
  const courseAssignmentId = formText(formData, "courseAssignmentId") ?? "";
  const activityId = formText(formData, "activityId") ?? "";
  if (!z.uuid().safeParse(courseAssignmentId).success || !z.uuid().safeParse(activityId).success) {
    return { status: "error", message: "Datos inválidos." };
  }
  const access = await resolveCourseAccess(actor, courseAssignmentId);
  if (!access?.canSubmit || !access.viewerEnrollmentId) {
    return { status: "error", message: "Solo el estudiante matriculado puede presentar el cuestionario." };
  }
  const enrollmentId = access.viewerEnrollmentId;
  const quiz = await findQuiz(activityId, courseAssignmentId);
  if (!quiz || !quiz.isPublished) return { status: "error", message: "Cuestionario no disponible." };

  const [settings, questions, accommodation] = await Promise.all([
    loadQuizSettings(quiz.id),
    loadQuizQuestions(quiz.id),
    loadAccommodation(enrollmentId),
  ]);
  if (questions.length === 0) {
    return { status: "error", message: "El docente aún no ha publicado preguntas en este cuestionario." };
  }
  const now = new Date();
  if (settings.opensAt && now < settings.opensAt) return { status: "error", message: "El cuestionario todavía no está abierto." };
  if (quiz.dueDate && now > quiz.dueDate) return { status: "error", message: "El cuestionario ya cerró." };

  const layout = buildAttemptLayout(
    questions,
    { shuffleQuestions: settings.shuffleQuestions, shuffleOptions: settings.shuffleOptions, drawCount: settings.drawCount },
    randomFn,
  );
  const deadlineAt = computeAttemptDeadline({
    startedAt: now,
    timeLimitMinutes: quiz.timeLimitMinutes,
    extraTimePercent: accommodation.extraTimePercent,
    closesAt: quiz.dueDate,
  });
  const allowedAttempts = quiz.maxAttempts + accommodation.extraAttempts;

  const outcome = await db.transaction(async (tx) => {
    // Bloqueo por estudiante+cuestionario para que dos pestañas no creen dos intentos.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${quiz.id}:${enrollmentId}`}))`);
    const existing = await tx
      .select({ attemptNumber: quizAttempts.attemptNumber, submittedAt: quizAttempts.submittedAt })
      .from(quizAttempts)
      .where(and(eq(quizAttempts.activityId, quiz.id), eq(quizAttempts.enrollmentId, enrollmentId)));
    if (existing.some((a) => a.submittedAt === null)) return "resume" as const;
    if (existing.length >= allowedAttempts) return "exhausted" as const;
    const nextNum = existing.reduce((m, a) => Math.max(m, a.attemptNumber), 0) + 1;
    await tx.insert(quizAttempts).values({
      activityId: quiz.id,
      enrollmentId,
      attemptNumber: nextNum,
      startedAt: now,
      deadlineAt,
      questionOrderJson: layout.questionOrder,
      optionOrderJson: layout.optionOrder,
      answersJson: {},
      lastSavedAt: now,
    });
    return "started" as const;
  });

  refresh();
  if (outcome === "resume") return { status: "success", message: "Retomando tu intento en curso." };
  if (outcome === "exhausted") return { status: "error", message: `Ya utilizaste tus ${allowedAttempts} intento(s) permitidos.` };
  return { status: "success", message: "Cuestionario iniciado. ¡Mucho éxito!" };
}

const answersSchema = z
  .record(z.uuid(), z.array(z.string().max(20_000)).max(20))
  .refine((r) => Object.keys(r).length <= 200, "Demasiadas respuestas.");

const integrityFields = {
  /** Salidas de pantalla completa o de la pestaña desde el último guardado. */
  focusLossDelta: z.number().int().min(0).max(50).default(0),
  /** Intentos bloqueados de copiar, pegar, imprimir o menú contextual. */
  blockedDelta: z.number().int().min(0).max(200).default(0),
};

const progressSchema = z.object({
  courseAssignmentId: z.uuid(),
  attemptId: z.uuid(),
  answersByQuestion: answersSchema,
  ...integrityFields,
});

export type SaveProgressResult =
  | { status: "saved"; savedAt: string }
  | { status: "closed"; reason: "time" | "integrity" | "done"; message: string }
  | { status: "error"; message: string };

/**
 * Autoguardado del intento (cada pocos segundos). Si el tiempo terminó ya no acepta
 * cambios. En modo examen con límite de salidas, al alcanzarlo el servidor cierra y
 * califica el intento con lo guardado (el navegador no decide).
 */
export async function saveQuizProgressAction(input: z.input<typeof progressSchema>): Promise<SaveProgressResult> {
  const actor = await requireSession();
  const parsed = progressSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "Respuestas con formato inválido." };
  if (JSON.stringify(parsed.data.answersByQuestion).length > 400_000) {
    return { status: "error", message: "Las respuestas superan el tamaño permitido." };
  }
  const access = await resolveCourseAccess(actor, parsed.data.courseAssignmentId);
  if (!access?.canSubmit || !access.viewerEnrollmentId) return { status: "error", message: "No autorizado." };

  const [row] = await db
    .select({
      id: quizAttempts.id,
      activityId: quizAttempts.activityId,
      submittedAt: quizAttempts.submittedAt,
      startedAt: quizAttempts.startedAt,
      deadlineAt: quizAttempts.deadlineAt,
      questionOrderJson: quizAttempts.questionOrderJson,
      timeLimitMinutes: activities.timeLimitMinutes,
      examMode: quizSettings.examMode,
      maxFocusLosses: quizSettings.maxFocusLosses,
    })
    .from(quizAttempts)
    .innerJoin(activities, eq(activities.id, quizAttempts.activityId))
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .leftJoin(quizSettings, eq(quizSettings.activityId, quizAttempts.activityId))
    .where(
      and(
        eq(quizAttempts.id, parsed.data.attemptId),
        eq(quizAttempts.enrollmentId, access.viewerEnrollmentId),
        eq(courseUnits.courseAssignmentId, parsed.data.courseAssignmentId),
      ),
    )
    .limit(1);
  if (!row) return { status: "error", message: "No encontramos tu intento." };
  if (row.submittedAt) return { status: "closed", reason: "done", message: "Este intento ya fue enviado." };

  const now = new Date();
  if (!isBeforeDeadline(attemptDeadline(row, row.timeLimitMinutes), now)) {
    return { status: "closed", reason: "time", message: "El tiempo terminó. Se calificará lo último guardado." };
  }
  const order = Array.isArray(row.questionOrderJson) ? new Set(row.questionOrderJson.map(String)) : null;
  const answers: Record<string, string[]> = {};
  for (const [k, val] of Object.entries(parsed.data.answersByQuestion)) if (!order || order.has(k)) answers[k] = val;

  const [updated] = await db
    .update(quizAttempts)
    .set({
      answersJson: answers,
      lastSavedAt: now,
      focusLossCount: sql`least(${quizAttempts.focusLossCount} + ${parsed.data.focusLossDelta}, 999)`,
      blockedActionsCount: sql`least(${quizAttempts.blockedActionsCount} + ${parsed.data.blockedDelta}, 999)`,
    })
    .where(and(eq(quizAttempts.id, row.id), isNull(quizAttempts.submittedAt)))
    .returning({ focusLossCount: quizAttempts.focusLossCount });

  const limit = row.examMode ? row.maxFocusLosses : null;
  if (updated && limit && updated.focusLossCount >= limit) {
    const closed = await closeAttemptForIntegrity(row.id, row.activityId, actor.id);
    if (closed) {
      refresh();
      return {
        status: "closed",
        reason: "integrity",
        message: `Saliste ${updated.focusLossCount} veces del examen (máximo ${limit}). Se envió con tus respuestas guardadas.`,
      };
    }
  }
  return { status: "saved", savedAt: now.toISOString() };
}

/** Cierra y califica un intento que superó las salidas permitidas en modo examen. */
async function closeAttemptForIntegrity(attemptId: string, activityId: string, actorUserId: string): Promise<boolean> {
  const [quiz] = await db
    .select({ syncToSiga: activities.syncToSiga, maxScore: activities.maxScore })
    .from(activities)
    .where(eq(activities.id, activityId))
    .limit(1);
  if (!quiz) return false;
  const questions = await loadQuizQuestions(activityId);
  const { ip } = await getRequestMeta();
  return db.transaction(async (tx) => {
    const [attempt] = await tx.select().from(quizAttempts).where(eq(quizAttempts.id, attemptId)).for("update");
    if (!attempt || attempt.submittedAt) return false;
    await finalizeAttempt(tx, {
      attempt,
      questions,
      answers: parseAnswersJson(attempt.answersJson),
      now: new Date(),
      reason: "FOCUS_LIMIT",
      syncToSiga: quiz.syncToSiga,
      maxScore: quiz.maxScore,
      actorUserId,
      ipAddress: ip,
    });
    return true;
  });
}

const submitQuizSchema = z.object({
  courseAssignmentId: z.uuid(),
  activityId: z.uuid(),
  attemptId: z.uuid(),
  answersByQuestion: answersSchema,
  ...integrityFields,
});

/**
 * Envía el intento. Califica en servidor; si llega después de la hora límite (más 30 s
 * de gracia) se califica solo lo autoguardado a tiempo. Si hay preguntas abiertas, queda
 * pendiente de revisión docente; si no, la nota sube sola a SIGA según la configuración.
 */
export async function submitQuizAttemptAction(input: z.input<typeof submitQuizSchema>): Promise<AulaActionState> {
  const actor = await requireSession();
  const parsed = submitQuizSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "Respuestas con formato inválido." };
  const data = parsed.data;
  const access = await resolveCourseAccess(actor, data.courseAssignmentId);
  if (!access?.canSubmit || !access.viewerEnrollmentId) {
    return { status: "error", message: "Solo el estudiante matriculado puede enviar este intento." };
  }
  const quiz = await findQuiz(data.activityId, data.courseAssignmentId);
  if (!quiz) return { status: "error", message: "Cuestionario no encontrado." };
  const questions = await loadQuizQuestions(quiz.id);
  const { ip } = await getRequestMeta();
  const now = new Date();
  const enrollmentId = access.viewerEnrollmentId;

  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(quizAttempts)
      .where(and(eq(quizAttempts.id, data.attemptId), eq(quizAttempts.activityId, quiz.id), eq(quizAttempts.enrollmentId, enrollmentId)))
      .for("update");
    if (!row) return { kind: "missing" as const };
    if (row.submittedAt) return { kind: "done" as const };

    const onTime = isBeforeDeadline(attemptDeadline(row, quiz.timeLimitMinutes), now);
    const answers = onTime ? data.answersByQuestion : parseAnswersJson(row.answersJson);
    if (data.focusLossDelta > 0 || data.blockedDelta > 0) {
      await tx
        .update(quizAttempts)
        .set({
          focusLossCount: sql`least(${quizAttempts.focusLossCount} + ${data.focusLossDelta}, 999)`,
          blockedActionsCount: sql`least(${quizAttempts.blockedActionsCount} + ${data.blockedDelta}, 999)`,
        })
        .where(eq(quizAttempts.id, row.id));
    }
    const res = await finalizeAttempt(tx, {
      attempt: row,
      questions,
      answers,
      now,
      reason: onTime ? "SUBMITTED" : "TIME_UP",
      syncToSiga: quiz.syncToSiga,
      maxScore: quiz.maxScore,
      actorUserId: actor.id,
      ipAddress: ip,
    });
    return { kind: "ok" as const, onTime, ...res };
  });

  if (outcome.kind === "missing") return { status: "error", message: "No encontramos tu intento activo." };
  if (outcome.kind === "done") return { status: "error", message: "Este intento ya fue enviado y calificado." };
  refresh();

  const late = outcome.onTime ? "" : " El tiempo había terminado: se calificó lo guardado a tiempo.";
  if (outcome.needsReview) {
    return {
      status: "success",
      message: `¡Enviado! Tu docente revisará las preguntas abiertas y luego verás tu nota definitiva.${late}`,
    };
  }
  const settings = await loadQuizSettings(quiz.id);
  const score = outcome.evaluation.sieeScore.toFixed(1);
  const shown = settings.reviewMode === "AFTER_CLOSE" ? "Tu nota quedó registrada." : `Nota: ${score} (${outcome.evaluation.percent}%).`;
  return {
    status: "success",
    message: `¡Calificado al instante! ${shown}${outcome.synced ? " Ya está en tu boletín SIGA." : ""}${late}`,
  };
}
