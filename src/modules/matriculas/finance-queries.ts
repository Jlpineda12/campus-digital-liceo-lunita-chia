import "server-only";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { admissionApplications, billingCharges, grades, groups, levels, users } from "@/db/schema";
import type { AdmissionStatus, BillingChargeStatus, PaymentChannel } from "@/db/schema/matriculas";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { computeNetAmount, deriveChargeStatus } from "@/modules/siga/cartera/calculator";
import { calculateAdmissionFees } from "./catalog";
import type { EarlyBirdStatus, SiblingClaimStatus } from "./discount-policy";
import {
  paymentStage,
  summarizeAdmissionsFinance,
  type AdmissionsFinanceSummary,
  type PaymentStage,
} from "./payment-tracking";

const verifier = alias(users, "payment_verifier");

export interface FinanceChargeCell {
  chargeId: string;
  billingMonth: number;
  concept: string;
  netCop: number;
  paidCop: number;
  pendingCop: number;
  dueDate: string;
  status: BillingChargeStatus;
}

export interface AdmissionFinanceRow {
  id: string;
  trackingCode: string;
  applicationType: "NEW" | "RENEWAL";
  status: AdmissionStatus;
  stage: PaymentStage;
  studentName: string;
  studentDoc: string;
  gradeName: string;
  groupName: string | null;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  enrollmentBaseCop: number;
  enrollmentDiscountCop: number;
  estimatedEnrollmentCop: number;
  monthlyBaseCop: number;
  monthlyDiscountCop: number;
  estimatedMonthlyCop: number;
  earlyBirdStatus: EarlyBirdStatus;
  siblingClaimStatus: SiblingClaimStatus;
  paymentChannel: PaymentChannel | null;
  paymentReference: string | null;
  hasPaymentReceipt: boolean;
  paymentReportedAt: Date | null;
  paymentVerifiedAt: Date | null;
  paymentVerifiedByName: string | null;
  paymentAmountCop: number | null;
  paymentRejectedAt: Date | null;
  paymentReviewNote: string;
  createdAt: Date;
  /** Cobros del año (solo matrículas formalizadas). */
  charges: FinanceChargeCell[];
}

export interface AdmissionFinanceBoard {
  rows: AdmissionFinanceRow[];
  summary: AdmissionsFinanceSummary;
  /** Totales de la cartera generada para las nuevas matrículas. */
  ledger: { netCop: number; paidCop: number; pendingCop: number; overdueCop: number };
  today: string;
}

/**
 * Tablero financiero de matrículas de un año objetivo: cada solicitud con su
 * etapa de pago, valores y descuentos, y (si ya se formalizó) su plan de
 * cobros mes a mes. 2 consultas en total (solicitudes + cobros).
 */
export async function getAdmissionFinanceBoard(targetYear = 2027): Promise<AdmissionFinanceBoard> {
  const today = todayInBogota();
  const apps = await db
    .select({
      a: admissionApplications,
      gradeName: grades.name,
      levelCode: levels.code,
      groupName: groups.name,
      verifierFirst: verifier.firstName,
      verifierLast: verifier.lastName,
    })
    .from(admissionApplications)
    .innerJoin(grades, eq(grades.id, admissionApplications.targetGradeId))
    .innerJoin(levels, eq(levels.id, grades.levelId))
    .leftJoin(groups, eq(groups.id, admissionApplications.assignedGroupId))
    .leftJoin(verifier, eq(verifier.id, admissionApplications.paymentVerifiedBy))
    .where(eq(admissionApplications.targetYear, targetYear))
    .orderBy(desc(admissionApplications.updatedAt));

  const enrollmentIds = apps.map((r) => r.a.formalizedEnrollmentId).filter((v): v is string => Boolean(v));
  const chargeRows = enrollmentIds.length
    ? await db
        .select()
        .from(billingCharges)
        .where(inArray(billingCharges.enrollmentId, enrollmentIds))
        .orderBy(asc(billingCharges.billingMonth))
    : [];
  const chargesByEnrollment = new Map<string, FinanceChargeCell[]>();
  const ledger = { netCop: 0, paidCop: 0, pendingCop: 0, overdueCop: 0 };
  for (const c of chargeRows) {
    const status = deriveChargeStatus(c, today);
    const net = status === "WAIVED" ? 0 : computeNetAmount(c.amountCop, c.discountCop);
    const paid = Math.min(net, c.paidCop);
    const pending = Math.max(0, net - paid);
    ledger.netCop += net;
    ledger.paidCop += paid;
    ledger.pendingCop += pending;
    if (status === "OVERDUE") ledger.overdueCop += pending;
    const list = chargesByEnrollment.get(c.enrollmentId) ?? [];
    list.push({
      chargeId: c.id,
      billingMonth: c.billingMonth,
      concept: c.concept,
      netCop: net,
      paidCop: paid,
      pendingCop: pending,
      dueDate: c.dueDate,
      status,
    });
    chargesByEnrollment.set(c.enrollmentId, list);
  }

  const rows: AdmissionFinanceRow[] = apps.map(({ a, gradeName, levelCode, groupName, verifierFirst, verifierLast }) => {
    const fees = calculateAdmissionFees({
      levelCode,
      hasEarlyBirdDiscount: a.hasEarlyBirdDiscount,
      hasSiblingDiscount: a.hasSiblingDiscount,
    });
    return {
      id: a.id,
      trackingCode: a.trackingCode,
      applicationType: a.applicationType,
      status: a.status,
      stage: paymentStage(a),
      studentName: `${a.studentFirstName} ${a.studentLastName}`,
      studentDoc: `${a.studentDocType} ${a.studentDocNumber}`,
      gradeName,
      groupName,
      guardianName: `${a.guardianFirstName} ${a.guardianLastName}`,
      guardianPhone: a.guardianPhone,
      guardianEmail: a.guardianEmail,
      enrollmentBaseCop: fees.enrollmentBase,
      enrollmentDiscountCop: fees.enrollmentDiscount,
      estimatedEnrollmentCop: a.estimatedEnrollmentCop,
      monthlyBaseCop: fees.monthlyBase,
      monthlyDiscountCop: fees.monthlyDiscount,
      estimatedMonthlyCop: a.estimatedMonthlyCop,
      earlyBirdStatus: a.earlyBirdStatus,
      siblingClaimStatus: a.siblingClaimStatus,
      paymentChannel: a.paymentChannel,
      paymentReference: a.paymentReference,
      hasPaymentReceipt: Boolean(a.paymentReceiptKey),
      paymentReportedAt: a.paymentReportedAt,
      paymentVerifiedAt: a.paymentVerifiedAt,
      paymentVerifiedByName: verifierFirst ? `${verifierFirst} ${verifierLast}` : null,
      paymentAmountCop: a.paymentAmountCop,
      paymentRejectedAt: a.paymentRejectedAt,
      paymentReviewNote: a.paymentReviewNote,
      createdAt: a.createdAt,
      charges: a.formalizedEnrollmentId ? (chargesByEnrollment.get(a.formalizedEnrollmentId) ?? []) : [],
    };
  });

  const summary = summarizeAdmissionsFinance(
    rows.map((r) => ({
      status: r.status,
      stage: r.stage,
      estimatedEnrollmentCop: r.estimatedEnrollmentCop,
      estimatedMonthlyCop: r.estimatedMonthlyCop,
      paymentAmountCop: r.paymentAmountCop,
      enrollmentDiscountCop: r.enrollmentDiscountCop,
      monthlyDiscountCop: r.monthlyDiscountCop,
    })),
  );

  return { rows, summary, ledger, today };
}
