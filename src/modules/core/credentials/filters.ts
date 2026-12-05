import { LEVEL_CODES, type LevelCode } from "@/modules/core/academic-structure/constants";
import {
  CREDENTIAL_ROLE_PARAMS,
  CREDENTIAL_STATUS_META,
  credentialRoleFromParam,
  credentialStatusFromParam,
  type CredentialRole,
  type CredentialStatus,
} from "./status";

/**
 * Filtros de la pantalla de credenciales, compartidos por la página, las
 * fichas imprimibles, la exportación y las acciones. Archivo puro.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CredentialViewParams {
  role: CredentialRole;
  /** Año lectivo (número, p. ej. 2027); `undefined` = año en curso. */
  year?: number;
  level?: LevelCode;
  gradeId?: string;
  groupId?: string;
  status?: CredentialStatus;
  query?: string;
  page: number;
}

export const LEVEL_PARAMS: Record<LevelCode, string> = {
  PREESCOLAR: "preescolar",
  PRIMARIA: "primaria",
  BACHILLERATO: "bachillerato",
};

export function parseCredentialParams(get: (key: string) => string | null | undefined): CredentialViewParams {
  const year = Number(get("anio"));
  const page = Number(get("pagina"));
  const level = LEVEL_CODES.find((code) => LEVEL_PARAMS[code] === get("nivel"));
  const gradeId = get("grado") ?? undefined;
  const groupId = get("grupo") ?? undefined;
  const query = get("q")?.trim().slice(0, 80) || undefined;
  return {
    role: credentialRoleFromParam(get("rol") ?? undefined),
    year: Number.isInteger(year) && year >= 2020 && year <= 2100 ? year : undefined,
    level,
    gradeId: gradeId && UUID_RE.test(gradeId) ? gradeId : undefined,
    groupId: groupId && UUID_RE.test(groupId) ? groupId : undefined,
    status: credentialStatusFromParam(get("estado") ?? undefined),
    query,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** Lee los filtros desde el `searchParams` de una página de Next. */
export function credentialParamsFromRecord(
  record: Record<string, string | string[] | undefined>,
): CredentialViewParams {
  return parseCredentialParams((key) => {
    const value = record[key];
    return Array.isArray(value) ? value[0] : value;
  });
}

export function credentialParamsToSearch(
  params: Partial<CredentialViewParams>,
  overrides: Partial<CredentialViewParams> = {},
): string {
  const p = { ...params, ...overrides };
  const qs = new URLSearchParams();
  if (p.role && p.role !== "STUDENT") qs.set("rol", CREDENTIAL_ROLE_PARAMS[p.role]);
  if (p.year) qs.set("anio", String(p.year));
  if (p.level) qs.set("nivel", LEVEL_PARAMS[p.level]);
  if (p.gradeId) qs.set("grado", p.gradeId);
  if (p.groupId) qs.set("grupo", p.groupId);
  if (p.status) qs.set("estado", CREDENTIAL_STATUS_META[p.status].param);
  if (p.query) qs.set("q", p.query);
  if (p.page && p.page > 1) qs.set("pagina", String(p.page));
  const str = qs.toString();
  return str ? `?${str}` : "";
}
