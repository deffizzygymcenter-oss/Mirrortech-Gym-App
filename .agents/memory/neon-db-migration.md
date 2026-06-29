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
