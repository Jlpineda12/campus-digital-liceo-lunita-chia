import "server-only";
import { and, asc, eq, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { admissionApplications, grades, groups } from "@/db/schema";
import { users } from "@/db/schema";
import type { AdmissionStatus, SimatStatus } from "@/db/schema/matriculas";
import { simatMissingFields, type SimatSheetInput } from "./simat";

const reporter = alias(users, "simat_reporter");

export interface SimatBoardRow extends SimatSheetInput {
  id: string;
  trackingCode: string;
  status: AdmissionStatus;
  gradeName: string;
  gradeOrder: number;
  missing: string[];
  simatNote: string;
  simatReportedAt: Date | null;
  simatReportedByName: string | null;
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

  return rows.map(({ app, ...r }) => {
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
    return {
      ...data,
      id: app.id,
      trackingCode: app.trackingCode,
      status: app.status,
      gradeName: r.gradeName,
      gradeOrder: r.gradeOrder,
      gradeSimatCode: r.gradeSimatCode,
      groupName: r.groupName,
      address: app.address,
      guardianPhone: app.guardianPhone,
      applicationType: app.applicationType,
      previousSchool: app.previousSchool,
      guardianName: `${app.guardianFirstName} ${app.guardianLastName}`,
      guardianDocNumber: app.guardianDocNumber,
      simatStatus: app.simatStatus as SimatStatus,
      missing: simatMissingFields(data),
      simatNote: app.simatNote,
      simatReportedAt: app.simatReportedAt,
      simatReportedByName: r.reporterFirst ? `${r.reporterFirst} ${r.reporterLast ?? ""}`.trim() : null,
    };
  });
}
