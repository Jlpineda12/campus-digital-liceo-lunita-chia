import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { billingCharges, enrollments, guardianLinks, users } from "@/db/schema";

/**
 * Carga un cobro SOLO si quien pregunta es acudiente responsable financiero
 * del estudiante (un acudiente autorizado solo para recoger al menor no puede
 * pagar ni ver la cuenta). Devuelve null en cualquier otro caso, sin revelar
 * si el cobro existe.
 */
export async function getChargeForFinancialGuardian(guardianId: string, chargeId: string) {
  const [row] = await db
    .select({
      charge: billingCharges,
      studentId: enrollments.studentId,
      studentFirstName: users.firstName,
    })
    .from(billingCharges)
    .innerJoin(enrollments, eq(enrollments.id, billingCharges.enrollmentId))
    .innerJoin(
      guardianLinks,
      and(
        eq(guardianLinks.studentId, enrollments.studentId),
        eq(guardianLinks.guardianId, guardianId),
        eq(guardianLinks.isFinancialResponsible, true),
      ),
    )
    .innerJoin(users, eq(users.id, enrollments.studentId))
    .where(eq(billingCharges.id, chargeId))
    .limit(1);
  return row ?? null;
}
