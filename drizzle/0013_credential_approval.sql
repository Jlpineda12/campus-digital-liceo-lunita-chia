ALTER TABLE "user_credentials" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_credentials" ADD COLUMN "approved_by" uuid;--> statement-breakpoint
ALTER TABLE "user_credentials" ADD CONSTRAINT "user_credentials_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "user_credentials_pending_idx" ON "user_credentials" USING btree ("approved_at");--> statement-breakpoint
-- Credenciales emitidas antes de este cambio ya estaban aprobadas por Secretaría.
UPDATE "user_credentials" SET "approved_at" = "issued_at", "approved_by" = "issued_by" WHERE "approved_at" IS NULL;
