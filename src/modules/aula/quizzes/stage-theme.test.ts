import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildQuizStageTheme } from "./stage-theme";

describe("buildQuizStageTheme", () => {
  it("toma el emblema y los dibujos de la materia", () => {
    const t = buildQuizStageTheme("Matemáticas");
    assert.equal(t.motif, "math");
    assert.equal(t.emblemSrc, "/aula/emblemas/matematicas/explora.webp");
    assert.equal(buildQuizStageTheme("Inglés").motif, "english");
  });

  it("materia desconocida: sin emblema y con dibujos generales", () => {
    const t = buildQuizStageTheme("Cátedra de paz");
    assert.equal(t.emblemSrc, null);
    assert.equal(t.motif, "early");
  });
});
