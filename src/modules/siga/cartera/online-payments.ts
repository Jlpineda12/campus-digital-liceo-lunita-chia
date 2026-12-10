import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { admissionApplications, onlinePaymentItems, onlinePayments, paymentReports } from "@/db/schema";
import { recordAudit } from "@/modules/core/audit/service";
import { recordVerifiedEnrollmentPayment } from "@/modules/matriculas/billing-link";
import { applyChargePayment } from "./ledger";
import { hasPendingOnlinePaymentForCharges } from "./multi-month";
import { onlineReference } from "./payment-methods";
import { appBaseUrl, getWompiConfig } from "./payment-settings";
import {
  buildCheckoutUrl,
  channelForWompiMethod,
  checkApprovedTransaction,
  decideWompiTransition,
  integritySignature,
  type WompiTransaction,
  type WompiTxStatus,
} from "./wompi";

export type CheckoutTarget =
  | { kind: "charge"; chargeId: string }
  | { kind: "admission"; applicationId: string };

/** Lo que se cobra al iniciar un pago: una o varias cuotas (varios meses) o la matrícula. */
export type CheckoutCreateTarget =
  | { kind: "charge"; items: Array<{ chargeId: string; amountCop: number }> }
  | { kind: "admission"; applicationId: string };

/** Canales que la familia reporta a mano (no los confirma la pasarela). */
const MANUAL_CHANNELS = new Set(["BRE_B", "NEQUI", "DAVIPLATA", "BANK_TRANSFER", "CASH"]);

/**
 * ¿Hay un pago en línea que el banco aún está procesando? Solo cuenta si la
 * pasarela ya creó la transacción (`providerTxId`): un checkout abandonado no
 * bloquea a la familia que prefiere pagar por Bre-B o Nequi.
 */
