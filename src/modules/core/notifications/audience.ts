import "server-only";
import { and, eq, inArray, notExists, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  courseAssignments,
  enrollments,
  grades,
  groups,
  guardianLinks,
  notificationPreferences,
  submissions,
  users,
} from "@/db/schema";
import type { NotificationCategory } from "./categories";
import type { GuardianAudienceRow } from "./recipients";

/** A quiénes afecta un evento. La resolución siempre parte de `guardian_links`. */
export type NotificationAudience =
  | {
      kind: "circular";
      academicYearId: string;
      scope: "ALL" | "LEVEL" | "GRADE" | "GROUP";
      levelId: string | null;
      gradeId: string | null;
      groupId: string | null;
    }
  | { kind: "students"; studentIds: string[] }
  | {
      kind: "course";
      courseAssignmentId: string;
      /** Excluye a quienes ya entregaron esta actividad (recordatorios). */
      excludeSubmittedActivityId?: string;
    };

const guardian = alias(users, "guardian");
const student = alias(users, "student");

const baseSelection = {
  guardianId: guardian.id,
  guardianEmail: guardian.email,
  guardianFirstName: guardian.firstName,
  guardianActive: guardian.isActive,
  studentId: student.id,
  studentFirstName: student.firstName,
};

/** Filas acudiente↔estudiante para estudiantes activos dentro del alcance del evento. */
export async function loadGuardianAudience(audience: NotificationAudience): Promise<GuardianAudienceRow[]> {
  switch (audience.kind) {
    case "students": {
      if (audience.studentIds.length === 0) return [];
      return db
        .select(baseSelection)
        .from(guardianLinks)
        .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
        .innerJoin(student, eq(student.id, guardianLinks.studentId))
        .where(and(inArray(guardianLinks.studentId, audience.studentIds), eq(student.isActive, true)));
    }

    case "circular": {
      const filters: SQL[] = [
        eq(enrollments.academicYearId, audience.academicYearId),
        eq(enrollments.status, "ACTIVE"),
        eq(student.isActive, true),
      ];
      if (audience.scope === "LEVEL" && audience.levelId) filters.push(eq(grades.levelId, audience.levelId));
      else if (audience.scope === "GRADE" && audience.gradeId) filters.push(eq(groups.gradeId, audience.gradeId));
      else if (audience.scope === "GROUP" && audience.groupId) filters.push(eq(enrollments.groupId, audience.groupId));
      else if (audience.scope !== "ALL") return [];

      return db
        .select(baseSelection)
        .from(enrollments)
        .innerJoin(groups, eq(groups.id, enrollments.groupId))
        .innerJoin(grades, eq(grades.id, groups.gradeId))
        .innerJoin(student, eq(student.id, enrollments.studentId))
        .innerJoin(guardianLinks, eq(guardianLinks.studentId, enrollments.studentId))
        .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
        .where(and(...filters));
    }

    case "course": {
      const filters: SQL[] = [
        eq(courseAssignments.id, audience.courseAssignmentId),
        eq(enrollments.status, "ACTIVE"),
        eq(student.isActive, true),
      ];
      if (audience.excludeSubmittedActivityId) {
        filters.push(
          notExists(
            db
              .select({ id: submissions.id })
              .from(submissions)
              .where(
                and(
                  eq(submissions.activityId, audience.excludeSubmittedActivityId),
                  eq(submissions.enrollmentId, enrollments.id),
                ),
              ),
          ),
        );
      }
      return db
        .select(baseSelection)
        .from(courseAssignments)
        .innerJoin(
          enrollments,
          and(
            eq(enrollments.groupId, courseAssignments.groupId),
            eq(enrollments.academicYearId, courseAssignments.academicYearId),
          ),
        )
        .innerJoin(student, eq(student.id, enrollments.studentId))
        .innerJoin(guardianLinks, eq(guardianLinks.studentId, enrollments.studentId))
        .innerJoin(guardian, eq(guardian.id, guardianLinks.guardianId))
        .where(and(...filters));
    }
  }
}

/** Acudientes (de la lista) que desactivaron la categoría. */
export async function loadOptedOut(
  userIds: readonly string[],
  category: NotificationCategory,
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const rows = await db
    .select({ userId: notificationPreferences.userId })
    .from(notificationPreferences)
    .where(
      and(
        inArray(notificationPreferences.userId, [...userIds]),
        eq(notificationPreferences.category, category),
        eq(notificationPreferences.emailEnabled, false),
      ),
    );
  return new Set(rows.map((r) => r.userId));
}
