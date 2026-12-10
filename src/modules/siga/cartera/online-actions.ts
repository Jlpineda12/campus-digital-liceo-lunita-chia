"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { admissionApplications } from "@/db/schema";
import { checkThrottle } from "@/modules/core/audit/service";
import { requireSession } from "@/modules/core/auth/guards";
import { can } from "@/modules/core/auth/permissions";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { PAYMENT_POLICY } from "@/modules/core/security/throttle";
import { normalizeDocumentNumber } from "@/modules/core/users/schemas";
import { getChargeForFinancialGuardian } from "./family-access";
import {
  guardPublicLookup,
  PUBLIC_LOOKUP_BLOCKED_MESSAGE,
  recordFailedPublicLookup,
} from "@/modules/matriculas/public-guard";
import { chargesBusyMessage, readChargeIds, resolvePayableCharges } from "./multi-month";
import { createOnlineCheckout, hasPendingOnlinePayment } from "./online-payments";

export interface CheckoutState {
  status: "idle" | "ready" | "error";
  url?: string;
  message?: string;
}

/**
 * PSE de una o varias cuotas de cartera (acudiente responsable financiero).
 * La familia puede pagar varios meses seguidos de una vez; el total lo calcula
 * el servidor con el saldo de cada cuota.
 */
export async function startChargeCheckoutAction(_prev: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const actor = await requireSession();
  if (!can(actor.role, "billing.view.family")) {
    return { status: "error", message: "Solo el acudiente responsable financiero puede pagar en línea." };
  }
  const chargeIds = readChargeIds(formData);
  if (!chargeIds) return { status: "error", message: "Cuota inválida." };

  const { ip } = await getRequestMeta();
  const throttle = await checkThrottle({
    action: "ONLINE_PAYMENT_STARTED",
    entityType: "online_payment_user",
    entityId: actor.id,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) return { status: "error", message: "Demasiados intentos de pago. Intenta más tarde." };

  // La primera cuota prueba que la matrícula es de esta familia; las demás deben ser de la misma.
  const owned = await getChargeForFinancialGuardian(actor.id, chargeIds[0]!);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en tu estado de cuenta." };
  const payable = await resolvePayableCharges(owned.charge.enrollmentId, chargeIds);
  if (!payable.ok) return { status: "error", message: payable.message };

  // Evita el doble pago: un reporte de transferencia por verificar o un PSE en curso.
  const busy = await chargesBusyMessage(chargeIds);
  if (busy) return { status: "error", message: busy };

  const res = await createOnlineCheckout({
    target: { kind: "charge", items: payable.charges.map((c) => ({ chargeId: c.id, amountCop: c.pendingCop })) },
    throttleKey: { entityType: "online_payment_user", entityId: actor.id },
    amountCop: payable.totalCop,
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
