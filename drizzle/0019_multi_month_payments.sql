CREATE TABLE "online_payment_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"online_payment_id" uuid NOT NULL,
	"charge_id" uuid NOT NULL,
	"amount_cop" integer NOT NULL,
	"position" smallint NOT NULL,
	CONSTRAINT "online_payment_items_amount_chk" CHECK ("online_payment_items"."amount_cop" > 0)
);
--> statement-breakpoint
ALTER TABLE "payment_reports" ADD COLUMN "batch_id" uuid;--> statement-breakpoint
ALTER TABLE "online_payment_items" ADD CONSTRAINT "online_payment_items_online_payment_id_online_payments_id_fk" FOREIGN KEY ("online_payment_id") REFERENCES "public"."online_payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "online_payment_items" ADD CONSTRAINT "online_payment_items_charge_id_billing_charges_id_fk" FOREIGN KEY ("charge_id") REFERENCES "public"."billing_charges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "online_payment_items_payment_charge_uq" ON "online_payment_items" USING btree ("online_payment_id","charge_id");--> statement-breakpoint
CREATE INDEX "online_payment_items_charge_idx" ON "online_payment_items" USING btree ("charge_id");--> statement-breakpoint
CREATE INDEX "payment_reports_batch_idx" ON "payment_reports" USING btree ("batch_id");