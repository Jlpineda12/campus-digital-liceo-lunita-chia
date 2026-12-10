import type { SimatDataInput } from "./simat";
import { departmentCode, resolveMunicipality, type PlaceResolution } from "./divipola";

/**
 * Archivo plano del SIMAT para colegios privados: ANEXO 5A ("matrícula privada
 * niño por niño", Res. MEN 166 de 2003 y Directiva Ministerial 11 de 2008).
 *
 * Estructura: plantilla "VALIDACIONES ANEXO 5A" del MEN (50 variables en este
 * orden) y la ayuda vigente del SIMAT 7.0.14.10 (ago. 2026): CSV separado por
 * punto y coma, sin encabezado, comprimido en .zip y cargado en
 * Administración → Cargue de datos → Anexo 5A.
 *
 * Para privados, la Directiva 11 pide solo identificación, nacimiento,
 * residencia, zona, carácter/especialidad de la media, estrato/Sisbén, grado,
 * grupo, metodología y (para nuevos) situación del año anterior. El resto va
 * con "No aplica"/"No reporta"/"N"/"0": por eso no se reportan dirección ni
 * teléfono (no se entregan datos de contacto de menores).
 *
 * Archivo puro: lo usan la ruta de descarga, el panel de Secretaría y las pruebas.
 */

export interface SimatInstitution {
  /** Código DANE del establecimiento (12 dígitos). */
  daneCode: string;
  /** Municipio del establecimiento en DIVIPOLA (5 dígitos: 25175 = Chía). */
  municipalityCode: string;
  /** Consecutivo de la sede en el DUE (14 dígitos). */
  sedeConsecutive: string;
  /** 1 Completa, 2 Mañana, 3 Tarde, 4 Nocturna, 5 Fin de semana. */
  shiftCode: string;
  /** 1 Educación tradicional. */
  methodologyCode: string;
}

export interface SimatRecordInput extends SimatDataInput {
  status: string;
  applicationType: "NEW" | "RENEWAL";
  gradeSimatCode: string;
  groupName: string | null;
  /** Grado del año anterior en el Campus (renovaciones), para calcular repitencia. */
  previousGradeCode: string | null;
  docIssuePlace: string | null;
  conflictVictimType: string | null;
  displacementPlace: string | null;
  indigenousPeopleCode: string | null;
  /** Ajuste manual de Secretaría: "S" / "N" (vacío = automático). */
  simatRepeating: string | null;
  /** Ajuste manual: 0 No estudió, 1 Aprobó, 2 Reprobó (vacío = automático). */
  simatPrevYearStatus: string | null;
}

export interface SimatIssue {
  field: string;
  message: string;
}

export interface SimatRecord {
  values: string[];
  errors: SimatIssue[];
  warnings: SimatIssue[];
}

/** Orden oficial de las 50 variables del Anexo 5A. */
export const ANEXO_5A_COLUMNS = [
  "AÑO_INF",
  "MUN_CODIGO",
  "CODIGO_DANE",
  "CODIGO_DANE_SEDE",
  "CONS_SEDE",
  "TIPO_DOCUMENTO",
  "NRO_DOCUMENTO",
  "EXP_DEPTO",
  "EXP_MUN",
  "APELLIDO1",
  "APELLIDO2",
  "NOMBRE1",
  "NOMBRE2",
  "DIRECCION_RESIDENCIA",
  "TEL",
  "RES_DEPTO",
  "RES_MUN",
  "ESTRATO",
  "SISBEN",
  "FECHA_NACIMIENTO",
  "NAC_DEPTO",
  "NAC_MUN",
  "GENERO",
  "POB_VICT_CONF",
  "DPTO_EXP",
  "MUN_EXP",
  "PROVIENE_SECTOR_PRIV",
  "PROVIENE_OTRO_MUN",
  "TIPO_DISCAPACIDAD",
  "CAP_EXC",
  "ETNIA",
  "RES",
  "INS_FAMILIAR",
  "TIPO_JORNADA",
  "CARACTER",
  "ESPECIALIDAD",
  "GRADO",
  "GRUPO",
  "METODOLOGIA",
  "SUBSIDIADO",
  "REPITENTE",
  "NUEVO",
  "SIT_ACAD_ANO_ANT",
  "CON_ALUM_ANO_ANT",
  "FUE_RECU",
  "ZON_ALU",
  "CAB_FAMILIA",
  "BEN_MAD_FLIA",
  "BEN_VET_FP",
  "BEN_HER_NAC",
] as const;
export type Anexo5AColumn = (typeof ANEXO_5A_COLUMNS)[number];

