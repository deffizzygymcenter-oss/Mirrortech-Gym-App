ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "tax_rate" numeric(5,2) NOT NULL DEFAULT '0';
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "discounts" jsonb NOT NULL DEFAULT '[]'::jsonb;
