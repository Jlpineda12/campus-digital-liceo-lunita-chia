CREATE TYPE "public"."quiz_grade_policy" AS ENUM('BEST', 'LAST', 'AVERAGE');--> statement-breakpoint
ALTER TABLE "quiz_settings" ADD COLUMN "grade_policy" "quiz_grade_policy" DEFAULT 'BEST' NOT NULL;