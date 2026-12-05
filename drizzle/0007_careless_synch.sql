ALTER TABLE "admission_applications" ADD COLUMN "payment_verified_by" uuid;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "payment_amount_cop" integer;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "payment_rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "payment_review_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD CONSTRAINT "admission_applications_payment_verified_by_users_id_fk" FOREIGN KEY ("payment_verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Conversión de datos: un pago ya marcado como verificado conserva su monto estimado como monto recibido.
UPDATE "admission_applications" SET "payment_amount_cop" = "estimated_enrollment_cop" WHERE "payment_verified_at" IS NOT NULL AND "payment_amount_cop" IS NULL;
--> statement-breakpoint
-- Corrección: la pensión estimada debe reflejar solo el descuento de hermanos VERIFICADO (tarifas 2027).
UPDATE "admission_applications" a SET "estimated_monthly_cop" = t.base - CASE WHEN a."has_sibling_discount" THEN round(t.base * 0.08)::int ELSE 0 END FROM (SELECT g."id" AS grade_id, CASE l."code" WHEN 'PREESCOLAR' THEN 560000 WHEN 'PRIMARIA' THEN 620000 ELSE 690000 END AS base FROM "grades" g JOIN "levels" l ON l."id" = g."level_id") t WHERE t.grade_id = a."target_grade_id" AND a."status" <> 'ENROLLED';
