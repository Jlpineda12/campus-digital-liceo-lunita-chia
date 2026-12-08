import { emblemSrc, findDoodleSubject, type DoodleSubjectCode } from "../doodle-art";

/**
 * Identidad visual del escenario de cuestionarios. La paleta es fija e
 * institucional (azul con cinta amarilla y blanca); de la materia se toman el
 * emblema y el motivo de dibujos SVG. Módulo puro: se calcula en el servidor y
 * viaja al cliente como datos planos.
 */

export const QUIZ_MOTIFS = [
  "math",
  "science",
  "language",
  "english",
  "social",
  "art",
  "music",
  "sport",
  "tech",
  "values",
  "early",
] as const;
export type QuizMotif = (typeof QUIZ_MOTIFS)[number];

export interface QuizStageTheme {
  /** Emblema de la materia (decorativo, público). */
  emblemSrc: string | null;
  motif: QuizMotif;
  subjectShort: string;
}

const MOTIF_BY_CODE: Record<DoodleSubjectCode, QuizMotif> = {
  MATE: "math",
  PCOG: "early",
  CNAT: "science",
  PEXP: "early",
  FISI: "science",
  QUIM: "science",
  LENG: "language",
  PCOM: "early",
  INGL: "english",
  SOCI: "social",
  FILO: "values",
  RELI: "values",
  TECN: "tech",
  INGE: "tech",
  ARTE: "art",
  PEST: "art",
  EDFI: "sport",
  PCOR: "sport",
  PSOC: "values",
  ETIC: "values",
};

export function buildQuizStageTheme(subjectName: string): QuizStageTheme {
  const subject = findDoodleSubject({ name: subjectName });
  return {
    emblemSrc: subject ? emblemSrc(subject.slug, "explora") : null,
    motif: subject ? MOTIF_BY_CODE[subject.code] : "early",
    subjectShort: subject?.shortName ?? subjectName,
  };
}
