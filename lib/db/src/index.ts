import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import path from "path";
import fs from "fs";
import dns from "dns";
import dotenv from "dotenv";
import * as schema from "./schema/index.js";

const { Pool } = pg;

// Some Windows machines have a broken/unreachable IPv6 route while IPv4
// works fine. Node's default DNS result order can pick the IPv6 address
// first for dual-stack hosts (like Neon's pooler endpoint), causing
// ECONNREFUSED even though the host is reachable over IPv4. Prefer IPv4
// resolution to avoid this — safe everywhere, including Replit and Neon.
dns.setDefaultResultOrder("ipv4first");

function findWorkspaceRoot(startDir: string): string {
  let dir = startDir;
  while (true) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return startDir;
    dir = parent;
  }
}

// On Replit, DATABASE_URL is injected automatically as a runtime secret.
// Outside of Replit (e.g. the gym PC), load it from a .env file at the
// workspace root if it isn't already set in the environment.
if (!process.env.DATABASE_URL) {
  const envPath = path.join(findWorkspaceRoot(process.cwd()), ".env");
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
}

function createDb() {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      "DATABASE_URL is not set. Add your Neon connection string as DATABASE_URL in environment secrets.",
    );
  }
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  return { pool, db: drizzle(pool, { schema }) };
}

const { pool, db } = createDb();

/** Idempotent column patches — run before Drizzle migrations on every boot.
 *  ADD COLUMN IF NOT EXISTS is safe to re-run and fixes schema drift on any
 *  environment (Render, Replit, local) without relying on migration state. */
async function runSchemaPatches(): Promise<void> {
  const patches: string[] = [
    // 2026-07-13: date_of_birth added to members
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS date_of_birth text NOT NULL DEFAULT ''`,
    // 2026-07-13: registration_fee_charged added to members (nullable numeric)
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_fee_charged numeric(12,2)`,
    // 2026-07-13: notification_type added to notification_logs
    `ALTER TABLE notification_logs ADD COLUMN IF NOT EXISTS notification_type text NOT NULL DEFAULT 'unknown'`,
    // 2026-07-16: tax_rate and discounts added to app_settings
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT '0'`,
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS discounts jsonb NOT NULL DEFAULT '[]'`,
    // 2026-07-16: gym_name + whatsapp_template_name added to app_settings
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS gym_name text NOT NULL DEFAULT ''`,
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS whatsapp_template_name text NOT NULL DEFAULT ''`,
    // 2026-07-16: group/family membership — members
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS group_id text`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS primary_payer_id text`,
    // 2026-07-16: group/family membership — applications
    `ALTER TABLE applications ADD COLUMN IF NOT EXISTS primary_payer_role text`,
    `ALTER TABLE applications ADD COLUMN IF NOT EXISTS primary_payer_ref text`,
    // 2026-07-16: group package metadata — packages
    `ALTER TABLE packages ADD COLUMN IF NOT EXISTS package_type text NOT NULL DEFAULT 'individual'`,
    `ALTER TABLE packages ADD COLUMN IF NOT EXISTS min_members integer NOT NULL DEFAULT 1`,
    `ALTER TABLE packages ADD COLUMN IF NOT EXISTS max_members integer`,
    // 2026-07-17: walk-in renewal price — packages
    `ALTER TABLE packages ADD COLUMN IF NOT EXISTS renewal_price numeric(12,2)`,
    // 2026-07-17: approver tracking — members (enrollment) + renewals (JSONB) + applications
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS enrolled_by text`,
    `ALTER TABLE applications ADD COLUMN IF NOT EXISTS approved_by text`,
    // 2026-07-17: scheduler configs moved to DB so they survive Render redeploys (ephemeral disk)
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS schedule_config jsonb`,
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS birthday_config jsonb`,
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS payment_config jsonb`,
    // 2026-07-18: self-service renewal requests
    `ALTER TABLE applications ADD COLUMN IF NOT EXISTS renewal_member_id text`,
    // 2026-07-23: Paystack integration — member subscription tracking
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS paystack_customer_code text`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS paystack_subscription_code text`,
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS paystack_plan_code text`,
    // 2026-07-23: Paystack orders table
    `CREATE TABLE IF NOT EXISTS paystack_orders (
      id text PRIMARY KEY,
      reference text NOT NULL UNIQUE,
      type text NOT NULL DEFAULT 'one_time',
      member_id text,
      customer_email text NOT NULL DEFAULT '',
      customer_phone text NOT NULL DEFAULT '',
      amount numeric(12,2) NOT NULL DEFAULT 0,
      currency text NOT NULL DEFAULT 'GHS',
      channel text,
      metadata jsonb NOT NULL DEFAULT '{}',
      status text NOT NULL DEFAULT 'pending',
      paystack_event_id text,
      sms_sent text NOT NULL DEFAULT 'no',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz
    )`,
    // 2026-07-30: promo broadcast schedule config
    `ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS promo_schedule_config jsonb`,
    // 2026-07-23: Staff alerts — surfaces actionable issues (e.g. duplicate Paystack subscriptions)
    `CREATE TABLE IF NOT EXISTS staff_alerts (
      id text PRIMARY KEY,
      type text NOT NULL DEFAULT 'duplicate_subscription',
      member_id text NOT NULL,
      member_name text NOT NULL,
      member_email text NOT NULL DEFAULT '',
      existing_code text NOT NULL,
      duplicate_code text NOT NULL,
      dismissed boolean NOT NULL DEFAULT false,
      dismissed_by text,
      dismissed_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now()
    )`,
  ];
  for (const sql of patches) {
    await pool.query(sql);
  }
}

export async function runMigrations(): Promise<void> {
  await runSchemaPatches();
  const migrationsFolder = path.join(findWorkspaceRoot(process.cwd()), "lib/db/drizzle");
  await migrate(db, { migrationsFolder });
}

export { pool, db };
export * from "./schema/index.js";
export { eq, or, and, desc, asc, sql, gt, lt, gte, lte, inArray, isNull, isNotNull } from "drizzle-orm";
