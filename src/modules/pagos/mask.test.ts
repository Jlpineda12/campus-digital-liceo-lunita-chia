import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskEmail, maskStudentName } from "./mask";

describe("nombre enmascarado del portal público", () => {
  it("primer nombre + inicial del primer apellido", () => {
    assert.equal(maskStudentName("María José", "Gómez Peña"), "María G.");
    assert.equal(maskStudentName("  Mateo ", " ñandú Ríos"), "Mateo Ñ.");
  });
  it("nunca devuelve vacío", () => {
    assert.equal(maskStudentName("", ""), "Estudiante");
    assert.equal(maskStudentName("Sofía", ""), "Sofía");
  });
});

describe("correo enmascarado del código de verificación", () => {
  it("deja ver solo el inicio y el dominio", () => {
    assert.equal(maskEmail("Laura.Gomez@Gmail.com"), "la••••••••@gmail.com");
    assert.equal(maskEmail("jo@x.co"), "j•••@x.co");
  });
  it("sin correo válido no revela nada", () => {
    assert.equal(maskEmail("sin-arroba"), "tu correo registrado");
  });
});