/** Tipos de documento del SIMAT. PPT y pasaporte no tienen código en el Anexo 5A. */
const DOC_TYPE_CODES: Record<string, string> = { CC: "1", TI: "2", CE: "3", RC: "5", NUIP: "7" };

/** Pueblos indígenas del SIMAT (variable ETNIA). 200 Negritudes y 400 Rom se asignan aparte. */
export const INDIGENOUS_PEOPLES: ReadonlyArray<readonly [string, string]> = [
  ["46", "Muisca"], ["01", "Achagua"], ["02", "Amorúa"], ["03", "Andoque"], ["04", "Arhuaco (IJKA)"], ["05", "Awá"],
  ["06", "Barea"], ["07", "Barasana"], ["08", "Barí (Motilón)"], ["09", "Betoye"], ["10", "Bora"], ["11", "Cabiyarí"],
  ["12", "Carapana"], ["13", "Carijona"], ["14", "Chimila"], ["15", "Chiricoa"], ["16", "Cocama"], ["17", "Coconuco"],
  ["18", "Cofán"], ["19", "Pijao"], ["20", "Cubeo"], ["21", "Cuiba"], ["22", "Curripaco"], ["23", "Desano"],
  ["24", "Dujos"], ["26", "Emberá Katío"], ["27", "Emberá Chamí"], ["28", "Eperara Siapidara"], ["29", "Guambiano (Misak)"],
  ["30", "Guanaca"], ["31", "Guayabero"], ["33", "Hitnú"], ["34", "Inga"], ["35", "Kamëntsá"], ["36", "Kogui"],
  ["37", "Koreguaje"], ["38", "Letuama"], ["39", "Makaguaje"], ["40", "Nukak"], ["41", "Makuna"], ["42", "Masiguare"],
  ["43", "Matapí"], ["44", "Miraña"], ["45", "Muinane"], ["47", "Nonuya"], ["48", "Ocaina"], ["49", "Nasa (Páez)"],
  ["50", "Pastos"], ["51", "Piapoco"], ["52", "Piaroa"], ["53", "Piratapuyo"], ["54", "Pisamira"], ["55", "Puinave"],
  ["56", "Sáliba"], ["57", "Sikuani"], ["58", "Siona"], ["59", "Siriano"], ["60", "Tsiripu"], ["61", "Taiwano"],
  ["62", "Tanimuka"], ["63", "Tariano"], ["64", "Tatuyo"], ["65", "Tikuna"], ["66", "Totoró"], ["67", "Tukano"],
  ["68", "Tule (Kuna)"], ["69", "Tuyuka"], ["70", "U'wa (Tunebo)"], ["71", "Wanano"], ["72", "Wayuu"], ["73", "Witoto"],
  ["74", "Wiwa"], ["75", "Wounaan"], ["76", "Yagua"], ["77", "Yanacona"], ["78", "Yauna"], ["79", "Yukuna"],
  ["80", "Yukpa"], ["81", "Yurí"], ["82", "Yurutí"], ["83", "Zenú"], ["84", "Quillacinga"],
];
const INDIGENOUS_CODES = new Set(INDIGENOUS_PEOPLES.map(([c]) => c));

export const VICTIM_TYPES: ReadonlyArray<readonly [string, string]> = [
  ["1", "En situación de desplazamiento"],
  ["2", "Desvinculado de grupos armados"],
  ["3", "Hijo(a) de adultos desmovilizados"],
];

/**
 * Discapacidad del Campus (Res. MinSalud 113 de 2020) → código del Anexo 5A.
 * Las categorías no coinciden una a una: si hay discapacidad se pide confirmarla.
 */
const DISABILITY_CODES: Record<string, string> = {
  NINGUNA: "99",
  NO_INFORMA: "99",
  AUDITIVA: "2",
  VISUAL: "3",
  FISICA: "6",
  INTELECTUAL: "8",
  SORDOCEGUERA: "10",
  MULTIPLE: "10",
  PSICOSOCIAL: "10",
};

