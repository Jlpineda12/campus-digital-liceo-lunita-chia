/**
 * Catálogo de arte ilustrado "doodle" por materia (archivo puro, sin imports).
 *
 * Es la fuente única de verdad para:
 *  - las portadas ilustradas (3 por materia) que el docente elige en el estudio de portada;
 *  - los emblemas por materia (3 por materia) que el estudiante gana en Órbita Virtual.
 *
 * Los archivos WebP viven en `public/aula/banners/<slug>/` y `public/aula/emblemas/<slug>/`
 * (recursos institucionales, nunca datos de estudiantes). Las fuentes SVG y el generador
 * están en `scripts/aula-art/` y leen este mismo catálogo con
 * `node scripts/aula-art/generate.ts`.
 *
 * Solo usa sintaxis TypeScript "borrable" para que Node pueda ejecutarlo sin compilar.
 */

export type DoodleSubjectCode =
  | "MATE"
  | "PCOG"
  | "CNAT"
  | "PEXP"
  | "FISI"
  | "QUIM"
  | "LENG"
  | "PCOM"
  | "INGL"
  | "SOCI"
  | "FILO"
  | "RELI"
  | "TECN"
  | "INGE"
  | "ARTE"
  | "PEST"
  | "EDFI"
  | "PCOR"
  | "PSOC"
  | "ETIC";

export interface DoodleBannerVariant {
  /** 1, 2 o 3. */
  n: 1 | 2 | 3;
  /** Nombre del color de fondo, para el selector del docente. */
  colorName: string;
  /** Color sólido de fondo (también es el color de respaldo mientras carga la imagen). */
  background: string;
}

export interface DoodleSubjectArt {
  code: DoodleSubjectCode;
  slug: string;
  /** Nombre oficial de la asignatura (tabla `subjects`). */
  subjectName: string;
  /** Nombre corto para el selector. */
  shortName: string;
  banners: readonly [DoodleBannerVariant, DoodleBannerVariant, DoodleBannerVariant];
  /** Nombres de los 3 emblemas: [exploración, constancia, maestría]. */
  emblemNames: readonly [string, string, string];
}

const YELLOW = "#FFC93C";
const ORANGE = "#FF9F43";
const RED = "#E5484D";
const CELESTE = "#7CC8F5";
const GREEN = "#86D47A";
const PINK = "#FF9CC2";
const LILAC = "#B9A2F7";
const TEAL = "#46CDBF";
const BLUE = "#4A8FF0";
const CORAL = "#FF7A5C";
const MINT = "#9BE3C4";
const SAND = "#FFD99A";

const v = (n: 1 | 2 | 3, colorName: string, background: string): DoodleBannerVariant => ({ n, colorName, background });

