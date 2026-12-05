"use server";

import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { billingPayments, paymentReports, publicPayChallenges } from "@/db/schema";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { checkThrottle, recordAudit } from "@/modules/core/audit/service";
import { formText } from "@/modules/core/auth/schemas";
import { getRequestMeta } from "@/modules/core/auth/session";
import { PAYMENT_POLICY, PUBLIC_CODE_POLICY } from "@/modules/core/security/throttle";
import { sendMail } from "@/modules/core/notifications/mailer";
import {
  guardPublicLookup,
  guardPublicUpload,
  publicLookupKeyForDocument,
  PUBLIC_LOOKUP_BLOCKED_MESSAGE,
  PUBLIC_UPLOAD_BLOCKED_MESSAGE,
  recordFailedPublicLookup,
  recordPublicUpload,
} from "@/modules/matriculas/public-guard";
import { savePrivateAdmissionFile } from "@/modules/matriculas/storage";
import type { CheckoutState } from "@/modules/siga/cartera/online-actions";
import { computePendingAmount } from "@/modules/siga/cartera/calculator";
import { createOnlineCheckout, hasPendingOnlinePayment, pendingReportedCop } from "@/modules/siga/cartera/online-payments";
import { normalizeReportReference, REPORTABLE_CHANNELS } from "@/modules/siga/cartera/payment-methods";
import type { ReportActionState } from "@/modules/siga/cartera/report-actions";
import {
  findPublicFamily,
  getChargeForPublicFamily,
  getPublicStatement,
  readPublicDocs,
  type PublicFamilyKey,
  type PublicFamilyStatement,
} from "./public-account";
import { maskEmail, maskStudentName } from "./mask";
import {
  CODE_TTL_MS,
  createPayChallenge,
  endPortalSession,
  getPortalFamily,
  getPortalFamilyFor,
  startPortalSession,
  verifyPayChallenge,
} from "./public-session";

/**
 * Acciones del portal público de pagos, en tres pasos:
 * 1. Documento del estudiante + del acudiente (límite de intentos por IP y por
 *    estudiante) → código de 6 dígitos al correo del acudiente.
 * 2. Código → sesión de pago de 20 min en cookie httpOnly (SameSite=Strict).
 * 3. Pagar (PSE) o reportar un pago: cada acción revalida esa sesión, la cuota
 *    contra el estudiante y calcula el monto en el servidor.
 */

export interface PublicAccessState {
  status: "idle" | "code-sent" | "verified" | "error";
  message?: string;
  /** Reto del código enviado (paso 2). No es secreto: sin el código no sirve. */
  challengeId?: string;
  /** Correo enmascarado al que se envió el código: «la••••••@gmail.com». */
  emailHint?: string;
  statement?: PublicFamilyStatement;
  /** Fin de la sesión de pago (ISO) para mostrar el contador. */
  expiresAt?: string;
}

const NOT_FOUND =
  "No encontramos un estudiante con esos datos. Revisa los dos documentos: el del estudiante y el del acudiente registrado en la matrícula.";
const SESSION_EXPIRED = "Tu sesión de pago venció por seguridad. Verifica tu identidad de nuevo para continuar.";

type Identified = { ok: true; family: PublicFamilyKey; ip: string | null } | { ok: false; message: string };

async function identify(formData: FormData, where: string): Promise<Identified> {
  const docs = readPublicDocs((key) => formText(formData, key) ?? null);
  if (!docs) return { ok: false, message: "Escribe el documento del estudiante y el del acudiente (solo números)." };
  const { ip } = await getRequestMeta();
  // La "cuenta" del límite es el documento del estudiante: probar muchos
  // documentos de acudiente contra un mismo niño se bloquea aunque cambie la IP.
  // Clave con hash: el número de documento nunca queda en audit_logs (Ley 1581).
  const key = publicLookupKeyForDocument(docs.student);
  if (!(await guardPublicLookup(key, ip))) return { ok: false, message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };
  const family = await findPublicFamily(docs.student, docs.guardian);
  if (!family) {
    await recordFailedPublicLookup(key, ip, where);
    return { ok: false, message: NOT_FOUND };
  }
  return { ok: true, family, ip };
}