const SISBEN_CODES: Record<string, string> = { NO_TIENE: "9", A: "1", B: "2", C: "3", D: "4" };

/** Partículas que forman parte del primer apellido ("De la Cruz", "Del Río", "San Martín"). */
const SURNAME_PARTICLES = new Set(["DE", "DEL", "LA", "LAS", "LOS", "SAN", "SANTA", "VAN", "VON", "DA", "DI", "MC"]);

const LETTERS = /^[A-ZÁÉÍÓÚÜÑ ]+$/;

export function cleanName(value: string): string {
  return value.normalize("NFC").toUpperCase().replace(/\s+/g, " ").trim();
}

/** "De la Cruz Pérez" → ["DE LA CRUZ", "PÉREZ"]; "Torres Méndez" → ["TORRES", "MÉNDEZ"]. */
export function splitSurnames(full: string): { first: string; second: string; ambiguous: boolean } {
  const tokens = cleanName(full).split(" ").filter(Boolean);
  const first: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    first.push(t);
    i++;
    if (!SURNAME_PARTICLES.has(t)) break;
  }
  const rest = tokens.slice(i);
  const restCore = rest.filter((t) => !SURNAME_PARTICLES.has(t));
  return { first: first.join(" "), second: rest.join(" "), ambiguous: restCore.length > 1 };
}

/** "María de los Ángeles" → ["MARÍA", "DE LOS ÁNGELES"]. */
export function splitGivenNames(full: string): { first: string; second: string } {
  const tokens = cleanName(full).split(" ").filter(Boolean);
  return { first: tokens[0] ?? "", second: tokens.slice(1).join(" ") };
}

/** Edad en años cumplidos al 31 de marzo del año lectivo (calendario A). */
export function ageAtCutoff(birthIso: string, year: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthIso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let age = year - y;
  if (mo > 3 || (mo === 3 && d > 31)) age -= 1;
  return age;
}

export function formatSimatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Grupo del SIMAT: "7A" → "A"; "Prejardín A" → "A"; "601" → "01". */
export function simatGroupCode(groupName: string | null): string | null {
  if (!groupName) return null;
  const name = cleanName(groupName);
  const letter = /([A-Z])$/.exec(name.replace(/[ÁÉÍÓÚ]$/, ""));
  if (letter && /\s|\d/.test(name)) return letter[1]!;
  const digits = /(\d{1,2})$/.exec(name);
  if (digits && name.length >= 3) return digits[1]!.padStart(2, "0");
  return null;
}

function docIssues(type: string, number: string, birthIso: string | null, age: number | null): string | null {
  switch (type) {
    case "TI":
      if (!/^\d{10,11}$/.test(number)) return "La tarjeta de identidad debe tener 10 u 11 dígitos.";
      if (number.length === 11 && birthIso) {
        const [y, m, d] = birthIso.split("-");
        if (number.slice(0, 6) !== `${y!.slice(2)}${m}${d}`) {
          return "Los 6 primeros dígitos de la tarjeta de identidad (aammdd) no coinciden con la fecha de nacimiento.";
        }
      }
      return null;
    case "RC":
      return /^(\d{8}|\d{10}|\d{11})$/.test(number) ? null : "El registro civil debe tener 8, 10 u 11 dígitos.";
    case "NUIP":
      return /^\d{10,11}$/.test(number) ? null : "El NUIP debe tener 10 u 11 dígitos.";
    case "CC":
      if (!/^\d{3,10}$/.test(number)) return "La cédula debe tener entre 3 y 10 dígitos.";
      if (age !== null && age < 18) return "El SIMAT solo acepta cédula de ciudadanía a mayores de 18 años: usa TI o RC.";
      return null;
    case "CE":
      return /^[A-Z0-9]{7,12}$/.test(number) ? null : "La cédula de extranjería debe tener entre 7 y 12 letras o números.";
    default:
      return null;
  }
}

function place(res: PlaceResolution): { dept: string; mun: string } {
  return res.ok ? { dept: res.code.slice(0, 2), mun: res.code.slice(2) } : { dept: "", mun: "" };
}

