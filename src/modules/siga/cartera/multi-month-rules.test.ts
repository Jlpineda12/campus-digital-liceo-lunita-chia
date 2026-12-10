import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allocateInOrder, isConsecutiveSelection, monthsLabel, payableRun } from "./multi-month-rules";

describe("pago de varios meses", () => {
  const pending = ["oct", "nov", "dic"];

  it("solo acepta meses seguidos de la lista de pendientes", () => {
    assert.equal(isConsecutiveSelection(pending, ["oct"]), true);
    assert.equal(isConsecutiveSelection(pending, ["oct", "nov", "dic"]), true);
    assert.equal(isConsecutiveSelection(pending, ["nov", "dic"]), true);
    assert.equal(isConsecutiveSelection(pending, ["oct", "dic"]), false, "no se salta noviembre");
    assert.equal(isConsecutiveSelection(pending, ["nov", "oct"]), false, "en orden");
    assert.equal(isConsecutiveSelection(pending, ["oct", "oct"]), false, "sin repetir");
    assert.equal(isConsecutiveSelection(pending, ["ene"]), false, "una cuota que no está pendiente");
    assert.equal(isConsecutiveSelection(pending, []), false);
  });

  it("reparte lo recibido mes a mes y separa lo que sobra", () => {
    const shares = [
      { chargeId: "oct", pendingCop: 500_000 },
      { chargeId: "nov", pendingCop: 500_000 },
    ];
    assert.deepEqual(allocateInOrder(1_000_000, shares), {
      allocations: [
        { chargeId: "oct", amountCop: 500_000 },
        { chargeId: "nov", amountCop: 500_000 },
      ],
      leftoverCop: 0,
    });
    assert.deepEqual(allocateInOrder(700_000, shares).allocations, [
      { chargeId: "oct", amountCop: 500_000 },
      { chargeId: "nov", amountCop: 200_000 },
    ]);
    assert.equal(allocateInOrder(1_200_000, shares).leftoverCop, 200_000);
    assert.equal(allocateInOrder(300_000, shares).allocations[1]!.amountCop, 0);
  });

  it("lista los meses que se pueden sumar sin saltarse uno con pago en camino", () => {
    const charges = [
      { id: "sep", pendingCop: 0 },
      { id: "oct", pendingCop: 500_000 },
      { id: "nov", pendingCop: 500_000 },
      { id: "dic", pendingCop: 500_000, busy: true },
      { id: "ene", pendingCop: 500_000 },
    ];
    assert.deepEqual(
      payableRun(charges, "oct").map((c) => c.id),
      ["oct", "nov"],
    );
    assert.deepEqual(
      payableRun(charges, "ene").map((c) => c.id),
      ["ene"],
    );
    assert.deepEqual(payableRun(charges, "sep"), [], "una cuota ya pagada no abre pago");
  });

  it("nombra el pago", () => {
    assert.equal(monthsLabel(["Pensión Octubre 2026"]), "Pensión Octubre 2026");
    assert.equal(monthsLabel(["Pensión Octubre 2026", "Pensión Noviembre 2026"]), "Pensión Octubre 2026 + 1 mes más");
    assert.equal(monthsLabel(["a", "b", "c"]), "a + 2 meses más");
  });
});
