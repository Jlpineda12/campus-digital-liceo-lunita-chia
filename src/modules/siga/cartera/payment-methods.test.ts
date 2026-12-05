import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPaymentReminder,
  chargeReference,
  familyPaymentOptions,
  normalizeReportReference,
  validateBreBKey,
} from "./payment-methods";

describe("Medios de pago", () => {
  it("valida llaves Bre-B por tipo", () => {
    assert.equal(validateBreBKey("CELULAR", "300 123 4567"), null);
    assert.notEqual(validateBreBKey("CELULAR", "6011234567"), null);
    assert.equal(validateBreBKey("ALFANUMERICA", "@LiceoLunita"), null);
    assert.notEqual(validateBreBKey("ALFANUMERICA", "liceo"), null);
    assert.equal(validateBreBKey("CORREO", "pagos@liceolunita.edu.co"), null);
    assert.equal(validateBreBKey("DOCUMENTO", "900.123.456"), null);
  });

  it("referencias cortas sin datos personales", () => {
    const enr = "3fa2c1d4-0000-4000-8000-000000000000";
    assert.equal(chargeReference(enr, 3), "PEN-MAR-3FA2C1");
    assert.equal(chargeReference(enr, 0), "MAT-3FA2C1");
    assert.equal(normalizeReportReference("  m-12345 <script> "), "M-12345 SCRIPT");
  });

  it("el recordatorio no amenaza y muestra solo los medios configurados", () => {
    const options = familyPaymentOptions(
      {
        breBKeyType: "ALFANUMERICA",
        breBKey: "@liceolunita",
        nequiNumber: "",
        bankName: "",
        bankAccountType: "",
        bankAccountNumber: "",
        accountHolder: "Liceo Lunita SAS",
        holderNit: "",
        tuitionDueDay: 10,
        instructions: "",
      },
      false,
    );
    assert.equal(options.nequi, null);
    const text = buildPaymentReminder({
      guardianFirstName: "Ana",
      studentFirstName: "Samuel",
      concept: "Pensión Marzo 2027",
      pendingCop: 620000,
      dueDate: "2027-03-10",
      overdue: true,
      reference: "PEN-MAR-3FA2C1",
      options,
      portalUrl: "https://campus.test/siga/cartera",
    });
    assert.match(text, /@liceolunita/);
    assert.doesNotMatch(text, /Nequi:/);
    assert.doesNotMatch(text, /suspend|retir|excl/i);
  });
});
