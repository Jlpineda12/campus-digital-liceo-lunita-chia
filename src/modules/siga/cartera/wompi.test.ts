import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  buildCheckoutUrl,
  channelForWompiMethod,
  checkApprovedTransaction,
  decideWompiTransition,
  eventChecksum,
  integritySignature,
  verifyWompiEvent,
} from "./wompi";

describe("Wompi: firmas", () => {
  it("firma de integridad igual al ejemplo de la documentación", () => {
    // docs.wompi.co: "sk8-438k4-xmxm392-sn2m" + 2490000 + COP + secreto
    const sig = integritySignature({
      reference: "sk8-438k4-xmxm392-sn2m",
      amountInCents: 2490000,
      currency: "COP",
      integritySecret: "prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6",
    });
    assert.equal(sig, "37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5");
  });

  it("checksum de eventos: valores + timestamp + secreto (cadena del ejemplo oficial)", () => {
    // La documentación muestra esta concatenación; su hash impreso tiene una errata,
    // así que comparamos contra el SHA256 de la cadena documentada.
    const event = {
      data: { transaction: { id: "1234-1610641025-49201", status: "APPROVED", amount_in_cents: 4490000 } },
      timestamp: 1530291411,
      signature: {
        properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"],
        checksum: "",
      },
    };
    assert.equal(
      eventChecksum(event, "prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z").toUpperCase(),
      createHash("sha256")
        .update("1234-1610641025-49201APPROVED44900001530291411prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z")
        .digest("hex")
        .toUpperCase(),
    );
  });

  it("rechaza eventos con firma alterada o sin secreto", () => {
    const secret = "test_events_abc";
    const base = {
      event: "transaction.updated",
      data: { transaction: { id: "T1", status: "APPROVED", amount_in_cents: 62000000, reference: "LUN-1" } },
      timestamp: 1700000000,
      signature: { properties: ["transaction.id", "transaction.status", "transaction.amount_in_cents"], checksum: "" },
    };
    base.signature.checksum = eventChecksum(base, secret);
    assert.equal(verifyWompiEvent(base, null, secret).ok, true);
    assert.equal(verifyWompiEvent(base, base.signature.checksum, secret).ok, true);

    const tampered = structuredClone(base);
    tampered.data.transaction.amount_in_cents = 100;
    assert.equal(verifyWompiEvent(tampered, null, secret).ok, false);
    assert.equal(verifyWompiEvent(base, null, "").ok, false);
    assert.equal(verifyWompiEvent({ hola: 1 }, null, secret).ok, false);
  });
});

describe("Wompi: conciliación", () => {
  it("solo abona si referencia, monto y moneda cuadran", () => {
    const expected = { reference: "LUN-2027-ABC123", amountCop: 620000 };
    const ok = { reference: "LUN-2027-ABC123", amount_in_cents: 62000000, currency: "COP", status: "APPROVED" as const };
    assert.deepEqual(checkApprovedTransaction(ok, expected), { ok: true });
    assert.equal(checkApprovedTransaction({ ...ok, amount_in_cents: 100 }, expected).ok, false);
    assert.equal(checkApprovedTransaction({ ...ok, reference: "OTRA" }, expected).ok, false);
    assert.equal(checkApprovedTransaction({ ...ok, status: "DECLINED" }, expected).ok, false);
  });

  it("arma la URL del checkout y mapea el medio", () => {
    const url = new URL(
      buildCheckoutUrl({
        publicKey: "pub_test_x",
        reference: "LUN-1",
        amountInCents: 100,
        signature: "abc",
        redirectUrl: "https://campus.test/pagos/resultado",
      }),
    );
    assert.equal(url.origin, "https://checkout.wompi.co");
    assert.equal(url.searchParams.get("signature:integrity"), "abc");
    assert.equal(channelForWompiMethod("PSE"), "PSE");
    assert.equal(channelForWompiMethod("NEQUI"), "NEQUI");
    assert.equal(channelForWompiMethod("BANCOLOMBIA_TRANSFER"), "BANK_TRANSFER");
  });
});

describe("Wompi: el estado de un pago nunca retrocede", () => {
  it("un pago pendiente acepta cualquier novedad", () => {
    assert.equal(decideWompiTransition("PENDING", "APPROVED"), "process");
    assert.equal(decideWompiTransition("PENDING", "DECLINED"), "process");
  });

  it("un pago aprobado no vuelve a pendiente ni a rechazado por eventos viejos", () => {
    assert.equal(decideWompiTransition("APPROVED", "PENDING"), "ignore");
    assert.equal(decideWompiTransition("APPROVED", "DECLINED"), "ignore");
    assert.equal(decideWompiTransition("APPROVED", "APPROVED"), "ignore");
  });

  it("una anulación después de aprobado se marca para revisión", () => {
    assert.equal(decideWompiTransition("APPROVED", "VOIDED"), "flag_void");
  });

  it("un rechazo no vuelve a pendiente, pero sí puede aprobarse después", () => {
    assert.equal(decideWompiTransition("DECLINED", "PENDING"), "ignore");
    assert.equal(decideWompiTransition("DECLINED", "DECLINED"), "ignore");
    assert.equal(decideWompiTransition("DECLINED", "APPROVED"), "process");
  });
});
