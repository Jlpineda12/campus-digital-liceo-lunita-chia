import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hasMath, mathToPlain, splitMath, texToPlain } from "./math";

describe("Fórmulas en preguntas", () => {
  it("separa fórmulas en línea y en bloque", () => {
    assert.deepEqual(splitMath("Calcula $\\frac{1}{2}$ más $$x^2$$"), [
      { kind: "text", value: "Calcula " },
      { kind: "math", value: "\\frac{1}{2}", display: false },
      { kind: "text", value: " más " },
      { kind: "math", value: "x^2", display: true },
    ]);
  });

  it("no confunde precios en pesos con fórmulas", () => {
    assert.equal(hasMath("Juan tiene $5.000 y gasta $2.000"), false);
    assert.equal(hasMath("Cuesta $ 300 o $ 400"), false);
    assert.equal(hasMath("Pagó $20 y luego $30 más"), false);
  });

  it("respeta el signo escapado", () => {
    assert.deepEqual(splitMath("Vale \\$5"), [{ kind: "text", value: "Vale $5" }]);
  });

  it("no cruza saltos de línea", () => {
    assert.equal(hasMath("a$b\nc$"), false);
  });

  it("convierte LaTeX sencillo a texto Unicode", () => {
    assert.equal(texToPlain("\\frac{3}{4}"), "3/4");
    assert.equal(texToPlain("x^{2} + y^2"), "x² + y²");
    assert.equal(texToPlain("\\sqrt{16} \\times \\pi"), "√16 × π");
    assert.equal(texToPlain("H_2O"), "H₂O");
    assert.equal(mathToPlain("Área = $\\pi r^2$"), "Área = π r²");
  });
});
