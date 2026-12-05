"use server";

import { and, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { billingPayments, paymentReports } from "@/db/schema";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { PAYMENT_POLICY } from "@/modules/core/security/throttle";
import { savePrivateAdmissionFile } from "@/modules/matriculas/storage";
import { sanitizeAulaText } from "@/modules/aula/sanitize";
import { computePendingAmount } from "./calculator";
import { getChargeForFinancialGuardian } from "./family-access";
import { applyChargePayment } from "./ledger";
import { hasPendingOnlinePayment, pendingReportedCop } from "./online-payments";
import { normalizeReportReference, REPORTABLE_CHANNELS } from "./payment-methods";

export interface ReportActionState {
  status: "idle" | "success" | "error";
  message?: string;
}

const reportSchema = z.object({
  chargeId: z.uuid({ error: "Cuota inválida." }),
  channel: z.enum(REPORTABLE_CHANNELS, { error: "Selecciona cómo pagaste." }),
  amountCop: z.coerce.number().int().min(1000, "El monto mínimo es $1.000."),
  referenceCode: z.string().min(4, "Escribe el número de comprobante o referencia que te dio el banco."),
  paidOn: z.iso.date({ error: "Indica la fecha del pago." }),
});

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
}

/**
 * La familia reporta un pago hecho por llave Bre-B, Nequi o transferencia.
 * El abono NO se hace aquí: queda "por verificar" hasta que Secretaría lo
 * coteje con el extracto bancario.
 */
export async function reportChargePaymentAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.view.family")) {
    return { status: "error", message: "Solo el acudiente responsable financiero puede reportar pagos." };
  }

  const parsed = reportSchema.safeParse({
    chargeId: formText(formData, "chargeId"),
    channel: formText(formData, "channel"),
    amountCop: (formText(formData, "amountCop") ?? "").replace(/[^0-9]/g, ""),
    referenceCode: normalizeReportReference(formText(formData, "referenceCode") ?? ""),
    paidOn: formText(formData, "paidOn"),
  });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Revisa los datos del pago." };
  }
  const input = parsed.data;

  const { ip } = await getRequestMeta();
  const throttle = await checkThrottle({
    action: "PAYMENT_REPORT_SUBMITTED",
    entityType: "user",
    entityId: actor.id,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) {
    return { status: "error", message: "Has enviado muchos reportes seguidos. Intenta de nuevo más tarde." };
  }

  const owned = await getChargeForFinancialGuardian(actor.id, input.chargeId);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en tu estado de cuenta." };

  const today = todayInBogota();
  const age = daysBetween(today, input.paidOn);
  if (age < 0) return { status: "error", message: "La fecha del pago no puede ser futura." };
  if (age > 90) return { status: "error", message: "Para pagos de hace más de 90 días, acércate a Secretaría." };

  const pending = computePendingAmount(owned.charge);
  if (pending <= 0) return { status: "error", message: "Esta cuota ya está saldada." };
  if (input.amountCop > pending) {
    return { status: "error", message: `El monto supera el saldo de la cuota ($${pending.toLocaleString("es-CO")}).` };
  }
  const alreadyReported = await pendingReportedCop(owned.charge.id);
  if (alreadyReported > 0 && input.amountCop > pending - alreadyReported) {
    const room = Math.max(0, pending - alreadyReported);
    return {
      status: "error",
      message:
        room > 0
          ? `Ya hay $${alreadyReported.toLocaleString("es-CO")} reportados por verificar en esta cuota: puedes reportar hasta $${room.toLocaleString("es-CO")}.`
          : "Los reportes por verificar ya cubren el saldo de esta cuota. Espera a que Secretaría los revise.",
    };
  }
  if (await hasPendingOnlinePayment({ kind: "charge", chargeId: owned.charge.id })) {
    return {
      status: "error",
      message: "Hay un pago por PSE en proceso para esta cuota. Espera la confirmación del banco antes de reportar otro pago.",
    };
  }

  // Un mismo comprobante no puede usarse para dos cuotas (ni repetirse en la misma).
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
    return { status: "error", message: "Ese número de comprobante ya fue reportado. Si es un error, comunícate con Secretaría." };
  }

  const file = formData.get("receipt");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Adjunta el comprobante (captura o PDF) para poder verificar el pago." };
  }
  const stored = await savePrivateAdmissionFile(file);
  if (!stored.ok) return { status: "error", message: stored.message };

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(paymentReports)
      .values({
        chargeId: owned.charge.id,
        reportedBy: actor.id,
        channel: input.channel,
        referenceCode: input.referenceCode,
        amountCop: input.amountCop,
        paidOn: input.paidOn,
        receiptKey: stored.storageKey,
      })
      .returning({ id: paymentReports.id });
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "PAYMENT_REPORT_SUBMITTED",
        entityType: "user",
        entityId: actor.id,
        after: {
          reportId: row!.id,
          chargeId: owned.charge.id,
          channel: input.channel,
          amountCop: input.amountCop,
          referenceCode: input.referenceCode,
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return {
    status: "success",
    message: "Recibimos tu reporte. Secretaría lo verificará con el banco y verás el abono en tu estado de cuenta.",
  };
}