function placeError(res: PlaceResolution, what: string): string {
  if (res.ok) return "";
  if (res.reason === "EMPTY") return `Falta el ${what}.`;
  if (res.reason === "AMBIGUOUS") return `El ${what} existe en varios departamentos (${res.candidates.slice(0, 3).join("; ")}): escribe "Municipio, Departamento".`;
  return `No se reconoce el ${what} en la DIVIPOLA del DANE: revisa la ortografía o escribe "Municipio, Departamento".`;
}

/** Quita lo que rompería el CSV (separador, comillas, saltos de línea). */
export function csvSafe(value: string): string {
  return value.replace(/[;"\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Construye la fila del Anexo 5A de un estudiante y reporta lo que el SIMAT
 * rechazaría (errores) o lo que conviene revisar (advertencias).
 */
export function buildAnexo5ARecord(r: SimatRecordInput, year: number, inst: SimatInstitution): SimatRecord {
  const errors: SimatIssue[] = [];
  const warnings: SimatIssue[] = [];
  const err = (field: string, message: string) => errors.push({ field, message });
  const warn = (field: string, message: string) => warnings.push({ field, message });

  if (r.status !== "ENROLLED") err("Matrícula", "La matrícula aún no está formalizada.");

  // Documento
  const docCode = DOC_TYPE_CODES[r.studentDocType] ?? "";
  const docNumber = r.studentDocNumber.toUpperCase().replace(/[\s.\-,]/g, "");
  const age = r.studentBirthDate ? ageAtCutoff(r.studentBirthDate, year) : null;
  if (!docCode) {
    err("Documento", `El Anexo 5A no tiene código para ${r.studentDocType === "PPT" ? "PPT" : "pasaporte"}: confirma con la Secretaría de Educación cómo registrarlo (número establecido por la Secretaría, NES).`);
  } else {
    const problem = docIssues(r.studentDocType, docNumber, r.studentBirthDate, age);
    if (problem) err("Documento", problem);
  }

  // Nombres
  const last = splitSurnames(r.studentLastName);
  const given = splitGivenNames(r.studentFirstName);
  if (!last.first) err("Apellidos", "Falta el primer apellido.");
  if (!given.first) err("Nombres", "Falta el primer nombre.");
  for (const [field, v] of [["Apellidos", `${last.first} ${last.second}`], ["Nombres", `${given.first} ${given.second}`]] as const) {
    if (v.trim() && !LETTERS.test(v.trim())) err(field, "Solo se aceptan letras y espacios (sin números, puntos ni apóstrofos).");
  }
  if (last.ambiguous) warn("Apellidos", `Revisa la división de apellidos: «${last.first}» / «${last.second}».`);
  if (!last.second) warn("Apellidos", "Solo tiene un apellido: confírmalo con el documento.");

  // Nacimiento
  if (!r.studentBirthDate) err("Fecha de nacimiento", "Falta la fecha de nacimiento.");
  else if (age === null) err("Fecha de nacimiento", "Fecha de nacimiento inválida.");
  else if (age < 3 || age > 99) err("Fecha de nacimiento", `Edad fuera del rango del SIMAT (3 a 99 años al 31 de marzo): ${age}.`);
  const grade = Number(r.gradeSimatCode);
  if (age !== null && Number.isFinite(grade)) {
    const expected = grade + 5;
    if (age < expected || age > expected + 2) {
      warn("Grado", `Edad de ${age} años al 31 de marzo para grado ${r.gradeSimatCode} (lo usual son ${expected} a ${expected + 2}): el SIMAT puede generar alerta.`);
    }
  }
  if (!r.studentSex) err("Sexo", "Falta el sexo.");

  const bornInColombia = !r.birthCountry || r.birthCountry.toUpperCase() === "COLOMBIA";
  const birth = bornInColombia ? resolveMunicipality(r.birthMunicipality, r.birthDepartment) : null;
  if (birth && !birth.ok) err("Lugar de nacimiento", placeError(birth, "municipio de nacimiento"));
  if (!bornInColombia && r.studentDocType !== "CE") {
    err("Lugar de nacimiento", "El SIMAT solo deja vacío el lugar de nacimiento con cédula de extranjería: confirma el documento.");
  }

  // Expedición del documento
  let issue = resolveMunicipality(r.docIssuePlace);
  if (!issue.ok && issue.reason === "EMPTY" && birth?.ok) {
    issue = birth;
    warn("Expedición", "Sin lugar de expedición: se usa el municipio de nacimiento. Confírmalo con el documento.");
  } else if (!issue.ok) {
    err("Expedición", placeError(issue, "lugar de expedición del documento"));
  }

  // Residencia
  const residence = resolveMunicipality(r.residenceMunicipality);
  if (!residence.ok) err("Residencia", placeError(residence, "municipio de residencia"));
  if (!r.residenceZone) err("Zona", "Falta la zona (urbana o rural).");
  if (!r.socioeconomicStratum) err("Estrato", "Falta el estrato.");
  const sisben = r.sisbenGroup ? SISBEN_CODES[r.sisbenGroup] : undefined;
  if (!sisben) err("Sisbén", "Falta el Sisbén (o «No tiene encuesta»).");
  else if (sisben !== "9") warn("Sisbén", `Sisbén IV grupo ${r.sisbenGroup} se reporta como ${sisben}: confirma la equivalencia en el SIMAT.`);

  // Caracterización
  let ethnic = "00";
  switch (r.ethnicGroup) {
    case "AFROCOLOMBIANO":
    case "RAIZAL":
    case "PALENQUERO":
      ethnic = "200";
      break;
    case "ROM":
      ethnic = "400";
      break;
    case "INDIGENA":
      if (r.indigenousPeopleCode && INDIGENOUS_CODES.has(r.indigenousPeopleCode)) ethnic = r.indigenousPeopleCode;
      else err("Etnia", "Indica el pueblo indígena (el SIMAT lo pide por código).");
      break;
    case null:
    case undefined:
      err("Etnia", "Falta el grupo étnico (o «Prefiero no informar»).");
  }
  const disability = r.disabilityType ? DISABILITY_CODES[r.disabilityType] : undefined;
  if (!disability) err("Discapacidad", "Falta la discapacidad (o «Ninguna»).");
  else if (disability !== "99") warn("Discapacidad", "Confirma la categoría de discapacidad en el SIMAT: sus códigos no coinciden uno a uno con los del Campus.");

  let victim = "9";
  let expelled = { dept: "", mun: "" };
  if (!r.conflictVictim) err("Víctima", "Falta indicar si es víctima del conflicto.");
  if (r.conflictVictim === "SI") {
    if (!r.conflictVictimType || !VICTIM_TYPES.some(([c]) => c === r.conflictVictimType)) {
      err("Víctima", "Indica el tipo de población víctima del conflicto.");
    } else {
      victim = r.conflictVictimType;
      if (victim === "1") {
        const exp = resolveMunicipality(r.displacementPlace);
        if (!exp.ok) err("Víctima", placeError(exp, "municipio expulsor (último lugar de desplazamiento)"));
        expelled = place(exp);
      }
    }
  }

  // Matrícula
  const group = simatGroupCode(r.groupName);
  if (!group) err("Grupo", r.groupName ? `No se reconoce el grupo «${r.groupName}» (ej. 7A → A).` : "Asigna el grupo al formalizar la matrícula.");
  const media = grade === 10 || grade === 11;
  const isNew = r.applicationType === "NEW";
  const autoRepeating = !isNew && r.previousGradeCode !== null && r.previousGradeCode === r.gradeSimatCode;
  const repeating = r.simatRepeating === "S" || r.simatRepeating === "N" ? r.simatRepeating : autoRepeating ? "S" : "N";
  const prevStatus = r.simatPrevYearStatus && ["0", "1", "2"].includes(r.simatPrevYearStatus)
    ? r.simatPrevYearStatus
    : repeating === "S"
      ? "2"
      : "1";
  if (isNew && !r.simatPrevYearStatus) warn("Año anterior", "Estudiante nuevo: se reporta que aprobó el año anterior. Ajústalo si no estudió o reprobó.");

  const inst2 = inst.municipalityCode.slice(2);
  const values: Record<Anexo5AColumn, string> = {
    AÑO_INF: String(year),
    MUN_CODIGO: inst2,
    CODIGO_DANE: inst.daneCode,
    CODIGO_DANE_SEDE: inst.daneCode,
    CONS_SEDE: inst.sedeConsecutive,
    TIPO_DOCUMENTO: docCode,
    NRO_DOCUMENTO: docNumber,
    EXP_DEPTO: place(issue).dept,
    EXP_MUN: place(issue).mun,
    APELLIDO1: last.first,
    APELLIDO2: last.second,
    NOMBRE1: given.first,
    NOMBRE2: given.second,
    // Directiva 11/2008: los privados no reportan datos de contacto.
    DIRECCION_RESIDENCIA: "NO REPORTA",
    TEL: "0",
    RES_DEPTO: place(residence).dept,
    RES_MUN: place(residence).mun,
    ESTRATO: r.socioeconomicStratum ? String(r.socioeconomicStratum) : "",
    SISBEN: sisben ?? "",
    FECHA_NACIMIENTO: r.studentBirthDate ? formatSimatDate(r.studentBirthDate) : "",
    NAC_DEPTO: birth ? place(birth).dept : "",
    NAC_MUN: birth ? place(birth).mun : "",
    GENERO: r.studentSex ?? "",
    POB_VICT_CONF: victim,
    DPTO_EXP: expelled.dept,
    MUN_EXP: expelled.mun,
    PROVIENE_SECTOR_PRIV: "N",
    PROVIENE_OTRO_MUN: "N",
    TIPO_DISCAPACIDAD: disability ?? "",
    CAP_EXC: "9",
    ETNIA: ethnic,
    RES: "000",
    INS_FAMILIAR: "NO APLICA",
    TIPO_JORNADA: inst.shiftCode,
    CARACTER: media ? "1" : "0",
    ESPECIALIDAD: media ? "05" : "00",
    GRADO: r.gradeSimatCode,
    GRUPO: group ?? "",
    METODOLOGIA: inst.methodologyCode,
    SUBSIDIADO: "N",
    REPITENTE: repeating,
    NUEVO: isNew ? "S" : "N",
    SIT_ACAD_ANO_ANT: prevStatus,
    CON_ALUM_ANO_ANT: "9",
    FUE_RECU: "6",
    ZON_ALU: r.residenceZone === "RURAL" ? "2" : r.residenceZone === "URBANA" ? "1" : "",
    CAB_FAMILIA: "N",
    BEN_MAD_FLIA: "N",
    BEN_VET_FP: "N",
    BEN_HER_NAC: "N",
  };

  return { values: ANEXO_5A_COLUMNS.map((c) => csvSafe(values[c])), errors, warnings };
}

/** Marca documentos repetidos dentro del mismo lote (el SIMAT los rechaza). */
export function markDuplicates(records: Array<{ record: SimatRecord }>): void {
  const docIdx = ANEXO_5A_COLUMNS.indexOf("NRO_DOCUMENTO");
  const typeIdx = ANEXO_5A_COLUMNS.indexOf("TIPO_DOCUMENTO");
  const seen = new Map<string, number>();
  for (const { record } of records) {
    const key = `${record.values[typeIdx]}-${record.values[docIdx]}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const { record } of records) {
    const key = `${record.values[typeIdx]}-${record.values[docIdx]}`;
    if ((seen.get(key) ?? 0) > 1) record.errors.push({ field: "Documento", message: "Documento repetido en otra matrícula del mismo año." });
  }
}

/** CSV del Anexo 5A: sin encabezado, punto y coma, fin de línea CRLF. */
export function anexo5ACsv(rows: string[][]): string {
  return rows.map((r) => r.join(";")).join("\r\n") + "\r\n";
}

/**
 * Codifica en Windows-1252/ISO-8859-1 (lo que espera el SIMAT al leer el CSV):
 * tildes y Ñ se conservan; cualquier otro carácter se aproxima sin tilde.
 */
export function encodeLatin1(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code > 0xff) {
      const plain = text[i]!.normalize("NFD").replace(/[̀-ͯ]/g, "");
      code = plain.charCodeAt(0) <= 0xff ? plain.charCodeAt(0) : 0x3f;
    }
    out[i] = code;
  }
  return out;
}

export function anexo5AFileName(daneCode: string, year: number, now = new Date()): string {
  const stamp = now.toLocaleDateString("en-CA", { timeZone: "America/Bogota" }).replace(/-/g, "");
  return `ANEXO5A_${daneCode}_${year}_${stamp}`;
}

export { departmentCode };
