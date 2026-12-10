import "server-only";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { academicYears, admissionApplications, enrollments, grades, groups } from "@/db/schema";
import { users } from "@/db/schema";
import type { AdmissionStatus, SimatStatus } from "@/db/schema/matriculas";
import { simatMissingFields, type SimatSheetInput } from "./simat";
import { buildAnexo5ARecord, markDuplicates, type SimatIssue, type SimatRecordInput } from "./simat-anexo5a";
import { simatInstitution } from "./simat-config";

const reporter = alias(users, "simat_reporter");
const prevGroup = alias(groups, "simat_prev_group");
const prevGrade = alias(grades, "simat_prev_grade");

export interface SimatBoardRow extends SimatSheetInput, SimatRecordInput {
  id: string;
  trackingCode: string;
  status: AdmissionStatus;
  gradeName: string;
  gradeOrder: number;
  /** Datos del formulario que faltan (incluye EPS y RH, que pide el colegio). */
  missing: string[];
  /** Lo que el SIMAT rechazaría: bloquea el cargue. */
  simatErrors: SimatIssue[];
  /** Lo que conviene revisar antes de subir. */
  simatWarnings: SimatIssue[];
  /** Fila del Anexo 5A en el orden oficial. */
  anexo5a: string[];
  simatNote: string;
  simatReportedAt: Date | null;
  simatReportedByName: string | null;
}

/** Listo para el archivo: matriculado, pendiente en el SIMAT y sin errores. */
export function isSimatReady(r: Pick<SimatBoardRow, "status" | "simatStatus" | "simatErrors">): boolean {
  return r.status === "ENROLLED" && r.simatStatus === "PENDING" && r.simatErrors.length === 0;
}

/** Grado SIMAT del año anterior de cada estudiante antiguo (para calcular repitencia). */
async function previousGrades(studentIds: string[], targetYear: number): Promise<Map<string, string>> {
  if (studentIds.length === 0) return new Map();
  const rows = await db
    .select({ studentId: enrollments.studentId, code: prevGrade.simatCode })
    .from(enrollments)
    .innerJoin(academicYears, eq(academicYears.id, enrollments.academicYearId))
    .innerJoin(prevGroup, eq(prevGroup.id, enrollments.groupId))
    .innerJoin(prevGrade, eq(prevGrade.id, prevGroup.gradeId))
    .where(and(inArray(enrollments.studentId, studentIds), eq(academicYears.year, targetYear - 1)));
  return new Map(rows.map((r) => [r.studentId, r.code]));
}

export async function getSimatBoard(targetYear: number): Promise<SimatBoardRow[]> {
  const rows = await db
    .select({
      app: admissionApplications,
      gradeName: grades.name,
      gradeOrder: grades.displayOrder,
      gradeSimatCode: grades.simatCode,
      groupName: groups.name,
      reporterFirst: reporter.firstName,
      reporterLast: reporter.lastName,
    })
    .from(admissionApplications)
    .innerJoin(grades, eq(grades.id, admissionApplications.targetGradeId))
    .leftJoin(groups, eq(groups.id, admissionApplications.assignedGroupId))
    .leftJoin(reporter, eq(reporter.id, admissionApplications.simatReportedBy))
    .where(and(eq(admissionApplications.targetYear, targetYear), ne(admissionApplications.status, "REJECTED")))
    .orderBy(asc(grades.displayOrder), asc(admissionApplications.studentLastName));

  const previous = await previousGrades(
    rows.map((r) => r.app.existingStudentId).filter((v): v is string => Boolean(v)),
    targetYear,
  );
  const institution = simatInstitution();

  const board = rows.map(({ app, ...r }) => {
    const data = {
      studentDocType: app.studentDocType,
      studentDocNumber: app.studentDocNumber,
      studentFirstName: app.studentFirstName,
      studentLastName: app.studentLastName,
      studentBirthDate: app.studentBirthDate,
      studentSex: app.studentSex,
      birthCountry: app.birthCountry,
      birthDepartment: app.birthDepartment,
      birthMunicipality: app.birthMunicipality,
      residenceMunicipality: app.residenceMunicipality,
      residenceZone: app.residenceZone,
      socioeconomicStratum: app.socioeconomicStratum,
      sisbenGroup: app.sisbenGroup,
      studentEps: app.studentEps,
      studentBloodType: app.studentBloodType,
      ethnicGroup: app.ethnicGroup,
      disabilityType: app.disabilityType,
      conflictVictim: app.conflictVictim,
    };
    const simatInput: SimatRecordInput = {
      ...data,
      status: app.status,
      applicationType: app.applicationType,
      gradeSimatCode: r.gradeSimatCode,
      groupName: r.groupName,
      previousGradeCode: app.existingStudentId ? (previous.get(app.existingStudentId) ?? null) : null,
      docIssuePlace: app.docIssuePlace,
      conflictVictimType: app.conflictVictimType,
      displacementPlace: app.displacementPlace,
      indigenousPeopleCode: app.indigenousPeopleCode,
      simatRepeating: app.simatRepeating,
      simatPrevYearStatus: app.simatPrevYearStatus,
    };
    const record = buildAnexo5ARecord(simatInput, targetYear, institution);
    const row: SimatBoardRow = {
      ...simatInput,
      id: app.id,
      trackingCode: app.trackingCode,
      status: app.status,
      gradeName: r.gradeName,
      gradeOrder: r.gradeOrder,
      address: app.address,
      guardianPhone: app.guardianPhone,
      previousSchool: app.previousSchool,
      guardianName: `${app.guardianFirstName} ${app.guardianLastName}`,
      guardianDocNumber: app.guardianDocNumber,
      simatStatus: app.simatStatus as SimatStatus,
      missing: simatMissingFields(data),
      // Mismo arreglo que `record.errors`: markDuplicates agrega ahí los repetidos.
      simatErrors: record.errors,
      simatWarnings: record.warnings,
      anexo5a: record.values,
      simatNote: app.simatNote,
      simatReportedAt: app.simatReportedAt,
      simatReportedByName: r.reporterFirst ? `${r.reporterFirst} ${r.reporterLast ?? ""}`.trim() : null,
    };
    return { row, record };
  });

  // Documentos repetidos entre matrículas formalizadas del mismo año.
  markDuplicates(board.filter((b) => b.row.status === "ENROLLED"));
  return board.map((b) => b.row);
}