export const DOODLE_SUBJECTS: readonly DoodleSubjectArt[] = [
  {
    code: "MATE",
    slug: "matematicas",
    subjectName: "Matemáticas",
    shortName: "Matemáticas",
    banners: [v(1, "Amarillo", YELLOW), v(2, "Rojo", RED), v(3, "Celeste", CELESTE)],
    emblemNames: ["Chispa numérica", "Racha de cálculo", "Mente infinita"],
  },
  {
    code: "PCOG",
    slug: "dimension-cognitiva",
    subjectName: "Dimensión Cognitiva",
    shortName: "Cognitiva",
    banners: [v(1, "Naranja", ORANGE), v(2, "Celeste", CELESTE), v(3, "Lila", LILAC)],
    emblemNames: ["Ojos curiosos", "Manos que cuentan", "Gran rompecabezas"],
  },
  {
    code: "CNAT",
    slug: "ciencias-naturales",
    subjectName: "Ciencias Naturales y Educación Ambiental",
    shortName: "Ciencias Naturales",
    banners: [v(1, "Verde", GREEN), v(2, "Celeste", CELESTE), v(3, "Amarillo", YELLOW)],
    emblemNames: ["Lupa curiosa", "Huella verde", "Alma científica"],
  },
  {
    code: "PEXP",
    slug: "exploracion-del-medio",
    subjectName: "Exploración del Medio",
    shortName: "Exploración del Medio",
    banners: [v(1, "Menta", MINT), v(2, "Amarillo", YELLOW), v(3, "Celeste", CELESTE)],
    emblemNames: ["Semilla curiosa", "Jardín que crece", "Amistad con la naturaleza"],
  },
  {
    code: "FISI",
    slug: "fisica",
    subjectName: "Física",
    shortName: "Física",
    banners: [v(1, "Azul", BLUE), v(2, "Naranja", ORANGE), v(3, "Lila", LILAC)],
    emblemNames: ["Primer impulso", "Energía constante", "Órbita perfecta"],
  },
  {
    code: "QUIM",
    slug: "quimica",
    subjectName: "Química",
    shortName: "Química",
    banners: [v(1, "Turquesa", TEAL), v(2, "Rosado", PINK), v(3, "Amarillo", YELLOW)],
    emblemNames: ["Primera reacción", "Mezcla constante", "Fórmula maestra"],
  },
  {
    code: "LENG",
    slug: "lengua-castellana",
    subjectName: "Lengua Castellana",
    shortName: "Lengua Castellana",
    banners: [v(1, "Rojo", RED), v(2, "Arena", SAND), v(3, "Celeste", CELESTE)],
    emblemNames: ["Primera página", "Pluma constante", "Voz de las letras"],
  },
  {
    code: "PCOM",
    slug: "dimension-comunicativa",
    subjectName: "Dimensión Comunicativa",
    shortName: "Comunicativa",
    banners: [v(1, "Rosado", PINK), v(2, "Amarillo", YELLOW), v(3, "Menta", MINT)],
    emblemNames: ["Primeras palabras", "Cuentacuentos", "Estrella de las letras"],
  },
  {
    code: "INGL",
    slug: "ingles",
    subjectName: "Inglés",
    shortName: "Inglés",
    banners: [v(1, "Celeste", CELESTE), v(2, "Rojo", RED), v(3, "Amarillo", YELLOW)],
    emblemNames: ["Hello, world!", "Step by step", "Global voice"],
  },
  {
    code: "SOCI",
    slug: "ciencias-sociales",
    subjectName: "Ciencias Sociales",
    shortName: "Ciencias Sociales",
    banners: [v(1, "Naranja", ORANGE), v(2, "Verde", GREEN), v(3, "Arena", SAND)],
    emblemNames: ["Brújula curiosa", "Ruta del territorio", "Memoria muisca"],
  },
  {
    code: "FILO",
    slug: "filosofia",
    subjectName: "Filosofía",
    shortName: "Filosofía",
    banners: [v(1, "Lila", LILAC), v(2, "Arena", SAND), v(3, "Azul", BLUE)],
    emblemNames: ["Primera pregunta", "Diálogo constante", "Búho sabio"],
  },
  {
    code: "RELI",
    slug: "educacion-religiosa",
    subjectName: "Educación Religiosa",
    shortName: "Ed. Religiosa",
    banners: [v(1, "Celeste", CELESTE), v(2, "Arena", SAND), v(3, "Lila", LILAC)],
    emblemNames: ["Luz que inicia", "Camino sereno", "Corazón en paz"],
  },
  {
    code: "TECN",
    slug: "tecnologia-informatica",
    subjectName: "Tecnología e Informática",
    shortName: "Tecnología",
    banners: [v(1, "Lila", LILAC), v(2, "Turquesa", TEAL), v(3, "Naranja", ORANGE)],
    emblemNames: ["Primer clic", "Código constante", "Mente digital"],
  },
  {
    code: "INGE",
    slug: "ingenieria-stheami",
    subjectName: "Ingeniería y Proyectos STHEAMI",
    shortName: "Ingeniería STHEAMI",
    banners: [v(1, "Verde", GREEN), v(2, "Amarillo", YELLOW), v(3, "Azul", BLUE)],
    emblemNames: ["Primer prototipo", "Engranaje constante", "Gran ingeniería"],
  },
  {
    code: "ARTE",
    slug: "artistica-musica",
    subjectName: "Educación Artística y Música",
    shortName: "Artística y Música",
    banners: [v(1, "Rosado", PINK), v(2, "Celeste", CELESTE), v(3, "Coral", CORAL)],
    emblemNames: ["Primer trazo", "Ritmo constante", "Obra maestra"],
  },
  {
    code: "PEST",
    slug: "dimension-estetica",
    subjectName: "Dimensión Estética",
    shortName: "Estética",
    banners: [v(1, "Amarillo", YELLOW), v(2, "Lila", LILAC), v(3, "Turquesa", TEAL)],
    emblemNames: ["Manitas de color", "Arcoíris creativo", "Pequeña obra de arte"],
  },
  {
    code: "EDFI",
    slug: "educacion-fisica",
    subjectName: "Educación Física, Recreación y Deportes",
    shortName: "Educación Física",
    banners: [v(1, "Verde", GREEN), v(2, "Rojo", RED), v(3, "Celeste", CELESTE)],
    emblemNames: ["Calentamiento", "Juego limpio", "Espíritu campeón"],
  },
  {
    code: "PCOR",
    slug: "dimension-corporal",
    subjectName: "Dimensión Corporal",
    shortName: "Corporal",
    banners: [v(1, "Coral", CORAL), v(2, "Menta", MINT), v(3, "Amarillo", YELLOW)],
    emblemNames: ["Saltos alegres", "Cuerpo en movimiento", "Energía campeona"],
  },
  {
    code: "PSOC",
    slug: "dimension-socioafectiva",
    subjectName: "Dimensión Socioafectiva",
    shortName: "Socioafectiva",
    banners: [v(1, "Rosado", PINK), v(2, "Celeste", CELESTE), v(3, "Arena", SAND)],
    emblemNames: ["Sonrisa amiga", "Abrazo compartido", "Corazón de grupo"],
  },
  {
    code: "ETIC",
    slug: "etica-valores",
    subjectName: "Ética y Valores Humanos",
    shortName: "Ética y Valores",
    banners: [v(1, "Turquesa", TEAL), v(2, "Coral", CORAL), v(3, "Lila", LILAC)],
    emblemNames: ["Primer valor", "Palabra que cumple", "Brújula ética"],
  },
];

