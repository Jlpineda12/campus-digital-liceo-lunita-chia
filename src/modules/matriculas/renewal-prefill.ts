import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, enrollments, grades, groups, users } from "@/db/schema";
import type { DocumentType } from "@/modules/core/academic-structure/constants";
import { maskStudentName } from "@/modules/pagos/mask";
import type { PublicFamilyKey } from "@/modules/pagos/public-account";

/**
 * Datos mínimos para precargar una RENOVACIÓN en `/matriculas` sin cuenta de
 * acudiente (Ley 1581). Quien conoce los dos documentos recibe solo:
 * nombre enmascarado («Sofía R.»), grado actual, grado sugerido 2027 y los
 * tipos de documento. Nunca nombres completos, contacto, ni hermanos.
 */
export interface RenewalPrefill {
  studentLabel: string;
  studentDocType: DocumentType;
  studentDocNumber: string;
  guardianDocType: DocumentType;
  guardianDocNumber: string;
  currentGradeName: string | null;
  suggestedNextGradeId: string | null;
  suggestedNextGradeName: string | null;
}

export async function buildRenewalPrefill(family: PublicFamilyKey): Promise<RenewalPrefill | null> {
  const [people, placement, allGrades] = await Promise.all([
    db
      .select({ id: users.id, documentType: users.documentType, documentNumber: users.documentNumber })
      .from(users)
      .where(inArray(users.id, [family.studentId, family.guardianId])),
    // Grado que cursa HOY (año lectivo vigente), base para sugerir el siguiente.
    db
      .select({ gradeName: grades.name, displayOrder: grades.displayOrder })
      .from(enrollments)
      .innerJoin(academicYears, and(eq(academicYears.id, enrollments.academicYearId), eq(academicYears.isCurrent, true)))
      .innerJoin(groups, eq(groups.id, enrollments.groupId))
      .innerJoin(grades, eq(grades.id, groups.gradeId))
      .where(and(eq(enrollments.studentId, family.studentId), eq(enrollments.status, "ACTIVE")))
      .limit(1),
    db
      .select({ id: grades.id, name: grades.name, displayOrder: grades.displayOrder })
      .from(grades)
      .orderBy(asc(grades.displayOrder)),
  ]);

  const student = people.find((p) => p.id === family.studentId);
  const guardian = people.find((p) => p.id === family.guardianId);
  if (!student || !guardian) return null;

  const current = placement[0] ?? null;
  const next = current ? allGrades.find((g) => g.displayOrder > current.displayOrder) ?? null : null;

  return {
    studentLabel: maskStudentName(family.studentFirstName, family.studentLastName),
    studentDocType: student.documentType,
    studentDocNumber: student.documentNumber,
    guardianDocType: guardian.documentType,
    guardianDocNumber: guardian.documentNumber,
    currentGradeName: current?.gradeName ?? null,
    suggestedNextGradeId: next?.id ?? null,
    suggestedNextGradeName: next?.name ?? null,
  };
}
