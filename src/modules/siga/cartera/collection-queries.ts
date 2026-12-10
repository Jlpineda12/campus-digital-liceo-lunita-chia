import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  academicYears,
  auditLogs,
  billingCharges,
  enrollments,
  grades,
  groups,
  guardianLinks,
  onlinePaymentItems,
  onlinePayments,
  paymentReports,
  users,
} from "@/db/schema";
import type { AuditAction } from "@/db/schema/audit";
import type {
  BillingChargeStatus,
  OnlinePaymentStatus,
  PaymentChannel,
  PaymentReportStatus,
} from "@/db/schema/matriculas";
import { todayInBogota } from "@/modules/core/academic-structure/queries";
import { computeNetAmount, computePendingAmount, deriveChargeStatus } from "./calculator";
import { monthsLabel } from "./multi-month-rules";
import { chargeReference } from "./payment-methods";

const student = alias(users, "student");
const guardian = alias(users, "guardian");
const reporter = alias(users, "reporter");
const reviewer = alias(users, "reviewer");

/* ----------------------------- Reportes por verificar ----------------------------- */

export interface ChargeReportRow {
  id: string;
  chargeId: string;
  concept: string;
  studentName: string;
  groupName: string;
  reporterName: string;
  channel: PaymentChannel;
  referenceCode: string;
  amountCop: number;
  paidOn: string;
  createdAt: Date;
  hasReceipt: boolean;
  chargePendingCop: number;
  expectedReference: string;
  /** Pago de varios meses con un solo comprobante: lo que se reportó para cada mes. */
  months: Array<{ concept: string; amountCop: number; pendingCop: number }>;
}

export async function getPendingChargeReports(): Promise<ChargeReportRow[]> {
  const rows = await db
    .select({
      id: paymentReports.id,
      chargeId: paymentReports.chargeId,
      concept: billingCharges.concept,
      billingMonth: billingCharges.billingMonth,
      amountCop: paymentReports.amountCop,
      channel: paymentReports.channel,
      referenceCode: paymentReports.referenceCode,
      paidOn: paymentReports.paidOn,
      createdAt: paymentReports.createdAt,
      receiptKey: paymentReports.receiptKey,
      batchId: paymentReports.batchId,
      chargeAmount: billingCharges.amountCop,
      chargeDiscount: billingCharges.discountCop,
      chargePaid: billingCharges.paidCop,
      chargeStatus: billingCharges.status,
      enrollmentId: billingCharges.enrollmentId,
      studentFirst: student.firstName,
      studentLast: student.lastName,
      groupName: groups.name,
      reporterFirst: reporter.firstName,
      reporterLast: reporter.lastName,
    })
    .from(paymentReports)
    .innerJoin(billingCharges, eq(billingCharges.id, paymentReports.chargeId))
    .innerJoin(enrollments, eq(enrollments.id, billingCharges.enrollmentId))
    .innerJoin(student, eq(student.id, enrollments.studentId))
    .innerJoin(groups, eq(groups.id, enrollments.groupId))
    .leftJoin(reporter, eq(reporter.id, paymentReports.reportedBy))
    .where(eq(paymentReports.status, "PENDING"))
    .orderBy(asc(paymentReports.createdAt), asc(billingCharges.billingMonth))
    .limit(300);

  // Los meses de un mismo pago (lote) se revisan juntos: una tarjeta por lote.
  const batches = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.batchId ?? r.id;
    batches.set(key, [...(batches.get(key) ?? []), r]);
  }

  return [...batches.values()].map((list) => {
    const first = list[0]!;
    const months = list.map((r) => ({
      concept: r.concept,
      amountCop: r.amountCop,
      pendingCop: computePendingAmount({
        amountCop: r.chargeAmount,
        discountCop: r.chargeDiscount,
        paidCop: r.chargePaid,
        status: r.chargeStatus,
      }),
    }));
    return {
      id: first.id,
      chargeId: first.chargeId,
      concept: monthsLabel(list.map((r) => r.concept)),
      studentName: `${first.studentFirst} ${first.studentLast}`,
      groupName: first.groupName,
      reporterName: first.reporterFirst ? `${first.reporterFirst} ${first.reporterLast ?? ""}`.trim() : "—",
      channel: first.channel,
      referenceCode: first.referenceCode,
      amountCop: months.reduce((sum, m) => sum + m.amountCop, 0),
      paidOn: first.paidOn,
      createdAt: first.createdAt,
      hasReceipt: Boolean(first.receiptKey),
      chargePendingCop: months.reduce((sum, m) => sum + m.pendingCop, 0),
      expectedReference: chargeReference(first.enrollmentId, first.billingMonth),
      months,
    };
  });
}

/* ------------------------------- Cobro mensual ------------------------------- */

export interface CollectionRow {
  chargeId: string;
  enrollmentId: string;
  studentName: string;
  studentFirstName: string;
  groupName: string;
  gradeOrder: number;
  guardianName: string;
  guardianFirstName: string;
  guardianPhone: string | null;
  guardianEmail: string | null;
  concept: string;
  netCop: number;
  paidCop: number;
  pendingCop: number;
  dueDate: string;
  status: BillingChargeStatus;
  reference: string;
  pendingReports: number;
}

