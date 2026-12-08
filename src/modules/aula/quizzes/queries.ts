import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, or } from "drizzle-orm";
import { db } from "@/db";
import {
  academicPeriods,
  activities,
  aulaAccommodations,
  courseUnits,
  enrollments,
  grades,
  groups,
  levels,
  questionBankItems,
  quizAttempts,
  sieeCompetencies,
  sieeGradeColumns,
  users,
} from "@/db/schema";
import type { QuestionDifficulty, QuestionType, QuizGradePolicy, QuizReviewMode } from "@/db/schema/aula";
import type { LevelCode } from "@/modules/core/academic-structure/constants";
import { remainingWeight, type SieeDimension } from "@/modules/siga/siee-grades/calculator";
import type { SessionUser } from "@/modules/core/auth/session";
import { getRequestMeta } from "@/modules/core/auth/session";
import type { AulaCourseAccess } from "../access";
import { analyzeItems, type AnalyzedAttempt, type ItemAnalysis } from "./analysis";
import {
  evaluateAttemptAnswers,
  pickPolicyScore,
  specFromStorage,
  toPublicShape,
  type AttemptEvaluation,
  type ManualGrade,
  type PublicQuestionShape,
  type QuestionSpec,
} from "./engine";
import {
  attemptDeadline,
  closeExpiredAttempts,
  courseBankScope,
  loadAccommodation,
  loadQuizQuestions,
  loadQuizSettings,
  parseAnswersJson,
  parseManualGrades,
  parseOptionOrder,
  presentedQuestions,
  type QuizSettingsView,
  type StoredQuestion,
} from "./server";

/* ---------------------------------------------------------------------------
   Tipos de vista
   --------------------------------------------------------------------------- */

export interface PlayerQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  hasImage: boolean;
  imageAlt: string;
  hasAudio: boolean;
  /** Reproducciones permitidas del audio (0 = sin límite). */
  audioMaxPlays: number;
  shape: PublicQuestionShape;
}

/** Pregunta en revisión: incluye la clave solo cuando la configuración lo permite. */
export interface ReviewQuestion extends PlayerQuestion {
  spec: QuestionSpec | null;
  feedback: string;
}

export interface StudentAttemptView {
  id: string;
  attemptNumber: number;
  startedAt: Date;
  submittedAt: Date | null;
  deadlineAt: Date | null;
  finalScore: number | null;
  needsReview: boolean;
  closedReason: string | null;
  answers: Record<string, string[]>;
  questionIds: string[];
  /** Solo si la configuración permite ver la nota. */
  evaluation: AttemptEvaluation | null;
  /** Comentarios del docente en preguntas abiertas. */
  manual: Record<string, ManualGrade>;
  showKeys: boolean;
}

export interface QuizHeader {
  id: string;
  unitTitle: string;
  periodId: string;
  periodName: string;
  title: string;
  instructions: string;
  opensAt: Date | null;
  dueDate: Date | null;
  timeLimitMinutes: number | null;
  maxAttempts: number;
  syncToSiga: boolean;
  sigaLabel: string | null;
  sigaDimension: string | null;
  sigaWeight: number | null;
  settings: QuizSettingsView;
}

export interface StudentQuizData {
  mode: "student";
  quiz: QuizHeader;
  levelCode: LevelCode;
  serverNow: string;
  questionCount: number;
  accommodation: { extraTimePercent: number; extraAttempts: number };
  /** Intento abierto con las preguntas de su versión (sin clave). */
  active: { attempt: StudentAttemptView; questions: PlayerQuestion[] } | null;
  completed: StudentAttemptView[];
  /** Preguntas para revisar intentos (clave según configuración). */
  reviewQuestions: ReviewQuestion[];
  policyScore: number | null;
}

export interface TeacherQuestion extends ReviewQuestion {
  competency: string;
  difficulty: QuestionDifficulty;
  inBank: boolean;
}

export interface TeacherAttemptRow {
  id: string;
  attemptNumber: number;
  submittedAt: Date | null;
  finalScore: number | null;
  needsReview: boolean;
  focusLossCount: number;
  blockedActionsCount: number;
  closedReason: string | null;
}

export interface TeacherRosterRow {
  enrollmentId: string;
  studentName: string;
  attempts: TeacherAttemptRow[];
  policyScore: number | null;
  inProgress: boolean;
  accommodation: { extraTimePercent: number; extraAttempts: number; note: string } | null;
}

export interface PendingReview {
  attemptId: string;
  studentName: string;
  attemptNumber: number;
  submittedAt: Date | null;
  autoEarned: number;
  totalPoints: number;
  items: Array<{ questionId: string; prompt: string; maxPoints: number; guide: string; minWords: number; answer: string; grade: ManualGrade | null }>;
}