export async function hasPendingOnlinePayment(target: CheckoutTarget): Promise<boolean> {
  if (target.kind === "charge") return hasPendingOnlinePaymentForCharges([target.chargeId]);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [row] = await db
    .select({ id: onlinePayments.id })
    .from(onlinePayments)
    .where(
      and(
        eq(onlinePayments.applicationId, target.applicationId),
        eq(onlinePayments.status, "PENDING"),
        isNotNull(onlinePayments.providerTxId),
        gte(onlinePayments.createdAt, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Suma de los reportes de pago (transferencia, Bre-B, Nequi…) que siguen «por
 * verificar» en una cuota. Un reporte nuevo no puede pasar del saldo menos lo
 * ya reportado: evita apilar reportes que juntos superan lo que se debe.
 */
export async function pendingReportedCop(chargeId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${paymentReports.amountCop}), 0)::int` })
    .from(paymentReports)
    .where(and(eq(paymentReports.chargeId, chargeId), eq(paymentReports.status, "PENDING")));
  return row?.total ?? 0;
}

/**
 * Crea la intención de pago y devuelve la URL firmada del checkout de Wompi.
 * `throttleKey` es la "cuenta" del límite de intentos: el registro de
 * auditoría se guarda con esa entidad para que `checkThrottle` lo cuente.
 */
export async function createOnlineCheckout(input: {
  target: CheckoutCreateTarget;
  throttleKey: { entityType: string; entityId: string };
  amountCop: number;
  createdBy: string | null;
  customerEmail?: string;
  customerName?: string;
  ip: string | null;
}): Promise<{ ok: true; url: string; reference: string } | { ok: false; message: string }> {
  const cfg = getWompiConfig();
  const base = appBaseUrl();
  if (!cfg || !base) return { ok: false, message: "El pago en línea (PSE) aún no está habilitado por Tesorería." };
  if (!Number.isInteger(input.amountCop) || input.amountCop < 1500 || input.amountCop > 50_000_000) {
    return { ok: false, message: "Monto fuera del rango permitido para pago en línea." };
  }
  const items = input.target.kind === "charge" ? input.target.items : [];
  if (
    input.target.kind === "charge" &&
    (items.length === 0 ||
      items.some((i) => !Number.isInteger(i.amountCop) || i.amountCop <= 0) ||
      items.reduce((sum, i) => sum + i.amountCop, 0) !== input.amountCop)
  ) {
    return { ok: false, message: "El total no coincide con las cuotas elegidas." };
  }

  const year = new Date().getFullYear();
  const reference = onlineReference(year, randomBytes(4).toString("hex"));
  const amountInCents = input.amountCop * 100;
  // La intención vence en 2 horas: un enlace viejo no puede reutilizarse.
  const expirationTime = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
  const signature = integritySignature({
    reference,
    amountInCents,
    currency: "COP",
    expirationTime,
    integritySecret: cfg.integritySecret,
  });

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(onlinePayments)
      .values({
        reference,
        chargeId: items[0]?.chargeId ?? null,
        applicationId: input.target.kind === "admission" ? input.target.applicationId : null,
        amountCop: input.amountCop,
        createdBy: input.createdBy,
      })
      .returning({ id: onlinePayments.id });
    if (items.length > 0) {
      await tx.insert(onlinePaymentItems).values(
        items.map((i, position) => ({ onlinePaymentId: row!.id, chargeId: i.chargeId, amountCop: i.amountCop, position })),
      );
    }
    await recordAudit(
      {
        actorUserId: input.createdBy,
        action: "ONLINE_PAYMENT_STARTED",
        entityType: input.throttleKey.entityType,
        entityId: input.throttleKey.entityId,
        after: {
          onlinePaymentId: row!.id,
          reference,
          amountCop: input.amountCop,
          target: input.target.kind,
          ...(items.length > 1 ? { months: items.length } : {}),
        },
        ipAddress: input.ip,
      },
      tx,
    );
  });

  return {
    ok: true,
    reference,
    url: buildCheckoutUrl({
      publicKey: cfg.publicKey,
      reference,
      amountInCents,
      signature,
      expirationTime,
      redirectUrl: `${base}/pagos/resultado`,
      customerEmail: input.customerEmail,
      customerName: input.customerName,
    }),
  };
}

/** Consulta la transacción en Wompi con la llave privada (fuente de verdad). */
export async function fetchWompiTransaction(transactionId: string): Promise<WompiTransaction | null> {
  const cfg = getWompiConfig();
  if (!cfg || !/^[\w-]{5,80}$/.test(transactionId)) return null;
  try {
    const res = await fetch(`${cfg.apiBase}/transactions/${encodeURIComponent(transactionId)}`, {
      headers: { Authorization: `Bearer ${cfg.privateKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: WompiTransaction };
    const t = json.data;
    if (!t || typeof t.reference !== "string" || typeof t.amount_in_cents !== "number") return null;
    return t;
  } catch {
    return null;
  }
}

export interface ApplyOutcome {
  found: boolean;
  status: WompiTxStatus | null;
  target: "charge" | "admission" | null;
  receipt: string | null;
  anomaly: string | null;
  amountCop: number | null;
  reference: string | null;
}

/**
 * Aplica una transacción confirmada por Wompi (evento firmado o consulta con
 * llave privada). Idempotente: se puede llamar muchas veces con la misma.
 * Solo abona si referencia, monto y moneda coinciden con lo que pedimos.
 */
export async function applyWompiTransaction(
  t: WompiTransaction,
  source: "event" | "lookup",
): Promise<ApplyOutcome> {
  const none: ApplyOutcome = {
    found: false,
    status: null,
    target: null,
    receipt: null,
    anomaly: null,
    amountCop: null,
    reference: null,
  };
  if (!/^LUN-\d{4}-[0-9A-F]{8}$/.test(t.reference ?? "")) return none;

  return db.transaction(async (tx) => {
    const [op] = await tx
      .select()
      .from(onlinePayments)
      .where(eq(onlinePayments.reference, t.reference))
      .for("update")
      .limit(1);
    if (!op) return none;

    const base: ApplyOutcome = {
      found: true,
      status: op.status,
      target: op.chargeId ? "charge" : op.applicationId ? "admission" : null,
      receipt: null,
      anomaly: op.anomaly,
      amountCop: op.amountCop,
      reference: op.reference,
    };

    // Las pasarelas reenvían eventos y pueden llegar en desorden: un evento viejo
    // ("PENDING" después de "APPROVED") nunca hace retroceder el estado.
    const decision = decideWompiTransition(op.status, t.status);
    if (decision === "ignore") return base;
    if (decision === "flag_void") {
      if (op.providerTxId && op.providerTxId !== t.id) return base;
      const anomaly = "La pasarela ANULÓ un pago que ya estaba aprobado. Revisar el reverso y ajustar la cartera.";
      if (op.anomaly === anomaly) return base;
      await tx
        .update(onlinePayments)
        .set({ anomaly, updatedAt: new Date() })
        .where(eq(onlinePayments.id, op.id));
      await recordAudit(
        {
          actorUserId: null,
          action: "ONLINE_PAYMENT_ANOMALY",
          entityType: "online_payment",
          entityId: op.id,
          after: { reference: op.reference, providerTxId: t.id, status: t.status, source, anomaly },
        },
        tx,
      );
      return { ...base, anomaly };
    }

    const status = t.status;
    const now = new Date();
    if (status !== "APPROVED") {
      await tx
        .update(onlinePayments)
        .set({ status, providerTxId: t.id, paymentMethod: t.payment_method_type ?? null, updatedAt: now })
        .where(eq(onlinePayments.id, op.id));
      if (status !== "PENDING") {
        await recordAudit(
          {
            actorUserId: null,
            action: "ONLINE_PAYMENT_FAILED",
            entityType: "online_payment",
            entityId: op.id,
            after: { reference: op.reference, status, source, method: t.payment_method_type ?? null },
          },
          tx,
        );
      }
      return { ...base, status };
    }

    const check = checkApprovedTransaction(t, { reference: op.reference, amountCop: op.amountCop });
    const channel = channelForWompiMethod(t.payment_method_type);
    let anomaly = check.ok ? null : check.anomaly;
    let receipt: string | null = null;
    let billingPaymentId: string | null = null;
    let doublePayWarning: string | null = null;

    if (!anomaly && op.chargeId) {
      // Un pago puede cubrir varios meses: se abona cada uno con lo que le toca.
      const items = await tx
        .select({ chargeId: onlinePaymentItems.chargeId, amountCop: onlinePaymentItems.amountCop })
        .from(onlinePaymentItems)
        .where(eq(onlinePaymentItems.onlinePaymentId, op.id))
        .orderBy(asc(onlinePaymentItems.position));
      const plan = items.length > 0 ? items : [{ chargeId: op.chargeId, amountCop: op.amountCop }];
      const receipts: string[] = [];
      let notAppliedCop = 0;
      for (const item of plan) {
        const res = await applyChargePayment(tx, {
          chargeId: item.chargeId,
          amountCop: item.amountCop,
          channel,
          referenceCode: `${op.reference} · ${t.id}`,
          recordedBy: null,
          paidAt: now,
          notes: `Pago en línea confirmado por la pasarela (${t.payment_method_type ?? "PSE"})${plan.length > 1 ? ` · ${plan.length} meses` : ""}.`,
          // Si un mes ya se pagó por otro medio, se abona lo que falta y el resto queda para revisar.
          capToPending: true,
        });
        if (res.kind === "applied" || res.kind === "duplicate") {
          receipts.push(res.receipt);
          if (!billingPaymentId) billingPaymentId = res.paymentId;
          if (res.kind === "applied") notAppliedCop += item.amountCop - res.appliedCop;
        } else {
          notAppliedCop += item.amountCop;
        }
      }
      receipt = receipts.length > 0 ? receipts.join(", ") : null;
      if (notAppliedCop > 0) {
        anomaly = `Se recibieron ${notAppliedCop.toLocaleString("es-CO")} pesos más de lo que se debía (una cuota ya tenía saldo menor o no existe). Revisar posible doble pago y devolución.`;
      }
      const [manual] = await tx
        .select({ channel: paymentReports.channel, referenceCode: paymentReports.referenceCode })
        .from(paymentReports)
        .where(
          and(
            inArray(
              paymentReports.chargeId,
              plan.map((i) => i.chargeId),
            ),
            eq(paymentReports.status, "PENDING"),
          ),
        )
        .limit(1);
      if (manual) {
        doublePayWarning = `La familia también reportó un pago por ${manual.channel} (ref. ${manual.referenceCode}) para una de estas cuotas. Revisar posible doble pago antes de verificarlo.`;
      }
    } else if (!anomaly && op.applicationId) {
      const [app] = await tx
        .select({
          id: admissionApplications.id,
          status: admissionApplications.status,
          paymentVerifiedAt: admissionApplications.paymentVerifiedAt,
          paymentReportedAt: admissionApplications.paymentReportedAt,
          paymentChannel: admissionApplications.paymentChannel,
          paymentReference: admissionApplications.paymentReference,
          formalizedEnrollmentId: admissionApplications.formalizedEnrollmentId,
        })
        .from(admissionApplications)
        .where(eq(admissionApplications.id, op.applicationId))
        .for("update")
        .limit(1);
      if (!app) {
        anomaly = "La solicitud de matrícula ya no existe.";
      } else if (app.paymentVerifiedAt) {
        anomaly = "La matrícula ya tenía un pago verificado. Revisar posible doble pago.";
      } else {
        if (app.paymentReportedAt && app.paymentChannel && MANUAL_CHANNELS.has(app.paymentChannel)) {
          // El reporte manual se reemplaza por el PSE: se deja constancia para revisar devolución.
          doublePayWarning = `La familia también había reportado un pago por ${app.paymentChannel} (ref. ${app.paymentReference ?? "sin referencia"}). Revisar posible doble pago y devolución.`;
        }
        await tx
          .update(admissionApplications)
          .set({
            paymentChannel: channel,
            paymentReference: `${op.reference} · ${t.id}`,
            paymentReportedAt: app.paymentReportedAt ?? now,
            paymentVerifiedAt: now,
            paymentVerifiedBy: null,
            paymentAmountCop: op.amountCop,
            paymentRejectedAt: null,
            paymentReviewNote: "",
            status: app.status === "ENROLLED" ? "ENROLLED" : app.status === "REJECTED" ? "REJECTED" : "PAYMENT_REVIEW",
            updatedAt: now,
          })
          .where(eq(admissionApplications.id, app.id));
        if (app.formalizedEnrollmentId) {
          receipt = await recordVerifiedEnrollmentPayment(tx, {
            enrollmentId: app.formalizedEnrollmentId,
            amountCop: op.amountCop,
            channel,
            referenceCode: `${op.reference} · ${t.id}`,
            recordedBy: null,
            paidAt: now,
          });
        }
      }
    }

    await tx
      .update(onlinePayments)
      .set({
        status: "APPROVED",
        providerTxId: t.id,
        paymentMethod: t.payment_method_type ?? null,
        anomaly,
        // Con varios meses puede haberse abonado una parte aunque haya algo por revisar.
        appliedAt: anomaly && !receipt ? null : now,
        billingPaymentId,
        updatedAt: now,
      })
      .where(eq(onlinePayments.id, op.id));

    await recordAudit(
      {
        actorUserId: null,
        action: anomaly ? "ONLINE_PAYMENT_ANOMALY" : "ONLINE_PAYMENT_APPROVED",
        entityType: "online_payment",
        entityId: op.id,
        after: {
          reference: op.reference,
          providerTxId: t.id,
          amountCop: op.amountCop,
          method: t.payment_method_type ?? null,
          source,
          receipt,
          anomaly,
        },
      },
      tx,
    );
    if (doublePayWarning) {
      await recordAudit(
        {
          actorUserId: null,
          action: "ONLINE_PAYMENT_ANOMALY",
          entityType: "online_payment",
          entityId: op.id,
          after: { reference: op.reference, receipt, anomaly: doublePayWarning },
        },
        tx,
      );
    }

    return { ...base, status: "APPROVED", receipt, anomaly };
  });
}