function codeEmail(studentLabel: string, code: string): { subject: string; text: string; html: string } {
  const minutes = Math.round(CODE_TTL_MS / 60000);
  const text = [
    "Hola,",
    "",
    `Alguien pidió consultar y pagar el estado de cuenta de ${studentLabel} en el portal de pagos del Liceo Lunita de Chía.`,
    "",
    `Tu código de verificación es: ${code}`,
    `Vence en ${minutes} minutos y solo sirve una vez.`,
    "",
    "Si no fuiste tú, ignora este correo: sin el código nadie puede ver ni pagar. Si recibes varios sin pedirlos, avísale a Secretaría.",
    "Nunca te pediremos este código por teléfono, WhatsApp ni redes sociales.",
  ].join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#13213c;max-width:520px">
  <p>Hola,</p>
  <p>Alguien pidió consultar y pagar el estado de cuenta de <strong>${escapeHtml(studentLabel)}</strong> en el portal de pagos del Liceo Lunita de Chía.</p>
  <p style="margin:24px 0;font-size:13px;color:#5b6478">Tu código de verificación</p>
  <p style="font-size:32px;font-weight:800;letter-spacing:8px;margin:0 0 8px">${code}</p>
  <p style="font-size:13px;color:#5b6478">Vence en ${minutes} minutos y solo sirve una vez.</p>
  <p style="font-size:13px;color:#5b6478">Si no fuiste tú, ignora este correo: sin el código nadie puede ver ni pagar. Nunca te pediremos este código por teléfono, WhatsApp ni redes sociales.</p>
</div>`;
  return { subject: "Código para tu portal de pagos · Liceo Lunita", text, html };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/**
 * Paso 1: los dos documentos coinciden → se envía un código de 6 dígitos al
 * correo del acudiente responsable financiero (segundo factor: posesión).
 */
export async function requestPublicPayCodeAction(
  _prev: PublicAccessState,
  formData: FormData,
): Promise<PublicAccessState> {
  const who = await identify(formData, "pagos-consulta");
  if (!who.ok) return { status: "error", message: who.message };
  const { family, ip } = who;
  if (!family.guardianEmail) {
    return {
      status: "error",
      message: "El acudiente no tiene un correo registrado. Comunícate con Secretaría para actualizarlo y poder pagar en línea.",
    };
  }

  const throttle = await checkThrottle({
    action: "PUBLIC_PAY_CODE_SENT",
    entityType: "public_pay_code",
    entityId: family.studentId,
    ip,
    policy: PUBLIC_CODE_POLICY,
  });
  if (throttle.blocked) {
    return {
      status: "error",
      message: "Ya enviamos varios códigos en poco tiempo. Revisa tu correo (también la carpeta de spam) o intenta en unos minutos.",
    };
  }

  const { challengeId, code } = await createPayChallenge(family, ip);
  const sent = await sendMail({
    to: family.guardianEmail,
    ...codeEmail(maskStudentName(family.studentFirstName, family.studentLastName), code),
  });
  await recordAudit({
    actorUserId: null,
    action: "PUBLIC_PAY_CODE_SENT",
    entityType: "public_pay_code",
    entityId: family.studentId,
    after: { challengeId, delivered: sent },
    ipAddress: ip,
  });
  if (!sent) {
    return { status: "error", message: "No pudimos enviar el código en este momento. Intenta de nuevo o comunícate con Secretaría." };
  }
  return { status: "code-sent", challengeId, emailHint: maskEmail(family.guardianEmail) };
}

/** Paso 2: código correcto → sesión de pago de 20 minutos y estado de cuenta. */
export async function verifyPublicPayCodeAction(
  prev: PublicAccessState,
  formData: FormData,
): Promise<PublicAccessState> {
  const challengeId = formText(formData, "challengeId") ?? "";
  const code = formText(formData, "code") ?? "";
  const keep = { challengeId: prev.challengeId, emailHint: prev.emailHint };
  if (!z.uuid().safeParse(challengeId).success) return { status: "error", message: SESSION_EXPIRED };
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    return { status: "code-sent", ...keep, message: "Escribe los 6 dígitos del código que llegó a tu correo." };
  }
  const { ip } = await getRequestMeta();
  const [owner] = await db
    .select({ studentId: publicPayChallenges.studentId })
    .from(publicPayChallenges)
    .where(eq(publicPayChallenges.id, challengeId))
    .limit(1);
  const key = `OTP:${owner?.studentId ?? "desconocido"}`;
  if (!(await guardPublicLookup(key, ip))) return { status: "error", message: PUBLIC_LOOKUP_BLOCKED_MESSAGE };

  const result = await verifyPayChallenge(challengeId, code);
  if (!result.ok) {
    await recordFailedPublicLookup(key, ip, "pagos-codigo");
    await recordAudit({
      actorUserId: null,
      action: "PUBLIC_PAY_CODE_FAILED",
      entityType: "public_pay_code",
      entityId: result.studentId ?? "desconocido",
      after: { reason: result.reason },
      ipAddress: ip,
    });
    if (result.reason === "invalid") {
      return { status: "code-sent", ...keep, message: "El código no coincide. Revisa el último correo que te enviamos." };
    }
    return {
      status: "error",
      message:
        result.reason === "exhausted"
          ? "Superaste los intentos para ese código. Pide uno nuevo."
          : "El código venció. Pide uno nuevo para continuar.",
    };
  }

  const expiresAt = await startPortalSession(result.studentId, result.guardianId, ip);
  await recordAudit({
    actorUserId: null,
    action: "PUBLIC_PAY_SESSION_STARTED",
    entityType: "public_student",
    entityId: result.studentId,
    ipAddress: ip,
  });
  const family = await getPortalFamilyFor(result.studentId, result.guardianId);
  if (!family) return { status: "error", message: SESSION_EXPIRED };
  return { status: "verified", statement: await getPublicStatement(family), expiresAt: expiresAt.toISOString() };
}

/** Recarga el estado de cuenta con la sesión de pago vigente (cookie). */
export async function refreshPublicStatementAction(): Promise<PublicAccessState> {
  const family = await getPortalFamily();
  if (!family) return { status: "idle" };
  return { status: "verified", statement: await getPublicStatement(family), expiresAt: family.expiresAt.toISOString() };
}

/** «Salir»: borra la sesión de pago del servidor y la cookie. */
export async function endPublicPaySessionAction(): Promise<void> {
  await endPortalSession();
}

async function requirePortalFamily(): Promise<{ family: PublicFamilyKey; ip: string | null } | null> {
  const family = await getPortalFamily();
  if (!family) return null;
  const { ip } = await getRequestMeta();
  return { family, ip };
}

/** PSE de una cuota desde el portal público. El monto lo calcula el servidor. */
export async function startPublicChargeCheckoutAction(
  _prev: CheckoutState,
  formData: FormData,
): Promise<CheckoutState> {
  const chargeId = formText(formData, "chargeId") ?? "";
  if (!z.uuid().safeParse(chargeId).success) return { status: "error", message: "Cuota inválida." };
  const who = await requirePortalFamily();
  if (!who) return { status: "error", message: SESSION_EXPIRED };
  const { family, ip } = who;

  const throttle = await checkThrottle({
    action: "ONLINE_PAYMENT_STARTED",
    entityType: "online_payment_public",
    entityId: family.studentId,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) return { status: "error", message: "Demasiados intentos de pago. Intenta más tarde." };

  const owned = await getChargeForPublicFamily(family, chargeId);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en el estado de cuenta." };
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
    return { status: "error", message: "Hay un pago por PSE en proceso para esta cuota. Espera la confirmación del banco." };
  }

  const res = await createOnlineCheckout({
    target: { kind: "charge", chargeId },
    throttleKey: { entityType: "online_payment_public", entityId: family.studentId },
    amountCop: pending,
    createdBy: family.guardianId,
    customerEmail: family.guardianEmail ?? undefined,
    customerName: family.guardianName,
    ip,
  });
  return res.ok ? { status: "ready", url: res.url } : { status: "error", message: res.message };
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
 * La familia reporta un pago por Bre-B, Nequi o transferencia desde el portal
 * público. Queda «por verificar» hasta que Secretaría lo coteje con el banco.
 * Mismas reglas que `reportChargePaymentAction` (cartera), pero identificando
 * con los dos documentos en lugar de una sesión.
 */
export async function reportPublicChargePaymentAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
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

  const who = await requirePortalFamily();
  if (!who) return { status: "error", message: SESSION_EXPIRED };
  const { family, ip } = who;

  const throttle = await checkThrottle({
    action: "PAYMENT_REPORT_SUBMITTED",
    entityType: "public_student",
    entityId: family.studentId,
    ip,
    policy: PAYMENT_POLICY,
  });
  if (throttle.blocked) {
    return { status: "error", message: "Has enviado muchos reportes seguidos. Intenta de nuevo más tarde." };
  }

  const owned = await getChargeForPublicFamily(family, input.chargeId);
  if (!owned) return { status: "error", message: "No encontramos esa cuota en el estado de cuenta." };

  const age = daysBetween(todayInBogota(), input.paidOn);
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
  // Límite de subidas al almacenamiento privado (por estudiante e IP): nadie llena el disco.
  const uploadKey = `pago-${family.studentId}`;
  if (!(await guardPublicUpload(uploadKey, ip))) return { status: "error", message: PUBLIC_UPLOAD_BLOCKED_MESSAGE };
  const stored = await savePrivateAdmissionFile(file);
  if (!stored.ok) return { status: "error", message: stored.message };
  await recordPublicUpload(uploadKey, ip, { kind: "pago", sizeBytes: file.size });

  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(paymentReports)
      .values({
        chargeId: owned.charge.id,
        reportedBy: family.guardianId,
        channel: input.channel,
        referenceCode: input.referenceCode,
        amountCop: input.amountCop,
        paidOn: input.paidOn,
        receiptKey: stored.storageKey,
      })
      .returning({ id: paymentReports.id });
    await recordAudit(
      {
        actorUserId: null,
        action: "PAYMENT_REPORT_SUBMITTED",
        entityType: "public_student",
        entityId: family.studentId,
        after: {
          reportId: row!.id,
          chargeId: owned.charge.id,
          channel: input.channel,
          amountCop: input.amountCop,
          referenceCode: input.referenceCode,
          source: "portal-publico",
        },
        ipAddress: ip,
      },
      tx,
    );
  });

  return {
    status: "success",
    message: "Recibimos tu reporte. Secretaría lo verificará con el banco y el abono aparecerá en el estado de cuenta.",
  };
}
