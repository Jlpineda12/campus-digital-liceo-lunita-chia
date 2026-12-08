import "server-only";
import { and, asc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  aulaAccommodations,
  courseAssignments,
  groups,
  questionBankItems,
  quizAttempts,
  quizQuestions,
  quizSettings,
} from "@/db/schema";
import type { QuestionDifficulty, QuestionType, QuizGradePolicy, QuizReviewMode } from "@/db/schema/aula";
import { recordAudit, type DbExecutor } from "@/modules/core/audit/service";
import { syncSubmissionScoreToSiee } from "../grade-sync/sync";
import { deletePrivateAulaFile } from "../storage";
import {
  evaluateAttemptAnswers,
  pickPolicyScore,
  QUIZ_TIMER_GRACE_MS,
  specFromStorage,
  type AttemptEvaluation,
  type GradableQuestion,
  type ManualGrade,
  type QuestionSpec,
} from "./engine";

/**
 * Lógica de servidor compartida por acciones y consultas de cuestionarios:
 * carga de preguntas con su clave, cierre de intentos y sincronización con SIGA.
 */

export interface StoredQuestion extends GradableQuestion {
  questionType: QuestionType;
  prompt: string;
  imageStorageKey: string | null;
  imageAlt: string;
  audioStorageKey: string | null;
  audioMaxPlays: number;
  feedback: string;
  competency: string;
  difficulty: QuestionDifficulty;
  bankItemId: string | null;
  displayOrder: number;
}

export interface QuizSettingsView {
  opensAt: Date | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  drawCount: number | null;
  reviewMode: QuizReviewMode;
  examMode: boolean;
  /** Una pregunta a la vez, sin regresar. */
  lockNavigation: boolean;
  /** Modo examen: salidas permitidas antes de enviarse solo (nulo = sin límite). */
  maxFocusLosses: number | null;
  /** Segundos por pregunta (nulo = sin límite). Implica no regresar. */
  secondsPerQuestion: number | null;
  gradePolicy: QuizGradePolicy;
}

export const DEFAULT_QUIZ_SETTINGS: QuizSettingsView = {
  opensAt: null,
  shuffleQuestions: false,
  shuffleOptions: true,
  drawCount: null,
  reviewMode: "IMMEDIATE",
  examMode: false,
  lockNavigation: false,
  maxFocusLosses: null,
  secondsPerQuestion: null,
  gradePolicy: "BEST",
};

export async function loadQuizQuestions(activityId: string, executor: DbExecutor = db): Promise<StoredQuestion[]> {
  const rows = await executor
    .select({
      id: quizQuestions.id,
      questionType: quizQuestions.questionType,
      prompt: quizQuestions.promptSanitized,
      imageStorageKey: quizQuestions.imageStorageKey,
      imageAlt: quizQuestions.imageAlt,
      audioStorageKey: quizQuestions.audioStorageKey,
      audioMaxPlays: quizQuestions.audioMaxPlays,
      optionsJson: quizQuestions.optionsJson,
      correctAnswerJson: quizQuestions.correctAnswerJson,
      points: quizQuestions.points,
      feedback: quizQuestions.feedbackText,
      competency: quizQuestions.competency,
      difficulty: quizQuestions.difficulty,
      bankItemId: quizQuestions.bankItemId,
      displayOrder: quizQuestions.displayOrder,
    })
    .from(quizQuestions)
    .where(eq(quizQuestions.activityId, activityId))
    .orderBy(asc(quizQuestions.displayOrder), asc(quizQuestions.id));

  return rows.map((r) => ({
    id: r.id,
    questionType: r.questionType,
    prompt: r.prompt,
    imageStorageKey: r.imageStorageKey,
    imageAlt: r.imageAlt,
    audioStorageKey: r.audioStorageKey,
    audioMaxPlays: r.audioMaxPlays,
    points: Number(r.points) || 1,
    feedback: r.feedback,
    competency: r.competency,
    difficulty: r.difficulty,
    bankItemId: r.bankItemId,
    displayOrder: r.displayOrder,
    spec: specFromStorage(r.questionType, r.optionsJson, r.correctAnswerJson) as QuestionSpec,
  }));
}

export async function loadQuizSettings(activityId: string, executor: DbExecutor = db): Promise<QuizSettingsView> {
  const [row] = await executor.select().from(quizSettings).where(eq(quizSettings.activityId, activityId)).limit(1);
  if (!row) return DEFAULT_QUIZ_SETTINGS;
  return {
    opensAt: row.opensAt,
    shuffleQuestions: row.shuffleQuestions,
    shuffleOptions: row.shuffleOptions,
    drawCount: row.drawCount,
    reviewMode: row.reviewMode,
    examMode: row.examMode,
    // Con tiempo por pregunta no se puede regresar (si no, el límite no tendría efecto).
    lockNavigation: row.lockNavigation || row.secondsPerQuestion !== null,
    maxFocusLosses: row.maxFocusLosses,
    secondsPerQuestion: row.secondsPerQuestion,
    gradePolicy: row.gradePolicy,
  };
}

