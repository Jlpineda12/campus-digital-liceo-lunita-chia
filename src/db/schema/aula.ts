import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { academicPeriods, courseAssignments, grades, subjects, users } from "./core";
import { createdAt, id, timestamptz } from "./_helpers";
import { enrollments } from "./siga";

/**
 * Módulo Aula Virtual — Órbita Virtual (docs/secciones/07_MODULO_AULA_VIRTUAL.md).
 * Reemplazo moderno de Moodle integrado transaccionalmente a las columnas SIEE de SIGA.
 */

/** IMAGE = galería de imágenes; FILE = documento de oficina (Word, Excel, PowerPoint). */
export const RESOURCE_TYPES = ["PDF", "VIDEO", "LINK", "RICH_TEXT", "IMAGE", "FILE"] as const;
export const ACTIVITY_TYPES = ["ASSIGNMENT", "QUIZ", "FORUM"] as const;
export const QUESTION_TYPES = [
  "SINGLE_CHOICE",
  "MULTI_CHOICE",
  "TRUE_FALSE",
  "SHORT_TEXT",
  "MATCHING",
  "ORDERING",
  "FILL_BLANK",
  "NUMERIC",
  "ESSAY",
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export type ResourceType = (typeof RESOURCE_TYPES)[number];
/** Nivel de dificultad declarado por el docente (se contrasta con el análisis real de la pregunta). */
export const QUESTION_DIFFICULTIES = ["BASICO", "MEDIO", "ALTO"] as const;
export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];
/** Cuándo ve el estudiante su revisión: al instante, solo la nota, o las respuestas tras el cierre. */
export const QUIZ_REVIEW_MODES = ["IMMEDIATE", "SCORE_ONLY", "AFTER_CLOSE"] as const;
export type QuizReviewMode = (typeof QUIZ_REVIEW_MODES)[number];
/** Qué nota sube a SIGA cuando hay varios intentos. */
export const QUIZ_GRADE_POLICIES = ["BEST", "LAST", "AVERAGE"] as const;
export type QuizGradePolicy = (typeof QUIZ_GRADE_POLICIES)[number];

export const resourceType = pgEnum("resource_type", RESOURCE_TYPES);
export const activityType = pgEnum("activity_type", ACTIVITY_TYPES);
export const questionType = pgEnum("question_type", QUESTION_TYPES);
export const questionDifficulty = pgEnum("question_difficulty", QUESTION_DIFFICULTIES);
export const quizReviewMode = pgEnum("quiz_review_mode", QUIZ_REVIEW_MODES);
export const quizGradePolicy = pgEnum("quiz_grade_policy", QUIZ_GRADE_POLICIES);

export const courseUnits = pgTable(
  "course_units",
  {
    id: id(),
    courseAssignmentId: uuid("course_assignment_id")
      .notNull()
      .references(() => courseAssignments.id, { onDelete: "cascade" }),
    periodId: uuid("period_id")
      .notNull()
      .references(() => academicPeriods.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    displayOrder: smallint("display_order").notNull().default(0),
    isPublished: boolean("is_published").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("course_units_course_period_idx").on(t.courseAssignmentId, t.periodId, t.displayOrder)],
);

export const learningResources = pgTable(
  "learning_resources",
  {
    id: id(),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => courseUnits.id, { onDelete: "cascade" }),
    type: resourceType("type").notNull(),
    title: text("title").notNull(),
    /** Texto sanitizado (RICH_TEXT) o URL https segura (VIDEO / LINK). */
    contentTextOrUrl: text("content_text_or_url").notNull().default(""),
    /** Llave en almacenamiento privado (nunca `public/`). */
    storageKey: text("storage_key"),
    fileSizeBytes: integer("file_size_bytes"),
    displayOrder: smallint("display_order").notNull().default(0),
    isPublished: boolean("is_published").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("learning_resources_unit_idx").on(t.unitId, t.displayOrder)],
);

