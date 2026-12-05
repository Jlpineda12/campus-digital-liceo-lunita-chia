CREATE TYPE "public"."online_payment_status" AS ENUM('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR');--> statement-breakpoint
CREATE TYPE "public"."payment_report_status" AS ENUM('PENDING', 'VERIFIED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."simat_status" AS ENUM('PENDING', 'REPORTED', 'OBSERVED');--> statement-breakpoint
ALTER TYPE "public"."payment_channel" ADD VALUE 'CARD';--> statement-breakpoint
CREATE TABLE "online_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reference" text NOT NULL,
	"provider" text DEFAULT 'WOMPI' NOT NULL,
	"charge_id" uuid,
	"application_id" uuid,
	"amount_cop" integer NOT NULL,
	"status" "online_payment_status" DEFAULT 'PENDING' NOT NULL,
	"provider_tx_id" text,
	"payment_method" text,
	"created_by" uuid,
	"billing_payment_id" uuid,
	"applied_at" timestamp with time zone,
	"anomaly" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "online_payments_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "payment_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"charge_id" uuid NOT NULL,
	"reported_by" uuid,
	"channel" "payment_channel" NOT NULL,
	"reference_code" text NOT NULL,
	"amount_cop" integer NOT NULL,
	"paid_on" date NOT NULL,
	"receipt_key" text,
	"status" "payment_report_status" DEFAULT 'PENDING' NOT NULL,
	"review_note" text DEFAULT '' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"billing_payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"bre_b_key_type" text DEFAULT '' NOT NULL,
	"bre_b_key" text DEFAULT '' NOT NULL,
	"nequi_number" text DEFAULT '' NOT NULL,
	"bank_name" text DEFAULT '' NOT NULL,
	"bank_account_type" text DEFAULT '' NOT NULL,
	"bank_account_number" text DEFAULT '' NOT NULL,
	"account_holder" text DEFAULT '' NOT NULL,
	"holder_nit" text DEFAULT '' NOT NULL,
	"tuition_due_day" smallint DEFAULT 10 NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_settings_singleton" CHECK ("payment_settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "student_sex" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "birth_country" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "birth_department" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "birth_municipality" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "residence_municipality" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "residence_zone" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "socioeconomic_stratum" smallint;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "sisben_group" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "ethnic_group" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "disability_type" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "conflict_victim" text;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "simat_status" "simat_status" DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "simat_reported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "simat_reported_by" uuid;--> statement-breakpoint
ALTER TABLE "admission_applications" ADD COLUMN "simat_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_charge_id_billing_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."billing_charges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_application_id_admission_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."admission_applications"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payments" ADD CONSTRAINT "online_payments_billing_payment_id_billing_payments_id_fk" FOREIGN KEY ("billing_payment_id") REFERENCES "public"."billing_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reports" ADD CONSTRAINT "payment_reports_charge_id_billing_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."billing_charges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reports" ADD CONSTRAINT "payment_reports_reported_by_users_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reports" ADD CONSTRAINT "payment_reports_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_reports" ADD CONSTRAINT "payment_reports_billing_payment_id_billing_payments_id_fk" FOREIGN KEY ("billing_payment_id") REFERENCES "public"."billing_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_settings" ADD CONSTRAINT "payment_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "online_payments_status_idx" ON "online_payments" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "online_payments_provider_tx_uq" ON "online_payments" USING btree ("provider_tx_id");--> statement-breakpoint
CREATE INDEX "payment_reports_status_idx" ON "payment_reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payment_reports_charge_idx" ON "payment_reports" USING btree ("charge_id");--> statement-breakpoint
CREATE INDEX "payment_reports_reporter_idx" ON "payment_reports" USING btree ("reported_by","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_reports_charge_ref_uq" ON "payment_reports" USING btree ("charge_id","reference_code") WHERE "payment_reports"."status" <> 'REJECTED';--> statement-breakpoint
ALTER TABLE "admission_applications" ADD CONSTRAINT "admission_applications_simat_reported_by_users_id_fk" FOREIGN KEY ("simat_reported_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admission_applications_simat_idx" ON "admission_applications" USING btree ("target_year","simat_status");--> statement-breakpoint
INSERT INTO "payment_settings" ("id") VALUES (1) ON CONFLICT DO NOTHING;