export async function loadAccommodation(
  enrollmentId: string,
  executor: DbExecutor = db,
): Promise<{ extraTimePercent: number; extraAttempts: number }> {
  const [row] = await executor
    .select({ extraTimePercent: aulaAccommodations.extraTimePercent, extraAttempts: aulaAccommodations.extraAttempts })
    .from(aulaAccommodations)
    .where(eq(aulaAccommodations.enrollmentId, enrollmentId))
    .limit(1);
  return { extraTimePercent: row?.extraTimePercent ?? 0, extraAttempts: row?.extraAttempts ?? 0 };
}

export function parseAnswersJson(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v)) out[k] = v.map((x) => String(x).slice(0, 20_000));
  }
  return out;
}

export function parseManualGrades(raw: unknown): Record<string, ManualGrade> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, ManualGrade> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v && typeof v === "object" && "points" in v) {
      const points = Number((v as { points: unknown }).points);
      if (Number.isFinite(points)) {
        out[k] = { points, comment: String((v as { comment?: unknown }).comment ?? "").slice(0, 1000) };
      }
    }
  }
  return out;
}

export function parseStringArray(raw: unknown): string[] | null {
  return Array.isArray(raw) ? raw.map(String) : null;
}

export function parseOptionOrder(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(v)) out[k] = v.map(String);
  }
  return out;
}

/** Preguntas que salieron en un intento, en su orden (intentos antiguos: todas). */
export function presentedQuestions<T extends { id: string }>(all: readonly T[], questionOrderJson: unknown): T[] {
  const order = parseStringArray(questionOrderJson);
  if (!order) return [...all];
  const byId = new Map(all.map((q) => [q.id, q]));
  return order.map((id) => byId.get(id)).filter((q): q is T => Boolean(q));
}

/** Hora límite efectiva (intentos antiguos sin `deadline_at`: inicio + tiempo límite). */
export function attemptDeadline(attempt: { deadlineAt: Date | null; startedAt: Date }, timeLimitMinutes: number | null): Date | null {
  if (attempt.deadlineAt) return attempt.deadlineAt;
  if (timeLimitMinutes && timeLimitMinutes > 0) return new Date(attempt.startedAt.getTime() + timeLimitMinutes * 60_000);
  return null;
}

/**
 * Sube a SIGA la nota definitiva del estudiante según la política del examen
 * (mejor, último o promedio). Si el examen no está vinculado a SIGA no hace nada.
 */
export async function syncQuizScore(
  tx: DbExecutor,
  options: {
    activityId: string;
    enrollmentId: string;
    maxScore: number;
    actorUserId: string;
    ipAddress: string | null;
    now: Date;
    policy?: QuizGradePolicy;
  },
): Promise<{ synced: boolean; score: number | null; warning?: string }> {
  const policy = options.policy ?? (await loadQuizSettings(options.activityId, tx)).gradePolicy;
  const rows = await tx
    .select({ attemptNumber: quizAttempts.attemptNumber, finalScore: quizAttempts.finalScore })
    .from(quizAttempts)
    .where(
      and(
        eq(quizAttempts.activityId, options.activityId),
        eq(quizAttempts.enrollmentId, options.enrollmentId),
        isNotNull(quizAttempts.submittedAt),
      ),
    );
  const score = pickPolicyScore(rows, policy);
  if (score === null) return { synced: false, score: null };
  const res = await syncSubmissionScoreToSiee(tx, {
    activityId: options.activityId,
    enrollmentId: options.enrollmentId,
    rawScore: score,
    maxScore: 5,
    actorUserId: options.actorUserId,
    ipAddress: options.ipAddress,
    now: options.now,
  });
  return { synced: res.synced, score, warning: res.warning };
}

export interface FinalizeOutcome {
  evaluation: AttemptEvaluation;
  needsReview: boolean;
  synced: boolean;
}

/**
 * Cierra un intento abierto: califica en servidor con la clave (nunca confía en el
 * navegador), marca si queda pendiente de revisión docente y sincroniza con SIGA.
 * El llamador debe haber bloqueado la fila del intento (`FOR UPDATE`).
 */
