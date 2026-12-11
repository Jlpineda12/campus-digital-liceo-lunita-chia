"use server";

import { and, asc, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { billingCharges, paymentReports } from "@/db/schema";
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
import { allocateInOrder } from "./multi-month-rules";
import { readChargeIds } from "./multi-month";
import { normalizeReportReference, REPORTABLE_CHANNELS } from "./payment-methods";
import { insertChargeReports, planChargeReport, reportSuccessMessage } from "./report-core";

export interface ReportActionState {
  status: "idle" | "success" | "error";
  message?: string;
}

const reportSchema = z.object({
  channel: z.enum(REPORTABLE_CHANNELS, { error: "Selecciona cómo pagaste." }),
  amountCop: z.coerce.number().int().min(1000, "El monto mínimo es $1.000.").max(50_000_000, "Monto inválido."),
  referenceCode: z.string().min(4, "Escribe el número de comprobante o referencia que te dio el banco."),
  paidOn: z.iso.date({ error: "Indica la fecha del pago." }),
});

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
}

/**
 * La familia reporta un pago hecho por llave Bre-B, Nequi o transferencia, de
 * una cuota o de varios meses seguidos con un solo comprobante. El abono NO se
 * hace aquí: queda "por verificar" hasta que Secretaría lo coteje con el banco.
 */
