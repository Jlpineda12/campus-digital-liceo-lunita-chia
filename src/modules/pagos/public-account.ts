import "server-only";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db";
import { academicYears, billingCharges, enrollments, grades, groups, guardianLinks, users } from "@/db/schema";
import type { BillingChargeStatus } from "@/db/schema/matriculas";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { normalizeDocumentNumber } from "@/modules/core/users/schemas";
import { getFamilyChargeReports, type FamilyChargeReport } from "@/modules/siga/cartera/collection-queries";
import { computeNetAmount, computePendingAmount, deriveChargeStatus } from "@/modules/siga/cartera/calculator";
import { chargeReference } from "@/modules/siga/cartera/payment-methods";
import { maskStudentName } from "./mask";

/**
 * Portal público de pagos (sin iniciar sesión). Las familias ya no tienen
 * cuenta en el Campus: se identifican con DOS datos, el documento del
 * estudiante y el del acudiente responsable financiero registrado en la
 * matrícula. Ninguno de los dos viaja en la URL (solo en el cuerpo del POST).
 *
 * Ley 1581: el resultado muestra el nombre enmascarado («Mateo G.»), el grupo y
 * las cuotas; nunca datos del acudiente ni de hermanos (cada hermano se
 * consulta con su propio documento).
 */

export interface PublicFamilyKey {
  studentId: string;
  guardianId: string;
  guardianEmail: string | null;
  guardianName: string;
  studentFirstName: string;
  studentLastName: string;
}

export function readPublicDocs(get: (key: string) => string | null): { student: string; guardian: string } | null {
  const student = normalizeDocumentNumber(get("studentDoc") ?? "");
  const guardian = normalizeDocumentNumber(get("guardianDoc") ?? "");
  if (student.length < 5 || guardian.length < 5 || student.length > 20 || guardian.length > 20) return null;
  return { student, guardian };
}

/** Estudiante activo + acudiente responsable financiero con ese documento. */
export async function findPublicFamily(studentDoc: string, guardianDoc: string): Promise<PublicFamilyKey | null> {
  const guardian = db
    .select({
      id: users.id,
      documentNumber: users.documentNumber,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(users)
    .as("guardian");
  const [row] = await db
    .select({
      studentId: users.id,
      studentFirstName: users.firstName,
      studentLastName: users.lastName,
      guardianId: guardian.id,
      guardianEmail: guardian.email,
      guardianFirstName: guardian.firstName,
      guardianLastName: guardian.lastName,
    })
    .from(users)
    .innerJoin(
      guardianLinks,
      and(eq(guardianLinks.studentId, users.id), eq(guardianLinks.isFinancialResponsible, true)),
    )
    .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
    .where(
      and(
        eq(users.documentNumber, studentDoc),
        eq(users.role, "STUDENT"),
        eq(users.isActive, true),
        eq(guardian.documentNumber, guardianDoc),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    studentId: row.studentId,
    guardianId: row.guardianId,
    guardianEmail: row.guardianEmail,
    guardianName: `${row.guardianFirstName} ${row.guardianLastName}`.trim(),
    studentFirstName: row.studentFirstName,
    studentLastName: row.studentLastName,
  };
}

export interface PublicChargeView {
  id: string;
  concept: string;
  dueDate: string;
  netCop: number;
  paidCop: number;
  pendingCop: number;
  status: BillingChargeStatus;
  reference: string;
  reports: FamilyChargeReport[];
}

export interface PublicYearAccount {
  year: number;
  groupName: string;
  gradeName: string;
  charges: PublicChargeView[];
}

export interface PublicFamilyStatement {
  /** Nombre enmascarado: «Mateo G.». */
  studentLabel: string;
  years: PublicYearAccount[];
  totalPendingCop: number;
  overdueCount: number;
}

/**
 * Cuotas de las matrículas activas del año en curso y siguientes (p. ej. la
 * matrícula 2027 que se paga en diciembre de 2026).
 */
export async function getPublicStatement(family: PublicFamilyKey): Promise<PublicFamilyStatement> {
  const [current] = await db
    .select({ year: academicYears.year })
    .from(academicYears)
    .where(eq(academicYears.isCurrent, true))
    .limit(1);
  const fromYear = current?.year ?? new Date().getFullYear();

  const placements = await db
    .select({
      enrollmentId: enrollments.id,
      year: academicYears.year,
      groupName: groups.name,
      gradeName: grades.name,
    })
    .from(enrollments)
    .innerJoin(academicYears, eq(academicYears.id, enrollments.academicYearId))
    .innerJoin(groups, eq(groups.id, enrollments.groupId))
    .innerJoin(grades, eq(grades.id, groups.gradeId))
    .where(
      and(
        eq(enrollments.studentId, family.studentId),
        inArray(enrollments.status, ["ACTIVE", "PRE_ENROLLED"]),
        gte(academicYears.year, fromYear),
      ),
    )
    .orderBy(asc(academicYears.year));

  const enrollmentIds = placements.map((p) => p.enrollmentId);
  const chargeRows =
    enrollmentIds.length > 0
      ? await db
          .select()
          .from(billingCharges)
          .where(inArray(billingCharges.enrollmentId, enrollmentIds))
          .orderBy(asc(billingCharges.billingMonth), asc(billingCharges.dueDate))
      : [];
  const reports = await getFamilyChargeReports(chargeRows.map((c) => c.id));
  const today = todayInBogota();

  let totalPendingCop = 0;
  let overdueCount = 0;
  const years = placements.map((p) => {
    const charges = chargeRows
      .filter((c) => c.enrollmentId === p.enrollmentId)
      .map((c): PublicChargeView => {
        const pendingCop = computePendingAmount(c);
        const status = deriveChargeStatus(c, today);
        totalPendingCop += pendingCop;
        if (status === "OVERDUE") overdueCount += 1;
        return {
          id: c.id,
          concept: c.concept,
          dueDate: c.dueDate,
          netCop: computeNetAmount(c.amountCop, c.discountCop),
          paidCop: c.paidCop,
          pendingCop,
          status,
          reference: chargeReference(p.enrollmentId, c.billingMonth),
          reports: reports.filter((r) => r.chargeId === c.id),
        };
      });
    return { year: p.year, groupName: p.groupName, gradeName: p.gradeName, charges };
  });

  return {
    studentLabel: maskStudentName(family.studentFirstName, family.studentLastName),
    years,
    totalPendingCop,
    overdueCount,
  };
}

/** Un cobro SOLO si pertenece al estudiante identificado (anti-IDOR). */
export async function getChargeForPublicFamily(family: PublicFamilyKey, chargeId: string) {
  const [row] = await db
    .select({ charge: billingCharges })
    .from(billingCharges)
    .innerJoin(enrollments, eq(enrollments.id, billingCharges.enrollmentId))
    .where(and(eq(billingCharges.id, chargeId), eq(enrollments.studentId, family.studentId)))
    .limit(1);
  return row ?? null;
}
