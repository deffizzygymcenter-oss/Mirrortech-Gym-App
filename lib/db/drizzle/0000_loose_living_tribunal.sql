CREATE TABLE "members" (
	"id" text PRIMARY KEY NOT NULL,
	"employee_no" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"emergency_name" text DEFAULT '' NOT NULL,
	"emergency_phone" text DEFAULT '' NOT NULL,
	"package_name" text DEFAULT '' NOT NULL,
	"start_date" text DEFAULT '' NOT NULL,
	"end_date" text DEFAULT '' NOT NULL,
	"credential_type" text DEFAULT 'qr' NOT NULL,
	"payment_method" text DEFAULT '' NOT NULL,
	"payment_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"payment_ref" text DEFAULT '' NOT NULL,
	"payment_date" text DEFAULT '' NOT NULL,
	"card_no" text,
	"has_face_enrolled" boolean DEFAULT false NOT NULL,
	"last_synced_at" text,
	"photo_url" text,
	"renewal_history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	CONSTRAINT "members_employee_no_unique" UNIQUE("employee_no")
);
--> statement-breakpoint
CREATE TABLE "attendance" (
	"id" text PRIMARY KEY NOT NULL,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"employee_no" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"card_no" text DEFAULT '' NOT NULL,
	"credential_type" text DEFAULT '' NOT NULL,
	"door_no" integer DEFAULT 0 NOT NULL,
	"device_id" text DEFAULT '' NOT NULL,
	"device_name" text DEFAULT '' NOT NULL,
	"direction" text DEFAULT '' NOT NULL,
	"event_type" text DEFAULT '' NOT NULL,
	"membership_status" text DEFAULT '' NOT NULL,
	"membership_expiry" text,
	"member_package" text,
	"raw" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"date" text NOT NULL,
	"category" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"description" text NOT NULL,
	"notes" text,
	"receipt" text,
	"receipt_mime" text,
	"recorded_by" text DEFAULT '' NOT NULL,
	"recorded_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"price" numeric(12, 2) NOT NULL,
	"duration" integer DEFAULT 30 NOT NULL,
	"months" integer DEFAULT 1 NOT NULL,
	"features" text[] DEFAULT '{}' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT 'frontDesk' NOT NULL,
	"custom_permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login" timestamp with time zone,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"host" text NOT NULL,
	"port" integer DEFAULT 80 NOT NULL,
	"username" text NOT NULL,
	"password" text NOT NULL,
	"protocol" text DEFAULT 'http' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"local_ip" text,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone,
	"name" text NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"package_preference" text DEFAULT '' NOT NULL,
	"preferred_start_date" text DEFAULT '' NOT NULL,
	"emergency_name" text DEFAULT '' NOT NULL,
	"emergency_phone" text DEFAULT '' NOT NULL,
	"employee_no" text,
	"credential_type" text,
	"start_date" text,
	"end_date" text,
	"payment_method" text,
	"payment_amount" numeric(12, 2),
	"payment_ref" text
);
--> statement-breakpoint
CREATE TABLE "notification_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"member_id" text NOT NULL,
	"member_name" text NOT NULL,
	"channels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text NOT NULL,
	"email_ok" boolean,
	"wa_ok" boolean,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "app_settings" (
	"id" text PRIMARY KEY DEFAULT 'global' NOT NULL,
	"registration_fee" numeric(12, 2) DEFAULT '200' NOT NULL,
	"gym_name" text DEFAULT '' NOT NULL,
	"whatsapp_template_name" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone
);
