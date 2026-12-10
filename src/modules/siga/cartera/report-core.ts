import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { billingPayments, paymentReports } from "@/db/schema";
import type { PaymentChannel } from "@/db/schema/matriculas";
import type { DbExecutor } from "@/modules/core/audit/service";
import { chargesBusyMessage, resolvePayableCharges } from "./multi-month";
import { hasPendingOnlinePayment, pendingReportedCop } from "./online-payments";

/**
 * Reglas comunes del reporte de un pago manual (Bre-B, Nequi, transferencia),
 * desde el Campus o desde el portal público.
 *
 * - Un mes: puede ser un abono parcial (hasta el saldo menos lo ya reportado).
 * - Varios meses: un solo comprobante por el total exacto de los meses
 *   elegidos; se guarda un reporte por mes con el mismo lote.
 */
export type ReportPlan =
  | { ok: true; rows: Array<{ chargeId: string; amountCop: number }> }
  | { ok: false; message: string };

const cop = (n: number) => `$${n.toLocaleString("es-CO")}`;

export async function planChargeReport(input: {
  enrollmentId: string;
  chargeIds: string[];
  amountCop: number;
  referenceCode: string;
}): Promise<ReportPlan> {
  const payable = await resolvePayableCharges(input.enrollmentId, input.chargeIds);
  if (!payable.ok) return payable;

  let rows: Array<{ chargeId: string; amountCop: number }>;
  if (payable.charges.length === 1) {
    const charge = payable.charges[0]!;
    if (input.amountCop > charge.pendingCop) {
      return { ok: false, message: `El monto supera el saldo de la cuota (${cop(charge.pendingCop)}).` };
    }
    const alreadyReported = await pendingReportedCop(charge.id);
    if (alreadyReported > 0 && input.amountCop > charge.pendingCop - alreadyReported) {
      const room = Math.max(0, charge.pendingCop - alreadyReported);
      return {
        ok: false,
        message:
          room > 0
            ? `Ya hay ${cop(alreadyReported)} reportados por verificar en esta cuota: puedes reportar hasta ${cop(room)}.`
            : "Los reportes por verificar ya cubren el saldo de esta cuota. Espera a que Secretaría los revise.",
      };
    }
    if (await hasPendingOnlinePayment({ kind: "charge", chargeId: charge.id })) {
      return {
        ok: false,
        message: "Hay un pago por PSE en proceso para esta cuota. Espera la confirmación del banco antes de reportar otro pago.",
      };
    }
    rows = [{ chargeId: charge.id, amountCop: input.amountCop }];
  } else {
    if (input.amountCop !== payable.totalCop) {
      return {
        ok: false,
        message: `Para ${payable.charges.length} meses el valor debe ser el total: ${cop(payable.totalCop)}. Si pagaste otro valor, elige menos meses.`,
      };
    }
    const busy = await chargesBusyMessage(input.chargeIds);
    if (busy) return { ok: false, message: busy };
    rows = payable.charges.map((c) => ({ chargeId: c.id, amountCop: c.pendingCop }));
  }

  // Un mismo comprobante no puede usarse en dos pagos distintos.
  const [reused] = await db
    .select({ id: paymentReports.id })
    .from(paymentReports)
    .where(and(eq(paymentReports.referenceCode, input.referenceCode), ne(paymentReports.status, "REJECTED")))
    .limit(1);
  const [alreadyPaid] = await db
    .select({ id: billingPayments.id })
    .from(billingPayments)
    .where(eq(billingPayments.referenceCode, input.referenceCode))
    .limit(1);
  if (reused || alreadyPaid) {
    return { ok: false, message: "Ese número de comprobante ya fue reportado. Si es un error, comunícate con Secretaría." };
  }
  return { ok: true, rows };
}

/** Guarda el reporte (uno por mes; con varios meses comparten `batchId`). */
export async function insertChargeReports(
  tx: DbExecutor,
  input: {
    rows: Array<{ chargeId: string; amountCop: number }>;
    reportedBy: string | null;
    channel: PaymentChannel;
    referenceCode: string;
    paidOn: string;
    receiptKey: string;
  },
): Promise<{ reportIds: string[]; batchId: string | null }> {
  const batchId = input.rows.length > 1 ? randomUUID() : null;
  const inserted = await tx
    .insert(paymentReports)
    .values(
      input.rows.map((r) => ({
        chargeId: r.chargeId,
        reportedBy: input.reportedBy,
        channel: input.channel,
        referenceCode: input.referenceCode,
        amountCop: r.amountCop,
        paidOn: input.paidOn,
        receiptKey: input.receiptKey,
        batchId,
      })),
    )
    .returning({ id: paymentReports.id });
  return { reportIds: inserted.map((r) => r.id), batchId };
}

export const reportSuccessMessage = (months: number) =>
  months > 1
    ? `Recibimos tu reporte de ${months} meses. Secretaría lo verificará con el banco y verás el abono en el estado de cuenta.`
    : "Recibimos tu reporte. Secretaría lo verificará con el banco y verás el abono en tu estado de cuenta.";
