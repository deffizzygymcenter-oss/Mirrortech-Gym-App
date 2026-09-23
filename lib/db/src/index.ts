import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import path from "path";
import fs from "fs";
import dns from "dns";
import dotenv from "dotenv";
import * as schema from "./schema/index.js";

const { Pool } = pg;

function positiveIntegerFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer; received "${raw}"`);
  }
  return parsed;
}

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
  const databaseUrl = new URL(process.env.DATABASE_URL);
  const usesSupabasePooler = databaseUrl.hostname.endsWith(".pooler.supabase.com");
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    // Keep a small, bounded pool per Render instance. These can be lowered
    // further when using a provider with a strict connection allowance.
    max: positiveIntegerFromEnv("DB_POOL_MAX", 10),
    idleTimeoutMillis: positiveIntegerFromEnv("DB_POOL_IDLE_TIMEOUT_MS", 30_000),
    connectionTimeoutMillis: positiveIntegerFromEnv("DB_POOL_CONNECTION_TIMEOUT_MS", 10_000),
    keepAlive: true,
    // Supabase session-pooler connections may omit public from their default
    // search path. Neon rejects this startup option, so scope it to Supabase.
    ...(usesSupabasePooler ? { options: "-c search_path=public" } : {}),
  });
  return { pool, db: drizzle(pool, { schema }) };
}

const { pool, db } = createDb();

/** Create a Drizzle handle pinned to an existing pool client.
 * Useful for isolated transactional tests that need a session-specific
 * search_path without changing the application's shared pool. */
export function createDbForClient(client: pg.PoolClient) {
  return drizzle(client, { schema });
}

/** Idempotent column patches — run before Drizzle migrations on every boot.
 *  ADD COLUMN IF NOT EXISTS is safe to re-run and fixes schema drift on any
 *  environment (Render, Replit, local) without relying on migration state. */
async function runSchemaPatches(): Promise<void> {
  const patches: string[] = [
    // Existing installations initialized before Drizzle migrations may have
    // members without the migration journal. Create settings first so every
    // following additive patch is safe in that recovery path.
    `CREATE TABLE IF NOT EXISTS app_settings (
      id text PRIMARY KEY DEFAULT 'global',
      registration_fee numeric(12,2) NOT NULL DEFAULT '200',
      tax_rate numeric(5,2) NOT NULL DEFAULT '0',
      discounts jsonb NOT NULL DEFAULT '[]',
      gym_name text NOT NULL DEFAULT '',
      whatsapp_template_name text NOT NULL DEFAULT '',
      schedule_config jsonb,
      birthday_config jsonb,
      payment_config jsonb,
      promo_schedule_config jsonb,
      updated_at timestamptz
    )`,
    // 2026-07-13: date_of_birth added to members
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS date_of_birth text NOT NULL DEFAULT ''`,
    // 2026-07-13: registration_fee_charged added to members (nullable numeric)
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS registration_fee_charged numeric(12,2)`,
    // 2026-07-14: fingerprint enrollment state added to members
    `ALTER TABLE members ADD COLUMN IF NOT EXISTS has_fingerprint_enrolled boolean NOT NULL DEFAULT false`,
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
    // 2026-09-08: package availability — frozen packages remain visible as pending
    `ALTER TABLE packages ADD COLUMN IF NOT EXISTS frozen boolean NOT NULL DEFAULT false`,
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
    // 2026-09-01: separate on-site Hikvision LAN port from the production port
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS local_port integer`,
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
    // 2026-09-04: durable audit history for LAN-only terminal sync attempts
    `CREATE TABLE IF NOT EXISTS local_sync_history (
      id text PRIMARY KEY,
      operator_user_id text NOT NULL,
      operator_username text NOT NULL,
      operator_name text NOT NULL,
      operator_role text NOT NULL,
      device_id text NOT NULL,
      device_name text NOT NULL,
      started_at timestamptz NOT NULL,
      completed_at timestamptz NOT NULL,
      status text NOT NULL,
      total integer NOT NULL DEFAULT 0,
      pushed integer NOT NULL DEFAULT 0,
      failed integer NOT NULL DEFAULT 0,
      cards_pushed integer NOT NULL DEFAULT 0,
      faces_pushed integer NOT NULL DEFAULT 0,
      failures jsonb NOT NULL DEFAULT '[]',
      error text
    )`,
    `CREATE INDEX IF NOT EXISTS local_sync_history_started_at_idx ON local_sync_history (started_at DESC)`,
    // 2026-09-21: durable scheduled promo run and per-member delivery state
    `CREATE TABLE IF NOT EXISTS promo_runs (
      id text PRIMARY KEY,
      run_key text NOT NULL UNIQUE,
      scheduled_at timestamptz NOT NULL,
      audience text NOT NULL,
      channels jsonb NOT NULL DEFAULT '[]',
      subject text NOT NULL,
      message text NOT NULL,
      status text NOT NULL DEFAULT 'running',
      sent integer NOT NULL DEFAULT 0,
      failed integer NOT NULL DEFAULT 0,
      skipped integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      completed_at timestamptz
    )`,
    `CREATE TABLE IF NOT EXISTS promo_deliveries (
      id text PRIMARY KEY,
      run_id text NOT NULL,
      member_id text NOT NULL,
      status text NOT NULL DEFAULT 'pending',
      email_sent boolean NOT NULL DEFAULT false,
      sms_sent boolean NOT NULL DEFAULT false,
      attempts integer NOT NULL DEFAULT 0,
      last_error text,
      lease_until timestamptz,
      sent_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS promo_deliveries_run_member_idx
      ON promo_deliveries (run_id, member_id)`,
    `CREATE INDEX IF NOT EXISTS promo_runs_completed_at_idx
      ON promo_runs (completed_at)`,
  ];
  for (const sql of patches) {
    await pool.query(sql);
  }
}

export async function runMigrations(): Promise<void> {
  const migrationsFolder = path.join(findWorkspaceRoot(process.cwd()), "lib/db/drizzle");
  // Some existing deployments were initialized with `drizzle-kit push`, which
  // creates the baseline tables without creating Drizzle's migration journal.
  // Replaying 0000 in that state fails with "relation already exists". A
  // genuinely fresh database still needs the normal migration path.
  const { rows } = await pool.query<{ baseline_exists: boolean }>(`
    SELECT to_regclass('public.members') IS NOT NULL AS baseline_exists
  `);
  const baselineExists = Boolean(rows[0]?.baseline_exists);

  // Older deployments can contain a partial or non-contiguous migration
  // journal from a prior `drizzle-kit push`. Replaying 0000 against their
  // existing baseline creates duplicate-table failures, so only use the
  // migration runner for genuinely fresh databases.
  if (!baselineExists) {
    await migrate(db, { migrationsFolder });
  }
  await runSchemaPatches();
}

export { pool, db };
export * from "./schema/index.js";
export { eq, or, and, desc, asc, sql, gt, lt, gte, lte, inArray, isNull, isNotNull } from "drizzle-orm";
