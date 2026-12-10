import { DIVIPOLA_DEPARTMENTS, DIVIPOLA_MUNICIPALITIES } from "./divipola-data";

/**
 * Convierte lugares escritos por las familias ("Chía", "Bogotá", "Zipaquirá,
 * Cundinamarca") en códigos DIVIPOLA del DANE, que es lo que exige el SIMAT.
 * Archivo puro: lo usan el exportador, el panel de Secretaría y las pruebas.
 */

/** Departamento de Chía: se prefiere cuando un nombre de municipio se repite en varios departamentos. */
const HOME_DEPARTMENT = "25";

export function normalizePlace(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\bD\.?\s*C\.?\b/g, "")
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nombres comunes que no coinciden con el nombre oficial del DANE. */
const ALIASES: Record<string, string> = {
  BOGOTA: "11001",
  "SANTA FE DE BOGOTA": "11001",
  "SANTAFE DE BOGOTA": "11001",
  CUCUTA: "54001",
  "SAN JOSE DE CUCUTA": "54001",
  CARTAGENA: "13001",
  "CARTAGENA DE INDIAS": "13001",
  "SANTA MARTA": "47001",
  "VILLA DE LEYVA": "15407",
  "SAN ANDRES": "88001",
  TUMACO: "52835",
  "MARIQUITA": "73443",
  "ESPINAL": "73268",
};

const DEPT_ALIASES: Record<string, string> = {
  BOGOTA: "11",
  "SAN ANDRES": "88",
  "SAN ANDRES Y PROVIDENCIA": "88",
  "VALLE": "76",
  "NORTE SANTANDER": "54",
  GUAJIRA: "44",
};

const deptByName = new Map<string, string>();
for (const [code, name] of DIVIPOLA_DEPARTMENTS) deptByName.set(normalizePlace(name), code);
for (const [alias, code] of Object.entries(DEPT_ALIASES)) deptByName.set(alias, code);

const deptName = new Map(DIVIPOLA_DEPARTMENTS.map(([c, n]) => [c, n]));
const munName = new Map(DIVIPOLA_MUNICIPALITIES.map(([c, n]) => [c, n]));

/** Nombre normalizado → códigos (un mismo nombre puede existir en varios departamentos). */
const munByName = new Map<string, string[]>();
function addName(name: string, code: string) {
  const list = munByName.get(name) ?? [];
  if (!list.includes(code)) list.push(code);
  munByName.set(name, list);
}
for (const [code, name] of DIVIPOLA_MUNICIPALITIES) {
  const n = normalizePlace(name);
  addName(n, code);
  // "EL CARMEN DE VIBORAL" también como "CARMEN DE VIBORAL"; "SAN JUAN DE RIOSECO (…)" sin paréntesis.
  const noParen = normalizePlace(name.replace(/\(.*?\)/g, ""));
  if (noParen !== n) addName(noParen, code);
}

export function departmentCode(value: string | null | undefined): string | null {
  if (!value) return null;
  return deptByName.get(normalizePlace(value)) ?? null;
}

export type PlaceResolution =
  | { ok: true; code: string; department: string; municipality: string; label: string }
  | { ok: false; reason: "EMPTY" | "NOT_FOUND" | "AMBIGUOUS"; candidates: string[] };

function found(code: string): PlaceResolution {
  const department = deptName.get(code.slice(0, 2)) ?? "";
  const municipality = munName.get(code) ?? "";
  return { ok: true, code, department, municipality, label: placeLabel(code) };
}

/** "CHÍA, CUNDINAMARCA" para mostrar y para las listas de sugerencias. */
export function placeLabel(code: string): string {
  const mun = munName.get(code) ?? code;
  const dep = deptName.get(code.slice(0, 2)) ?? "";
  return code.startsWith("11") ? mun : `${mun}, ${dep}`;
}

/**
 * Resuelve un municipio. Acepta "Chía", "Chia - Cundinamarca", "Chía, Cundinamarca",
 * un código de 5 dígitos ("25175") o un departamento aparte (`departmentHint`).
 */
export function resolveMunicipality(value: string | null | undefined, departmentHint?: string | null): PlaceResolution {
  const raw = (value ?? "").trim();
  if (!raw) return { ok: false, reason: "EMPTY", candidates: [] };
  if (/^\d{5}$/.test(raw)) return munName.has(raw) ? found(raw) : { ok: false, reason: "NOT_FOUND", candidates: [] };

  let municipality = raw;
  let deptHint = departmentHint ?? null;
  const split = raw.split(/\s*[,(/-]\s*|\s+-\s+/).filter(Boolean);
  if (split.length >= 2) {
    const tail = split[split.length - 1]!.replace(/\)$/, "");
    if (departmentCode(tail)) {
      municipality = split.slice(0, -1).join(" ");
      deptHint = tail;
    }
  }

  const name = normalizePlace(municipality);
  const alias = ALIASES[name];
  if (alias) return found(alias);

  const codes = munByName.get(name) ?? [];
  const deptCode = departmentCode(deptHint);
  if (deptCode) {
    const match = codes.find((c) => c.startsWith(deptCode));
    if (match) return found(match);
    // La capital lleva el mismo nombre del departamento en algunos casos (ej. "Bogotá").
    if (codes.length === 0) return { ok: false, reason: "NOT_FOUND", candidates: [] };
  }
  if (codes.length === 1) return found(codes[0]!);
  if (codes.length > 1) {
    const home = codes.find((c) => c.startsWith(HOME_DEPARTMENT));
    if (home && !deptCode) return found(home);
    return { ok: false, reason: "AMBIGUOUS", candidates: codes.map(placeLabel) };
  }
  return { ok: false, reason: "NOT_FOUND", candidates: [] };
}

/** Lista "MUNICIPIO, DEPARTAMENTO" para el autocompletar del formulario. */
export function municipalityOptions(): string[] {
  return DIVIPOLA_MUNICIPALITIES.map(([code]) => placeLabel(code));
}