export interface TeacherQuizData {
  mode: "teacher";
  quiz: QuizHeader;
  levelCode: LevelCode;
  questions: TeacherQuestion[];
  roster: TeacherRosterRow[];
  pendingReviews: PendingReview[];
  analysis: ItemAnalysis[];
  /** Tipos de nota SIEE del periodo y cuánto porcentaje queda (sin contar este examen). */
  availableDimensions: Array<{ dimension: SieeDimension; availableWeight: number }>;
}

export type QuizWorkspaceData = StudentQuizData | TeacherQuizData;

/* ---------------------------------------------------------------------------
   Utilidades
   --------------------------------------------------------------------------- */

function toPlayer(q: StoredQuestion, order?: string[]): PlayerQuestion {
  return {
    id: q.id,
    type: q.questionType,
    prompt: q.prompt,
    points: q.points,
    hasImage: Boolean(q.imageStorageKey),
    imageAlt: q.imageAlt,
    hasAudio: Boolean(q.audioStorageKey),
    audioMaxPlays: q.audioMaxPlays,
    shape: toPublicShape(q.spec, order),
  };
}

async function loadHeader(access: AulaCourseAccess, activityId: string) {
  const [act] = await db
    .select({
      id: activities.id,
      unitTitle: courseUnits.title,
      periodId: courseUnits.periodId,
      periodName: academicPeriods.name,
      title: activities.title,
      instructions: activities.instructionsSanitized,
      dueDate: activities.dueDate,
      timeLimitMinutes: activities.timeLimitMinutes,
      maxAttempts: activities.maxAttempts,
      syncToSiga: activities.syncToSiga,
    })
    .from(activities)
    .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
    .innerJoin(academicPeriods, eq(academicPeriods.id, courseUnits.periodId))
    .where(
      and(
        eq(activities.id, activityId),
        eq(activities.type, "QUIZ"),
        eq(courseUnits.courseAssignmentId, access.course.courseAssignmentId),
      ),
    )
    .limit(1);
  if (!act) return null;

  const [levelRow, sigaCol, settings] = await Promise.all([
    db
      .select({ levelCode: levels.code })
      .from(groups)
      .innerJoin(grades, eq(grades.id, groups.gradeId))
      .innerJoin(levels, eq(levels.id, grades.levelId))
      .where(eq(groups.id, access.course.groupId))
      .limit(1),
    db
      .select({ weightPercent: sieeGradeColumns.weightPercent, dimension: sieeCompetencies.dimension })
      .from(sieeGradeColumns)
      .innerJoin(sieeCompetencies, eq(sieeCompetencies.id, sieeGradeColumns.competencyId))
      .where(eq(sieeGradeColumns.linkedActivityId, act.id))
      .limit(1),
    loadQuizSettings(act.id),
  ]);

  const col = sigaCol[0];
  const header: QuizHeader = {
    ...act,
    opensAt: settings.opensAt,
    sigaLabel: col ? `${col.dimension} · ${col.weightPercent}%` : null,
    sigaDimension: col?.dimension ?? null,
    sigaWeight: col ? Number(col.weightPercent) : null,
    settings,
  };
  return { header, levelCode: (levelRow[0]?.levelCode ?? "BACHILLERATO") as LevelCode };
}

/** ¿Puede el estudiante ver las respuestas correctas de sus intentos terminados? */
function canRevealKeys(mode: QuizReviewMode, dueDate: Date | null, attemptsLeft: number, now: Date): boolean {
  if (mode === "IMMEDIATE") return true;
  if (mode === "SCORE_ONLY") return false;
  // AFTER_CLOSE: tras el cierre; sin fecha de cierre, cuando ya no le quedan intentos.
  return dueDate ? now > dueDate : attemptsLeft <= 0;
}

/* ---------------------------------------------------------------------------
   Consulta principal
   --------------------------------------------------------------------------- */

