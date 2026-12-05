import "server-only";
import { and, asc, count, desc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  academicYears,
  courseAssignments,
  enrollments,
  grades,
  groups,
  levels,
  userCredentials,
  users,
} from "@/db/schema";
import type { DocumentType, LevelCode } from "@/modules/core/academic-structure/constants";
import { revealTemporaryPassword } from "./service";
import type { CredentialExportRow } from "./export";
import { CREDENTIAL_STATUS_META, type CredentialRole, type CredentialStatus } from "./status";

/* ---------------------------------------------------------------------------
   Filtros comunes
   --------------------------------------------------------------------------- */

export interface CredentialFilters {
  role: CredentialRole;
  academicYearId: string;
  level?: LevelCode;
  gradeId?: string;
  groupId?: string;
  status?: CredentialStatus;
  query?: string;
}

/** Misma regla que `deriveCredentialStatus` (status.ts), en SQL para filtrar y contar. */
const statusSql = sql<CredentialStatus>`case
  when ${userCredentials.userId} is not null and ${userCredentials.approvedAt} is null then 'AWAITING'
  when ${userCredentials.tempPasswordEnc} is not null and ${users.lastLoginAt} is not null
       and ${users.lastLoginAt} >= ${userCredentials.issuedAt} then 'ACTIVE'
  when ${userCredentials.tempPasswordEnc} is not null and ${userCredentials.deliveredAt} is not null then 'DELIVERED'
  when ${userCredentials.tempPasswordEnc} is not null then 'PENDING'
  when ${users.lastLoginAt} is not null then 'ACTIVE'
  else 'NONE' end`;

/**
 * Matrícula del estudiante en el año (activa o prematrícula). Solo los
 * estudiantes tienen ubicación: para los demás roles la unión no trae filas y
 * las columnas de grupo/grado quedan en `null`.
 */
const enrollmentJoin = (filters: CredentialFilters) =>
  filters.role === "STUDENT"
    ? and(
        eq(enrollments.studentId, users.id),
        eq(enrollments.academicYearId, filters.academicYearId),
        inArray(enrollments.status, ["ACTIVE", "PRE_ENROLLED"]),
      )
    : sql`false`;

function placementConditions(filters: CredentialFilters): SQL[] {
  const conditions: SQL[] = [];
  if (filters.groupId) conditions.push(eq(groups.id, filters.groupId));
  if (filters.gradeId) conditions.push(eq(grades.id, filters.gradeId));
  if (filters.level) conditions.push(eq(levels.code, filters.level));
  return conditions;
}

function searchCondition(query: string | undefined): SQL | undefined {
  const search = query?.trim();
  if (!search) return undefined;
  const text = `%${search
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[%_\\]/g, "\\$&")}%`;
  const doc = `%${search.replace(/[\s.-]+/g, "").replace(/[%_\\]/g, "\\$&")}%`;
  return or(
    sql`translate(lower(${users.firstName} || ' ' || ${users.lastName}), 'áéíóúüñ', 'aeiouun') like ${text}`,
    sql`translate(lower(${users.lastName} || ' ' || ${users.firstName}), 'áéíóúüñ', 'aeiouun') like ${text}`,
    sql`${users.username} like ${text}`,
    sql`${users.documentNumber} ilike ${doc}`,
  );
}

/**
 * Condiciones del universo (sin el filtro de estado). Estudiantes: matriculados
 * en el año. Docentes: cuentas activas (con carga en el grupo si se filtra).
 */
function universeConditions(filters: CredentialFilters): SQL[] {
  const conditions: SQL[] = [eq(users.role, filters.role), eq(users.isActive, true)];
  const search = searchCondition(filters.query);
  if (search) conditions.push(search);

  if (filters.role === "STUDENT") {
    conditions.push(isNotNull(enrollments.id), ...placementConditions(filters));
    return conditions;
  }

  const placement = placementConditions(filters);
  if (placement.length > 0) {
    conditions.push(sql`exists (
      select 1 from ${courseAssignments}
      inner join ${groups} on ${groups.id} = ${courseAssignments.groupId}
      inner join ${grades} on ${grades.id} = ${groups.gradeId}
      inner join ${levels} on ${levels.id} = ${grades.levelId}
      where ${courseAssignments.academicYearId} = ${filters.academicYearId}
        and (${courseAssignments.teacherId} = ${users.id} or ${groups.directorTeacherId} = ${users.id})
        and ${and(...placement)}
    )`);
  }
  return conditions;
}

