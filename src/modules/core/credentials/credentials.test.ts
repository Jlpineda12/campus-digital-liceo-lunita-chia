import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { validateNewPassword } from "@/modules/core/auth/password-policy";
import { decryptTemporaryPassword, deriveCredentialKey, encryptTemporaryPassword } from "./cipher";
import {
  buildCredentialsCsv,
  exportFileName,
  groupRowsForPrint,
  sanitizeCsvCell,
  sortForExport,
  type CredentialExportRow,
} from "./export";
import { credentialParamsToSearch, parseCredentialParams } from "./filters";
import { CREDENTIAL_ROLES, credentialRoleFromParam, deriveCredentialStatus } from "./status";
import { generateTemporaryPassword, TEMP_PASSWORD_WORDS } from "./temp-password";
import { buildUsernameBase, looksLikeUsername, pickAvailableUsername, USERNAME_PATTERN } from "./username";

describe("usuario nombre.apellido", () => {
  it("quita tildes y diéresis y pasa la ñ a n", () => {
    assert.equal(buildUsernameBase("María José", "Gómez Peña"), "maria.gomez");
    assert.equal(buildUsernameBase("Begoña", "Muñoz"), "begona.munoz");
    assert.equal(buildUsernameBase("Raúl", "Güiza"), "raul.guiza");
    assert.equal(buildUsernameBase("  ÁNGEL  ", "  ÑÚÑEZ  "), "angel.nunez");
  });

  it("une las partículas al primer apellido", () => {
    assert.equal(buildUsernameBase("Sofía", "De la Torre Ruiz"), "sofia.delatorre");
    assert.equal(buildUsernameBase("Juan", "Del Castillo"), "juan.delcastillo");
  });

  it("usa guiones y símbolos como separadores y siempre empieza por letra", () => {
    assert.equal(buildUsernameBase("Ana-Lucía", "O'Neill"), "ana.o");
    const odd = buildUsernameBase("3", "");
    assert.match(odd, USERNAME_PATTERN);
    assert.equal(buildUsernameBase("", ""), "estudiante.lunita");
  });

  it("agrega un número cuando el usuario ya existe", () => {
    assert.equal(pickAvailableUsername("maria.gomez", new Set()), "maria.gomez");
    assert.equal(pickAvailableUsername("maria.gomez", new Set(["maria.gomez"])), "maria.gomez2");
    assert.equal(
      pickAvailableUsername("maria.gomez", new Set(["maria.gomez", "maria.gomez2", "maria.gomez3"])),
      "maria.gomez4",
    );
  });

  it("respeta la longitud máxima y el patrón", () => {
    const base = buildUsernameBase("Maximilianoalejandro", "Villavicencioarbelaez");
    assert.ok(base.length <= 27);
    assert.match(base, USERNAME_PATTERN);
  });

  it("distingue usuario de documento y correo en /login", () => {
    assert.equal(looksLikeUsername("maria.gomez"), true);
    assert.equal(looksLikeUsername("Maria.Gomez2"), true);
    assert.equal(looksLikeUsername("1.020.304.050"), false);
    assert.equal(looksLikeUsername("1020304050"), false);
    assert.equal(looksLikeUsername("maria@lunita.edu.co"), false);
  });
});

describe("contraseña temporal", () => {
  const context = { documentNumber: "1020304050", email: "maria@x.co", firstName: "María", lastName: "Gómez" };

  it("cumple la política de contraseñas y el formato Palabra-Palabra-0000", () => {
    for (let i = 0; i < 200; i += 1) {
      const password = generateTemporaryPassword(context);
      assert.match(password, /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/);
      assert.deepEqual(validateNewPassword(password, context), []);
    }
  });

  it("tiene 200 palabras distintas, sin tildes ni ñ", () => {
    assert.equal(TEMP_PASSWORD_WORDS.length, 200);
    assert.equal(new Set(TEMP_PASSWORD_WORDS.map((w) => w.toLowerCase())).size, 200);
    for (const word of TEMP_PASSWORD_WORDS) assert.match(word, /^[A-Z][a-z]+$/);
  });
});

describe("cifrado de la contraseña temporal", () => {
  const key = deriveCredentialKey(randomBytes(32).toString("hex"));
  const userId = "7f8e9d0c-1b2a-4c3d-8e9f-0a1b2c3d4e5f";

  it("ida y vuelta con la misma cuenta", () => {
    const enc = encryptTemporaryPassword("Tigre-Mango-4827", userId, key);
    assert.ok(!enc.includes("Tigre"));
    assert.equal(decryptTemporaryPassword(enc, userId, key), "Tigre-Mango-4827");
  });

  it("no se puede descifrar con otra cuenta, otra clave o si se altera", () => {
    const enc = encryptTemporaryPassword("Tigre-Mango-4827", userId, key);
    assert.equal(decryptTemporaryPassword(enc, "00000000-0000-4000-8000-000000000000", key), null);
    assert.equal(decryptTemporaryPassword(enc, userId, deriveCredentialKey("otra-clave-de-al-menos-32-caracteres!!")), null);
    const tampered = `${enc.slice(0, -2)}${enc.endsWith("A") ? "B" : "A"}A`;
    assert.equal(decryptTemporaryPassword(tampered, userId, key), null);
    assert.equal(decryptTemporaryPassword("basura", userId, key), null);
  });
});

