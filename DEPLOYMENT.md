# iSHIELD Render and Vercel deployment

## Hosting layout

The web app and API can be deployed as separate services:

- Render runs the Express API from this monorepo.
- Vercel continues to build and serve the Vite web app in `artifacts/gym-app`.
  The hosted frontend uses Vercel's same-origin `/api/*` rewrite to reach the
  public Render API.

Hosted frontend requests, including generated API clients and the attendance
SSE stream, use the same-origin `/api/*` rewrite. `VITE_API_URL` remains an
optional development-only override.

### Render API service

The repository includes `render.yaml` for an API-only Render Blueprint. Render
uses the repository root so pnpm can resolve the workspace lockfile, but its
build filter and commands target only `@workspace/api-server` plus its
workspace dependencies (`@workspace/db` and `@workspace/api-zod`). It does not
build `@workspace/gym-app`; Vercel owns that package. The service starts
`artifacts/api-server/dist/index.mjs` and checks `/api/healthz`.

For a manually configured Render Web Service, use:

```text
Build: pnpm install --frozen-lockfile --filter @workspace/api-server... && pnpm --filter @workspace/api-server run build
Start: node --max-old-space-size=192 --enable-source-maps artifacts/api-server/dist/index.mjs
```

The `...` install filter includes the API's workspace dependencies without
selecting the frontend. Do not replace this with the root `pnpm run build`,
which typechecks and builds every workspace package.

Do not add `PORT` in the Render dashboard. Render injects it (commonly `10000`);
the server validates it and binds to `0.0.0.0`. The Dockerfile's `8080` value is
only a local-container default.

### Render Free-tier limitation

The Blueprint selects Render's Free plan as requested. A Free web service may
sleep while idle. During sleep:

- attendance SSE connections are disconnected;
- the Hikvision poller does not run; and
- renewal, birthday, and promotion schedules do not run.

The service resumes after a request wakes it, but missed background work is not
made equivalent to an always-on process. Use an always-on Render plan if those
jobs must run continuously. Do not use external keep-alive traffic as a
substitute for the appropriate hosting plan.

## Railway-to-Render environment checklist

Copy the values from the Railway service's Variables page into the Render
service's Environment page. Never paste values into Git, `.env.example`, build
logs, or chat.

### Required

- `DATABASE_URL` — PostgreSQL connection string. For Supabase, prefer its pooler
  URL for this long-running service and retain `sslmode=require`.
- `SESSION_SECRET` — copy the existing value so currently issued tokens remain
  valid.
- `NODE_ENV=production`

### Required when the feature is enabled

- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`,
  `CLOUDINARY_API_SECRET` — member images and signed documents.
- `BREVO_API_KEY` — transactional email over HTTPS.
- `ARKESEL_API_KEY` — SMS delivery.
- `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` — online and recurring payments.
- `FONNTE_TOKEN` — onboarding Terms & Conditions delivery if still used.

### Optional settings

- `SMTP_FROM`, `SMTP_FROM_NAME` — Brevo sender address and display name.
- `ARKESEL_SENDER_ID` — approved SMS sender ID.
- `GYM_NAME` — fallback gym name when no database setting exists.
- `LOG_LEVEL` — defaults to `info`.
- `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`,
  `DB_POOL_CONNECTION_TIMEOUT_MS` — optional PostgreSQL pool tuning; defaults
  are `10`, `30000`, and `10000`.
- `BACKGROUND_WORKERS_ENABLED=false` — staging-only switch that disables device
  polling and schedulers.
- `OUTBOUND_MESSAGES_ENABLED=false` — staging-only switch that blocks email and
  SMS delivery.

Leave `API_BIND_HOST`, `LOCAL_SYNC_ONLY`, `HIKVISION_LOCAL_MODE`, and
`HIKVISION_LOCAL_PORT` unset on Render; they are for the gym-PC local sync
service. Device addresses and credentials are stored in the application's
device settings. Legacy WhatsApp/Twilio variables are unnecessary unless that
code path is deliberately re-enabled.

`VITE_API_URL` is **not** a Render API variable. Leave it unset for hosted
Vercel builds: the frontend uses the same-origin `/api/*` rewrite in
`vercel.json`. The rewrite must match the final Render URL if Render assigns a
different hostname. Local or gym-PC builds may set an explicit API URL only
when they are intentionally bypassing the hosted rewrite.

For a Supabase staging service, set both safety switches to `false`. See
[`docs/supabase-staging-migration.md`](docs/supabase-staging-migration.md) for
the full staging procedure.

## PostgreSQL connection behavior

The API uses `pg.Pool`, TLS, connection timeouts, idle connection cleanup, and a
bounded per-instance pool. Supabase pooler hosts also receive the required
`public` search path. Use the provider's pooled connection string when
available; do not point several Render instances at a low-limit direct database
endpoint without adjusting `DB_POOL_MAX`.

## Why the API remains persistent

The container API process performs all of the following:

1. `startEventPoller(30_000)` polls configured Hikvision devices every 30
   seconds, writes attendance records, and emits them to connected
   `/api/attendance/stream` clients.
2. `initScheduler()` runs configured renewal reminders.
3. `initBirthdayScheduler()` runs configured birthday messages.
4. `initPromoScheduler()` runs configured promotion messages.

These jobs are backed by PostgreSQL for configuration and records. The
container must not sleep between requests; a serverless function or
daily-only cron service could introduce missed polls, dropped SSE connections,
or scheduling delays that change notification semantics.

## Release checklist

1. Deploy `render.yaml` as a Render Blueprint or create one Render Web Service
   with the build/start commands above, then configure the environment.
2. Confirm `GET https://<api>/api/healthz` and
   `GET https://<api>/api/healthz/db` return success.
3. Build the static frontend with `BASE_PATH=/` and the hosted same-origin API
   rewrite. The build must produce `artifacts/gym-app/dist/public`.
4. Open the frontend domain directly at `/login` and `/dashboard` to verify
   the SPA fallback and root-domain assets.
5. Log in and confirm the browser opens `/api/attendance/stream`; create one
   manual attendance record or trigger a device event and confirm it appears
   without a page refresh.
6. Use each admin “Run now” control once for renewal, birthday, and promotion
   jobs, then verify the notification log and provider delivery. Leave the
   configured schedules enabled for their normal persistent-process runs.

## Operational boundaries

Do not run the API from Vercel, and do not rely on a Vercel cron to replace the
three schedulers. If the persistent API is unavailable, attendance history
remains in PostgreSQL, but live SSE delivery and device polling resume only
after the API process is healthy again.

## Push to GitHub and connect Render

The configured GitHub remote is
`https://github.com/deffizzygymcenter-oss/Mirrortech-Gym-App.git`. Reconcile
your local branch with `origin/main` rather than force-pushing.

```bash
git status
git fetch origin
git pull --rebase origin main
pnpm run build:api
git add package.json artifacts/api-server/src/index.ts lib/db/src/index.ts \
  render.yaml Dockerfile .env.example DEPLOYMENT.md vercel.json
git commit -m "Prepare API for Render deployment"
git push origin main
```

If the rebase reports conflicts, resolve and re-run the build before pushing.
Do not use `git push --force` on `main`.

In Render, choose **New → Blueprint**, connect the GitHub repository, and select
the root `render.yaml`. After the API is healthy, set Vercel's production
`VITE_API_URL` to the Render URL, update the Vercel rewrite if necessary, and
redeploy Vercel.