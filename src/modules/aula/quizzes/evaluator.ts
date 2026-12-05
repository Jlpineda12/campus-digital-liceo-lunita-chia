import {
  evaluateAttemptAnswers,
  QUIZ_TIMER_GRACE_MS,
  ratioToSieeScore,
  type ChoiceType,
  type QuestionResult,
} from "./engine";

/**
 * Compatibilidad: API original de autocalificación para preguntas de selección.
 * El motor completo (9 tipos de pregunta, sorteo, tiempo PIAR) vive en `./engine`.
 */

export type AutoQuestionType = ChoiceType;
export type { QuizOption } from "./engine";
export { QUIZ_TIMER_GRACE_MS };

export interface EvaluableQuestion {
  id: string;
  questionType: AutoQuestionType;
  points: number;
  correctOptionIds: string[];
}

export interface QuizEvaluationResult {
  earnedPoints: number;
  totalPoints: number;
  percent: number;
  sieeScore: number;
  correctCount: number;
  totalQuestions: number;
  perQuestion: QuestionResult[];
}

export function isQuizWithinTimeLimit(options: {
  startedAt: Date;
  submittedAt: Date;
  timeLimitMinutes: number | null;
}): boolean {
  if (!options.timeLimitMinutes || options.timeLimitMinutes <= 0) return true;
  const elapsedMs = options.submittedAt.getTime() - options.startedAt.getTime();
  return elapsedMs <= options.timeLimitMinutes * 60_000 + QUIZ_TIMER_GRACE_MS;
}

/** Convierte porcentaje de acierto (0..1) a escala institucional SIEE (1.0 – 5.0). */
export const quizRatioToSieeScore = ratioToSieeScore;

export function evaluateQuizAttempt(
  questions: readonly EvaluableQuestion[],
  answersByQuestionId: Record<string, string[]>,
): QuizEvaluationResult {
  const res = evaluateAttemptAnswers(
    questions.map((q) => ({
      id: q.id,
      points: q.points,
      spec: { type: q.questionType, options: [], correct: q.correctOptionIds },
    })),
    answersByQuestionId,
  );
  return {
    earnedPoints: res.earnedPoints,
    totalPoints: res.totalPoints,
    percent: res.percent,
    sieeScore: res.sieeScore,
    correctCount: res.correctCount,
    totalQuestions: res.totalQuestions,
    perQuestion: res.perQuestion,
  };
}
