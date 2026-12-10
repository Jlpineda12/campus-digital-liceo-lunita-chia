import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stableDateTimeFormat } from "./stable-date-format";

describe("Formato de hora estable (servidor = navegador)", () => {
  const at = new Date("2026-12-04T00:13:00Z"); // 3 de diciembre, 7:13 p. m. en Bogotá

  it("usa espacios normales y la hora de Bogotá", () => {
    const text = stableDateTimeFormat("es-CO", { hour: "numeric", minute: "2-digit" }).format(at);
    assert.doesNotMatch(text, /[  ]/);
    assert.match(text, /^7:13/);
  });

  it("une fecha y hora siempre igual (sin «, » ni «a las», que cambian según el motor)", () => {
    const text = stableDateTimeFormat("es-CO", {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(at);
    assert.equal(text.replace(/\s/g, " "), "3 de diciembre de 2026 · 7:13 p. m.");
  });

  it("solo fecha no lleva separador", () => {
    const text = stableDateTimeFormat("es-CO", { day: "numeric", month: "short" }).format(at);
    assert.doesNotMatch(text, /·/);
    assert.match(text, /^3 de dic/);
  });
});