/* ---------------------------------------------------------------------------
   Portadas ilustradas
   --------------------------------------------------------------------------- */

/** Tamaño nativo de cada portada WebP (y su miniatura para el selector). */
export const DOODLE_BANNER_SIZE = { width: 1600, height: 400 } as const;
export const DOODLE_BANNER_THUMB_SIZE = { width: 400, height: 100 } as const;

export type DoodleBannerKey = `doodle-${Lowercase<DoodleSubjectCode>}-${1 | 2 | 3}`;

export interface DoodleBanner {
  key: DoodleBannerKey;
  code: DoodleSubjectCode;
  slug: string;
  subjectName: string;
  label: string;
  colorName: string;
  background: string;
  src: string;
  thumbSrc: string;
}

export function doodleBannerKey(code: DoodleSubjectCode, n: 1 | 2 | 3): DoodleBannerKey {
  return `doodle-${code.toLowerCase() as Lowercase<DoodleSubjectCode>}-${n}`;
}

export const DOODLE_BANNERS: readonly DoodleBanner[] = DOODLE_SUBJECTS.flatMap((s) =>
  s.banners.map((b) => ({
    key: doodleBannerKey(s.code, b.n),
    code: s.code,
    slug: s.slug,
    subjectName: s.subjectName,
    label: `${s.shortName} · ${b.colorName}`,
    colorName: b.colorName,
    background: b.background,
    src: `/aula/banners/${s.slug}/doodle-${b.n}.webp`,
    thumbSrc: `/aula/banners/${s.slug}/doodle-${b.n}-mini.webp`,
  })),
);

export const DOODLE_BANNER_KEYS = DOODLE_BANNERS.map((b) => b.key);

const BANNER_BY_KEY = new Map<string, DoodleBanner>(DOODLE_BANNERS.map((b) => [b.key, b]));

export function getDoodleBanner(key: string): DoodleBanner | null {
  return BANNER_BY_KEY.get(key) ?? null;
}

/* ---------------------------------------------------------------------------
   Materia ⇄ arte
   --------------------------------------------------------------------------- */

function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

const SUBJECT_BY_NAME = new Map(DOODLE_SUBJECTS.map((s) => [fold(s.subjectName), s]));
const SUBJECT_BY_CODE = new Map(DOODLE_SUBJECTS.map((s) => [s.code as string, s]));

/** Encuentra el arte de una materia por código (`MATE`) o por nombre oficial. */
export function findDoodleSubject(query: { code?: string | null; name?: string | null }): DoodleSubjectArt | null {
  if (query.code) {
    const byCode = SUBJECT_BY_CODE.get(query.code.toUpperCase());
    if (byCode) return byCode;
  }
  if (query.name) return SUBJECT_BY_NAME.get(fold(query.name)) ?? null;
  return null;
}

/* ---------------------------------------------------------------------------
   Emblemas por materia
   --------------------------------------------------------------------------- */

export const EMBLEM_TIERS = ["explora", "constancia", "maestria"] as const;
export type EmblemTier = (typeof EMBLEM_TIERS)[number];

/** Tamaño nativo del WebP de cada emblema (fondo transparente). */
export const EMBLEM_SIZE = 256;

export function emblemSrc(slug: string, tier: EmblemTier): string {
  return `/aula/emblemas/${slug}/${tier}.webp`;
}
