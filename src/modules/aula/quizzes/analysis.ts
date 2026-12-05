import type { QuestionSpec } from "./engine";

/**
 * Análisis de ítems (pura): qué tan difícil fue cada pregunta para el grupo y si
 * distingue a quien domina el tema de quien no (índice de discriminación 27 %).
 * Sirve para detectar claves mal puestas o preguntas confusas antes de reutilizarlas.
 */

export interface AnalyzedAttempt {
  /** Rendimiento global del intento (0..1). */
  totalRatio: number;
  /** Resultado por pregunta presentada en ese intento. */
  byQuestion: Record<string, { ratio: number; answer: readonly string[] }>;
}

export type ItemVerdict = "sin_datos" | "facil" | "adecuada" | "dificil" | "revisar";

export interface ItemAnalysis {
  questionId: string;
  /** Intentos en los que salió la pregunta. */
  n: number;
  /** Índice de dificultad: acierto promedio (0..1). Alto = fácil. */
  difficulty: number;
  /** Discriminación (−1..1): acierto del 27 % superior menos el 27 % inferior. Nulo con menos de 6 intentos. */
  discrimination: number | null;
  /** Veces que se eligió cada opción (preguntas de selección). */
  optionCounts: Record<string, number>;
  /** Opción incorrecta más elegida (distractor más fuerte), si la hay. */
  topDistractorId: string | null;
  /** Respuesta escrita incorrecta más frecuente (respuesta corta / completar). */
  topWrongText: string | null;
  verdict: ItemVerdict;
}

export const ITEM_VERDICT_META: Record<ItemVerdict, { label: string; hint: string; tone: "green" | "sky" | "orange" | "red" | "neutral" }> = {
  sin_datos: { label: "Sin datos", hint: "Aún nadie la ha respondido.", tone: "neutral" },
  facil: { label: "Muy fácil", hint: "Casi todos aciertan; sirve de calentamiento, no para medir.", tone: "sky" },
  adecuada: { label: "Adecuada", hint: "Mide bien y distingue niveles.", tone: "green" },
  dificil: { label: "Muy difícil", hint: "Pocos aciertan: conviene reforzar el tema en clase.", tone: "orange" },
  revisar: {
    label: "Revisar",
    hint: "No distingue a quien sabe de quien no. Verifica la clave o la redacción.",
    tone: "red",
  },
};

const MIN_FOR_DISCRIMINATION = 6;

export function analyzeItems(
  questions: ReadonlyArray<{ id: string; spec: QuestionSpec }>,
  attempts: readonly AnalyzedAttempt[],
): ItemAnalysis[] {
  return questions.map((q) => {
    const rows = attempts
      .filter((a) => a.byQuestion[q.id] !== undefined)
      .map((a) => ({ total: a.totalRatio, ...a.byQuestion[q.id]! }));
    const n = rows.length;

    const optionCounts: Record<string, number> = {};
    const wrongTexts = new Map<string, number>();
    const isChoice = q.spec.type === "SINGLE_CHOICE" || q.spec.type === "MULTI_CHOICE" || q.spec.type === "TRUE_FALSE";
    for (const r of rows) {
      if (isChoice) {
        for (const id of new Set(r.answer)) optionCounts[id] = (optionCounts[id] ?? 0) + 1;
      } else if ((q.spec.type === "SHORT_TEXT" || q.spec.type === "FILL_BLANK") && r.ratio < 1) {
        const text = r.answer.filter((a) => a.trim()).join(" · ").trim().toLowerCase().slice(0, 80);
        if (text) wrongTexts.set(text, (wrongTexts.get(text) ?? 0) + 1);
      }
    }

    let topDistractorId: string | null = null;
    if (q.spec.type === "SINGLE_CHOICE" || q.spec.type === "MULTI_CHOICE" || q.spec.type === "TRUE_FALSE") {
      const correct = new Set(q.spec.correct);
      let best = 0;
      for (const [id, count] of Object.entries(optionCounts)) {
        if (!correct.has(id) && count > best) {
          best = count;
          topDistractorId = id;
        }
      }
    }
    let topWrongText: string | null = null;
    let bestWrong = 1; // solo si se repite al menos 2 veces
    for (const [text, count] of wrongTexts) {
      if (count > bestWrong) {
        bestWrong = count;
        topWrongText = text;
      }
    }

    if (n === 0) {
      return {
        questionId: q.id,
        n,
        difficulty: 0,
        discrimination: null,
        optionCounts,
        topDistractorId,
        topWrongText,
        verdict: "sin_datos" as const,
      };
    }

    const difficulty = rows.reduce((s, r) => s + r.ratio, 0) / n;
    let discrimination: number | null = null;
    if (n >= MIN_FOR_DISCRIMINATION) {
      const sorted = [...rows].sort((a, b) => b.total - a.total);
      const g = Math.max(1, Math.round(n * 0.27));
      const mean = (xs: typeof rows) => xs.reduce((s, r) => s + r.ratio, 0) / xs.length;
      discrimination = Math.round((mean(sorted.slice(0, g)) - mean(sorted.slice(-g))) * 100) / 100;
    }

    let verdict: ItemVerdict = "adecuada";
    if (discrimination !== null && discrimination < 0) verdict = "revisar";
    else if (difficulty >= 0.9) verdict = "facil";
    else if (difficulty < 0.3) verdict = "dificil";
    else if (discrimination !== null && discrimination < 0.15) verdict = "revisar";

    return {
      questionId: q.id,
      n,
      difficulty: Math.round(difficulty * 100) / 100,
      discrimination,
      optionCounts,
      topDistractorId,
      topWrongText,
      verdict,
    };
  });
}
