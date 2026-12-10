import "server-only";
import { and, asc, eq, inArray, isNotNull, gte, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { billingCharges, onlinePaymentItems, onlinePayments, paymentReports } from "@/db/schema";
import { computePendingAmount } from "./calculator";
import { isConsecutiveSelection, MAX_MONTHS_PER_PAYMENT } from "./multi-month-rules";

/**
 * Pago de varios meses: lee y valida en el servidor las cuotas que eligió la
 * familia. El monto SIEMPRE lo calcula el servidor con el saldo de cada cuota.
 */

const uuid = z.uuid();

/** Cuotas elegidas (`chargeIds`, en orden); acepta el `chargeId` único de siempre. */
export function readChargeIds(formData: FormData): string[] | null {
  const many = formData.getAll("chargeIds").filter((v): v is string => typeof v === "string" && v !== "");
  const single = formData.get("chargeId");
  const ids = many.length > 0 ? many : typeof single === "string" && single ? [single] : [];
  if (ids.length === 0 || ids.length > MAX_MONTHS_PER_PAYMENT) return null;
  if (!ids.every((id) => uuid.safeParse(id).success)) return null;
  if (new Set(ids).size !== ids.length) return null;
  return ids;
}

export interface PayableCharge {
  id: string;
  concept: string;
  billingMonth: number;
  dueDate: string;
  pendingCop: number;
}

export type PayableResult =
  | { ok: true; charges: PayableCharge[]; totalCop: number }
  | { ok: false; message: string };

/**
 * Las cuotas elegidas deben ser de la MISMA matrícula (la que ya se comprobó
 * que pertenece a la familia), tener saldo y ser meses seguidos.
 */
export async function resolvePayableCharges(enrollmentId: string, chosen: readonly string[]): Promise<PayableResult> {
  const rows = await db
    .select()
    .from(billingCharges)
    .where(eq(billingCharges.enrollmentId, enrollmentId))
    .orderBy(asc(billingCharges.billingMonth), asc(billingCharges.dueDate));
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (!chosen.every((id) => byId.has(id))) {
    return { ok: false, message: "No encontramos esas cuotas en el estado de cuenta." };
  }
  const pendingRows = rows.filter((r) => computePendingAmount(r) > 0);
  if (chosen.some((id) => computePendingAmount(byId.get(id)!) <= 0)) {
    return { ok: false, message: "Una de las cuotas elegidas ya está saldada. Actualiza la página y vuelve a elegir." };
  }
  if (!isConsecutiveSelection(pendingRows.map((r) => r.id), chosen)) {
    return { ok: false, message: "Elige meses seguidos, sin saltarte ninguno." };
  }
  const charges = chosen.map((id) => {
    const r = byId.get(id)!;
    return { id: r.id, concept: r.concept, billingMonth: r.billingMonth, dueDate: r.dueDate, pendingCop: computePendingAmount(r) };
  });
  return { ok: true, charges, totalCop: charges.reduce((sum, c) => sum + c.pendingCop, 0) };
}

/**
 * ¿Alguna de estas cuotas ya tiene un pago en camino? Un reporte de
 * transferencia por verificar o un PSE que el banco está procesando (24 h).
 * Devuelve el mensaje para la familia, o null si se puede pagar.
 */
export async function chargesBusyMessage(chargeIds: readonly string[]): Promise<string | null> {
  if (chargeIds.length === 0) return null;
  const ids = [...chargeIds];
  const [manual] = await db
    .select({ concept: billingCharges.concept })
    .from(paymentReports)
    .innerJoin(billingCharges, eq(billingCharges.id, paymentReports.chargeId))
    .where(and(inArray(paymentReports.chargeId, ids), eq(paymentReports.status, "PENDING")))
    .limit(1);
  if (manual) {
    return `Ya reportaste un pago de ${manual.concept} y Secretaría lo está verificando. Espera la verificación antes de pagar de nuevo.`;
  }
  if (await hasPendingOnlinePaymentForCharges(ids)) {
    return "Tienes un pago por PSE en proceso para una de estas cuotas. Espera la confirmación del banco.";
  }
  return null;
}

/** PSE en proceso (la pasarela ya creó la transacción) que cubra alguna de estas cuotas. */
export async function hasPendingOnlinePaymentForCharges(chargeIds: readonly string[]): Promise<boolean> {
  if (chargeIds.length === 0) return false;
  const ids = [...chargeIds];
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .selectDistinct({ id: onlinePayments.id })
    .from(onlinePayments)
    .leftJoin(onlinePaymentItems, eq(onlinePaymentItems.onlinePaymentId, onlinePayments.id))
    .where(
      and(
        or(inArray(onlinePayments.chargeId, ids), inArray(onlinePaymentItems.chargeId, ids)),
        eq(onlinePayments.status, "PENDING"),
        isNotNull(onlinePayments.providerTxId),
        gte(onlinePayments.createdAt, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}
