import { z } from "zod";
import { QUESTION_DIFFICULTIES } from "@/db/schema/aula";
import { sanitizeAulaText } from "../sanitize";
import { parseFillBlankSource, type QuestionSpec, type QuizOption } from "./engine";

/**
 * Validación en servidor de una pregunta enviada por el constructor del docente.
 * Todo texto se sanitiza (cero HTML) y la clave se verifica contra las opciones reales.
 */

const optionId = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, "Identificador de opción inválido.");
const label = z.string().trim().min(1, "Hay una opción vacía.").max(300, "Opción demasiado larga (máx. 300).");
const option = z.object({ id: optionId, label });

const specInput = z.discriminatedUnion("type", [
  z.object({
    type: z.enum(["SINGLE_CHOICE", "MULTI_CHOICE", "TRUE_FALSE"]),
    options: z.array(option).min(2, "Agrega al menos 2 opciones.").max(6, "Máximo 6 opciones."),
    correct: z.array(optionId).min(1, "Marca la respuesta correcta."),
  }),
  z.object({
    type: z.literal("MATCHING"),
    left: z.array(option).min(2, "Agrega al menos 2 parejas.").max(8, "Máximo 8 parejas."),
    right: z.array(option).min(2).max(10, "Máximo 10 elementos en la columna derecha."),
    pairs: z.record(optionId, optionId),
  }),
  z.object({
    type: z.literal("ORDERING"),
    items: z.array(option).min(2, "Agrega al menos 2 elementos.").max(8, "Máximo 8 elementos."),
  }),
  z.object({ type: z.literal("FILL_BLANK") }),
  z.object({
    type: z.literal("NUMERIC"),
    value: z.coerce.number({ error: "Escribe el valor correcto." }).refine(Number.isFinite, "Valor inválido."),
    tolerance: z.coerce.number().min(0, "El margen no puede ser negativo.").max(1e9).default(0),
    unit: z.string().trim().max(20).default(""),
  }),
  z.object({
    type: z.literal("SHORT_TEXT"),
    accepted: z.array(z.string().trim().min(1).max(120)).min(1, "Escribe al menos una respuesta aceptada.").max(10),
  }),
  z.object({
    type: z.literal("ESSAY"),
    minWords: z.coerce.number().int().min(0).max(1000).default(0),
    guide: z.string().trim().max(2000).default(""),
  }),
]);

export const questionMetaSchema = z.object({
  prompt: z.string({ error: "Escribe el enunciado." }).trim().min(5, "Enunciado: mínimo 5 caracteres.").max(2000),
  points: z.coerce.number().min(0.5, "Mínimo 0,5 puntos.").max(50, "Máximo 50 puntos."),
  feedback: z.string().trim().max(1000).default(""),
  competency: z.string().trim().max(160).default(""),
  difficulty: z.enum(QUESTION_DIFFICULTIES).default("MEDIO"),
});

export type ValidatedQuestion = {
  prompt: string;
  points: number;
  feedback: string;
  competency: string;
  difficulty: (typeof QUESTION_DIFFICULTIES)[number];
  spec: QuestionSpec;
};

const cleanOptions = (opts: QuizOption[]): QuizOption[] => opts.map((o) => ({ id: o.id, label: sanitizeAulaText(o.label) }));

function hasDuplicates(ids: string[]): boolean {
  return new Set(ids).size !== ids.length;
}

/** Valida y sanitiza una pregunta. Devuelve un mensaje en español si algo no cuadra. */
export function validateQuestionInput(
  meta: unknown,
  rawSpec: unknown,
): { ok: true; value: ValidatedQuestion } | { ok: false; message: string } {
  const m = questionMetaSchema.safeParse(meta);
  if (!m.success) return { ok: false, message: m.error.issues[0]?.message ?? "Revisa la pregunta." };
  const s = specInput.safeParse(rawSpec);
  if (!s.success) return { ok: false, message: s.error.issues[0]?.message ?? "Revisa las respuestas de la pregunta." };

  let prompt = sanitizeAulaText(m.data.prompt);
  let spec: QuestionSpec;
  const input = s.data;

  switch (input.type) {
    case "SINGLE_CHOICE":
    case "MULTI_CHOICE":
    case "TRUE_FALSE": {
      const ids = input.options.map((o) => o.id);
      if (hasDuplicates(ids)) return { ok: false, message: "Hay opciones repetidas." };
      const correct = [...new Set(input.correct)].filter((id) => ids.includes(id));
      if (correct.length === 0) return { ok: false, message: "Marca una respuesta correcta válida." };
      if (input.type !== "MULTI_CHOICE" && correct.length > 1) {
        return { ok: false, message: "Este tipo de pregunta solo admite una respuesta correcta." };
      }
      if (input.type === "TRUE_FALSE" && input.options.length !== 2) {
        return { ok: false, message: "Verdadero/Falso lleva exactamente 2 opciones." };
      }
      spec = { type: input.type, options: cleanOptions(input.options), correct };
      break;
    }
    case "MATCHING": {
      const leftIds = input.left.map((o) => o.id);
      const rightIds = input.right.map((o) => o.id);
      if (hasDuplicates([...leftIds, ...rightIds])) return { ok: false, message: "Hay elementos repetidos." };
      if (input.right.length < input.left.length) {
        return { ok: false, message: "La columna derecha necesita al menos tantos elementos como la izquierda." };
      }
      const pairs: Record<string, string> = {};
      for (const l of leftIds) {
        const r = input.pairs[l];
        if (!r || !rightIds.includes(r)) return { ok: false, message: "Cada elemento de la izquierda necesita su pareja." };
        pairs[l] = r;
      }
      if (hasDuplicates(Object.values(pairs))) return { ok: false, message: "Dos elementos no pueden tener la misma pareja." };
      spec = { type: "MATCHING", left: cleanOptions(input.left), right: cleanOptions(input.right), pairs };
      break;
    }
    case "ORDERING": {
      if (hasDuplicates(input.items.map((o) => o.id))) return { ok: false, message: "Hay elementos repetidos." };
      spec = { type: "ORDERING", items: cleanOptions(input.items) };
      break;
    }
    case "FILL_BLANK": {
      const parsed = parseFillBlankSource(prompt);
      if (parsed.accepted.length === 0) {
        return { ok: false, message: "Marca al menos un espacio con [[respuesta]] dentro del enunciado." };
      }
      if (parsed.accepted.length > 10) return { ok: false, message: "Máximo 10 espacios por pregunta." };
      if (parsed.accepted.some((v) => v.length === 0 || v.some((x) => x.length > 120))) {
        return { ok: false, message: "Cada espacio necesita una respuesta (máx. 120 caracteres)." };
      }
      prompt = parsed.prompt;
      spec = { type: "FILL_BLANK", accepted: parsed.accepted };
      break;
    }
    case "NUMERIC":
      spec = { type: "NUMERIC", value: input.value, tolerance: input.tolerance, unit: sanitizeAulaText(input.unit) };
      break;
    case "SHORT_TEXT":
      spec = { type: "SHORT_TEXT", accepted: [...new Set(input.accepted.map(sanitizeAulaText).filter(Boolean))] };
      break;
    case "ESSAY":
      spec = { type: "ESSAY", minWords: input.minWords, guide: sanitizeAulaText(input.guide) };
      break;
  }

  return {
    ok: true,
    value: {
      prompt,
      points: Math.round(m.data.points * 10) / 10,
      feedback: sanitizeAulaText(m.data.feedback),
      competency: sanitizeAulaText(m.data.competency),
      difficulty: m.data.difficulty,
      spec,
    },
  };
}