export async function getQuizWorkspace(
  actor: SessionUser,
  access: AulaCourseAccess,
  activityId: string,
): Promise<QuizWorkspaceData | null> {
  const base = await loadHeader(access, activityId);
  if (!base) return null;
  const { header, levelCode } = base;

  // Cierra intentos vencidos con lo autoguardado (no lo hace la vista del acudiente).
  if (actor.role !== "GUARDIAN") {
    const { ip } = await getRequestMeta();
    await closeExpiredAttempts(header.id, actor.id, ip);
  }

  const questions = await loadQuizQuestions(header.id);
  const now = new Date();

  /* ----------------------------- Estudiante / acudiente ----------------------------- */
  if (access.viewerEnrollmentId) {
    const enrollmentId = access.viewerEnrollmentId;
    const [attempts, accommodation] = await Promise.all([
      db
        .select()
        .from(quizAttempts)
        .where(and(eq(quizAttempts.activityId, header.id), eq(quizAttempts.enrollmentId, enrollmentId)))
        .orderBy(desc(quizAttempts.attemptNumber)),
      loadAccommodation(enrollmentId),
    ]);
    const open = attempts.find((a) => a.submittedAt === null) ?? null;
    const done = attempts.filter((a) => a.submittedAt !== null);
    const attemptsLeft = header.maxAttempts + accommodation.extraAttempts - attempts.length;
    // SEGURIDAD: con un intento abierto jamás se envía la clave al navegador.
    const showKeys = !open && done.length > 0 && canRevealKeys(header.settings.reviewMode, header.dueDate, attemptsLeft, now);

    const toView = (a: (typeof attempts)[number]): StudentAttemptView => {
      const presented = presentedQuestions(questions, a.questionOrderJson);
      const answers = parseAnswersJson(a.answersJson);
      const manual = parseManualGrades(a.manualGradesJson);
      const evaluation = a.submittedAt && !a.needsReview ? evaluateAttemptAnswers(presented, answers, manual) : null;
      return {
        id: a.id,
        attemptNumber: a.attemptNumber,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        deadlineAt: attemptDeadline(a, header.timeLimitMinutes) ?? header.dueDate,
        finalScore: a.finalScore,
        needsReview: a.needsReview,
        closedReason: a.closedReason,
        answers,
        questionIds: presented.map((q) => q.id),
        evaluation: showKeys || header.settings.reviewMode !== "SCORE_ONLY" ? evaluation : evaluation && { ...evaluation, perQuestion: [] },
        manual,
        showKeys,
      };
    };

    let active: StudentQuizData["active"] = null;
    if (open) {
      const order = parseOptionOrder(open.optionOrderJson);
      const presented = presentedQuestions(questions, open.questionOrderJson);
      active = { attempt: toView(open), questions: presented.map((q) => toPlayer(q, order[q.id])) };
    }

    // Preguntas para revisar: las de todos los intentos terminados (unión), con clave solo si procede.
    const doneIds = new Set(done.flatMap((a) => presentedQuestions(questions, a.questionOrderJson).map((q) => q.id)));
    const reviewQuestions: ReviewQuestion[] = questions
      .filter((q) => doneIds.has(q.id))
      .map((q) => ({
        ...toPlayer(q),
        // Al revisar, las opciones se muestran en el orden del docente.
        shape: toPublicShape(q.spec, q.spec.type === "ORDERING" ? q.spec.items.map((i) => i.id) : undefined),
        spec: showKeys ? q.spec : null,
        feedback: showKeys ? q.feedback : "",
      }));

    return {
      mode: "student",
      quiz: header,
      levelCode,
      serverNow: now.toISOString(),
      questionCount: header.settings.drawCount ? Math.min(header.settings.drawCount, questions.length) : questions.length,
      accommodation,
      active,
      completed: done.map(toView),
      reviewQuestions,
      policyScore: pickPolicyScore(done, header.settings.gradePolicy),
    };
  }

  /* ----------------------------------- Docente ------------------------------------ */
  const [roster, allAttempts, comps, cols] = await Promise.all([
    db
      .select({
        enrollmentId: enrollments.id,
        firstName: users.firstName,
        lastName: users.lastName,
        extraTimePercent: aulaAccommodations.extraTimePercent,
        extraAttempts: aulaAccommodations.extraAttempts,
        note: aulaAccommodations.note,
      })
      .from(enrollments)
      .innerJoin(users, eq(users.id, enrollments.studentId))
      .leftJoin(aulaAccommodations, eq(aulaAccommodations.enrollmentId, enrollments.id))
      .where(and(eq(enrollments.groupId, access.course.groupId), eq(enrollments.status, "ACTIVE")))
      .orderBy(asc(users.lastName), asc(users.firstName)),
    db.select().from(quizAttempts).where(eq(quizAttempts.activityId, header.id)),
    db
      .select({ id: sieeCompetencies.id, dimension: sieeCompetencies.dimension })
      .from(sieeCompetencies)
      .where(
        and(eq(sieeCompetencies.courseAssignmentId, access.course.courseAssignmentId), eq(sieeCompetencies.periodId, header.periodId)),
      ),
    db
      .select({
        competencyId: sieeGradeColumns.competencyId,
        weightPercent: sieeGradeColumns.weightPercent,
        linkedActivityId: sieeGradeColumns.linkedActivityId,
      })
      .from(sieeGradeColumns)
      .where(
        and(eq(sieeGradeColumns.courseAssignmentId, access.course.courseAssignmentId), eq(sieeGradeColumns.periodId, header.periodId)),
      ),
  ]);
  const ownCols = cols.filter((c) => c.linkedActivityId !== header.id);
  const availableDimensions: TeacherQuizData["availableDimensions"] =
    comps.length > 0
      ? comps.map((c) => ({ dimension: c.dimension, availableWeight: remainingWeight(ownCols.filter((col) => col.competencyId === c.id)) }))
      : access.course.assessmentMode === "QUALITATIVE"
        ? [{ dimension: "QUALITATIVE", availableWeight: 100 }]
        : (["SABER", "HACER", "SER"] as const).map((dimension) => ({ dimension, availableWeight: 100 }));

  const byEnrollment = new Map<string, typeof allAttempts>();
  for (const a of allAttempts) {
    const list = byEnrollment.get(a.enrollmentId) ?? [];
    list.push(a);
    byEnrollment.set(a.enrollmentId, list);
  }
  const nameOf = new Map(roster.map((r) => [r.enrollmentId, `${r.lastName}, ${r.firstName}`]));

  // Análisis: último intento terminado de cada estudiante.
  const analyzed: AnalyzedAttempt[] = [];
  for (const list of byEnrollment.values()) {
    const last = list
      .filter((a) => a.submittedAt !== null)
      .sort((a, b) => b.attemptNumber - a.attemptNumber)[0];
    if (!last) continue;
    const presented = presentedQuestions(questions, last.questionOrderJson);
    const answers = parseAnswersJson(last.answersJson);
    const ev = evaluateAttemptAnswers(presented, answers, parseManualGrades(last.manualGradesJson));
    const byQuestion: AnalyzedAttempt["byQuestion"] = {};
    for (const pq of ev.perQuestion) {
      // Las abiertas sin calificar no entran al análisis.
      if (pq.status !== "pending") byQuestion[pq.questionId] = { ratio: pq.ratio, answer: answers[pq.questionId] ?? [] };
    }
    analyzed.push({ totalRatio: ev.totalPoints > 0 ? ev.earnedPoints / ev.totalPoints : 0, byQuestion });
  }

  const pendingReviews: PendingReview[] = allAttempts
    .filter((a) => a.submittedAt !== null && a.needsReview)
    .sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0))
    .map((a) => {
      const presented = presentedQuestions(questions, a.questionOrderJson);
      const answers = parseAnswersJson(a.answersJson);
      const manual = parseManualGrades(a.manualGradesJson);
      const ev = evaluateAttemptAnswers(presented, answers, manual);
      return {
        attemptId: a.id,
        studentName: nameOf.get(a.enrollmentId) ?? "Estudiante",
        attemptNumber: a.attemptNumber,
        submittedAt: a.submittedAt,
        autoEarned: ev.earnedPoints,
        totalPoints: ev.totalPoints,
        items: presented
          .filter((q) => q.spec.type === "ESSAY")
          .map((q) => ({
            questionId: q.id,
            prompt: q.prompt,
            maxPoints: q.points,
            guide: q.spec.type === "ESSAY" ? q.spec.guide : "",
            minWords: q.spec.type === "ESSAY" ? q.spec.minWords : 0,
            answer: (answers[q.id] ?? []).join("\n"),
            grade: manual[q.id] ?? null,
          })),
      };
    });

  return {
    mode: "teacher",
    quiz: header,
    levelCode,
    questions: questions.map((q) => ({
      ...toPlayer(q),
      shape: toPublicShape(q.spec, q.spec.type === "ORDERING" ? q.spec.items.map((i) => i.id) : undefined),
      spec: q.spec,
      feedback: q.feedback,
      competency: q.competency,
      difficulty: q.difficulty,
      inBank: Boolean(q.bankItemId),
    })),
    roster: roster.map((r) => {
      const list = (byEnrollment.get(r.enrollmentId) ?? []).sort((a, b) => a.attemptNumber - b.attemptNumber);
      return {
        enrollmentId: r.enrollmentId,
        studentName: `${r.lastName}, ${r.firstName}`,
        attempts: list
          .filter((a) => a.submittedAt !== null)
          .map((a) => ({
            id: a.id,
            attemptNumber: a.attemptNumber,
            submittedAt: a.submittedAt,
            finalScore: a.finalScore,
            needsReview: a.needsReview,
            focusLossCount: a.focusLossCount,
            blockedActionsCount: a.blockedActionsCount,
            closedReason: a.closedReason,
          })),
        policyScore: pickPolicyScore(list.filter((a) => a.submittedAt !== null), header.settings.gradePolicy),
        inProgress: list.some((a) => a.submittedAt === null),
        accommodation:
          r.extraTimePercent !== null
            ? { extraTimePercent: r.extraTimePercent, extraAttempts: r.extraAttempts ?? 0, note: r.note ?? "" }
            : null,
      };
    }),
    pendingReviews,
    analysis: analyzeItems(questions, analyzed),
    availableDimensions,
  };
}