/* ---------------------------------------------------------------------------
   Listado paginado
   --------------------------------------------------------------------------- */

export interface CredentialListItem {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  documentType: DocumentType;
  documentNumber: string;
  username: string | null;
  status: CredentialStatus;
  groupName: string | null;
  gradeName: string | null;
  issuedAt: Date | null;
  deliveredAt: Date | null;
  lastLoginAt: Date | null;
}

export interface CredentialListResult {
  items: CredentialListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Conteo por estado con los mismos filtros (excepto el de estado). */
  counts: Record<CredentialStatus, number> & { all: number };
}

export const CREDENTIALS_PAGE_SIZE = 50;

function selectWithPlacement(filters: CredentialFilters) {
  return db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      documentType: users.documentType,
      documentNumber: users.documentNumber,
      username: users.username,
      status: statusSql,
      groupName: groups.name,
      gradeName: grades.name,
      gradeOrder: grades.displayOrder,
      levelName: levels.name,
      issuedAt: userCredentials.issuedAt,
      deliveredAt: userCredentials.deliveredAt,
      lastLoginAt: users.lastLoginAt,
      tempPasswordEnc: userCredentials.tempPasswordEnc,
    })
    .from(users)
    .leftJoin(userCredentials, eq(userCredentials.userId, users.id))
    .leftJoin(enrollments, enrollmentJoin(filters))
    .leftJoin(groups, eq(groups.id, enrollments.groupId))
    .leftJoin(grades, eq(grades.id, groups.gradeId))
    .leftJoin(levels, eq(levels.id, grades.levelId));
}

const placementOrder = [
  sql`${grades.displayOrder} asc nulls last`,
  asc(groups.name),
  asc(users.lastName),
  asc(users.firstName),
];

export async function listCredentials(
  filters: CredentialFilters,
  options: { page?: number; pageSize?: number } = {},
): Promise<CredentialListResult> {
  const pageSize = options.pageSize ?? CREDENTIALS_PAGE_SIZE;
  const universe = and(...universeConditions(filters));
  const where = filters.status ? and(universe, sql`(${statusSql}) = ${filters.status}`) : universe;

  const counted = await db
    .select({ status: statusSql, total: count() })
    .from(users)
    .leftJoin(userCredentials, eq(userCredentials.userId, users.id))
    .leftJoin(enrollments, enrollmentJoin(filters))
    .leftJoin(groups, eq(groups.id, enrollments.groupId))
    .leftJoin(grades, eq(grades.id, groups.gradeId))
    .leftJoin(levels, eq(levels.id, grades.levelId))
    .where(universe)
    .groupBy(statusSql);

  const counts = { all: 0, AWAITING: 0, NONE: 0, PENDING: 0, DELIVERED: 0, ACTIVE: 0 } as CredentialListResult["counts"];
  for (const row of counted) {
    counts[row.status] = row.total;
    counts.all += row.total;
  }
  const total = filters.status ? counts[filters.status] : counts.all;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, options.page ?? 1), totalPages);

  const rows = await selectWithPlacement(filters)
    .where(where)
    .orderBy(...placementOrder)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  return {
    items: rows.map((r) => ({
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      fullName: `${r.firstName} ${r.lastName}`,
      documentType: r.documentType,
      documentNumber: r.documentNumber,
      username: r.username,
      status: r.status,
      groupName: r.groupName,
      gradeName: r.gradeName,
      issuedAt: r.issuedAt,
      deliveredAt: r.deliveredAt,
      lastLoginAt: r.lastLoginAt,
    })),
    total,
    page,
    pageSize,
    totalPages,
    counts,
  };
}

/* ---------------------------------------------------------------------------
   Exportación y fichas (descifra las contraseñas temporales)
   --------------------------------------------------------------------------- */

export const MAX_EXPORT_ROWS = 2000;