describe("estado de la credencial", () => {
  const base = { username: "maria.gomez", hasTemporaryPassword: true, issuedAt: new Date("2027-01-10"), deliveredAt: null, lastLoginAt: null };

  it("por aprobar, pendiente, entregada y ya ingresó", () => {
    assert.equal(deriveCredentialStatus({ ...base, awaitingApproval: true }), "AWAITING");
    assert.equal(deriveCredentialStatus(base), "PENDING");
    assert.equal(deriveCredentialStatus({ ...base, deliveredAt: new Date("2027-01-11") }), "DELIVERED");
    assert.equal(deriveCredentialStatus({ ...base, lastLoginAt: new Date("2027-01-12") }), "ACTIVE");
  });

  it("un ingreso anterior a la nueva contraseña no cuenta como ingreso", () => {
    assert.equal(deriveCredentialStatus({ ...base, lastLoginAt: new Date("2026-05-01") }), "PENDING");
  });

  it("sin credencial: ya ingresó si usa el Campus, si no «Sin credenciales»", () => {
    const none = { username: null, hasTemporaryPassword: false, issuedAt: null, deliveredAt: null, lastLoginAt: null };
    assert.equal(deriveCredentialStatus(none), "NONE");
    assert.equal(deriveCredentialStatus({ ...none, lastLoginAt: new Date() }), "ACTIVE");
  });

  it("los acudientes no tienen credenciales propias", () => {
    assert.deepEqual([...CREDENTIAL_ROLES], ["STUDENT", "TEACHER"]);
    assert.equal(credentialRoleFromParam("acudientes"), "STUDENT");
    assert.equal(credentialRoleFromParam("docentes"), "TEACHER");
  });
});

describe("exportación", () => {
  const row = (over: Partial<CredentialExportRow>): CredentialExportRow => ({
    userId: "u1",
    role: "STUDENT",
    firstName: "Sofía",
    lastName: "Ruiz",
    documentNumber: "1020304050",
    username: "sofia.ruiz",
    temporaryPassword: "Tigre-Mango-4827",
    groupName: "7A",
    gradeName: "Séptimo",
    gradeOrder: 9,
    levelName: "Bachillerato",
    status: "PENDING",
    statusLabel: "Pendiente de entregar",
    ...over,
  });

  it("neutraliza fórmulas de Excel", () => {
    assert.equal(sanitizeCsvCell("=HYPERLINK(\"x\")"), "'=HYPERLINK(\"x\")");
    assert.equal(sanitizeCsvCell("+57 300"), "'+57 300");
    assert.equal(sanitizeCsvCell("línea\nnueva"), "línea nueva");
    assert.equal(sanitizeCsvCell("Ruiz"), "Ruiz");
  });

  it("CSV con BOM, punto y coma y la URL de ingreso", () => {
    const csv = buildCredentialsCsv([row({ lastName: "Ruiz; =1+1" })], "https://campus.example/login");
    assert.ok(csv.startsWith("﻿Grupo;Grado;Nivel"));
    const [, line] = csv.split("\r\n");
    assert.ok(line!.includes('"Ruiz; =1+1"'));
    assert.ok(line!.endsWith("https://campus.example/login"));
  });

  it("ordena por grado y grupo y agrupa para imprimir", () => {
    const rows = sortForExport([
      row({ userId: "a", groupName: "8A", gradeOrder: 10, lastName: "Zea" }),
      row({ userId: "b", groupName: "7A", gradeOrder: 9, lastName: "Arias" }),
      row({ userId: "c", groupName: "7A", gradeOrder: 9, lastName: "Álvarez" }),
    ]);
    assert.deepEqual(rows.map((r) => r.userId), ["c", "b", "a"]);
    assert.deepEqual(groupRowsForPrint(rows).map((g) => [g.label, g.rows.length]), [["7A", 2], ["8A", 1]]);
  });

  it("nombre de archivo sin tildes ni espacios", () => {
    assert.equal(exportFileName(["credenciales", "estudiantes", 2027, "Transición A"], "csv"), "credenciales_estudiantes_2027_transicion-a.csv");
  });
});

describe("filtros de la URL", () => {
  it("valida año, uuid y estado; ignora lo demás", () => {
    const view = parseCredentialParams(
      (k) =>
        ({ rol: "docentes", anio: "2027", grupo: "no-es-uuid", estado: "pendiente", nivel: "primaria", pagina: "-3" })[k],
    );
    assert.equal(view.role, "TEACHER");
    assert.equal(view.year, 2027);
    assert.equal(view.groupId, undefined);
    assert.equal(view.status, "PENDING");
    assert.equal(view.level, "PRIMARIA");
    assert.equal(view.page, 1);
  });

  it("ida y vuelta por la URL", () => {
    const search = credentialParamsToSearch({ role: "STUDENT", year: 2027, status: "AWAITING", query: "sofía" });
    const back = parseCredentialParams((k) => new URLSearchParams(search).get(k));
    assert.equal(back.year, 2027);
    assert.equal(back.status, "AWAITING");
    assert.equal(back.query, "sofía");
    assert.equal(credentialParamsToSearch({ role: "STUDENT" }), "");
  });
});