export interface MonthlyCollection {
  years: Array<{ id: string; year: number; name: string; isCurrent: boolean }>;
  yearId: string | null;
  month: number;
  rows: CollectionRow[];
  summary: { expectedCop: number; collectedCop: number; pendingCop: number; overdueCop: number; paidCount: number; total: number };
  today: string;
}

export async function getMonthlyCollection(yearParam: number | null, month: number): Promise<MonthlyCollection> {
  const today = todayInBogota();
  const years = await db
    .select({ id: academicYears.id, year: academicYears.year, name: academicYears.name, isCurrent: academicYears.isCurrent })
    .from(academicYears)
    .where(sql`exists (select 1 from ${billingCharges} where ${billingCharges.academicYearId} = ${academicYears.id})`)
    .orderBy(desc(academicYears.year));

  const selected = years.find((y) => y.year === yearParam) ?? years.find((y) => y.isCurrent) ?? years[0] ?? null;
  const empty = { expectedCop: 0, collectedCop: 0, pendingCop: 0, overdueCop: 0, paidCount: 0, total: 0 };
  if (!selected) return { years, yearId: null, month, rows: [], summary: empty, today };

  const charges = await db
    .select({
      chargeId: billingCharges.id,
      enrollmentId: billingCharges.enrollmentId,
      concept: billingCharges.concept,
      amountCop: billingCharges.amountCop,
      discountCop: billingCharges.discountCop,
      paidCop: billingCharges.paidCop,
      dueDate: billingCharges.dueDate,
      status: billingCharges.status,
      studentId: enrollments.studentId,
      studentFirst: student.firstName,
      studentLast: student.lastName,
      groupName: groups.name,
      gradeOrder: grades.displayOrder,
    })
    .from(billingCharges)
    .innerJoin(enrollments, eq(enrollments.id, billingCharges.enrollmentId))
    .innerJoin(student, eq(student.id, enrollments.studentId))
    .innerJoin(groups, eq(groups.id, enrollments.groupId))
    .innerJoin(grades, eq(grades.id, groups.gradeId))
    .where(and(eq(billingCharges.academicYearId, selected.id), eq(billingCharges.billingMonth, month)))
    .orderBy(asc(grades.displayOrder), asc(groups.name), asc(student.lastName));

  const studentIds = [...new Set(charges.map((c) => c.studentId))];
  const chargeIds = charges.map((c) => c.chargeId);
  const [guardians, reports] = await Promise.all([
    studentIds.length
      ? db
          .select({
            studentId: guardianLinks.studentId,
            firstName: guardian.firstName,
            lastName: guardian.lastName,
            phone: guardian.phone,
            email: guardian.email,
          })
          .from(guardianLinks)
          .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
          .where(and(inArray(guardianLinks.studentId, studentIds), eq(guardianLinks.isFinancialResponsible, true)))
      : Promise.resolve([]),
    chargeIds.length
      ? db
          .select({ chargeId: paymentReports.chargeId, n: sql<number>`count(*)::int` })
          .from(paymentReports)
          .where(and(inArray(paymentReports.chargeId, chargeIds), eq(paymentReports.status, "PENDING")))
          .groupBy(paymentReports.chargeId)
      : Promise.resolve([]),
  ]);
  const guardianBy = new Map(guardians.map((g) => [g.studentId, g]));
  const reportsBy = new Map(reports.map((r) => [r.chargeId, r.n]));

  const summary = { ...empty };
  const rows: CollectionRow[] = charges.map((c) => {
    const net = c.status === "WAIVED" ? 0 : computeNetAmount(c.amountCop, c.discountCop);
    const pending = computePendingAmount(c);
    const status = deriveChargeStatus(c, today);
    const g = guardianBy.get(c.studentId);
    summary.total++;
    summary.expectedCop += net;
    summary.collectedCop += Math.min(net, c.paidCop);
    summary.pendingCop += pending;
    if (status === "OVERDUE") summary.overdueCop += pending;
    if (pending === 0) summary.paidCount++;
    return {
      chargeId: c.chargeId,
      enrollmentId: c.enrollmentId,
      studentName: `${c.studentFirst} ${c.studentLast}`,
      studentFirstName: c.studentFirst.split(" ")[0] ?? c.studentFirst,
      groupName: c.groupName,
      gradeOrder: c.gradeOrder,
      guardianName: g ? `${g.firstName} ${g.lastName}` : "Sin responsable financiero",
      guardianFirstName: g?.firstName.split(" ")[0] ?? "",
      guardianPhone: g?.phone ?? null,
      guardianEmail: g?.email ?? null,
      concept: c.concept,
      netCop: net,
      paidCop: Math.min(net, c.paidCop),
      pendingCop: pending,
      dueDate: c.dueDate,
      status,
      reference: chargeReference(c.enrollmentId, month),
      pendingReports: reportsBy.get(c.chargeId) ?? 0,
    };
  });

  return { years, yearId: selected.id, month, rows, summary, today };
}

