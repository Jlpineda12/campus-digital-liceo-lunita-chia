"use server";

import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { admissionApplications, paymentReports } from "@/db/schema";
import { checkThrottle } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { PAYMENT_POLICY } from "@/modules/core/security/throttle";
import { normalizeDocumentNumber } from "@/modules/core/users/schemas";
import { computePendingAmount } from "./calculator";
import { getChargeForFinancialGuardian } from "./family-access";
import {
  guardPublicLookup,
  PUBLIC_LOOKUP_BLOCKED_MESSAGE,
  recordFailedPublicLookup,
} from "@/modules/matriculas/public-guard";
import { createOnlineCheckout, hasPendingOnlinePayment } from "./online-payments";

export interface CheckoutState {
  status: "idle" | "ready" | "error";
  url?: string;
  message?: string;
}

/** PSE de una cuota de cartera (acudiente responsable financiero). */
export async function startChargeCheckoutAction(_prev: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.view.family")) {
    return { status: "error", message: "Solo el acudiente responsable financiero puede pagar en línea." };
  }
  const chargeId = formText(formData, "chargeId") ?? "";
  if (!z.uuid().safeParse(chargeId).success) return { status: "error", message: "Cuota inválida." };

  const { ip } = await getRequestMeta();
  const throttle = await checkThrottle({
    action: "ONLINE_PAYMENT_STARTED",
    entityType: "online_payment_user",
    entityId: actor.id,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) return { status: "error", message: "Demasiados intentos de pago. Intenta más tarde." };

  const owned = await getChargeForFinancialGuardian(actor.id, chargeId);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en tu estado de cuenta." };
  const pending = computePendingAmount(owned.charge);
  if (pending <= 0) return { status: "error", message: "Esta cuota ya está saldada." };

  // Evita el doble pago: un reporte de transferencia por verificar o un PSE en curso.
  const [manual] = await db
    .select({ id: paymentReports.id })
    .from(paymentReports)
    .where(and(eq(paymentReports.chargeId, chargeId), eq(paymentReports.status, "PENDING")))
    .limit(1);
  if (manual) {
    return {
      status: "error",
      message: "Ya reportaste un pago de esta cuota y Secretaría lo está verificando. Espera la verificación antes de pagar de nuevo.",
    };
  }
  if (await hasPendingOnlinePayment({ kind: "charge", chargeId })) {
    return { status: "error", message: "Tienes un pago por PSE en proceso para esta cuota. Espera la confirmación del banco." };
  }

  const res = await createOnlineCheckout({
    target: { kind: "charge", chargeId },
    throttleKey: { entityType: "online_payment_user", entityId: actor.id },
    amountCop: pending,
    createdBy: actor.id,
    customerEmail: actor.email ?? undefined,
    customerName: `${actor.firstName} ${actor.lastName}`.trim(),
    ip,
  });
  return res.ok ? { status: "ready", url: res.url } : { status: "error", message: res.message };
}

/** PSE del pago de matrícula desde el portal público (radicado + documento). */
export async function startAdmissionCheckoutAction(
  _prev: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const trackingCode = (formText(formData, "trackingCode") ?? "").trim().toUpperCase();
  const guardianDocNumber = normalizeDocumentNumber(formText(formData, "guardianDocNumber") ?? "");
  if (!/^ADM-\d{4}-[A-Z0-9]{3,10}$/.test(trackingCode) || guardianDocNumber.length < 5) {
    return { status: "error", message: "Consulta primero tu expediente con el radicado y tu documento." };
  }

  const { ip } = await getRequestMeta();
  const throttle = await checkThrottle({
    action: "ONLINE_PAYMENT_STARTED",
    entityType: "online_payment_admission",
    entityId: trackingCode,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) return { status: "error", message: "Demasiados intentos de pago. Intenta más tarde." };
  if (!(await guardPublicLookup(trackingCode, ip))) return { status: "error", message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };

  const [app] = await db
    .select({
      id: admissionApplications.id,
      status: admissionApplications.status,
      paymentVerifiedAt: admissionApplications.paymentVerifiedAt,
      paymentReportedAt: admissionApplications.paymentReportedAt,
      paymentChannel: admissionApplications.paymentChannel,
      amountCop: admissionApplications.estimatedEnrollmentCop,
      guardianEmail: admissionApplications.guardianEmail,
      guardianFirstName: admissionApplications.guardianFirstName,
      guardianLastName: admissionApplications.guardianLastName,
    })
    .from(admissionApplications)
    .where(
      and(
        eq(admissionApplications.trackingCode, trackingCode),
        eq(admissionApplications.guardianDocNumber, guardianDocNumber),
      ),
    )
    .limit(1);
  if (!app) {
    await recordFailedPublicLookup(trackingCode, ip, "pse-matricula");
    return { status: "error", message: "Expediente no encontrado." };
  }
  if (app.status === "REJECTED") return { status: "error", message: "Esta solicitud no está activa." };
  if (app.paymentVerifiedAt) return { status: "error", message: "Tu pago de matrícula ya está verificado." };
  // Evita el doble pago: soporte de transferencia por verificar o PSE en curso.
  if (app.paymentReportedAt && app.paymentChannel && app.paymentChannel !== "PSE" && app.paymentChannel !== "CARD") {
    return {
      status: "error",
      message: "Ya reportaste un pago de matrícula y Secretaría lo está verificando. Espera la verificación antes de pagar de nuevo.",
    };
  }
  if (await hasPendingOnlinePayment({ kind: "admission", applicationId: app.id })) {
    return { status: "error", message: "Tienes un pago por PSE en proceso. Espera la confirmación del banco." };
  }

  const res = await createOnlineCheckout({
    target: { kind: "admission", applicationId: app.id },
    throttleKey: { entityType: "online_payment_admission", entityId: trackingCode },
    amountCop: app.amountCop,
    createdBy: null,
    customerEmail: app.guardianEmail,
    customerName: `${app.guardianFirstName} ${app.guardianLastName}`.trim(),
    ip,
  });
  return res.ok ? { status: "ready", url: res.url } : { status: "error", message: res.message };
}
