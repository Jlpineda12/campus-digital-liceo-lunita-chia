import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { createZip } from "@/modules/core/files/zip";
import { DIVIPOLA_MUNICIPALITIES } from "./divipola-data";
import { placeLabel, resolveMunicipality } from "./divipola";
import {
  ANEXO_5A_COLUMNS,
  ageAtCutoff,
  anexo5ACsv,
  buildAnexo5ARecord,
  encodeLatin1,
  markDuplicates,
  simatGroupCode,
  splitGivenNames,
  splitSurnames,
  type SimatInstitution,
  type SimatRecordInput,
} from "./simat-anexo5a";

const INST: SimatInstitution = {
  daneCode: "325175032467",
  municipalityCode: "25175",
  sedeConsecutive: "32517503246700",
  shiftCode: "1",
  methodologyCode: "1",
};

const base: SimatRecordInput = {
  status: "ENROLLED",
  applicationType: "NEW",
  studentDocType: "TI",
  studentDocNumber: "1070123456",
  studentFirstName: "Samuel Alejandro",
  studentLastName: "Torres Méndez",
  studentBirthDate: "2016-04-12",
  studentSex: "M",
  birthCountry: "COLOMBIA",
  birthDepartment: "CUNDINAMARCA",
  birthMunicipality: "ZIPAQUIRÁ",
  residenceMunicipality: "CHÍA, CUNDINAMARCA",
  residenceZone: "URBANA",
  socioeconomicStratum: 4,
  sisbenGroup: "NO_TIENE",
  studentEps: "Sanitas",
  studentBloodType: "O+",
  ethnicGroup: "NINGUNO",
  disabilityType: "NINGUNA",
  conflictVictim: "NO",
  gradeSimatCode: "4",
  groupName: "4A",
  previousGradeCode: null,
  docIssuePlace: "CHÍA, CUNDINAMARCA",
  conflictVictimType: null,
  displacementPlace: null,
  indigenousPeopleCode: null,
  simatRepeating: null,
  simatPrevYearStatus: "1",
};

const col = (values: string[], name: (typeof ANEXO_5A_COLUMNS)[number]) => values[ANEXO_5A_COLUMNS.indexOf(name)];

describe("DIVIPOLA", () => {
  it("tiene los 1.122 municipios con códigos de 5 dígitos", () => {
    assert.equal(DIVIPOLA_MUNICIPALITIES.length, 1122);
    assert.ok(DIVIPOLA_MUNICIPALITIES.every(([c]) => /^\d{5}$/.test(c)));
  });

  it("resuelve nombres escritos de varias formas", () => {
    const code = (v: string, d?: string) => {
      const r = resolveMunicipality(v, d);
      return r.ok ? r.code : r.reason;
    };
    assert.equal(code("Chía"), "25175");
    assert.equal(code("chia"), "25175");
    assert.equal(code("CHÍA, CUNDINAMARCA"), "25175");
    assert.equal(code("Bogotá"), "11001");
    assert.equal(code("BOGOTÁ, D.C."), "11001");
    assert.equal(code("Medellín"), "05001");
    assert.equal(code("25899"), "25899");
    assert.equal(code("Narnia"), "NOT_FOUND");
    assert.equal(code(""), "EMPTY");
  });

  it("los alias apuntan a municipios reales", () => {
    for (const [name, expected] of [["Cúcuta", "54001"], ["Cartagena", "13001"], ["Santa Marta", "47001"], ["Tumaco", "52835"]] as const) {
      const r = resolveMunicipality(name);
      assert.ok(r.ok && r.code === expected, name);
    }
  });

  it("con nombres repetidos prefiere Cundinamarca o pide el departamento", () => {
    // "Granada" existe en Antioquia, Cundinamarca y Meta.
    const g = resolveMunicipality("Granada");
    assert.ok(g.ok && g.code.startsWith("25"));
    const meta = resolveMunicipality("Granada", "Meta");
    assert.ok(meta.ok && meta.code.startsWith("50"));
    const lbl = placeLabel("25175");
    assert.equal(lbl, "CHÍA, CUNDINAMARCA");
  });
});

