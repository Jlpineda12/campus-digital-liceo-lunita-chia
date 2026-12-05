/**
 * Registro de estudiantes en el SIMAT (Sistema Integrado de Matrícula del MEN).
 * Archivo puro: formulario, panel de Secretaría, exportación y pruebas.
 *
 * Marco: los colegios privados deben reportar su matrícula en el SIMAT y
 * responden por la veracidad y oportunidad de la información (proceso de
 * gestión de la cobertura, Res. MEN 5862 de 2024, que derogó la 7797 de 2015).
 * El cronograma lo fija cada entidad territorial certificada (en Chía, la
 * Secretaría de Educación municipal); históricamente, calendario A reporta
 * entre la 1.ª semana de diciembre y la 4.ª de febrero, y el MEN hace corte
 * de seguimiento el 31 de marzo.
 *
 * La planilla que genera el Campus es de APOYO para el cargue: la estructura
 * oficial (anexo vigente) se valida en sistemamatriculas.gov.co.
 */

export const STUDENT_SEXES = ["M", "F"] as const;
export const SEX_LABELS: Record<(typeof STUDENT_SEXES)[number], string> = { M: "Masculino", F: "Femenino" };

export const RESIDENCE_ZONES = ["URBANA", "RURAL"] as const;
export const ZONE_LABELS: Record<(typeof RESIDENCE_ZONES)[number], string> = { URBANA: "Urbana", RURAL: "Rural" };

export const SISBEN_GROUPS = ["A", "B", "C", "D", "NO_TIENE"] as const;
export const SISBEN_LABELS: Record<(typeof SISBEN_GROUPS)[number], string> = {
  A: "Grupo A (pobreza extrema)",
  B: "Grupo B (pobreza moderada)",
  C: "Grupo C (vulnerable)",
  D: "Grupo D (no pobre ni vulnerable)",
  NO_TIENE: "No tiene encuesta Sisbén",
};

/** Dato sensible (Ley 1581): siempre se ofrece "No informa". */
export const ETHNIC_GROUPS = ["NINGUNO", "INDIGENA", "AFROCOLOMBIANO", "RAIZAL", "PALENQUERO", "ROM", "NO_INFORMA"] as const;
export const ETHNIC_LABELS: Record<(typeof ETHNIC_GROUPS)[number], string> = {
  NINGUNO: "No pertenece",
  INDIGENA: "Indígena",
  AFROCOLOMBIANO: "Negro, mulato, afrocolombiano o afrodescendiente",
  RAIZAL: "Raizal del Archipiélago de San Andrés",
  PALENQUERO: "Palenquero de San Basilio",
  ROM: "Rrom (gitano)",
  NO_INFORMA: "Prefiero no informar",
};

/** Categorías de discapacidad (Res. MinSalud 113 de 2020). Dato sensible. */
export const DISABILITY_TYPES = [
  "NINGUNA",
  "FISICA",
  "AUDITIVA",
  "VISUAL",
  "SORDOCEGUERA",
  "INTELECTUAL",
  "PSICOSOCIAL",
  "MULTIPLE",
  "NO_INFORMA",
] as const;
export const DISABILITY_LABELS: Record<(typeof DISABILITY_TYPES)[number], string> = {
  NINGUNA: "Ninguna",
  FISICA: "Física",
  AUDITIVA: "Auditiva",
  VISUAL: "Visual",
  SORDOCEGUERA: "Sordoceguera",
  INTELECTUAL: "Intelectual",
  PSICOSOCIAL: "Psicosocial (mental)",
  MULTIPLE: "Múltiple",
  NO_INFORMA: "Prefiero no informar",
};

export const VICTIM_OPTIONS = ["NO", "SI", "NO_INFORMA"] as const;
export const VICTIM_LABELS: Record<(typeof VICTIM_OPTIONS)[number], string> = {
  NO: "No",
  SI: "Sí",
  NO_INFORMA: "Prefiero no informar",
};

export const SIMAT_STATUS_META = {
  PENDING: { label: "Por registrar", tone: "orange" },
  REPORTED: { label: "Registrado en SIMAT", tone: "green" },
  OBSERVED: { label: "Con novedad", tone: "red" },
} as const;

export interface SimatDataInput {
  studentDocType: string;
  studentDocNumber: string;
  studentFirstName: string;
  studentLastName: string;
  studentBirthDate: string | null;
  studentSex: string | null;
  birthCountry: string | null;
  birthDepartment: string | null;
  birthMunicipality: string | null;
  residenceMunicipality: string | null;
  residenceZone: string | null;
  socioeconomicStratum: number | null;
  sisbenGroup: string | null;
  studentEps: string;
  studentBloodType: string;
  ethnicGroup: string | null;
  disabilityType: string | null;
  conflictVictim: string | null;
}