export const resourceViews = pgTable(
  "resource_views",
  {
    id: id(),
    resourceId: uuid("resource_id")
      .notNull()
      .references(() => learningResources.id, { onDelete: "cascade" }),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    viewedAt: timestamptz("viewed_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("resource_views_resource_enrollment_uq").on(t.resourceId, t.enrollmentId)],
);

export const activities = pgTable(
  "activities",
  {
    id: id(),
    unitId: uuid("unit_id")
      .notNull()
      .references(() => courseUnits.id, { onDelete: "cascade" }),
    type: activityType("type").notNull().default("ASSIGNMENT"),
    title: text("title").notNull(),
    instructionsSanitized: text("instructions_sanitized").notNull().default(""),
    dueDate: timestamptz("due_date"),
    maxScore: numeric("max_score", { precision: 2, scale: 1, mode: "number" }).notNull().default(5.0),
    allowLate: boolean("allow_late").notNull().default(true),
    timeLimitMinutes: smallint("time_limit_minutes"),
    maxAttempts: smallint("max_attempts").notNull().default(1),
    syncToSiga: boolean("sync_to_siga").notNull().default(false),
    isPublished: boolean("is_published").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_unit_due_idx").on(t.unitId, t.dueDate),
    index("activities_published_due_idx").on(t.isPublished, t.dueDate),
  ],
);

export const submissions = pgTable(
  "submissions",
  {
    id: id(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    textResponse: text("text_response").notNull().default(""),
    /** Enlace externo seguro opcional (p. ej. repositorio, documento o evidencia). */
    referenceUrl: text("reference_url"),
    /** Llave en almacenamiento privado (nunca `public/`). */
    attachmentKey: text("attachment_key"),
    submittedAt: timestamptz("submitted_at").notNull().defaultNow(),
    isLate: boolean("is_late").notNull().default(false),
    score: numeric("score", { precision: 2, scale: 1, mode: "number" }),
    rubricJson: jsonb("rubric_json"),
    teacherFeedback: text("teacher_feedback"),
    gradedBy: uuid("graded_by").references(() => users.id, { onDelete: "set null" }),
    gradedAt: timestamptz("graded_at"),
  },
  (t) => [
    uniqueIndex("submissions_activity_enrollment_uq").on(t.activityId, t.enrollmentId),
    index("submissions_enrollment_submitted_idx").on(t.enrollmentId, t.submittedAt),
  ],
);

export const quizQuestions = pgTable(
  "quiz_questions",
  {
    id: id(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    questionType: questionType("question_type").notNull(),
    promptSanitized: text("prompt_sanitized").notNull(),
    /** Llave privada opcional de imagen de apoyo / ejercicio (nunca `public/`). */
    imageStorageKey: text("image_storage_key"),
    /** Descripción o pie de imagen accesible para la figura del ejercicio. */
    imageAlt: text("image_alt").notNull().default(""),
    /** Audio privado opcional (listening de inglés, dictados). */
    audioStorageKey: text("audio_storage_key"),
    /** Veces que el estudiante puede reproducir el audio (0 = sin límite). */
    audioMaxPlays: smallint("audio_max_plays").notNull().default(0),
    optionsJson: jsonb("options_json").notNull(),
    correctAnswerJson: jsonb("correct_answer_json").notNull(),
    points: numeric("points", { precision: 4, scale: 1, mode: "number" }).notNull().default(1.0),
    displayOrder: smallint("display_order").notNull().default(0),
    /** Retroalimentación que ve el estudiante al revisar su intento. */
    feedbackText: text("feedback_text").notNull().default(""),
    /** Competencia o aprendizaje evaluado (texto libre del docente, p. ej. DBA o estándar). */
    competency: text("competency").notNull().default(""),
    difficulty: questionDifficulty("difficulty").notNull().default("MEDIO"),
    /** Origen en el banco de preguntas (copia: editar el banco no altera intentos pasados). */
    bankItemId: uuid("bank_item_id").references(() => questionBankItems.id, { onDelete: "set null" }),
  },
  (t) => [index("quiz_questions_activity_idx").on(t.activityId, t.displayOrder)],
);

/**
 * Banco de preguntas reutilizable por materia y grado (entre cursos y años).
 * `isShared` = visible para todos los docentes de la materia; si no, solo para su autor.
 */
export const questionBankItems = pgTable(
  "question_bank_items",
  {
    id: id(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    gradeId: uuid("grade_id")
      .notNull()
      .references(() => grades.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    isShared: boolean("is_shared").notNull().default(true),
    questionType: questionType("question_type").notNull(),
    promptSanitized: text("prompt_sanitized").notNull(),
    imageStorageKey: text("image_storage_key"),
    imageAlt: text("image_alt").notNull().default(""),
    /** Audio privado opcional (listening de inglés, dictados). */
    audioStorageKey: text("audio_storage_key"),
    /** Veces que el estudiante puede reproducir el audio (0 = sin límite). */
    audioMaxPlays: smallint("audio_max_plays").notNull().default(0),
    optionsJson: jsonb("options_json").notNull(),
    correctAnswerJson: jsonb("correct_answer_json").notNull(),
    points: numeric("points", { precision: 4, scale: 1, mode: "number" }).notNull().default(1.0),
    feedbackText: text("feedback_text").notNull().default(""),
    competency: text("competency").notNull().default(""),
    difficulty: questionDifficulty("difficulty").notNull().default("MEDIO"),
    timesUsed: integer("times_used").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    index("question_bank_subject_grade_idx").on(t.subjectId, t.gradeId, t.createdAt),
    index("question_bank_author_idx").on(t.createdBy),
  ],
);

/** Configuración de evaluación de un cuestionario (1:1 con `activities` de tipo QUIZ). */
export const quizSettings = pgTable(
  "quiz_settings",
  {
    activityId: uuid("activity_id")
      .primaryKey()
      .references(() => activities.id, { onDelete: "cascade" }),
    /** Apertura (si es nula, abre al publicar). El cierre es `activities.due_date`. */
    opensAt: timestamptz("opens_at"),
    shuffleQuestions: boolean("shuffle_questions").notNull().default(false),
    shuffleOptions: boolean("shuffle_options").notNull().default(true),
    /** Preguntas sorteadas por intento (nulo = todas). Permite versiones distintas por estudiante. */
    drawCount: smallint("draw_count"),
    reviewMode: quizReviewMode("review_mode").notNull().default("IMMEDIATE"),
    /** Modo examen: pantalla completa y registro informativo de salidas de la pestaña. */
    examMode: boolean("exam_mode").notNull().default(false),
    /** Obsoleto: la lectura en voz alta se retiró del reproductor. Se conserva la columna. */
    allowReadAloud: boolean("allow_read_aloud").notNull().default(true),
    /** Una pregunta a la vez sin poder regresar a las anteriores. */
    lockNavigation: boolean("lock_navigation").notNull().default(false),
    /** Modo examen: salidas de pantalla completa/pestaña tras las cuales se envía solo (nulo = sin límite). */
    maxFocusLosses: smallint("max_focus_losses"),
    /** Segundos por pregunta (nulo = sin límite). Pasa sola a la siguiente y no permite regresar. */
    secondsPerQuestion: smallint("seconds_per_question"),
    gradePolicy: quizGradePolicy("grade_policy").notNull().default("BEST"),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("quiz_settings_draw_count_ck", sql`${t.drawCount} is null or ${t.drawCount} between 1 and 200`),
    check("quiz_settings_max_focus_ck", sql`${t.maxFocusLosses} is null or ${t.maxFocusLosses} between 1 and 20`),
    check(
      "quiz_settings_seconds_per_question_ck",
      sql`${t.secondsPerQuestion} is null or ${t.secondsPerQuestion} between 10 and 600`,
    ),
  ],
);

/**
 * Ajustes razonables por estudiante (PIAR, Decreto 1421 de 2017). Solo guarda el ajuste,
 * nunca diagnósticos (Ley 1581). La nota es de uso interno del personal.
 */
export const aulaAccommodations = pgTable(
  "aula_accommodations",
  {
    enrollmentId: uuid("enrollment_id")
      .primaryKey()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    extraTimePercent: smallint("extra_time_percent").notNull().default(0),
    extraAttempts: smallint("extra_attempts").notNull().default(0),
    note: text("note").notNull().default(""),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    check("aula_accommodations_extra_time_ck", sql`${t.extraTimePercent} between 0 and 200`),
    check("aula_accommodations_extra_attempts_ck", sql`${t.extraAttempts} between 0 and 3`),
  ],
);

export const quizAttempts = pgTable(
  "quiz_attempts",
  {
    id: id(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    enrollmentId: uuid("enrollment_id")
      .notNull()
      .references(() => enrollments.id, { onDelete: "cascade" }),
    attemptNumber: smallint("attempt_number").notNull().default(1),
    startedAt: timestamptz("started_at").notNull().defaultNow(),
    submittedAt: timestamptz("submitted_at"),
    answersJson: jsonb("answers_json"),
    autoScore: numeric("auto_score", { precision: 2, scale: 1, mode: "number" }),
    manualScore: numeric("manual_score", { precision: 2, scale: 1, mode: "number" }),
    finalScore: numeric("final_score", { precision: 2, scale: 1, mode: "number" }),
    /** Preguntas sorteadas y su orden para este intento (nulo en intentos antiguos = todas). */
    questionOrderJson: jsonb("question_order_json"),
    /** Orden de opciones por pregunta para este intento. */
    optionOrderJson: jsonb("option_order_json"),
    /** Hora límite calculada en servidor (incluye tiempo adicional PIAR). */
    deadlineAt: timestamptz("deadline_at"),
    lastSavedAt: timestamptz("last_saved_at"),
    /** Veces que salió de la pestaña en modo examen (informativo, no penaliza). */
    focusLossCount: smallint("focus_loss_count").notNull().default(0),
    /** Intentos de copiar, pegar, imprimir o abrir el menú contextual durante el intento. */
    blockedActionsCount: smallint("blocked_actions_count").notNull().default(0),
    /** Tiene preguntas abiertas (ensayo) pendientes de calificar por el docente. */
    needsReview: boolean("needs_review").notNull().default(false),
    /** Puntos y comentario del docente por pregunta abierta: { [questionId]: { points, comment } }. */
    manualGradesJson: jsonb("manual_grades_json"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamptz("reviewed_at"),
    /** SUBMITTED (lo envió el estudiante) o TIME_UP (cerrado por tiempo con lo autoguardado). */
    closedReason: text("closed_reason"),
  },
  (t) => [
    uniqueIndex("quiz_attempts_activity_enrollment_num_uq").on(
      t.activityId,
      t.enrollmentId,
      t.attemptNumber,
    ),
  ],
);

export const forumPosts = pgTable(
  "forum_posts",
  {
    id: id(),
    courseAssignmentId: uuid("course_assignment_id")
      .notNull()
      .references(() => courseAssignments.id, { onDelete: "cascade" }),
    activityId: uuid("activity_id").references(() => activities.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    bodySanitized: text("body_sanitized").notNull(),
    isPinned: boolean("is_pinned").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("forum_posts_course_created_idx").on(t.courseAssignmentId, t.createdAt)],
);

/** Personalización visual que cada docente configura para su curso en Órbita Virtual. */
export const courseThemes = pgTable("course_themes", {
  courseAssignmentId: uuid("course_assignment_id")
    .primaryKey()
    .references(() => courseAssignments.id, { onDelete: "cascade" }),
  bannerPreset: text("banner_preset").notNull().default("constellation"),
  accentTone: text("accent_tone").notNull().default("cobalt"),
  /** Color hexadecimal personalizado opcional (#RRGGBB) elegido por el docente. */
  customColorHex: text("custom_color_hex"),
  /** Imagen personalizada privada de portada (llave en `.storage/campus/aula/banners/...`). */
  bannerImageKey: text("banner_image_key"),
  iconKey: text("icon_key").notNull().default("book"),
  layoutStyle: text("layout_style").notNull().default("cards"),
  welcomeMessage: text("welcome_message").notNull().default(""),
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});
