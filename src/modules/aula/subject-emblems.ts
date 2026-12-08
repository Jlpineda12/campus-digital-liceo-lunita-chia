/**
 * Emblemas por materia (archivo puro: servidor, cliente y pruebas).
 *
 * Complementan las insignias generales (`badges.ts`): cada materia tiene 3
 * emblemas ilustrados —explorar, constancia y maestría— que se CALCULAN con lo
 * que el estudiante ya hizo en ese curso (recursos vistos, entregas y
 * desempeños Superior). No hay tabla nueva ni asignación manual, y no hay
 * ranking entre estudiantes.
 */
import { emblemSrc, EMBLEM_TIERS, findDoodleSubject, type EmblemTier } from "./doodle-art";

export interface SubjectEmblemStats {
  /** Recursos distintos del curso que abrió. */
  resourcesViewed: number;
  /** Tareas entregadas + cuestionarios enviados (distintos) del curso. */
  works: number;
  /** Tareas y cuestionarios del curso con desempeño Superior. */
  superiorWorks: number;
}

export const EMPTY_EMBLEM_STATS: SubjectEmblemStats = { resourcesViewed: 0, works: 0, superiorWorks: 0 };

interface EmblemRule {
  target: number;
  unit: string;
  progress: (s: SubjectEmblemStats) => number;
  describe: (subject: string) => string;
}

export const EMBLEM_RULES: Record<EmblemTier, EmblemRule> = {
  explora: {
    target: 3,
    unit: "recursos",
    progress: (s) => s.resourcesViewed,
    describe: (subject) => `Abre 3 recursos de ${subject}.`,
  },
  constancia: {
    target: 5,
    unit: "entregas",
    progress: (s) => s.works,
    describe: (subject) => `Entrega 5 tareas o cuestionarios de ${subject}.`,
  },
  maestria: {
    target: 3,
    unit: "Superior",
    progress: (s) => s.superiorWorks,
    describe: (subject) => `Logra desempeño Superior en 3 trabajos de ${subject}.`,
  },
};

export const EMBLEM_TIER_LABELS: Record<EmblemTier, string> = {
  explora: "Explorar",
  constancia: "Constancia",
  maestria: "Maestría",
};

export interface EvaluatedEmblem {
  tier: EmblemTier;
  name: string;
  description: string;
  src: string;
  earned: boolean;
  current: number;
  target: number;
  percent: number;
  /** Avance legible, p. ej. «2 / 5 entregas». */
  detail: string;
}

export interface SubjectEmblemSet {
  courseAssignmentId: string;
  subjectName: string;
  emblems: EvaluatedEmblem[];
  earnedCount: number;
}

/**
 * Evalúa los 3 emblemas de una materia. Devuelve `null` si la materia no tiene
 * arte en el catálogo (p. ej. una asignatura nueva creada por el colegio).
 */
export function evaluateSubjectEmblems(
  course: { courseAssignmentId: string; subjectName: string; subjectCode?: string | null },
  stats: SubjectEmblemStats,
): SubjectEmblemSet | null {
  const art = findDoodleSubject({ code: course.subjectCode, name: course.subjectName });
  if (!art) return null;
  const emblems = EMBLEM_TIERS.map((tier, index): EvaluatedEmblem => {
    const rule = EMBLEM_RULES[tier];
    const raw = Math.max(0, rule.progress(stats));
    const current = Math.min(raw, rule.target);
    return {
      tier,
      name: art.emblemNames[index] ?? EMBLEM_TIER_LABELS[tier],
      description: rule.describe(art.shortName),
      src: emblemSrc(art.slug, tier),
      earned: raw >= rule.target,
      current,
      target: rule.target,
      percent: Math.round((current / rule.target) * 100),
      detail: `${current} / ${rule.target} ${rule.unit}`,
    };
  });
  return {
    courseAssignmentId: course.courseAssignmentId,
    subjectName: course.subjectName,
    emblems,
    earnedCount: emblems.filter((e) => e.earned).length,
  };
}
