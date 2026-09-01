---
name: Neon DB migration
description: All API storage migrated from JSON files to Neon PostgreSQL with Drizzle ORM; key gotchas.
---

## Decision
All 7 tables (members, attendance, expenses, packages, applications, devices, users) are in Neon PostgreSQL accessed via @workspace/db (Drizzle + pg).

## Gotchas

**req.params typing**: Express 5 types req.params values as `string | string[]`. Drizzle's `eq()` expects `string | SQLWrapper`. Always wrap with `String(req.params.id)` — NOT `req.params.id` directly.

**Numeric columns**: Drizzle/pg returns numeric DB columns as strings. Cast with `Number()` in serialize helpers.

**Timestamp columns**: Drizzle returns timestamp DB columns as `Date` objects. Call `.toISOString()` in serialize helpers.

**Files that intentionally stay as JSON**: `data/lock-settings.json` (singleton Hikvision lock config) and `data/schedule-config.json`. Do not migrate these.

**Packages seed**: `ensureSeed()` in packages.ts inserts 4 default tiers on first boot if the table is empty. Price is stored as `text` in DB but returned as `number` in the serialized API response.

**Admin seed**: `seedDefaultAdmin()` in lib/users.ts is awaited in src/index.ts at startup.

**Why:** JSON files don't scale across restarts on Replit deployments with ephemeral filesystems; Neon gives durable hosted Postgres.

**How to apply:** When adding new routes, always use `@workspace/db` with `String(req.params.*)` at eq() call sites and serialize DB rows through a typed serialize() helper that casts numeric/date fields.

## Baseline schema recovery

If a database already has the baseline `members` table, do not replay the
historical baseline migration—even when a Drizzle journal exists. Old
deployments can have partial or non-contiguous journal state, and replaying
the baseline then fails with `relation already exists`; startup must skip
replay and still run idempotent schema patches.

**Why:** Render/Replit cutovers can provision or synchronize schema without
preserving Drizzle migration metadata, making an otherwise healthy database
prevent the API from starting.

**How to apply:** Keep fresh-database migration behavior intact, but treat any
existing baseline table as already initialized. Add compatibility changes as
idempotent patches as well as fresh-database migrations.

## Supabase session-pooler access

When a runner cannot resolve Supabase's IPv6-only direct endpoint, use the
dashboard-provided **session pooler** URI (never transaction pooling) for
staging migration and the persistent API.

**Why:** The direct endpoint was unreachable from this Replit environment, and
Supabase's pooler can omit `public` from its default search path. Neon rejects
the same startup search-path option, so it cannot be applied globally.

**How to apply:** Detect Supabase pooler hosts and set `search_path=public`
through the PostgreSQL startup options only for those connections. Use a
PostgreSQL client whose major version is at least the source server version
for `pg_dump`; otherwise use a transaction-safe application-level copy and
compare source/target snapshots exactly.
