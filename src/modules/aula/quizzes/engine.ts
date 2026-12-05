import type { QuestionType } from "@/db/schema/aula";
import { MAX_SCORE, MIN_SCORE, roundScore } from "@/modules/siga/siee-grades/scale";

/**
 * Motor puro de cuestionarios y exámenes de Órbita Virtual (servidor y cliente).
 *
 * - Cada pregunta se describe con un `QuestionSpec` tipado. En la base se guarda
 *   partido en dos: la parte pública (`options_json`) y la clave (`correct_answer_json`),
 *   que nunca viaja al navegador del estudiante mientras el intento está abierto.
 * - Las respuestas siempre son `string[]` por pregunta (compatibles con intentos antiguos).
 * - La nota se convierte a la escala SIEE 1.0–5.0.
 */

export interface QuizOption {
  id: string;
  label: string;
}

export type ChoiceType = "SINGLE_CHOICE" | "MULTI_CHOICE" | "TRUE_FALSE";

export type QuestionSpec =
  | { type: ChoiceType; options: QuizOption[]; correct: string[] }
  | { type: "MATCHING"; left: QuizOption[]; right: QuizOption[]; pairs: Record<string, string> }
  | { type: "ORDERING"; items: QuizOption[] }
  | { type: "FILL_BLANK"; accepted: string[][] }
  | { type: "NUMERIC"; value: number; tolerance: number; unit: string }
  | { type: "SHORT_TEXT"; accepted: string[] }
  | { type: "ESSAY"; minWords: number; guide: string };

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "Selección única",
  MULTI_CHOICE: "Selección múltiple",
  TRUE_FALSE: "Verdadero / Falso",
  SHORT_TEXT: "Respuesta corta",
  MATCHING: "Emparejar",
  ORDERING: "Ordenar",
  FILL_BLANK: "Completar espacios",
  NUMERIC: "Numérica",
  ESSAY: "Abierta (ensayo)",
};

export const QUESTION_TYPE_HINTS: Record<QuestionType, string> = {
  SINGLE_CHOICE: "Una sola opción correcta.",
  MULTI_CHOICE: "Varias correctas; da crédito parcial si no marca distractores.",
  TRUE_FALSE: "Afirmación verdadera o falsa.",
  SHORT_TEXT: "Una palabra o frase; acepta variantes sin tildes ni mayúsculas.",
  MATCHING: "Une cada elemento con su pareja; crédito por cada pareja correcta.",
  ORDERING: "Pon los pasos o eventos en orden; crédito parcial por secuencia.",
  FILL_BLANK: "Escribe [[respuesta]] en el texto; separa variantes con |.",
  NUMERIC: "Resultado numérico con margen de error opcional.",
  ESSAY: "Respuesta escrita que calificas tú (no se autocalifica).",
};

/** Tipos cuya nota exige revisión del docente. */
export function isManualType(type: QuestionType): boolean {
  return type === "ESSAY";
}

/* ---------------------------------------------------------------------------
   Normalización de texto y números
   --------------------------------------------------------------------------- */

/** Compara respuestas escritas sin importar tildes, mayúsculas, espacios ni punto final. */
export function normalizeAnswerText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:!?¡¿]+$/u, "")
    .trim();
}

/** Lee números escritos con coma o punto decimal ("3,5", "1.250,75", "-2"). */
export function parseLocaleNumber(raw: string): number | null {
  let s = raw.trim().replace(/\s+/g, "");
  if (!s) return null;
  if (s.includes(",") && s.includes(".")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/u).length : 0;
}

/* ---------------------------------------------------------------------------
   Completar espacios: «La capital es [[Bogotá|Bogota]].»
   --------------------------------------------------------------------------- */

const BLANK_SOURCE_RE = /\[\[([^\]]+)\]\]/g;
const BLANK_TOKEN_RE = /\{\{(\d+)\}\}/g;

/** Convierte el texto del docente en enunciado con marcadores {{n}} y respuestas aceptadas. */
export function parseFillBlankSource(source: string): { prompt: string; accepted: string[][] } {
  const accepted: string[][] = [];
  const prompt = source.replace(BLANK_SOURCE_RE, (_m, inner: string) => {
    const variants = inner
      .split("|")
      .map((v) => v.trim())
      .filter(Boolean);
    accepted.push(variants);
    return `{{${accepted.length}}}`;
  });
  return { prompt, accepted };
}