/* ---------------------------------------------------------------------------
   Banco de preguntas
   --------------------------------------------------------------------------- */

export interface BankItemView {
  id: string;
  type: QuestionType;
  prompt: string;
  points: number;
  competency: string;
  difficulty: QuestionDifficulty;
  gradeName: string;
  sameGrade: boolean;
  isMine: boolean;
  isShared: boolean;
  timesUsed: number;
  hasImage: boolean;
  /** Resumen de la clave para que el docente elija con criterio. */
  answerSummary: string;
}

function summarizeKey(spec: QuestionSpec): string {
  switch (spec.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE":
      return spec.options
        .filter((o) => spec.correct.includes(o.id))
        .map((o) => o.label)
        .join(" · ");
    case "MATCHING":
      return spec.left.map((l) => `${l.label} → ${spec.right.find((r) => r.id === spec.pairs[l.id])?.label ?? "?"}`).join(" · ");
    case "ORDERING":
      return spec.items.map((i) => i.label).join(" → ");
    case "FILL_BLANK":
      return spec.accepted.map((v) => v[0] ?? "").join(" · ");
    case "NUMERIC":
      return `${spec.value}${spec.unit ? ` ${spec.unit}` : ""}${spec.tolerance ? ` (±${spec.tolerance})` : ""}`;
    case "SHORT_TEXT":
      return spec.accepted.join(" · ");
    case "ESSAY":
      return spec.guide ? `Guía: ${spec.guide}` : "Calificación docente";
  }
}

