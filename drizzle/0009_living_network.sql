CREATE TYPE "public"."question_difficulty" AS ENUM('BASICO', 'MEDIO', 'ALTO');--> statement-breakpoint
CREATE TYPE "public"."quiz_review_mode" AS ENUM('IMMEDIATE', 'SCORE_ONLY', 'AFTER_CLOSE');--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'MATCHING';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'ORDERING';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'FILL_BLANK';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'NUMERIC';--> statement-breakpoint
ALTER TYPE "public"."question_type" ADD VALUE 'ESSAY';--> statement-breakpoint
CREATE TABLE "aula_accommodations" (
	"enrollment_id" uuid PRIMARY KEY NOT NULL,
	"extra_time_percent" smallint DEFAULT 0 NOT NULL,
	"extra_attempts" smallint DEFAULT 0 NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aula_accommodations_extra_time_ck" CHECK ("aula_accommodations"."extra_time_percent" between 0 and 200),
	CONSTRAINT "aula_accommodations_extra_attempts_ck" CHECK ("aula_accommodations"."extra_attempts" between 0 and 3)
);
--> statement-breakpoint
CREATE TABLE "question_bank_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"created_by" uuid,
	"is_shared" boolean DEFAULT true NOT NULL,
	"question_type" "question_type" NOT NULL,
	"prompt_sanitized" text NOT NULL,
	"image_storage_key" text,
	"image_alt" text DEFAULT '' NOT NULL,
	"options_json" jsonb NOT NULL,
	"correct_answer_json" jsonb NOT NULL,
	"points" numeric(4, 1) DEFAULT 1 NOT NULL,
	"feedback_text" text DEFAULT '' NOT NULL,
	"competency" text DEFAULT '' NOT NULL,
	"difficulty" "question_difficulty" DEFAULT 'MEDIO' NOT NULL,
	"times_used" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "quiz_settings" (
	"activity_id" uuid PRIMARY KEY NOT NULL,
	"opens_at" timestamp with time zone,
	"shuffle_questions" boolean DEFAULT false NOT NULL,
	"shuffle_options" boolean DEFAULT true NOT NULL,
	"draw_count" smallint,
	"review_mode" "quiz_review_mode" DEFAULT 'IMMEDIATE' NOT NULL,
	"exam_mode" boolean DEFAULT false NOT NULL,
	"allow_read_aloud" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quiz_settings_draw_count_ck" CHECK ("quiz_settings"."draw_count" is null or "quiz_settings"."draw_count" between 1 and 200)
);
--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "question_order_json" jsonb;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "option_order_json" jsonb;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "last_saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "focus_loss_count" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "needs_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "manual_grades_json" jsonb;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "reviewed_by" uuid;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "reviewed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "closed_reason" text;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "feedback_text" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "competency" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "difficulty" "question_difficulty" DEFAULT 'MEDIO' NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "bank_item_id" uuid;--> statement-breakpoint
ALTER TABLE "aula_accommodations" ADD CONSTRAINT "aula_accommodations_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aula_accommodations" ADD CONSTRAINT "aula_accommodations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD CONSTRAINT "question_bank_items_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_settings" ADD CONSTRAINT "quiz_settings_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_bank_subject_grade_idx" ON "question_bank_items" USING btree ("subject_id","grade_id","created_at");--> statement-breakpoint
CREATE INDEX "question_bank_author_idx" ON "question_bank_items" USING btree ("created_by");--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD CONSTRAINT "quiz_questions_bank_item_id_question_bank_items_id_fk" FOREIGN KEY ("bank_item_id") REFERENCES "public"."question_bank_items"("id") ON DELETE set null ON UPDATE no action;