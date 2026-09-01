# iSHIELD deployment design

## Hosting layout

The web app and API can be deployed as separate services:

- A persistent Railway/Zeabur container runs the API from the repository-root
  `Dockerfile`. It must remain a long-running Node service because it owns
  attendance streams and in-process device and notification workers.
- The Vite web app in `artifacts/gym-app` can be served as a static service by
  the same provider or another static host. Set its build-time `VITE_API_URL`
  to the public URL of the persistent API service.

The frontend uses `VITE_API_URL` for generated API clients and its SSE
attendance stream.

### Persistent container hosting

The API can also run as one persistent container on Railway, Zeabur, or a
similar Node/Docker provider. The repository root `Dockerfile` builds the
workspace and starts the existing API process; the process listens on the
provider-supplied `PORT` and keeps the Hikvision poller, SSE stream, and
notification schedulers alive.

Use the repository root as the service context and set the provider's build
method to Dockerfile. Do not deploy the API as a serverless function. If the
provider uses build/start commands instead, use:

```text
Build: pnpm install --frozen-lockfile && pnpm run build:api
Start: pnpm start
```

The container does not rename or translate application variables. Configure
the same names from `.env.example` in the provider's environment settings:

- `DATABASE_URL` — PostgreSQL connection string (Neon or Supabase)
- `HIKVISION_BASE_URL`, `HIKVISION_USERNAME`, `HIKVISION_PASSWORD` —
  Hikvision terminal/ngrok access
- `FONNTE_TOKEN` — Fonnte onboarding WhatsApp delivery
- `SESSION_SECRET` — required signing secret
- `PORT` — supplied by Railway/Zeabur automatically; the image defaults to
  `8080` for local Docker runs
- `NODE_ENV=production`

Keep the remaining configured integrations (`CLOUDINARY_*`, `SMTP_*`,
`ARKESEL_*`, and Paystack variables) under their existing names as needed by
the enabled features. Never commit a filled `.env` file.

For a Supabase staging service, set `BACKGROUND_WORKERS_ENABLED=false` and
`OUTBOUND_MESSAGES_ENABLED=false`. This prevents device polling, scheduler
execution, device JSON imports, and email/SMS delivery while the copied database
is being validated. Leave both values unset in production. See
[`docs/supabase-staging-migration.md`](docs/supabase-staging-migration.md) for
the full staging procedure.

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

1. Deploy the repository-root Dockerfile as a persistent API service and
   configure its database, `SESSION_SECRET`, Cloudinary, SMTP, Arkesel,
   Fonnte, and Hikvision variables.
2. Confirm `GET https://<api>/api/healthz` and
   `GET https://<api>/api/healthz/db` return success.
3. Build the static frontend with `BASE_PATH=/` and `VITE_API_URL` set to the
   API URL. The build must produce `artifacts/gym-app/dist/public`.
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