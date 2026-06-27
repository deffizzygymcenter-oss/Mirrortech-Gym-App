# iSHIELD Gym Management System

A full-stack gym management dashboard for iSHIELD Gym and Fitness Center, built with React + Vite frontend and an Express API backend using JSON file persistence.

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

- JSON file storage instead of PostgreSQL — simpler deployment, no DB provisioning needed
- Hikvision access control integration built into the API layer
- All 15 dashboard tabs are lazy-loaded components (Overview, Members, Attendance, Financials, Forecasting, Cash Audit, Cards, QR Studio, Access Control, Marketing, Onboarding, Packages, Team, Logs, Change Requests)
- Login screen reads live member/staff counts from the API

## Product

iSHIELD Gym Management System is a complete gym operations platform supporting:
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

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- The API server data files live in `artifacts/api-server/data/` and persist across restarts
- The Hikvision integration requires real device credentials — it gracefully shows offline status without them
- `lib/db` is listed as a dependency but not actually imported; no DATABASE_URL is needed

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