/** Reconstruye el texto editable a partir del enunciado guardado y sus respuestas. */
export function fillBlankToSource(prompt: string, accepted: string[][]): string {
  return prompt.replace(BLANK_TOKEN_RE, (_m, n: string) => `[[${(accepted[Number(n) - 1] ?? []).join("|")}]]`);
}

/** Parte un enunciado con {{n}} en trozos de texto y espacios a completar (para pintarlo). */
export function splitFillBlankPrompt(prompt: string): Array<{ kind: "text"; value: string } | { kind: "blank"; index: number }> {
  const parts: Array<{ kind: "text"; value: string } | { kind: "blank"; index: number }> = [];
  let last = 0;
  for (const m of prompt.matchAll(BLANK_TOKEN_RE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push({ kind: "text", value: prompt.slice(last, at) });
    parts.push({ kind: "blank", index: Number(m[1]) - 1 });
    last = at + m[0].length;
  }
  if (last < prompt.length) parts.push({ kind: "text", value: prompt.slice(last) });
  return parts;
}

/** Enunciado legible para listas y analítica («La capital es ____.»). */
export function plainPrompt(prompt: string): string {
  return prompt.replace(BLANK_TOKEN_RE, "____");
}

/* ---------------------------------------------------------------------------
   Almacenamiento (options_json / correct_answer_json)
   --------------------------------------------------------------------------- */

function asOptions(raw: unknown): QuizOption[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((o): o is { id: unknown; label: unknown } => Boolean(o && typeof o === "object" && "id" in o && "label" in o))
    .map((o) => ({ id: String(o.id), label: String(o.label) }));
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function asStrings(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map(String) : [];
}

export function specToStorage(spec: QuestionSpec): { optionsJson: unknown; correctAnswerJson: unknown } {
  switch (spec.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE":
      return { optionsJson: spec.options, correctAnswerJson: spec.correct };
    case "MATCHING":
      return { optionsJson: { left: spec.left, right: spec.right }, correctAnswerJson: { pairs: spec.pairs } };
    case "ORDERING":
      return { optionsJson: spec.items, correctAnswerJson: spec.items.map((i) => i.id) };
    case "FILL_BLANK":
      return { optionsJson: { blanks: spec.accepted.length }, correctAnswerJson: { accepted: spec.accepted } };
    case "NUMERIC":
      return { optionsJson: { unit: spec.unit }, correctAnswerJson: { value: spec.value, tolerance: spec.tolerance } };
    case "SHORT_TEXT":
      return { optionsJson: {}, correctAnswerJson: { accepted: spec.accepted } };
    case "ESSAY":
      return { optionsJson: { minWords: spec.minWords }, correctAnswerJson: { guide: spec.guide } };
  }
}

/** Lee una pregunta guardada (tolerante a datos antiguos o incompletos). */
export function specFromStorage(type: QuestionType, optionsJson: unknown, correctJson: unknown): QuestionSpec {
  switch (type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE":
      return { type, options: asOptions(optionsJson), correct: asStrings(correctJson) };
    case "MATCHING": {
      const o = asRecord(optionsJson);
      const pairsRaw = asRecord(asRecord(correctJson).pairs);
      const pairs: Record<string, string> = {};
      for (const [k, v] of Object.entries(pairsRaw)) pairs[k] = String(v);
      return { type, left: asOptions(o.left), right: asOptions(o.right), pairs };
    }
    case "ORDERING": {
      const items = asOptions(optionsJson);
      const order = asStrings(correctJson);
      const byId = new Map(items.map((i) => [i.id, i]));
      const ordered = order.map((id) => byId.get(id)).filter((i): i is QuizOption => Boolean(i));
      return { type, items: ordered.length === items.length ? ordered : items };
    }
    case "FILL_BLANK": {
      const acc = asRecord(correctJson).accepted;
      return { type, accepted: Array.isArray(acc) ? acc.map(asStrings) : [] };
    }
    case "NUMERIC": {
      const c = asRecord(correctJson);
      const value = Number(c.value);
      const tolerance = Math.abs(Number(c.tolerance) || 0);
      return { type, value: Number.isFinite(value) ? value : 0, tolerance, unit: String(asRecord(optionsJson).unit ?? "") };
    }
    case "SHORT_TEXT":
      return { type, accepted: asStrings(asRecord(correctJson).accepted) };
    case "ESSAY":
      return {
        type,
        minWords: Math.max(0, Number(asRecord(optionsJson).minWords) || 0),
        guide: String(asRecord(correctJson).guide ?? ""),
      };
  }
}

/* ---------------------------------------------------------------------------
   Vista pública (sin clave) y orden aleatorio por intento
   --------------------------------------------------------------------------- */

/** Lo que el navegador del estudiante puede ver de una pregunta mientras responde. */
export interface PublicQuestionShape {
  /** Opciones (selección / ordenar) o columna izquierda (emparejar), ya en el orden del intento. */
  options: QuizOption[];
  /** Columna derecha (emparejar), en orden aleatorio. */
  right: QuizOption[];
  blanks: number;
  unit: string;
  minWords: number;
}

function applyOrder(items: QuizOption[], order: string[] | undefined): QuizOption[] {
  if (!order || order.length === 0) return items;
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = order.map((id) => byId.get(id)).filter((i): i is QuizOption => Boolean(i));
  // Elementos nuevos que no estaban en el orden guardado van al final.
  for (const i of items) if (!order.includes(i.id)) out.push(i);
  return out;
}

export function toPublicShape(spec: QuestionSpec, order?: string[]): PublicQuestionShape {
  const base: PublicQuestionShape = { options: [], right: [], blanks: 0, unit: "", minWords: 0 };
  switch (spec.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE":
      return { ...base, options: applyOrder(spec.options, order) };
    case "MATCHING":
      return { ...base, options: spec.left, right: applyOrder(spec.right, order) };
    case "ORDERING":
      // Nunca se envía en el orden correcto: sin orden guardado se rota una posición.
      return {
        ...base,
        options: order?.length ? applyOrder(spec.items, order) : [...spec.items.slice(1), ...spec.items.slice(0, 1)],
      };
    case "FILL_BLANK":
      return { ...base, blanks: spec.accepted.length };
    case "NUMERIC":
      return { ...base, unit: spec.unit };
    case "SHORT_TEXT":
      return base;
    case "ESSAY":
      return { ...base, minWords: spec.minWords };
  }
}

export type RandomFn = () => number;

export function shuffled<T>(items: readonly T[], rand: RandomFn): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export interface AttemptLayoutSettings {
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  drawCount: number | null;
}

/**
 * Arma la versión de un intento: qué preguntas salen (sorteo), en qué orden y el
 * orden de las opciones. Ordenar y emparejar siempre se barajan (si no, se regala la respuesta).
 */
export function buildAttemptLayout(
  questions: ReadonlyArray<{ id: string; spec: QuestionSpec }>,
  settings: AttemptLayoutSettings,
  rand: RandomFn,
): { questionOrder: string[]; optionOrder: Record<string, string[]> } {
  let pool = questions.map((q) => q.id);
  if (settings.drawCount && settings.drawCount < pool.length) {
    const picked = new Set(shuffled(pool, rand).slice(0, settings.drawCount));
    pool = pool.filter((id) => picked.has(id)); // conserva el orden del docente si no se baraja
  }
  const questionOrder = settings.shuffleQuestions ? shuffled(pool, rand) : pool;

  const optionOrder: Record<string, string[]> = {};
  const byId = new Map(questions.map((q) => [q.id, q.spec]));
  for (const id of questionOrder) {
    const spec = byId.get(id);
    if (!spec) continue;
    if (spec.type === "ORDERING" && spec.items.length > 1) {
      const canonical = spec.items.map((i) => i.id);
      let order = shuffled(canonical, rand);
      for (let tries = 0; tries < 5 && order.join() === canonical.join(); tries++) order = shuffled(canonical, rand);
      if (order.join() === canonical.join()) order = [...canonical.slice(1), canonical[0]!];
      optionOrder[id] = order;
    } else if (spec.type === "MATCHING") {
      optionOrder[id] = shuffled(
        spec.right.map((r) => r.id),
        rand,
      );
    } else if (settings.shuffleOptions && (spec.type === "SINGLE_CHOICE" || spec.type === "MULTI_CHOICE")) {
      optionOrder[id] = shuffled(
        spec.options.map((o) => o.id),
        rand,
      );
    }
  }
  return { questionOrder, optionOrder };
}

/* ---------------------------------------------------------------------------
   Calificación
   --------------------------------------------------------------------------- */

export type AnswerStatus = "correct" | "partial" | "wrong" | "unanswered" | "pending" | "graded";

export interface AnswerGrade {
  /** Proporción obtenida (0..1). En preguntas abiertas sin revisar es 0. */
  ratio: number;
  status: AnswerStatus;
}

function statusFor(ratio: number): AnswerStatus {
  if (ratio >= 0.999) return "correct";
  if (ratio > 0) return "partial";
  return "wrong";
}

/** Longitud de la subsecuencia creciente más larga (para dar crédito parcial al ordenar). */
function longestIncreasing(values: number[]): number {
  const tails: number[] = [];
  for (const v of values) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid]! < v) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = v;
  }
  return tails.length;
}