const reviewSchema = z.object({
  reportId: z.uuid(),
  decision: z.enum(["VERIFY", "REJECT"]),
  amountCop: z.coerce.number().int().min(0).max(50_000_000),
  note: z.string().trim().max(240),
});

/**
 * Secretaría coteja el reporte con el extracto. VERIFICAR abona en cartera con
 * el monto realmente recibido (puede ser menor al reportado). RECHAZAR exige
 * una nota que verá la familia. Todo queda en la bitácora.
 */
export async function reviewChargeReportAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) {
    return { status: "error", message: "Solo Tesorería / Secretaría puede verificar pagos." };
  }
  const parsed = reviewSchema.safeParse({
    reportId: formText(formData, "reportId"),
    decision: formText(formData, "decision"),
    amountCop: (formText(formData, "amountCop") ?? "0").replace(/[^0-9]/g, "") || "0",
    note: sanitizeAulaText(formText(formData, "note") ?? ""),
  });
  if (!parsed.success) return { status: "error", message: "Datos de verificación inválidos." };
  const input = parsed.data;
  if (input.decision === "REJECT" && input.note.length < 5) {
    return { status: "error", message: "Escribe el motivo del rechazo (la familia lo verá)." };
  }
  if (input.decision === "VERIFY" && input.amountCop < 1000) {
    return { status: "error", message: "Escribe el monto que realmente ingresó según el extracto." };
  }

  const { ip } = await getRequestMeta();
  const result = await db.transaction(async (tx) => {
    const [report] = await tx
      .select()
      .from(paymentReports)
      .where(eq(paymentReports.id, input.reportId))
      .for("update")
      .limit(1);
    if (!report) return { ok: false as const, message: "Reporte no encontrado." };
    if (report.status !== "PENDING") return { ok: false as const, message: "Este reporte ya fue revisado." };

    const now = new Date();
    if (input.decision === "REJECT") {
      await tx
        .update(paymentReports)
        .set({ status: "REJECTED", reviewNote: input.note, reviewedBy: actor.id, reviewedAt: now })
        .where(eq(paymentReports.id, report.id));
      await recordAudit(
        {
          actorUserId: actor.id,
          action: "PAYMENT_REPORT_REJECTED",
          entityType: "payment_report",
          entityId: report.id,
          after: { chargeId: report.chargeId, referenceCode: report.referenceCode, note: input.note },
          ipAddress: ip,
        },
        tx,
      );
      return { ok: true as const, message: "Reporte rechazado. La familia verá el motivo." };
    }

    const res = await applyChargePayment(tx, {
      chargeId: report.chargeId,
      amountCop: input.amountCop,
      channel: report.channel,
      referenceCode: report.referenceCode,
      recordedBy: actor.id,
      paidAt: new Date(`${report.paidOn}T12:00:00-05:00`),
      notes: `Reporte de la familia verificado contra extracto.${input.note ? ` ${input.note}` : ""}`,
    });
    if (res.kind === "exceeds") {
      return {
        ok: false as const,
        message: `El monto supera el saldo actual de la cuota ($${res.pendingCop.toLocaleString("es-CO")}).`,
      };
    }
    if (res.kind === "not_found") return { ok: false as const, message: "La cuota ya no existe." };

    await tx
      .update(paymentReports)
      .set({
        status: "VERIFIED",
        reviewNote: input.note,
        reviewedBy: actor.id,
        reviewedAt: now,
        billingPaymentId: res.paymentId,
      })
      .where(eq(paymentReports.id, report.id));
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "PAYMENT_REPORT_VERIFIED",
        entityType: "payment_report",
        entityId: report.id,
        after: {
          chargeId: report.chargeId,
          reportedCop: report.amountCop,
          receivedCop: input.amountCop,
          receipt: res.receipt,
        },
        ipAddress: ip,
      },
      tx,
    );
    return { ok: true as const, message: `Pago verificado y abonado · Recibo ${res.receipt}.` };
  });

  if (!result.ok) return { status: "error", message: result.message };
  refresh();
  return { status: "success", message: result.message };
}
