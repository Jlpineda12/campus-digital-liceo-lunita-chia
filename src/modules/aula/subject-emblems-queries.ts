import "server-only";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  courseAssignments,
  courseUnits,
  learningResources,
  quizAttempts,
  resourceViews,
  subjects,
  submissions,
} from "@/db/schema";
import {
  EMPTY_EMBLEM_STATS,
  evaluateSubjectEmblems,
  type SubjectEmblemSet,
  type SubjectEmblemStats,
} from "./subject-emblems";

interface CourseRef {
  courseAssignmentId: string;
  subjectName: string;
  subjectCode: string;
}

/**
 * Avance por curso para los emblemas de materia. Quien llama debe haber
 * verificado el acceso a la matrícula (el estudiante mismo o su acudiente).
 * Tres conteos agregados en paralelo, agrupados por curso (sin traer filas).
 */
async function statsByCourse(
  enrollmentId: string,
  courseIds: string[],
  superiorFrom: number,
): Promise<Map<string, SubjectEmblemStats>> {
  const result = new Map<string, SubjectEmblemStats>();
  if (courseIds.length === 0) return result;

  const [viewRows, subRows, quizRows] = await Promise.all([
    db
      .select({
        courseId: courseUnits.courseAssignmentId,
        total: sql<number>`count(*)::int`,
      })
      .from(resourceViews)
      .innerJoin(learningResources, eq(learningResources.id, resourceViews.resourceId))
      .innerJoin(courseUnits, eq(courseUnits.id, learningResources.unitId))
      .where(and(eq(resourceViews.enrollmentId, enrollmentId), inArray(courseUnits.courseAssignmentId, courseIds)))
      .groupBy(courseUnits.courseAssignmentId),
    db
      .select({
        courseId: courseUnits.courseAssignmentId,
        total: sql<number>`count(*)::int`,
        superior: sql<number>`count(*) filter (where ${submissions.score} >= ${superiorFrom})::int`,
      })
      .from(submissions)
      .innerJoin(activities, eq(activities.id, submissions.activityId))
      .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
      .where(and(eq(submissions.enrollmentId, enrollmentId), inArray(courseUnits.courseAssignmentId, courseIds)))
      .groupBy(courseUnits.courseAssignmentId),
    db
      .select({
        courseId: courseUnits.courseAssignmentId,
        total: sql<number>`count(distinct ${quizAttempts.activityId})::int`,
        superior: sql<number>`count(distinct ${quizAttempts.activityId}) filter (where ${quizAttempts.finalScore} >= ${superiorFrom})::int`,
      })
      .from(quizAttempts)
      .innerJoin(activities, eq(activities.id, quizAttempts.activityId))
      .innerJoin(courseUnits, eq(courseUnits.id, activities.unitId))
      .where(
        and(
          eq(quizAttempts.enrollmentId, enrollmentId),
          isNotNull(quizAttempts.submittedAt),
          inArray(courseUnits.courseAssignmentId, courseIds),
        ),
      )
      .groupBy(courseUnits.courseAssignmentId),
  ]);

  const get = (id: string) => {
    let s = result.get(id);
    if (!s) {
      s = { ...EMPTY_EMBLEM_STATS };
      result.set(id, s);
    }
    return s;
  };
  for (const r of viewRows) get(r.courseId).resourcesViewed += r.total;
  for (const r of subRows) {
    const s = get(r.courseId);
    s.works += r.total;
    s.superiorWorks += r.superior;
  }
  for (const r of quizRows) {
    const s = get(r.courseId);
    s.works += r.total;
    s.superiorWorks += r.superior;
  }
  return result;
}

function evaluateAll(courses: CourseRef[], stats: Map<string, SubjectEmblemStats>): SubjectEmblemSet[] {
  return courses
    .map((c) => evaluateSubjectEmblems(c, stats.get(c.courseAssignmentId) ?? EMPTY_EMBLEM_STATS))
    .filter((set): set is SubjectEmblemSet => set !== null);
}

/** Emblemas de todas las materias del grupo del estudiante en el año (página de insignias). */
export async function getGroupSubjectEmblems(options: {
  enrollmentId: string;
  groupId: string;
  academicYearId: string;
  superiorFrom: number;
}): Promise<SubjectEmblemSet[]> {
  const courses = await db
    .select({
      courseAssignmentId: courseAssignments.id,
      subjectName: subjects.name,
      subjectCode: subjects.code,
    })
    .from(courseAssignments)
    .innerJoin(subjects, eq(subjects.id, courseAssignments.subjectId))
    .where(
      and(eq(courseAssignments.groupId, options.groupId), eq(courseAssignments.academicYearId, options.academicYearId)),
    )
    .orderBy(asc(subjects.name));
  const stats = await statsByCourse(
    options.enrollmentId,
    courses.map((c) => c.courseAssignmentId),
    options.superiorFrom,
  );
  return evaluateAll(courses, stats);
}

/** Emblemas de una sola materia (vista del curso para el estudiante o su acudiente). */
export async function getCourseSubjectEmblems(options: {
  enrollmentId: string;
  courseAssignmentId: string;
  subjectName: string;
  superiorFrom: number;
}): Promise<SubjectEmblemSet | null> {
  const stats = await statsByCourse(options.enrollmentId, [options.courseAssignmentId], options.superiorFrom);
  return evaluateSubjectEmblems(
    {
      courseAssignmentId: options.courseAssignmentId,
      subjectName: options.subjectName,
    },
    stats.get(options.courseAssignmentId) ?? EMPTY_EMBLEM_STATS,
  );
}