/** Preguntas del banco de la materia visibles para el docente (propias o compartidas). */
export async function getQuestionBank(courseAssignmentId: string, actorId: string): Promise<BankItemView[]> {
  const scope = await courseBankScope(courseAssignmentId);
  if (!scope) return [];
  const rows = await db
    .select({
      id: questionBankItems.id,
      questionType: questionBankItems.questionType,
      prompt: questionBankItems.promptSanitized,
      optionsJson: questionBankItems.optionsJson,
      correctAnswerJson: questionBankItems.correctAnswerJson,
      points: questionBankItems.points,
      competency: questionBankItems.competency,
      difficulty: questionBankItems.difficulty,
      gradeId: questionBankItems.gradeId,
      gradeName: grades.name,
      createdBy: questionBankItems.createdBy,
      isShared: questionBankItems.isShared,
      timesUsed: questionBankItems.timesUsed,
      imageStorageKey: questionBankItems.imageStorageKey,
    })
    .from(questionBankItems)
    .innerJoin(grades, eq(grades.id, questionBankItems.gradeId))
    .where(
      and(
        eq(questionBankItems.subjectId, scope.subjectId),
        or(eq(questionBankItems.isShared, true), eq(questionBankItems.createdBy, actorId)),
      ),
    )
    .orderBy(desc(questionBankItems.createdAt))
    .limit(400);

  return rows.map((r) => ({
    id: r.id,
    type: r.questionType,
    prompt: r.prompt,
    points: Number(r.points) || 1,
    competency: r.competency,
    difficulty: r.difficulty,
    gradeName: r.gradeName,
    sameGrade: r.gradeId === scope.gradeId,
    isMine: r.createdBy === actorId,
    isShared: r.isShared,
    timesUsed: r.timesUsed,
    hasImage: Boolean(r.imageStorageKey),
    answerSummary: summarizeKey(specFromStorage(r.questionType, r.optionsJson, r.correctAnswerJson)).slice(0, 200),
  }));
}

/** Cuestionarios con preguntas abiertas por calificar en un curso (aviso del docente). */
export async function countPendingQuizReviews(activityIds: string[]): Promise<number> {
  if (activityIds.length === 0) return 0;
  const rows = await db
    .select({ id: quizAttempts.id })
    .from(quizAttempts)
    .where(and(inArray(quizAttempts.activityId, activityIds), eq(quizAttempts.needsReview, true), isNotNull(quizAttempts.submittedAt)));
  return rows.length;
}

export type { QuizGradePolicy };