export async function reportChargePaymentAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.view.family")) {
    return { status: "error", message: "Solo el acudiente responsable financiero puede reportar pagos." };
  }

  const chargeIds = readChargeIds(formData);
  if (!chargeIds) return { status: "error", message: "Cuota inválida." };
  const parsed = reportSchema.safeParse({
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

  // La primera cuota prueba que la matrícula es de esta familia; las demás deben ser de la misma.
  const owned = await getChargeForFinancialGuardian(actor.id, chargeIds[0]!);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en tu estado de cuenta." };

  const age = daysBetween(todayInBogota(), input.paidOn);
  if (age < 0) return { status: "error", message: "La fecha del pago no puede ser futura." };
  if (age > 90) return { status: "error", message: "Para pagos de hace más de 90 días, acércate a Secretaría." };

  const plan = await planChargeReport({
    enrollmentId: owned.charge.enrollmentId,
    chargeIds,
    amountCop: input.amountCop,
    referenceCode: input.referenceCode,
  });
  if (!plan.ok) return { status: "error", message: plan.message };

  const file = formData.get("receipt");
  if (!(file instanceof File) || file.size === 0) {
    return { status: "error", message: "Adjunta la foto o captura del comprobante para poder verificar el pago." };
  }
  const stored = await savePrivateAdmissionFile(file, { imagesOnly: true });
  if (!stored.ok) return { status: "error", message: stored.message };

  await db.transaction(async (tx) => {
    const { reportIds, batchId } = await insertChargeReports(tx, {
      rows: plan.rows,
      reportedBy: actor.id,
      channel: input.channel,
      referenceCode: input.referenceCode,
      paidOn: input.paidOn,
      receiptKey: stored.storageKey,
    });
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "PAYMENT_REPORT_SUBMITTED",
        entityType: "user",
        entityId: actor.id,
        after: {
          reportId: reportIds[0],
          chargeId: plan.rows[0]!.chargeId,
          channel: input.channel,
          amountCop: input.amountCop,
          referenceCode: input.referenceCode,
          ...(batchId ? { batchId, months: plan.rows.length, reportIds, chargeIds: plan.rows.map((r) => r.chargeId) } : {}),
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  return { status: "success", message: reportSuccessMessage(plan.rows.length) };
}

const reviewSchema = z.object({
  reportId: z.uuid(),
  decision: z.enum(["VERIFY", "REJECT"]),
  amountCop: z.coerce.number().int().min(0).max(50_000_000),
  note: z.string().trim().max(240),
});

/** Cancela la transacción de revisión (no se abona ningún mes) con un mensaje para Secretaría. */
class ReviewAbort extends Error {}

/**
 * Secretaría coteja el reporte con el extracto. VERIFICAR abona en cartera con
 * el monto realmente recibido (puede ser menor al reportado). RECHAZAR exige
 * una nota que verá la familia. Todo queda en la bitácora.
 *
 * Un pago de varios meses (mismo lote) se revisa completo: el monto recibido se
 * reparte mes a mes en orden, y si no alcanza para los últimos, esos meses se
 * marcan como no verificados para que la familia los vea pendientes.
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
  const result = await db
    .transaction(async (tx) => {
      const [report] = await tx
        .select()
        .from(paymentReports)
        .where(eq(paymentReports.id, input.reportId))
        .for("update")
        .limit(1);
      if (!report) return { ok: false as const, message: "Reporte no encontrado." };
      if (report.status !== "PENDING") return { ok: false as const, message: "Este reporte ya fue revisado." };

      // Todos los meses del mismo pago, en el orden del calendario.
      const group = await tx
        .select({ report: paymentReports, charge: billingCharges })
        .from(paymentReports)
        .innerJoin(billingCharges, eq(billingCharges.id, paymentReports.chargeId))
        .where(
          report.batchId
            ? and(eq(paymentReports.batchId, report.batchId), eq(paymentReports.status, "PENDING"))
            : eq(paymentReports.id, report.id),
        )
        .orderBy(asc(billingCharges.billingMonth), asc(billingCharges.dueDate))
        .for("update");
      if (group.length === 0) return { ok: false as const, message: "La cuota ya no existe." };

      const now = new Date();
      if (input.decision === "REJECT") {
        for (const { report: r } of group) {
          await tx
            .update(paymentReports)
            .set({ status: "REJECTED", reviewNote: input.note, reviewedBy: actor.id, reviewedAt: now })
            .where(eq(paymentReports.id, r.id));
          await recordAudit(
            {
              actorUserId: actor.id,
              action: "PAYMENT_REPORT_REJECTED",
              entityType: "payment_report",
              entityId: r.id,
              after: { chargeId: r.chargeId, referenceCode: r.referenceCode, note: input.note, batchId: r.batchId },
              ipAddress: ip,
            },
            tx,
          );
        }
        return { ok: true as const, message: "Reporte rechazado. La familia verá el motivo." };
      }

      const { allocations, leftoverCop } = allocateInOrder(
        input.amountCop,
        group.map(({ charge }) => ({ chargeId: charge.id, pendingCop: computePendingAmount(charge) })),
      );
      if (leftoverCop > 0) {
        const pendingTotal = input.amountCop - leftoverCop;
        return {
          ok: false as const,
          message: `El monto supera el saldo actual ${group.length > 1 ? "de los meses" : "de la cuota"} ($${pendingTotal.toLocaleString("es-CO")}).`,
        };
      }

      const receipts: string[] = [];
      for (const [i, { report: r }] of group.entries()) {
        const amount = allocations[i]!.amountCop;
        if (amount <= 0) {
          const note = "El valor que ingresó solo alcanzó para los meses anteriores de este mismo pago.";
          await tx
            .update(paymentReports)
            .set({ status: "REJECTED", reviewNote: note, reviewedBy: actor.id, reviewedAt: now })
            .where(eq(paymentReports.id, r.id));
          await recordAudit(
            {
              actorUserId: actor.id,
              action: "PAYMENT_REPORT_REJECTED",
              entityType: "payment_report",
              entityId: r.id,
              after: { chargeId: r.chargeId, referenceCode: r.referenceCode, note, batchId: r.batchId },
              ipAddress: ip,
            },
            tx,
          );
          continue;
        }
        const res = await applyChargePayment(tx, {
          chargeId: r.chargeId,
          amountCop: amount,
          channel: r.channel,
          referenceCode: r.referenceCode,
          recordedBy: actor.id,
          paidAt: new Date(`${r.paidOn}T12:00:00-05:00`),
          notes: `Reporte de la familia verificado contra extracto${group.length > 1 ? ` (pago de ${group.length} meses)` : ""}.${input.note ? ` ${input.note}` : ""}`,
        });
        if (res.kind === "exceeds") {
          throw new ReviewAbort(`El monto supera el saldo actual de la cuota ($${res.pendingCop.toLocaleString("es-CO")}).`);
        }
        if (res.kind === "not_found") throw new ReviewAbort("La cuota ya no existe.");

        await tx
          .update(paymentReports)
          .set({
            status: "VERIFIED",
            reviewNote: input.note,
            reviewedBy: actor.id,
            reviewedAt: now,
            billingPaymentId: res.paymentId,
          })
          .where(eq(paymentReports.id, r.id));
        await recordAudit(
          {
            actorUserId: actor.id,
            action: "PAYMENT_REPORT_VERIFIED",
            entityType: "payment_report",
            entityId: r.id,
            after: {
              chargeId: r.chargeId,
              reportedCop: r.amountCop,
              receivedCop: amount,
              receipt: res.receipt,
              batchId: r.batchId,
            },
            ipAddress: ip,
          },
          tx,
        );
        receipts.push(res.receipt);
      }
      return {
        ok: true as const,
        message:
          receipts.length > 1
            ? `${receipts.length} meses verificados y abonados · Recibos ${receipts.join(", ")}.`
            : `Pago verificado y abonado · Recibo ${receipts[0]}.`,
      };
    })
    .catch((err: unknown) => {
      if (err instanceof ReviewAbort) return { ok: false as const, message: err.message };
      throw err;
    });

  if (!result.ok) return { status: "error", message: result.message };
  refresh();
  return { status: "success", message: result.message };
}