export async function getCredentialsForExport(filters: CredentialFilters): Promise<CredentialExportRow[]> {
  const universe = and(...universeConditions(filters));
  const where = filters.status ? and(universe, sql`(${statusSql}) = ${filters.status}`) : universe;
  const rows = await selectWithPlacement(filters)
    .where(where)
    .orderBy(...placementOrder)
    .limit(MAX_EXPORT_ROWS);

  return rows.map((r) => ({
    userId: r.id,
    role: filters.role,
    firstName: r.firstName,
    lastName: r.lastName,
    documentNumber: r.documentNumber,
    username: r.username,
    temporaryPassword: revealTemporaryPassword(r.id, r.tempPasswordEnc),
    groupName: r.groupName,
    gradeName: r.gradeName,
    gradeOrder: r.gradeOrder,
    levelName: r.levelName,
    status: r.status,
    statusLabel: CREDENTIAL_STATUS_META[r.status].label,
  }));
}

/**
 * Cuentas para las acciones en lote:
 * - `missing`: sin usuario («Generar credenciales»);
 * - `awaiting`: creadas al matricular y pendientes de aprobación («Aprobar y dar acceso»).
 */
export async function listSubjectsForBulk(filters: CredentialFilters, mode: "missing" | "awaiting", limit: number) {
  const universe = and(
    ...universeConditions({ ...filters, status: undefined }),
    mode === "missing"
      ? sql`${users.username} is null and ${userCredentials.userId} is null`
      : sql`${userCredentials.userId} is not null and ${userCredentials.approvedAt} is null`,
  );
  return db
    .select({
      id: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      documentNumber: users.documentNumber,
      email: users.email,
      username: users.username,
      lastLoginAt: users.lastLoginAt,
    })
    .from(users)
    .leftJoin(userCredentials, eq(userCredentials.userId, users.id))
    .leftJoin(enrollments, enrollmentJoin(filters))
    .leftJoin(groups, eq(groups.id, enrollments.groupId))
    .leftJoin(grades, eq(grades.id, groups.gradeId))
    .leftJoin(levels, eq(levels.id, grades.levelId))
    .where(universe)
    .orderBy(...placementOrder)
    .limit(limit);
}

/* ---------------------------------------------------------------------------
   Opciones de los filtros
   --------------------------------------------------------------------------- */

export interface CredentialYearOption {
  id: string;
  year: number;
  isCurrent: boolean;
}

export interface CredentialGroupOption {
  id: string;
  name: string;
  gradeId: string;
  gradeName: string;
  levelCode: LevelCode;
  enrolled: number;
  courses: number;
}

export async function getCredentialFilterOptions(academicYearId: string | null): Promise<{
  years: CredentialYearOption[];
  groups: CredentialGroupOption[];
}> {
  const [years, groupRows] = await Promise.all([
    db
      .select({ id: academicYears.id, year: academicYears.year, isCurrent: academicYears.isCurrent })
      .from(academicYears)
      .orderBy(desc(academicYears.year)),
    academicYearId
      ? db
          .select({
            id: groups.id,
            name: groups.name,
            gradeId: grades.id,
            gradeName: grades.name,
            levelCode: levels.code,
            enrolled: sql<number>`(select count(*)::int from ${enrollments}
              where ${enrollments.groupId} = ${groups.id} and ${enrollments.status} in ('ACTIVE', 'PRE_ENROLLED'))`,
            courses: sql<number>`(select count(*)::int from ${courseAssignments}
              where ${courseAssignments.groupId} = ${groups.id})`,
          })
          .from(groups)
          .innerJoin(grades, eq(grades.id, groups.gradeId))
          .innerJoin(levels, eq(levels.id, grades.levelId))
          .where(eq(groups.academicYearId, academicYearId))
          .orderBy(asc(grades.displayOrder), asc(groups.name))
      : Promise.resolve([]),
  ]);
  return { years, groups: groupRows };
}

/** ¿El usuario es de un rol con credenciales gestionables? (anti-IDOR en acciones). */
export async function getCredentialSubject(userId: string) {
  const [row] = await db
    .select({
      id: users.id,
      role: users.role,
      firstName: users.firstName,
      lastName: users.lastName,
      documentNumber: users.documentNumber,
      email: users.email,
      username: users.username,
      lastLoginAt: users.lastLoginAt,
      isActive: users.isActive,
      awaitingApproval: sql<boolean>`(${userCredentials.userId} is not null and ${userCredentials.approvedAt} is null)`,
    })
    .from(users)
    .leftJoin(userCredentials, eq(userCredentials.userId, users.id))
    .where(and(eq(users.id, userId), inArray(users.role, ["STUDENT", "TEACHER"])))
    .limit(1);
  return row ?? null;
}