export async function finalizeAttempt(
  tx: DbExecutor,
  options: {
    attempt: { id: string; activityId: string; enrollmentId: string; questionOrderJson: unknown; manualGradesJson: unknown };
    questions: readonly StoredQuestion[];
    answers: Record<string, string[]>;
    now: Date;
    /** SUBMITTED (enviado), TIME_UP (tiempo) o FOCUS_LIMIT (superó las salidas del modo examen). */
    reason: "SUBMITTED" | "TIME_UP" | "FOCUS_LIMIT";
    syncToSiga: boolean;
    maxScore: number;
    actorUserId: string;
    ipAddress: string | null;
  },
): Promise<FinalizeOutcome> {
  const presented = presentedQuestions(options.questions, options.attempt.questionOrderJson);
  // Solo se guardan respuestas de preguntas que realmente salieron en el intento.
  const allowed = new Set(presented.map((q) => q.id));
  const answers: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(options.answers)) if (allowed.has(k)) answers[k] = v.slice(0, 20);

  const evaluation = evaluateAttemptAnswers(presented, answers, parseManualGrades(options.attempt.manualGradesJson));
  const needsReview = evaluation.pendingManual > 0;

  await tx
    .update(quizAttempts)
    .set({
      submittedAt: options.now,
      answersJson: answers,
      autoScore: evaluation.sieeScore,
      finalScore: needsReview ? null : evaluation.sieeScore,
      needsReview,
      closedReason: options.reason,
      lastSavedAt: options.now,
    })
    .where(eq(quizAttempts.id, options.attempt.id));

  await recordAudit(
    {
      actorUserId: options.actorUserId,
      action:
        options.reason === "TIME_UP"
          ? "AULA_QUIZ_ATTEMPT_TIME_UP"
          : options.reason === "FOCUS_LIMIT"
            ? "AULA_QUIZ_ATTEMPT_FOCUS_LIMIT"
            : "AULA_QUIZ_ATTEMPT_SUBMITTED",
      entityType: "quiz_attempt",
      entityId: options.attempt.id,
      after: {
        activityId: options.attempt.activityId,
        sieeScore: evaluation.sieeScore,
        percent: evaluation.percent,
        needsReview,
        reason: options.reason,
      },
      ipAddress: options.ipAddress,
    },
    tx,
  );

  let synced = false;
  if (!needsReview && options.syncToSiga) {
    const res = await syncQuizScore(tx, {
      activityId: options.attempt.activityId,
      enrollmentId: options.attempt.enrollmentId,
      maxScore: options.maxScore,
      actorUserId: options.actorUserId,
      ipAddress: options.ipAddress,
      now: options.now,
    });
    synced = res.synced;
  }
  return { evaluation, needsReview, synced };
}

/**
 * Cierra por tiempo los intentos vencidos de un cuestionario usando lo último
 * autoguardado (el estudiante que cerró el navegador no pierde lo respondido).
 */
export async function closeExpiredAttempts(activityId: string, actorUserId: string, ipAddress: string | null): Promise<number> {
  const [act] = await db
    .select({ timeLimitMinutes: activities.timeLimitMinutes, syncToSiga: activities.syncToSiga, maxScore: activities.maxScore, dueDate: activities.dueDate })
    .from(activities)
    .where(eq(activities.id, activityId))
    .limit(1);
  if (!act) return 0;

  const open = await db
    .select({ id: quizAttempts.id, startedAt: quizAttempts.startedAt, deadlineAt: quizAttempts.deadlineAt })
    .from(quizAttempts)
    .where(and(eq(quizAttempts.activityId, activityId), isNull(quizAttempts.submittedAt)));

  const now = new Date();
  const expired = open.filter((a) => {
    const deadline = attemptDeadline(a, act.timeLimitMinutes) ?? act.dueDate;
    return deadline !== null && now.getTime() > deadline.getTime() + QUIZ_TIMER_GRACE_MS;
  });
  if (expired.length === 0) return 0;

  const questions = await loadQuizQuestions(activityId);
  let closed = 0;
  for (const a of expired) {
    await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(quizAttempts)
        .where(and(eq(quizAttempts.id, a.id), isNull(quizAttempts.submittedAt)))
        .for("update");
      if (!row) return;
      await finalizeAttempt(tx, {
        attempt: row,
        questions,
        answers: parseAnswersJson(row.answersJson),
        now,
        reason: "TIME_UP",
        syncToSiga: act.syncToSiga,
        maxScore: act.maxScore,
        actorUserId,
        ipAddress,
      });
      closed += 1;
    });
  }
  return closed;
}

/** Materia y grado de un curso (alcance del banco de preguntas). */
export async function courseBankScope(courseAssignmentId: string): Promise<{ subjectId: string; gradeId: string } | null> {
  const [row] = await db
    .select({ subjectId: courseAssignments.subjectId, gradeId: groups.gradeId })
    .from(courseAssignments)
    .innerJoin(groups, eq(groups.id, courseAssignments.groupId))
    .where(eq(courseAssignments.id, courseAssignmentId))
    .limit(1);
  return row ?? null;
}

/** Borra un archivo privado (imagen o audio) solo si ninguna pregunta ni ítem del banco lo usa. */
export async function deleteImageIfUnused(key: string | null): Promise<void> {
  if (!key) return;
  const [q] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(quizQuestions)
    .where(or(eq(quizQuestions.imageStorageKey, key), eq(quizQuestions.audioStorageKey, key)));
  const [b] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(questionBankItems)
    .where(or(eq(questionBankItems.imageStorageKey, key), eq(questionBankItems.audioStorageKey, key)));
  if ((q?.n ?? 0) + (b?.n ?? 0) === 0) await deletePrivateAulaFile(key);
}
