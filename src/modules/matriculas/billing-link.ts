import "server-only";
import { and, eq } from "drizzle-orm";
import { academicYears, billingCharges, grades, groups, levels } from "@/db/schema";
import type { PaymentChannel } from "@/db/schema/matriculas";
import type { DbExecutor } from "@/modules/core/audit/service";
import { applyChargePayment } from "@/modules/siga/cartera/ledger";
import { planAdmissionCharges } from "./payment-tracking";

/**
 * Crea (idempotente) los cobros del año de una matrícula formalizada:
 * matrícula + pensiones febrero–noviembre con los descuentos aprobados.
 * Devuelve cuántos cobros nuevos se crearon.
 */
export async function createAdmissionCharges(
  tx: DbExecutor,
  input: { enrollmentId: string; groupId: string; hasEarlyBirdDiscount: boolean; hasSiblingDiscount: boolean },
): Promise<number> {
  const [ctx] = await tx
    .select({ academicYearId: groups.academicYearId, yearNumber: academicYears.year, levelCode: levels.code })
    .from(groups)
    .innerJoin(academicYears, eq(academicYears.id, groups.academicYearId))
    .innerJoin(grades, eq(grades.id, groups.gradeId))
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .where(eq(groups.id, input.groupId))
    .limit(1);
  if (!ctx) return 0;

  const plan = planAdmissionCharges({
    yearNumber: ctx.yearNumber,
    levelCode: ctx.levelCode,
    hasEarlyBirdDiscount: input.hasEarlyBirdDiscount,
    hasSiblingDiscount: input.hasSiblingDiscount,
  });
  const inserted = await tx
    .insert(billingCharges)
    .values(
      plan.map((c) => ({
        enrollmentId: input.enrollmentId,
        academicYearId: ctx.academicYearId,
        chargeType: c.chargeType,
        billingMonth: c.billingMonth,
        concept: c.concept,
        amountCop: c.amountCop,
        discountCop: c.discountCop,
        paidCop: 0,
        dueDate: c.dueDate,
        status: "PENDING" as const,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: billingCharges.id });
  return inserted.length;
}

/**
 * Registra el pago de matrícula ya verificado como recibo de cartera sobre el
 * cobro ENROLLMENT_FEE de la matrícula. No duplica: si ya hay un pago con la
 * misma referencia en ese cobro, devuelve ese recibo. Devuelve el número de recibo.
 */
export async function recordVerifiedEnrollmentPayment(
  tx: DbExecutor,
  input: {
    enrollmentId: string;
    amountCop: number;
    channel: PaymentChannel;
    referenceCode: string;
    recordedBy: string | null;
    paidAt: Date;
  },
): Promise<string | null> {
  const [charge] = await tx
    .select({ id: billingCharges.id })
    .from(billingCharges)
    .where(and(eq(billingCharges.enrollmentId, input.enrollmentId), eq(billingCharges.chargeType, "ENROLLMENT_FEE")))
    .limit(1);
  if (!charge || input.amountCop <= 0) return null;

  // Nunca abona más que el saldo del cobro (lo recibido de más se gestiona en Cartera).
  const res = await applyChargePayment(tx, {
    chargeId: charge.id,
    amountCop: input.amountCop,
    channel: input.channel,
    referenceCode: input.referenceCode,
    recordedBy: input.recordedBy,
    paidAt: input.paidAt,
    notes: "Pago de matrícula reportado en el portal y verificado.",
    capToPending: true,
  });
  return res.kind === "applied" || res.kind === "duplicate" ? res.receipt : null;
}