export function gradeAnswer(spec: QuestionSpec, rawAnswer: readonly string[] | undefined): AnswerGrade {
  const answer = (rawAnswer ?? []).map(String);
  const hasContent = answer.some((a) => a.trim().length > 0);
  if (!hasContent) return { ratio: 0, status: "unanswered" };

  switch (spec.type) {
    case "SINGLE_CHOICE":
    case "TRUE_FALSE": {
      const selected = [...new Set(answer)];
      const ok = spec.correct.length === 1 && selected.length === 1 && selected[0] === spec.correct[0];
      return { ratio: ok ? 1 : 0, status: ok ? "correct" : "wrong" };
    }
    case "MULTI_CHOICE": {
      const expected = new Set(spec.correct);
      const selected = [...new Set(answer)];
      if (expected.size === 0) return { ratio: 0, status: "wrong" };
      const wrong = selected.filter((id) => !expected.has(id)).length;
      const right = selected.filter((id) => expected.has(id)).length;
      if (wrong > 0) return { ratio: 0, status: "wrong" };
      const ratio = right / expected.size;
      return { ratio, status: statusFor(ratio) };
    }
    case "MATCHING": {
      const lefts = spec.left.map((l) => l.id);
      if (lefts.length === 0) return { ratio: 0, status: "wrong" };
      const given = new Map<string, string>();
      for (const pair of answer) {
        const [l, r] = pair.split(":");
        if (l && r) given.set(l, r);
      }
      const right = lefts.filter((l) => given.get(l) === spec.pairs[l]).length;
      const ratio = right / lefts.length;
      return { ratio, status: statusFor(ratio) };
    }
    case "ORDERING": {
      const canonical = spec.items.map((i) => i.id);
      const n = canonical.length;
      const isPermutation = answer.length === n && new Set(answer).size === n && answer.every((id) => canonical.includes(id));
      if (!isPermutation || n === 0) return { ratio: 0, status: "wrong" };
      if (n === 1) return { ratio: 1, status: "correct" };
      const positions = answer.map((id) => canonical.indexOf(id));
      const ratio = (longestIncreasing(positions) - 1) / (n - 1);
      return { ratio, status: statusFor(ratio) };
    }
    case "FILL_BLANK": {
      const n = spec.accepted.length;
      if (n === 0) return { ratio: 0, status: "wrong" };
      let right = 0;
      spec.accepted.forEach((variants, i) => {
        const given = normalizeAnswerText(answer[i] ?? "");
        if (given && variants.some((v) => normalizeAnswerText(v) === given)) right += 1;
      });
      const ratio = right / n;
      return { ratio, status: statusFor(ratio) };
    }
    case "NUMERIC": {
      const value = parseLocaleNumber(answer[0] ?? "");
      if (value === null) return { ratio: 0, status: "wrong" };
      const ok = Math.abs(value - spec.value) <= spec.tolerance + 1e-9;
      return { ratio: ok ? 1 : 0, status: ok ? "correct" : "wrong" };
    }
    case "SHORT_TEXT": {
      const given = normalizeAnswerText(answer[0] ?? "");
      const ok = spec.accepted.some((v) => normalizeAnswerText(v) === given);
      return { ratio: ok ? 1 : 0, status: ok ? "correct" : "wrong" };
    }
    case "ESSAY":
      return { ratio: 0, status: "pending" };
  }
}

