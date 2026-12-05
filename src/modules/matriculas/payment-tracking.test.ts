import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  paymentStage,
  planAdmissionCharges,
  summarizeAdmissionsFinance,
  type FinanceSummaryInput,
} from "./payment-tracking";

const NOW = new Date("2026-12-04T15:00:00Z");

describe("Seguimiento de pagos de matrícula", () => {
  it("deriva la etapa del pago desde la solicitud", () => {
    const base = { status: "SUBMITTED" as const, paymentReference: null, paymentVerifiedAt: null, paymentRejectedAt: null };
    assert.equal(paymentStage(base), "NO_REPORT");
    assert.equal(paymentStage({ ...base, paymentReference: "NQ-1" }), "REPORTED");
    assert.equal(paymentStage({ ...base, paymentRejectedAt: NOW }), "REJECTED");
    // Si la familia vuelve a reportar después del rechazo, vuelve a quedar por verificar.
    assert.equal(paymentStage({ ...base, paymentRejectedAt: NOW, paymentReference: "NQ-2" }), "REPORTED");
    assert.equal(paymentStage({ ...base, paymentReference: "NQ-1", paymentVerifiedAt: NOW }), "VERIFIED");
  });

  it("planea matrícula + 10 pensiones con los descuentos aprobados", () => {
    const plan = planAdmissionCharges({
      yearNumber: 2027,
      levelCode: "PRIMARIA",
      hasEarlyBirdDiscount: true,
      hasSiblingDiscount: true,
    });
    assert.equal(plan.length, 11);
    const fee = plan[0]!;
    assert.equal(fee.chargeType, "ENROLLMENT_FEE");
    assert.equal(fee.amountCop, 860_000);
    assert.equal(fee.discountCop, 86_000);
    assert.equal(fee.dueDate, "2026-12-15");
    const feb = plan[1]!;
    assert.equal(feb.billingMonth, 2);
    assert.equal(feb.discountCop, 49_600);
    assert.equal(feb.dueDate, "2027-02-10");
    assert.equal(plan.at(-1)!.dueDate, "2027-11-10");
  });

  it("sin descuentos, la matrícula vence en enero y las pensiones no tienen rebaja", () => {
    const plan = planAdmissionCharges({
      yearNumber: 2027,
      levelCode: "BACHILLERATO",
      hasEarlyBirdDiscount: false,
      hasSiblingDiscount: false,
    });
    assert.equal(plan[0]!.dueDate, "2027-01-25");
    assert.ok(plan.every((c) => c.discountCop === 0));
  });

  it("resume recaudo, pendientes por verificar y descuentos (sin contar rechazadas)", () => {
    const row = (over: Partial<FinanceSummaryInput>): FinanceSummaryInput => ({
      status: "PAYMENT_REVIEW",
      stage: "REPORTED",
      estimatedEnrollmentCop: 700_000,
      estimatedMonthlyCop: 500_000,
      paymentAmountCop: null,
      enrollmentDiscountCop: 0,
      monthlyDiscountCop: 0,
      ...over,
    });
    const summary = summarizeAdmissionsFinance([
      row({ stage: "VERIFIED", paymentAmountCop: 690_000, enrollmentDiscountCop: 70_000 }),
      row({}),
      row({ stage: "NO_REPORT", status: "SUBMITTED", monthlyDiscountCop: 40_000 }),
      row({ status: "REJECTED", stage: "NO_REPORT" }),
    ]);
    assert.equal(summary.activeApplications, 3);
    assert.equal(summary.expectedEnrollmentCop, 2_100_000);
    assert.equal(summary.collectedEnrollmentCop, 690_000);
    assert.equal(summary.collectedPercent, 33);
    assert.equal(summary.toVerifyCount, 1);
    assert.equal(summary.noReportCount, 1);
    assert.equal(summary.projectedMonthlyCop, 500_000);
    assert.equal(summary.discountsCop, 70_000 + 400_000);
  });
});
