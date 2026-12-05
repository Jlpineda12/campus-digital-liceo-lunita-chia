"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { admissionApplications, grades, levels } from "@/db/schema";
import { sanitizeAulaText } from "@/modules/aula/sanitize";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { recordAudit } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { recordVerifiedEnrollmentPayment } from "./billing-link";
import { calculateAdmissionFees } from "./catalog";
import { earlyBirdAtSubmission, effectiveDiscounts } from "./discount-policy";

export interface PaymentReviewState {
  status: "idle" | "success" | "error";
  message?: string;
}

const schema = z.object({
  applicationId: z.uuid(),
  decision: z.enum(["VERIFY", "REJECT"]),
  amountCop: z.coerce.number().int().min(0).max(50_000_000),
  note: z.string().trim().max(300),
});

/**
 * Secretaría confirma o rechaza el soporte de pago de matrícula que reportó la
 * familia en el portal. Al confirmar guarda el monto recibido; si la matrícula
 * ya está formalizada, el pago entra de una vez a la cartera con su recibo.
 * Al rechazar, la familia ve la observación y debe volver a reportar el pago.
 */
export async function reviewAdmissionPaymentAction(
  _prev: PaymentReviewState,
  formData: FormData,
): Promise<PaymentReviewState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.manage")) {
    return { status: "error", message: "Solo Secretaría o Tesorería pueden verificar pagos de matrícula." };
  }

  const parsed = schema.safeParse({
    applicationId: formText(formData, "applicationId"),
    decision: formText(formData, "decision"),
    amountCop: (formText(formData, "amountCop") ?? "0").replace(/[^0-9]/g, "") || "0",
    note: sanitizeAulaText(formText(formData, "note") ?? ""),
  });
  if (!parsed.success) return { status: "error", message: "Revisa los datos de la verificación." };
  const input = parsed.data;

  const [app] = await db
    .select({
      id: admissionApplications.id,
      trackingCode: admissionApplications.trackingCode,
      status: admissionApplications.status,
      paymentReference: admissionApplications.paymentReference,
      paymentChannel: admissionApplications.paymentChannel,
      paymentReportedAt: admissionApplications.paymentReportedAt,
      paymentVerifiedAt: admissionApplications.paymentVerifiedAt,
      estimatedEnrollmentCop: admissionApplications.estimatedEnrollmentCop,
      academicReviewedAt: admissionApplications.academicReviewedAt,
      formalizedEnrollmentId: admissionApplications.formalizedEnrollmentId,
      siblingClaimStatus: admissionApplications.siblingClaimStatus,
      earlyBirdStatus: admissionApplications.earlyBirdStatus,
      levelCode: levels.code,
    })
    .from(admissionApplications)
    .innerJoin(grades, eq(grades.id, admissionApplications.targetGradeId))
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .where(eq(admissionApplications.id, input.applicationId))
    .limit(1);
  if (!app) return { status: "error", message: "Solicitud no encontrada." };
  if (app.paymentVerifiedAt) return { status: "error", message: "Este pago ya fue verificado." };
  if (!app.paymentReference || !app.paymentChannel) {
    return { status: "error", message: "La familia aún no ha reportado un soporte de pago." };
  }

  const { ip } = await getRequestMeta();
  const now = new Date();

  if (input.decision === "REJECT") {
    if (input.note.length < 5) {
      return { status: "error", message: "Escribe qué debe corregir la familia (mínimo 5 caracteres)." };
    }
    // Sin pago válido, el pronto pago vuelve a depender de la fecha del nuevo reporte.
    const earlyBird =
      app.earlyBirdStatus === "NOT_ELIGIBLE"
        ? "NOT_ELIGIBLE"
        : earlyBirdAtSubmission(todayInBogota(now)) === "ELIGIBLE"
          ? "ELIGIBLE"
          : "EXPIRED";
    const discounts = effectiveDiscounts({ earlyBird, sibling: app.siblingClaimStatus });
    const fees = calculateAdmissionFees({ levelCode: app.levelCode, ...discounts });
    await db.transaction(async (tx) => {
      await tx
        .update(admissionApplications)
        .set({
          paymentReference: null,
          paymentChannel: null,
          paymentReportedAt: null,
          paymentRejectedAt: now,
          paymentReviewNote: input.note,
          earlyBirdStatus: earlyBird,
          ...discounts,
          estimatedEnrollmentCop: fees.enrollmentFinal,
          estimatedMonthlyCop: fees.monthlyFinal,
          status:
            app.status === "PAYMENT_REVIEW" ? (app.academicReviewedAt ? "ACADEMIC_APPROVED" : "DOCS_REVIEW") : app.status,
          updatedAt: now,
        })
        .where(eq(admissionApplications.id, app.id));
      await recordAudit(
        {
          actorUserId: actor.id,
          action: "ADMISSION_PAYMENT_REJECTED",
          entityType: "admission_application",
          entityId: app.id,
          before: { paymentReference: app.paymentReference, paymentChannel: app.paymentChannel },
          after: { note: input.note },
          ipAddress: ip,
        },
        tx,
      );
    });
    refresh();
    return { status: "success", message: `Soporte de ${app.trackingCode} rechazado. La familia verá la observación.` };
  }

  const amount = input.amountCop > 0 ? input.amountCop : app.estimatedEnrollmentCop;
  let receipt = null as string | null;
  await db.transaction(async (tx) => {
    await tx
      .update(admissionApplications)
      .set({
        paymentVerifiedAt: now,
        paymentVerifiedBy: actor.id,
        paymentAmountCop: amount,
        paymentRejectedAt: null,
        paymentReviewNote: input.note,
        updatedAt: now,
      })
      .where(eq(admissionApplications.id, app.id));
    if (app.formalizedEnrollmentId) {
      receipt = await recordVerifiedEnrollmentPayment(tx, {
        enrollmentId: app.formalizedEnrollmentId,
        amountCop: amount,
        channel: app.paymentChannel!,
        referenceCode: app.paymentReference!,
        recordedBy: actor.id,
        paidAt: app.paymentReportedAt ?? now,
      });
    }
    await recordAudit(
      {
        actorUserId: actor.id,
        action: "ADMISSION_PAYMENT_VERIFIED",
        entityType: "admission_application",
        entityId: app.id,
        after: { amountCop: amount, expectedCop: app.estimatedEnrollmentCop, receipt },
        ipAddress: ip,
      },
      tx,
    );
  });

  refresh();
  const diff = amount - app.estimatedEnrollmentCop;
  return {
    status: "success",
    message:
      `Pago de ${app.trackingCode} verificado` +
      (receipt ? ` · Recibo ${receipt}` : "") +
      (diff !== 0 ? ` · Diferencia de ${diff > 0 ? "+" : "−"}$${Math.abs(diff).toLocaleString("es-CO")}` : "") +
      ".",
  };
}
