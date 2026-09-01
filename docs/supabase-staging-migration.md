# Supabase Staging Migration

This guide prepares a **staging copy** of the current Neon database. It does
not switch the live Railway API or delete any Neon data.

## Security rules

- Prefer a Supabase **direct database connection** for schema creation and
  imports. If the environment cannot reach Supabase's IPv6-only direct endpoint,
  use the dashboard-provided **session pooler** URI instead. Do not use the
  transaction pooler for migrations or the persistent API.
- Put `DATABASE_URL` only in a secure terminal or Railway secret. Do not add it
  to Vercel, browser code, git, screenshots, or this repository.
- A database dump includes sensitive member and device data. Keep it encrypted
  and outside the repository; delete local copies after the validated cutover.
- Keep the existing `SESSION_SECRET` when testing the API against Supabase so
  existing signed sessions retain their expected behavior.

## 1. Capture the Neon verification snapshot

Run this from a secure terminal with `DATABASE_URL` set to the current Neon
database. Save the JSON output somewhere outside this repository.

```bash
pnpm --filter @workspace/scripts run verify-db-snapshot > neon-before.json
```

The command reports row counts for every application table and checks the
critical member, Paystack, and renewal relationships. It exits non-zero if the
target database is missing a required table or if an integrity check fails.

## 2. Create an empty Supabase staging project

Choose the region closest to Railway and copy the direct PostgreSQL connection
string. If that endpoint is unreachable from the migration environment, copy
the **session pooler** connection string from the Supabase dashboard. Use a
dedicated staging project; do not use the production Supabase project for this
first import.

Run the schema migration against the empty project:

```bash
DATABASE_URL='<supabase-direct-or-session-pooler-url>' \
  pnpm --filter @workspace/scripts run migrate-db
```

This runs the checked-in Drizzle migrations only. It does not start the API,
poll a Hikvision device, send notifications, or transfer data.

## 3. Transfer a staging data copy

Use PostgreSQL client tools on your own secure computer. The `pg_dump` major
version must be at least the Neon server major version. These commands copy
data into the already-initialized staging schema without storing credentials in
project files:

```bash
pg_dump --format=custom --data-only --no-owner --no-acl \
  --file neon-staging-data.dump \
  '<neon-direct-url>'

pg_restore --exit-on-error --data-only --no-owner --no-acl \
  --dbname '<supabase-direct-or-session-pooler-url>' \
  neon-staging-data.dump
```

Do not use `--clean` against a production database. The staging Supabase project
must be empty before running the import. Keep the dump encrypted at rest and
delete it after validation.

## 4. Validate Supabase before running the API

```bash
DATABASE_URL='<supabase-direct-or-session-pooler-url>' \
  pnpm --filter @workspace/scripts run verify-db-snapshot > supabase-after.json
```

Compare `neon-before.json` and `supabase-after.json`. Every table count must
match, `missingTables` must be empty, and every integrity check must be zero.
Do not continue when the reports differ.

## 5. Run Railway staging safely

Deploy the current Docker image as a separate Railway staging service with the
Supabase staging `DATABASE_URL`, then set:

```text
BACKGROUND_WORKERS_ENABLED=false
OUTBOUND_MESSAGES_ENABLED=false
```

These flags prevent Hikvision polling, automatic notification schedulers, the
device JSON import, email delivery, and SMS delivery. Leave both variables
unset in the production service so its current behavior remains unchanged.

Set the Vercel preview's `VITE_API_URL` to the staging Railway URL and test
login, members, packages, applications, payment test flows, Cloudinary links,
and the attendance SSE connection. Do not point a staging service at the live
Hikvision device.

## Production cutover

Production migration is a separate, planned operation. It requires a short
write-freeze window, a final Neon snapshot, final data import and comparison,
one active Railway worker only, then 24–48 hours of observation before Neon is
retired. If Supabase accepts writes after cutover, reconcile those writes before
rolling back to Neon; switching URLs alone does not preserve new data.