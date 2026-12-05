/**
 * Seguimiento financiero de matrículas (archivo puro: servidor, pantallas y pruebas).
 *
 * Une el formulario público con la cartera:
 * 1. La familia reporta el pago de matrícula → queda POR VERIFICAR.
 * 2. Secretaría confirma (con el monto recibido) o rechaza con observación.
 * 3. Al formalizar se crean los cobros del año (matrícula + 10 pensiones) con
 *    los descuentos aprobados; si el pago ya estaba verificado, la matrícula
 *    queda pagada con su recibo.
 */
import type { AdmissionStatus, BillingChargeType } from "@/db/schema/matriculas";
import type { LevelCode } from "@/modules/core/academic-structure/constants";
import { SCHOOL_MONTH_LABELS } from "@/modules/siga/cartera/calculator";
import { calculateAdmissionFees } from "./catalog";
import { EARLY_BIRD_DEADLINE_2027 } from "./discount-policy";

export const PAYMENT_STAGES = ["NO_REPORT", "REPORTED", "REJECTED", "VERIFIED"] as const;
export type PaymentStage = (typeof PAYMENT_STAGES)[number];

export const PAYMENT_STAGE_META: Record<PaymentStage, { label: string; tone: "sky" | "orange" | "red" | "green" }> = {
  NO_REPORT: { label: "Sin reporte de pago", tone: "sky" },
  REPORTED: { label: "Por verificar", tone: "orange" },
  REJECTED: { label: "Soporte rechazado", tone: "red" },
  VERIFIED: { label: "Pago verificado", tone: "green" },
};

export interface PaymentStageInput {
  status: AdmissionStatus;
  paymentReference: string | null;
  paymentVerifiedAt: Date | null;
  paymentRejectedAt: Date | null;
}

/** Etapa del pago de matrícula de una solicitud. */
export function paymentStage(app: PaymentStageInput): PaymentStage {
  if (app.paymentVerifiedAt) return "VERIFIED";
  if (app.paymentRejectedAt && !app.paymentReference) return "REJECTED";
  if (app.paymentReference) return "REPORTED";
  return "NO_REPORT";
}

export interface PlannedCharge {
  chargeType: BillingChargeType;
  billingMonth: number;
  concept: string;
  amountCop: number;
  discountCop: number;
  dueDate: string;
}

/**
 * Cobros del año para una matrícula nueva: matrícula (con pronto pago si aplica)
 * y pensiones febrero–noviembre (con descuento de hermanos si fue verificado).
 */
export function planAdmissionCharges(input: {
  yearNumber: number;
  levelCode: LevelCode;
  hasEarlyBirdDiscount: boolean;
  hasSiblingDiscount: boolean;
}): PlannedCharge[] {
  const fees = calculateAdmissionFees({
    levelCode: input.levelCode,
    hasEarlyBirdDiscount: input.hasEarlyBirdDiscount,
    hasSiblingDiscount: input.hasSiblingDiscount,
  });
  const feeDue = input.hasEarlyBirdDiscount ? EARLY_BIRD_DEADLINE_2027 : `${input.yearNumber}-01-25`;
  const charges: PlannedCharge[] = [
    {
      chargeType: "ENROLLMENT_FEE",
      billingMonth: 0,
      concept: `${SCHOOL_MONTH_LABELS[0]} ${input.yearNumber}`,
      amountCop: fees.enrollmentBase,
      discountCop: fees.enrollmentDiscount,
      dueDate: feeDue,
    },
  ];
  for (let m = 2; m <= 11; m++) {
    charges.push({
      chargeType: "TUITION",
      billingMonth: m,
      concept: `${SCHOOL_MONTH_LABELS[m]} ${input.yearNumber}`,
      amountCop: fees.monthlyBase,
      discountCop: fees.monthlyDiscount,
      dueDate: `${input.yearNumber}-${String(m).padStart(2, "0")}-10`,
    });
  }
  return charges;
}

export interface FinanceSummaryInput {
  status: AdmissionStatus;
  stage: PaymentStage;
  estimatedEnrollmentCop: number;
  estimatedMonthlyCop: number;
  paymentAmountCop: number | null;
  enrollmentDiscountCop: number;
  monthlyDiscountCop: number;
}

export interface AdmissionsFinanceSummary {
  activeApplications: number;
  expectedEnrollmentCop: number;
  collectedEnrollmentCop: number;
  collectedPercent: number;
  toVerifyCount: number;
  toVerifyCop: number;
  noReportCount: number;
  rejectedCount: number;
  /** Pensión mensual de quienes ya tienen el pago verificado o están matriculados. */
  projectedMonthlyCop: number;
  /** Descuentos otorgados: pronto pago (una vez) + hermanos (por los 10 meses). */
  discountsCop: number;
}

/** Indicadores del tablero de pagos (las solicitudes rechazadas no cuentan). */
export function summarizeAdmissionsFinance(apps: readonly FinanceSummaryInput[]): AdmissionsFinanceSummary {
  const active = apps.filter((a) => a.status !== "REJECTED");
  let expected = 0;
  let collected = 0;
  let toVerifyCop = 0;
  let projectedMonthly = 0;
  let discounts = 0;
  for (const a of active) {
    expected += a.estimatedEnrollmentCop;
    if (a.stage === "VERIFIED") collected += a.paymentAmountCop ?? a.estimatedEnrollmentCop;
    if (a.stage === "REPORTED") toVerifyCop += a.estimatedEnrollmentCop;
    if (a.stage === "VERIFIED" || a.status === "ENROLLED") projectedMonthly += a.estimatedMonthlyCop;
    discounts += a.enrollmentDiscountCop + a.monthlyDiscountCop * 10;
  }
  return {
    activeApplications: active.length,
    expectedEnrollmentCop: expected,
    collectedEnrollmentCop: collected,
    collectedPercent: expected > 0 ? Math.round((collected / expected) * 100) : 0,
    toVerifyCount: active.filter((a) => a.stage === "REPORTED").length,
    toVerifyCop,
    noReportCount: active.filter((a) => a.stage === "NO_REPORT").length,
    rejectedCount: active.filter((a) => a.stage === "REJECTED").length,
    projectedMonthlyCop: projectedMonthly,
    discountsCop: discounts,
  };
}

/** Número de recibo legible y único (el mismo formato de la cartera). */
export function receiptNumber(yearIso: string, randomHex: string): string {
  return `REC-${yearIso.slice(0, 4)}-${randomHex.toUpperCase()}`;
}
