-- Completes the original baseline for fresh PostgreSQL targets. All statements
-- are idempotent so this migration is also safe for existing deployments whose
-- schema was previously extended by startup-time patches.

CREATE TABLE IF NOT EXISTS "app_settings" (
  "id" text PRIMARY KEY DEFAULT 'global' NOT NULL,
  "registration_fee" numeric(12, 2) DEFAULT '200' NOT NULL,
  "tax_rate" numeric(5, 2) DEFAULT '0' NOT NULL,
  "discounts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "gym_name" text DEFAULT '' NOT NULL,
  "whatsapp_template_name" text DEFAULT '' NOT NULL,
  "schedule_config" jsonb,
  "birthday_config" jsonb,
  "payment_config" jsonb,
  "promo_schedule_config" jsonb,
  "updated_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "registration_fee_charged" numeric(12, 2);
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "emergency_relationship" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "medical_conditions" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "current_medication" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "allergies" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "blood_pressure_history" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "heart_condition" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "doctor_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "doctor_phone" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "fitness_goals" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "preferred_workout_time" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "face_photo_url" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "terms_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "terms_signature_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "terms_pdf_url" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "date_of_birth" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "group_id" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "primary_payer_id" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "enrolled_by" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "paystack_customer_code" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "paystack_subscription_code" text;
--> statement-breakpoint
ALTER TABLE "members" ADD COLUMN IF NOT EXISTS "paystack_plan_code" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "emergency_relationship" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "medical_conditions" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "current_medication" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "allergies" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "blood_pressure_history" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "heart_condition" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "doctor_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "doctor_phone" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "fitness_goals" text[] NOT NULL DEFAULT '{}';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "preferred_workout_time" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "face_photo_url" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "terms_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "terms_signature_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "terms_pdf_url" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "registration_fee_charged" numeric(12, 2);
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "primary_payer_role" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "primary_payer_ref" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "approved_by" text;
--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "renewal_member_id" text;
--> statement-breakpoint
ALTER TABLE "packages" ADD COLUMN IF NOT EXISTS "renewal_price" numeric(12, 2);
--> statement-breakpoint
ALTER TABLE "packages" ADD COLUMN IF NOT EXISTS "package_type" text NOT NULL DEFAULT 'individual';
--> statement-breakpoint
ALTER TABLE "packages" ADD COLUMN IF NOT EXISTS "min_members" integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE "packages" ADD COLUMN IF NOT EXISTS "max_members" integer;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "employee_no" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "phone" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email" text;
--> statement-breakpoint
ALTER TABLE "notification_logs" ADD COLUMN IF NOT EXISTS "notification_type" text NOT NULL DEFAULT 'reminder';
--> statement-breakpoint
ALTER TABLE "notification_logs" ADD COLUMN IF NOT EXISTS "wa_error" text;
--> statement-breakpoint
ALTER TABLE "notification_logs" ADD COLUMN IF NOT EXISTS "wa_message_id" text;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "paystack_orders" (
  "id" text PRIMARY KEY NOT NULL,
  "reference" text NOT NULL UNIQUE,
  "type" text NOT NULL DEFAULT 'one_time',
  "member_id" text,
  "customer_email" text NOT NULL DEFAULT '',
  "customer_phone" text NOT NULL DEFAULT '',
  "amount" numeric(12, 2) NOT NULL DEFAULT 0,
  "currency" text NOT NULL DEFAULT 'GHS',
  "channel" text,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status" text NOT NULL DEFAULT 'pending',
  "paystack_event_id" text,
  "sms_sent" text NOT NULL DEFAULT 'no',
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_alerts" (
  "id" text PRIMARY KEY NOT NULL,
  "type" text NOT NULL DEFAULT 'duplicate_subscription',
  "member_id" text NOT NULL,
  "member_name" text NOT NULL,
  "member_email" text NOT NULL DEFAULT '',
  "existing_code" text NOT NULL,
  "duplicate_code" text NOT NULL,
  "dismissed" boolean NOT NULL DEFAULT false,
  "dismissed_by" text,
  "dismissed_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "registration_fee" numeric(12, 2) NOT NULL DEFAULT '200';
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "tax_rate" numeric(5, 2) NOT NULL DEFAULT '0';
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "discounts" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "gym_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "whatsapp_template_name" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "schedule_config" jsonb;
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "birthday_config" jsonb;
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "payment_config" jsonb;
--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN IF NOT EXISTS "promo_schedule_config" jsonb;