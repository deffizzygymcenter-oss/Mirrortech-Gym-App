# Deffizzy Gym Management System

A full-stack gym management dashboard for Deffizzy Gym and Fitness Center, built with React + Vite frontend and an Express API backend backed by Neon PostgreSQL (via Drizzle ORM).

## Run & Operate

- `pnpm --filter @workspace/gym-app run dev` — run the frontend (port 23457, served at `/`)
- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080, served at `/api`)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React 19 + Vite + TailwindCSS v4 + shadcn/ui + Recharts + Framer Motion + Wouter
- API: Express 5 (JSON file persistence — no database required)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

- `artifacts/gym-app/src/pages/` — Login and Dashboard pages
- `artifacts/gym-app/src/components/dashboard/` — All 15 dashboard tab components
- `artifacts/api-server/src/routes/` — members, attendance, hikvision route handlers
- `artifacts/api-server/data/` — JSON data files (members, attendance, devices, lock-settings)
- `lib/api-spec/openapi.yaml` — API contract source of truth
- `lib/api-client-react/src/generated/` — Generated React Query hooks

## Architecture decisions

- Neon PostgreSQL via Drizzle ORM for all persistence (migrated off the earlier JSON-file approach)
- Hikvision access control integration built into the API layer
- All 15 dashboard tabs are lazy-loaded components (Overview, Members, Attendance, Financials, Forecasting, Cash Audit, Cards, QR Studio, Access Control, Marketing, Onboarding, Packages, Team, Logs, Change Requests)
- Login screen reads live member/staff counts from the API

## Product

Deffizzy Gym Management System is a complete gym operations platform supporting:
- Member registration, management, and CSV import
- Attendance tracking with real-time check-in logs
- Financial reporting and revenue forecasting
- Cash audit / till reconciliation
- QR code generation and batch printing for member passes
- Multi-step member onboarding wizard
- Staff management with roles and permissions
- Hikvision device / access control integration
- Expiring membership alerts

## User preferences

- The user's real, live app is NOT this Replit workspace — it's deployed on Render (`https://ishield-app.onrender.com`), backed by a Neon Postgres database, and also mirrored to a local gym PC (NEW gym PC, `C:\ishield`, pm2-managed). The user does not use the Replit dev preview as their actual app.
- The user has switched to a NEW gym PC. All local sync instructions should target the new gym PC only — do NOT reference or instruct changes on the old gym PC.
- Going forward, treat every change as needing to reach Render + the production Neon DB + the new gym PC — not just this Replit workspace's dev environment. Verifying something only in Replit dev is not sufficient; it must be confirmed against production (ask the user to confirm, or connect directly to the production Neon DB with a provided connection string when DB verification is needed).
- Code changes sync to production via: this workspace auto-commits/pushes to GitHub (`ablourjigymishield-cell/Gym-Style-Fix`, `main` branch) → user pulls on new gym PC / Render redeploys from GitHub. Render may auto-deploy on push; confirm with the user. This Replit sandbox cannot reach Render or the gym PC directly (no SSH/API access) — schema pushes, rebuilds, and restarts on those targets must be done by the user or via a connection string provided as a secret (for direct Neon DB access only).

## Gotchas

- The Hikvision integration requires real device credentials — it gracefully shows offline status without them
- `lib/db` (Drizzle + Neon) is the real persistence layer; `DATABASE_URL` is required. Schema changes need `pnpm --filter @workspace/db run push` run against the target database (dev or production) before the new code will work there.

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