describe("Anexo 5A", () => {
  it("genera exactamente las 50 columnas oficiales sin errores para un caso completo", () => {
    const rec = buildAnexo5ARecord(base, 2027, INST);
    assert.equal(ANEXO_5A_COLUMNS.length, 50);
    assert.equal(rec.values.length, 50);
    assert.deepEqual(rec.errors, []);
    const v = rec.values;
    assert.equal(col(v, "AÑO_INF"), "2027");
    assert.equal(col(v, "MUN_CODIGO"), "175");
    assert.equal(col(v, "CONS_SEDE"), "32517503246700");
    assert.equal(col(v, "TIPO_DOCUMENTO"), "2");
    assert.equal(col(v, "APELLIDO1"), "TORRES");
    assert.equal(col(v, "APELLIDO2"), "MÉNDEZ");
    assert.equal(col(v, "NOMBRE1"), "SAMUEL");
    assert.equal(col(v, "NOMBRE2"), "ALEJANDRO");
    assert.equal(col(v, "FECHA_NACIMIENTO"), "12/04/2016");
    assert.equal(col(v, "NAC_DEPTO"), "25");
    assert.equal(col(v, "NAC_MUN"), "899");
    assert.equal(col(v, "RES_MUN"), "175");
    assert.equal(col(v, "EXP_MUN"), "175");
    assert.equal(col(v, "DIRECCION_RESIDENCIA"), "NO REPORTA");
    assert.equal(col(v, "TEL"), "0");
    assert.equal(col(v, "GRADO"), "4");
    assert.equal(col(v, "GRUPO"), "A");
    assert.equal(col(v, "CARACTER"), "0");
    assert.equal(col(v, "ESPECIALIDAD"), "00");
    assert.equal(col(v, "NUEVO"), "S");
    assert.equal(col(v, "ZON_ALU"), "1");
    assert.equal(col(v, "SUBSIDIADO"), "N");
  });

  it("la media lleva carácter académico y especialidad 05", () => {
    const v = buildAnexo5ARecord({ ...base, gradeSimatCode: "10", groupName: "10A", studentBirthDate: "2011-02-01" }, 2027, INST).values;
    assert.equal(col(v, "CARACTER"), "1");
    assert.equal(col(v, "ESPECIALIDAD"), "05");
  });

  it("valida documentos como el SIMAT", () => {
    const errs = (over: Partial<SimatRecordInput>) => buildAnexo5ARecord({ ...base, ...over }, 2027, INST).errors.map((e) => e.field);
    assert.ok(errs({ studentDocNumber: "123" }).includes("Documento"));
    // TI de 11 dígitos: aammdd debe coincidir con el nacimiento.
    assert.ok(!errs({ studentDocNumber: "16041212345" }).includes("Documento"));
    assert.ok(errs({ studentDocNumber: "16051212345" }).includes("Documento"));
    assert.ok(errs({ studentDocType: "CC", studentDocNumber: "1070123" }).includes("Documento"));
    assert.ok(errs({ studentDocType: "PPT" }).includes("Documento"));
    assert.ok(!errs({ studentDocType: "RC", studentDocNumber: "1.070.123.456" }).includes("Documento"));
  });

  it("detecta lugares, grupo y nombres inválidos", () => {
    const fields = buildAnexo5ARecord(
      { ...base, residenceMunicipality: "Narnia", groupName: null, studentLastName: "Torres 2", status: "DOCS_REVIEW" },
      2027,
      INST,
    ).errors.map((e) => e.field);
    assert.ok(fields.includes("Residencia"));
    assert.ok(fields.includes("Grupo"));
    assert.ok(fields.includes("Apellidos"));
    assert.ok(fields.includes("Matrícula"));
  });

  it("exige pueblo indígena y tipo de víctima", () => {
    const rec = buildAnexo5ARecord({ ...base, ethnicGroup: "INDIGENA", conflictVictim: "SI" }, 2027, INST);
    assert.ok(rec.errors.some((e) => e.field === "Etnia"));
    assert.ok(rec.errors.some((e) => e.field === "Víctima"));
    const ok = buildAnexo5ARecord(
      { ...base, ethnicGroup: "INDIGENA", indigenousPeopleCode: "46", conflictVictim: "SI", conflictVictimType: "1", displacementPlace: "Tumaco" },
      2027,
      INST,
    );
    assert.deepEqual(ok.errors, []);
    assert.equal(col(ok.values, "ETNIA"), "46");
    assert.equal(col(ok.values, "POB_VICT_CONF"), "1");
    assert.equal(col(ok.values, "DPTO_EXP"), "52");
  });

  it("calcula repitencia en renovaciones", () => {
    const v = buildAnexo5ARecord({ ...base, applicationType: "RENEWAL", previousGradeCode: "4", simatPrevYearStatus: null }, 2027, INST).values;
    assert.equal(col(v, "REPITENTE"), "S");
    assert.equal(col(v, "SIT_ACAD_ANO_ANT"), "2");
    assert.equal(col(v, "NUEVO"), "N");
    const promoted = buildAnexo5ARecord({ ...base, applicationType: "RENEWAL", previousGradeCode: "3", simatPrevYearStatus: null }, 2027, INST).values;
    assert.equal(col(promoted, "REPITENTE"), "N");
    assert.equal(col(promoted, "SIT_ACAD_ANO_ANT"), "1");
  });

  it("usa el lugar de nacimiento si falta la expedición, con advertencia", () => {
    const rec = buildAnexo5ARecord({ ...base, docIssuePlace: null }, 2027, INST);
    assert.deepEqual(rec.errors, []);
    assert.ok(rec.warnings.some((w) => w.field === "Expedición"));
    assert.equal(col(rec.values, "EXP_MUN"), "899");
  });

  it("marca documentos repetidos en el lote", () => {
    const a = { record: buildAnexo5ARecord(base, 2027, INST) };
    const b = { record: buildAnexo5ARecord({ ...base, studentFirstName: "Otro" }, 2027, INST) };
    markDuplicates([a, b]);
    assert.ok(a.record.errors.some((e) => e.message.includes("repetido")));
  });

  it("utilidades", () => {
    assert.deepEqual(splitSurnames("De la Cruz Pérez"), { first: "DE LA CRUZ", second: "PÉREZ", ambiguous: false });
    assert.equal(splitSurnames("Gómez Pérez Ruiz").ambiguous, true);
    assert.deepEqual(splitGivenNames("María de los Ángeles"), { first: "MARÍA", second: "DE LOS ÁNGELES" });
    assert.equal(simatGroupCode("7A"), "A");
    assert.equal(simatGroupCode("Prejardín A"), "A");
    assert.equal(simatGroupCode("601"), "01");
    assert.equal(ageAtCutoff("2016-04-12", 2027), 10);
    assert.equal(ageAtCutoff("2016-03-31", 2027), 11);
  });
});

describe("archivo", () => {
  it("CSV en Windows-1252 dentro de un .zip que se puede abrir", () => {
    const rec = buildAnexo5ARecord(base, 2027, INST);
    const csv = anexo5ACsv([rec.values]);
    assert.equal(csv.split(";").length, 50);
    assert.ok(csv.endsWith("\r\n"));
    const bytes = encodeLatin1(csv);
    assert.ok(bytes.includes(0xc9)); // "É" de MÉNDEZ en un solo byte

    const dir = mkdtempSync(path.join(tmpdir(), "anexo5a-"));
    try {
      const zipPath = path.join(dir, "a.zip");
      writeFileSync(zipPath, createZip([{ name: "ANEXO5A.csv", data: bytes }]));
      const out = execFileSync("unzip", ["-p", zipPath, "ANEXO5A.csv"]);
      assert.deepEqual(new Uint8Array(out), bytes);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
