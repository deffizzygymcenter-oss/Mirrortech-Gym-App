CREATE TABLE IF NOT EXISTS "promo_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "run_key" text NOT NULL UNIQUE,
  "scheduled_at" timestamp with time zone NOT NULL,
  "audience" text NOT NULL,
  "channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "subject" text NOT NULL,
  "message" text NOT NULL,
  "status" text DEFAULT 'running' NOT NULL,
  "sent" integer DEFAULT 0 NOT NULL,
  "failed" integer DEFAULT 0 NOT NULL,
  "skipped" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "promo_deliveries" (
  "id" text PRIMARY KEY NOT NULL,
  "run_id" text NOT NULL,
  "member_id" text NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "email_sent" boolean DEFAULT false NOT NULL,
  "sms_sent" boolean DEFAULT false NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  "lease_until" timestamp with time zone,
  "sent_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "promo_deliveries_run_member_idx"
  ON "promo_deliveries" ("run_id", "member_id");