export interface GradableQuestion {
  id: string;
  spec: QuestionSpec;
  points: number;
}

export interface ManualGrade {
  points: number;
  comment?: string;
}

export interface QuestionResult {
  questionId: string;
  earnedPoints: number;
  maxPoints: number;
  ratio: number;
  status: AnswerStatus;
  isCorrect: boolean;
}

export interface AttemptEvaluation {
  earnedPoints: number;
  totalPoints: number;
  percent: number;
  sieeScore: number;
  correctCount: number;
  totalQuestions: number;
  /** Preguntas abiertas aún sin calificar por el docente. */
  pendingManual: number;
  perQuestion: QuestionResult[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Convierte porcentaje de acierto (0..1) a escala institucional SIEE (1.0 – 5.0). */
export function ratioToSieeScore(ratio: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  return roundScore(MIN_SCORE + clamped * (MAX_SCORE - MIN_SCORE));
}

export function evaluateAttemptAnswers(
  questions: readonly GradableQuestion[],
  answers: Record<string, readonly string[] | undefined>,
  manual: Record<string, ManualGrade | undefined> = {},
): AttemptEvaluation {
  let earned = 0;
  let total = 0;
  let correctCount = 0;
  let pendingManual = 0;

  const perQuestion = questions.map<QuestionResult>((q) => {
    const maxPoints = Math.max(0.5, Number(q.points) || 1);
    total += maxPoints;
    let grade = gradeAnswer(q.spec, answers[q.id]);

    if (q.spec.type === "ESSAY") {
      const m = manual[q.id];
      if (m && Number.isFinite(m.points)) {
        const pts = Math.max(0, Math.min(maxPoints, m.points));
        grade = { ratio: pts / maxPoints, status: "graded" };
      } else if (grade.status === "pending") {
        pendingManual += 1;
      }
    }

    const earnedPoints = round2(maxPoints * grade.ratio);
    earned += earnedPoints;
    const isCorrect = grade.ratio >= 0.999;
    if (isCorrect) correctCount += 1;
    return { questionId: q.id, earnedPoints, maxPoints, ratio: grade.ratio, status: grade.status, isCorrect };
  });

  const ratio = total > 0 ? earned / total : 0;
  return {
    earnedPoints: round2(earned),
    totalPoints: round2(total),
    percent: Math.round(ratio * 100),
    sieeScore: ratioToSieeScore(ratio),
    correctCount,
    totalQuestions: questions.length,
    pendingManual,
    perQuestion,
  };
}

/* ---------------------------------------------------------------------------
   Tiempo
   --------------------------------------------------------------------------- */

/** Gracia en milisegundos para latencia de red al enviar un cuestionario temporizado. */
export const QUIZ_TIMER_GRACE_MS = 30_000;

/** Minutos efectivos con tiempo adicional PIAR (redondeo hacia arriba). */
export function effectiveTimeLimit(timeLimitMinutes: number | null, extraTimePercent: number): number | null {
  if (!timeLimitMinutes || timeLimitMinutes <= 0) return null;
  const extra = Math.max(0, Math.min(200, extraTimePercent || 0));
  return Math.ceil(timeLimitMinutes * (1 + extra / 100));
}

/**
 * Hora límite de un intento: lo que ocurra primero entre el temporizador y el cierre
 * del cuestionario. `null` = sin límite.
 */
export function computeAttemptDeadline(options: {
  startedAt: Date;
  timeLimitMinutes: number | null;
  extraTimePercent: number;
  closesAt: Date | null;
}): Date | null {
  const minutes = effectiveTimeLimit(options.timeLimitMinutes, options.extraTimePercent);
  const byTimer = minutes ? new Date(options.startedAt.getTime() + minutes * 60_000) : null;
  const close = options.closesAt;
  if (byTimer && close) return byTimer < close ? byTimer : close;
  return byTimer ?? close ?? null;
}

/** ¿Se puede aceptar todavía un envío o autoguardado? (con gracia de red) */
export function isBeforeDeadline(deadline: Date | null, now: Date): boolean {
  return !deadline || now.getTime() <= deadline.getTime() + QUIZ_TIMER_GRACE_MS;
}

/* ---------------------------------------------------------------------------
   Nota que sube a SIGA
   --------------------------------------------------------------------------- */

export type GradePolicy = "BEST" | "LAST" | "AVERAGE";

export const GRADE_POLICY_LABELS: Record<GradePolicy, string> = {
  BEST: "Mejor intento",
  LAST: "Último intento",
  AVERAGE: "Promedio de intentos",
};

/** Nota definitiva según la política del examen (solo intentos ya calificados). */
export function pickPolicyScore(
  attempts: ReadonlyArray<{ attemptNumber: number; finalScore: number | null }>,
  policy: GradePolicy,
): number | null {
  const graded = attempts.filter((a): a is { attemptNumber: number; finalScore: number } => a.finalScore !== null);
  if (graded.length === 0) return null;
  if (policy === "LAST") return [...graded].sort((a, b) => b.attemptNumber - a.attemptNumber)[0]!.finalScore;
  if (policy === "AVERAGE") return roundScore(graded.reduce((s, a) => s + a.finalScore, 0) / graded.length);
  return Math.max(...graded.map((a) => a.finalScore));
}
