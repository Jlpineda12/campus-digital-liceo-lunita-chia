ALTER TYPE "public"."resource_type" ADD VALUE 'IMAGE';--> statement-breakpoint
ALTER TYPE "public"."resource_type" ADD VALUE 'FILE';--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD COLUMN "audio_storage_key" text;--> statement-breakpoint
ALTER TABLE "question_bank_items" ADD COLUMN "audio_max_plays" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "blocked_actions_count" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "audio_storage_key" text;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "audio_max_plays" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_settings" ADD COLUMN "lock_navigation" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_settings" ADD COLUMN "max_focus_losses" smallint;--> statement-breakpoint
ALTER TABLE "quiz_settings" ADD CONSTRAINT "quiz_settings_max_focus_ck" CHECK ("quiz_settings"."max_focus_losses" is null or "quiz_settings"."max_focus_losses" between 1 and 20);