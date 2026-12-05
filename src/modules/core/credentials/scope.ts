import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, grades, groups } from "@/db/schema";
import { LEVEL_LABELS } from "@/modules/core/academic-structure/constants";
import type { CredentialViewParams } from "./filters";
import type { CredentialFilters } from "./queries";
import { CREDENTIAL_ROLE_PARAMS, CREDENTIAL_STATUS_META } from "./status";

export interface ResolvedCredentialScope {
  filters: CredentialFilters;
  year: { id: string; year: number };
  /** Texto legible del alcance («Estudiantes · 2027 · 7A»), para auditoría y títulos. */
  label: string;
  groupName: string | null;
  gradeName: string | null;
}

/**
 * Traduce los parámetros de la URL a filtros verificados en base de datos: el
 * año existe y el grupo/grado pertenece a ese año (no se confía en la URL).
 */
export async function resolveCredentialScope(view: CredentialViewParams): Promise<ResolvedCredentialScope | null> {
  const [year] = await db
    .select({ id: academicYears.id, year: academicYears.year })
    .from(academicYears)
    .where(view.year ? eq(academicYears.year, view.year) : eq(academicYears.isCurrent, true))
    .limit(1);
  if (!year) return null;

  let groupName: string | null = null;
  let gradeName: string | null = null;
  let groupId = view.groupId;
  if (groupId) {
    const [group] = await db
      .select({ name: groups.name, gradeName: grades.name })
      .from(groups)
      .innerJoin(grades, eq(grades.id, groups.gradeId))
      .where(and(eq(groups.id, groupId), eq(groups.academicYearId, year.id)))
      .limit(1);
    if (group) {
      groupName = group.name;
      gradeName = group.gradeName;
    } else {
      groupId = undefined;
    }
  }
  if (!gradeName && view.gradeId) {
    const [grade] = await db.select({ name: grades.name }).from(grades).where(eq(grades.id, view.gradeId)).limit(1);
    gradeName = grade?.name ?? null;
  }

  const roleLabel = { STUDENT: "Estudiantes", TEACHER: "Docentes" }[view.role];
  const label = [
    roleLabel,
    String(year.year),
    groupName ?? gradeName ?? (view.level ? LEVEL_LABELS[view.level] : null),
    view.status ? CREDENTIAL_STATUS_META[view.status].label : null,
    view.query ? `«${view.query}»` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return {
    filters: {
      role: view.role,
      academicYearId: year.id,
      level: view.level,
      gradeId: groupId ? undefined : view.gradeId,
      groupId,
      status: view.status,
      query: view.query,
    },
    year,
    label,
    groupName,
    gradeName,
  };
}

/** Identificador del alcance para `audit_logs.entity_id`. */
export function scopeEntityId(scope: ResolvedCredentialScope): string {
  const f = scope.filters;
  return `${CREDENTIAL_ROLE_PARAMS[f.role]}:${scope.year.year}:${f.groupId ?? f.gradeId ?? f.level ?? "todos"}`;
}