/* ----------------------------- Bitácora y pasarela ----------------------------- */

export const PAYMENT_AUDIT_ACTIONS = [
  "BILLING_PAYMENT_RECORDED",
  "BILLING_DISCOUNT_APPLIED",
  "BILLING_CHARGE_CREATED",
  "BILLING_EXPORTED",
  "ADMISSION_PAYMENT_VERIFIED",
  "ADMISSION_PAYMENT_REJECTED",
  "PAYMENT_REPORT_SUBMITTED",
  "PAYMENT_REPORT_VERIFIED",
  "PAYMENT_REPORT_REJECTED",
  "PAYMENT_SETTINGS_UPDATED",
  "ONLINE_PAYMENT_STARTED",
  "ONLINE_PAYMENT_APPROVED",
  "ONLINE_PAYMENT_FAILED",
  "ONLINE_PAYMENT_ANOMALY",
  "PAZ_Y_SALVO_ISSUED",
] as const satisfies readonly AuditAction[];

export interface PaymentAuditEntry {
  id: string;
  action: (typeof PAYMENT_AUDIT_ACTIONS)[number];
  actorName: string;
  entityId: string;
  after: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: Date;
}

export async function getPaymentAuditTrail(limit = 80): Promise<PaymentAuditEntry[]> {
  const rows = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      entityId: auditLogs.entityId,
      after: auditLogs.afterJson,
      ipAddress: auditLogs.ipAddress,
      createdAt: auditLogs.createdAt,
      first: reviewer.firstName,
      last: reviewer.lastName,
    })
    .from(auditLogs)
    .leftJoin(reviewer, eq(reviewer.id, auditLogs.actorUserId))
    .where(inArray(auditLogs.action, [...PAYMENT_AUDIT_ACTIONS]))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    action: r.action as PaymentAuditEntry["action"],
    actorName: r.first ? `${r.first} ${r.last ?? ""}`.trim() : "Sistema / pasarela",
    entityId: r.entityId,
    after: (r.after as Record<string, unknown> | null) ?? null,
    ipAddress: r.ipAddress,
    createdAt: r.createdAt,
  }));
}

export interface OnlinePaymentRow {
  id: string;
  reference: string;
  status: OnlinePaymentStatus;
  amountCop: number;
  method: string | null;
  providerTxId: string | null;
  target: string;
  anomaly: string | null;
  applied: boolean;
  createdAt: Date;
}

export async function getOnlinePaymentsLog(limit = 60): Promise<OnlinePaymentRow[]> {
  const rows = await db
    .select({
      id: onlinePayments.id,
      reference: onlinePayments.reference,
      status: onlinePayments.status,
      amountCop: onlinePayments.amountCop,
      method: onlinePayments.paymentMethod,
      providerTxId: onlinePayments.providerTxId,
      anomaly: onlinePayments.anomaly,
      appliedAt: onlinePayments.appliedAt,
      createdAt: onlinePayments.createdAt,
      concept: billingCharges.concept,
      chargeId: onlinePayments.chargeId,
      applicationId: onlinePayments.applicationId,
      months: sql<number>`(select count(*)::int from ${onlinePaymentItems} where ${onlinePaymentItems.onlinePaymentId} = ${onlinePayments.id})`,
    })
    .from(onlinePayments)
    .leftJoin(billingCharges, eq(billingCharges.id, onlinePayments.chargeId))
    .orderBy(desc(onlinePayments.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    amountCop: r.amountCop,
    method: r.method,
    providerTxId: r.providerTxId,
    target: r.concept
      ? r.months > 1
        ? `${r.concept} + ${r.months - 1} ${r.months === 2 ? "mes" : "meses"} más`
        : r.concept
      : r.applicationId
        ? "Matrícula (solicitud)"
        : "—",
    anomaly: r.anomaly,
    applied: Boolean(r.appliedAt),
    createdAt: r.createdAt,
  }));
}

/* ------------------------------- Vista de familia ------------------------------- */

export interface FamilyChargeReport {
  id: string;
  chargeId: string;
  status: PaymentReportStatus;
  amountCop: number;
  channel: PaymentChannel;
  referenceCode: string;
  reviewNote: string;
  createdAt: Date;
}

/** Reportes de la familia sobre las cuotas de una matrícula (para mostrar su estado). */
export async function getFamilyChargeReports(chargeIds: string[]): Promise<FamilyChargeReport[]> {
  if (chargeIds.length === 0) return [];
  return db
    .select({
      id: paymentReports.id,
      chargeId: paymentReports.chargeId,
      status: paymentReports.status,
      amountCop: paymentReports.amountCop,
      channel: paymentReports.channel,
      referenceCode: paymentReports.referenceCode,
      reviewNote: paymentReports.reviewNote,
      createdAt: paymentReports.createdAt,
    })
    .from(paymentReports)
    .where(inArray(paymentReports.chargeId, chargeIds))
    .orderBy(desc(paymentReports.createdAt));
}

export async function countPendingChargeReports(): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(paymentReports)
    .where(eq(paymentReports.status, "PENDING"));
  return row?.n ?? 0;
}
