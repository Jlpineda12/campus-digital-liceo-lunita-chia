import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simatMissingFields, simatSheetRow, simatWindow, splitTwo, type SimatSheetInput } from "./simat";

const complete: SimatSheetInput = {
  studentDocType: "TI",
  studentDocNumber: "1070123456",
  studentFirstName: "Samuel Alejandro",
  studentLastName: "Torres Méndez",
  studentBirthDate: "2016-04-12",
  studentSex: "M",
  birthCountry: "COLOMBIA",
  birthDepartment: "Cundinamarca",
  birthMunicipality: "Chía",
  residenceMunicipality: "Chía",
  residenceZone: "URBANA",
  socioeconomicStratum: 4,
  sisbenGroup: "NO_TIENE",
  studentEps: "Sanitas",
  studentBloodType: "O+",
  ethnicGroup: "NO_INFORMA",
  disabilityType: "NINGUNA",
  conflictVictim: "NO",
  address: "Cra 1 # 2-3",
  guardianPhone: "3001234567",
  gradeSimatCode: "4",
  groupName: "4A",
  applicationType: "NEW",
  previousSchool: "",
  guardianName: "Ana Méndez",
  guardianDocNumber: "52123456",
  simatStatus: "PENDING",
};

describe("SIMAT", () => {
  it("un registro completo no tiene faltantes (No informa cuenta como respuesta)", () => {
    assert.deepEqual(simatMissingFields(complete), []);
  });

  it("detecta faltantes y exige municipio si nació en Colombia", () => {
    const missing = simatMissingFields({ ...complete, studentSex: null, birthMunicipality: "", sisbenGroup: null });
    assert.deepEqual(missing, ["Sexo", "Municipio de nacimiento", "Sisbén"]);
    assert.deepEqual(simatMissingFields({ ...complete, birthCountry: "VENEZUELA", birthMunicipality: "" }), []);
  });

  it("separa apellidos y nombres para la planilla", () => {
    assert.deepEqual(splitTwo("Torres Méndez"), ["Torres", "Méndez"]);
    assert.deepEqual(splitTwo("De la Hoz Pérez"), ["De", "la Hoz Pérez"]);
    const row = simatSheetRow(complete);
    assert.equal(row[2], "Torres");
    assert.equal(row[4], "Samuel");
    assert.equal(row[25], "NUEVO");
  });

  it("ventana de reporte de referencia", () => {
    assert.deepEqual(simatWindow(2027), { opens: "2026-12-01", closes: "2027-02-28", menCut: "2027-03-31" });
  });
});
