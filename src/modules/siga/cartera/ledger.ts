import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { billingCharges, billingPayments } from "@/db/schema";
import type { PaymentChannel } from "@/db/schema/matriculas";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import type { DbExecutor } from "@/modules/core/audit/service";
import { computePendingAmount, deriveChargeStatus } from "./calculator";

export type ApplyPaymentResult =
  | { kind: "applied"; paymentId: string; receipt: string; appliedCop: number }
  | { kind: "duplicate"; paymentId: string; receipt: string }
  | { kind: "exceeds"; pendingCop: number }
  | { kind: "not_found" };

/**
 * Único punto que abona dinero a un cobro de cartera (Secretaría, reportes
 * verificados y pasarela). Bloquea la fila del cobro (`FOR UPDATE`) para que
 * dos confirmaciones simultáneas no abonen dos veces, y no duplica una misma
 * referencia bancaria sobre el mismo cobro.
 *
 * - `capToPending`: abona solo el saldo (lo recibido de más se gestiona aparte).
 * - Sin `capToPending`, un monto mayor al saldo se rechaza (`exceeds`).
 */
export async function applyChargePayment(
  tx: DbExecutor,
  input: {
    chargeId: string;
    amountCop: number;
    channel: PaymentChannel;
    referenceCode: string;
    recordedBy: string | null;
    paidAt: Date;
    notes: string;
    capToPending?: boolean;
  },
): Promise<ApplyPaymentResult> {
  const [charge] = await tx
    .select()
    .from(billingCharges)
    .where(eq(billingCharges.id, input.chargeId))
    .for("update")
    .limit(1);
  if (!charge) return { kind: "not_found" };

  const [already] = await tx
    .select({ id: billingPayments.id, receipt: billingPayments.receiptNumber })
    .from(billingPayments)
    .where(and(eq(billingPayments.chargeId, charge.id), eq(billingPayments.referenceCode, input.referenceCode)))
    .limit(1);
  if (already) return { kind: "duplicate", paymentId: already.id, receipt: already.receipt };

  const pending = computePendingAmount(charge);
  if (pending <= 0 || (!input.capToPending && input.amountCop > pending)) {
    return { kind: "exceeds", pendingCop: pending };
  }
  const amount = Math.min(input.amountCop, pending);
  if (amount <= 0) return { kind: "exceeds", pendingCop: pending };

  const today = todayInBogota();
  const receipt = `REC-${today.slice(0, 4)}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const paid = charge.paidCop + amount;
  const [payment] = await tx
    .insert(billingPayments)
    .values({
      chargeId: charge.id,
      amountCop: amount,
      channel: input.channel,
      referenceCode: input.referenceCode,
      receiptNumber: receipt,
      notes: input.notes,
      recordedBy: input.recordedBy,
      paidAt: input.paidAt,
    })
    .returning({ id: billingPayments.id });
  await tx
    .update(billingCharges)
    .set({ paidCop: paid, status: deriveChargeStatus({ ...charge, paidCop: paid }, today), updatedAt: new Date() })
    .where(eq(billingCharges.id, charge.id));

  return { kind: "applied", paymentId: payment!.id, receipt, appliedCop: amount };
}