const isBlank = (v: string | null | undefined) => !v || v.trim().length === 0;

/** Campos que faltan para poder registrar al estudiante en el SIMAT. */
export function simatMissingFields(d: SimatDataInput): string[] {
  const missing: string[] = [];
  if (isBlank(d.studentDocNumber) || isBlank(d.studentDocType)) missing.push("Documento");
  if (isBlank(d.studentFirstName) || isBlank(d.studentLastName)) missing.push("Nombres y apellidos");
  if (!d.studentBirthDate) missing.push("Fecha de nacimiento");
  if (!d.studentSex) missing.push("Sexo");
  if (isBlank(d.birthCountry)) missing.push("País de nacimiento");
  else if (d.birthCountry?.toUpperCase() === "COLOMBIA" && (isBlank(d.birthDepartment) || isBlank(d.birthMunicipality))) {
    missing.push("Municipio de nacimiento");
  }
  if (isBlank(d.residenceMunicipality)) missing.push("Municipio de residencia");
  if (!d.residenceZone) missing.push("Zona");
  if (!d.socioeconomicStratum) missing.push("Estrato");
  if (!d.sisbenGroup) missing.push("Sisbén");
  if (isBlank(d.studentEps)) missing.push("EPS");
  if (isBlank(d.studentBloodType)) missing.push("RH");
  if (!d.ethnicGroup) missing.push("Etnia");
  if (!d.disabilityType) missing.push("Discapacidad");
  if (!d.conflictVictim) missing.push("Víctima del conflicto");
  return missing;
}

/** Ventana de reporte de referencia para calendario A (la confirma la ETC). */
export function simatWindow(targetYear: number): { opens: string; closes: string; menCut: string } {
  return {
    opens: `${targetYear - 1}-12-01`,
    closes: `${targetYear}-02-28`,
    menCut: `${targetYear}-03-31`,
  };
}

export const SIMAT_SHEET_HEADERS = [
  "TIPO_DOCUMENTO",
  "NUMERO_DOCUMENTO",
  "PRIMER_APELLIDO",
  "SEGUNDO_APELLIDO",
  "PRIMER_NOMBRE",
  "SEGUNDO_NOMBRE",
  "FECHA_NACIMIENTO",
  "SEXO",
  "PAIS_NACIMIENTO",
  "DEPARTAMENTO_NACIMIENTO",
  "MUNICIPIO_NACIMIENTO",
  "MUNICIPIO_RESIDENCIA",
  "ZONA",
  "DIRECCION",
  "TELEFONO",
  "ESTRATO",
  "SISBEN",
  "EPS",
  "TIPO_SANGRE",
  "ETNIA",
  "DISCAPACIDAD",
  "VICTIMA_CONFLICTO",
  "GRADO_SIMAT",
  "GRUPO",
  "JORNADA",
  "TIPO_MATRICULA",
  "COLEGIO_ANTERIOR",
  "ACUDIENTE",
  "DOCUMENTO_ACUDIENTE",
  "ESTADO_SIMAT",
] as const;

/** Divide "Torres Méndez" → ["Torres", "Méndez"] (el resto queda en el segundo). */
export function splitTwo(full: string): [string, string] {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

export interface SimatSheetInput extends SimatDataInput {
  address: string;
  guardianPhone: string;
  gradeSimatCode: string;
  groupName: string | null;
  applicationType: "NEW" | "RENEWAL";
  previousSchool: string;
  guardianName: string;
  guardianDocNumber: string;
  simatStatus: keyof typeof SIMAT_STATUS_META;
}

export function simatSheetRow(r: SimatSheetInput): string[] {
  const [ap1, ap2] = splitTwo(r.studentLastName);
  const [n1, n2] = splitTwo(r.studentFirstName);
  return [
    r.studentDocType,
    r.studentDocNumber,
    ap1,
    ap2,
    n1,
    n2,
    r.studentBirthDate ?? "",
    r.studentSex ?? "",
    r.birthCountry ?? "",
    r.birthDepartment ?? "",
    r.birthMunicipality ?? "",
    r.residenceMunicipality ?? "",
    r.residenceZone ?? "",
    r.address,
    r.guardianPhone,
    r.socioeconomicStratum ? String(r.socioeconomicStratum) : "",
    r.sisbenGroup ?? "",
    r.studentEps,
    r.studentBloodType,
    r.ethnicGroup ?? "",
    r.disabilityType ?? "",
    r.conflictVictim ?? "",
    r.gradeSimatCode,
    r.groupName ?? "",
    "UNICA",
    r.applicationType === "NEW" ? "NUEVO" : "ANTIGUO",
    r.previousSchool,
    r.guardianName,
    r.guardianDocNumber,
    SIMAT_STATUS_META[r.simatStatus].label,
  ];
}
