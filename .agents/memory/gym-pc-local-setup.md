---
name: Gym PC local setup constraints
description: Rules for the gym PC (C:\ishield) PM2 + local API server setup that must never be overridden by code syncs.
---

# Gym PC Local Setup — Hard Rules

**Why:** User has migrated from VBS background tasks to a permanent PM2 Windows System Service so the setup survives reboots. Any code sync that breaks these rules will bring down the gym PC silently.

## start-api-win.mjs
- **Must always read `DATABASE_URL` and `SESSION_SECRET` from `.env.gym`** (file at `C:\ishield\.env.gym`), never from system environment variables.
- Reason: pm2 daemon does not reliably inherit system env vars across restarts on Windows.
- Never revert this file to the old pattern of checking `process.env.DATABASE_URL` directly without first loading `.env.gym`.

## Frontend build on gym PC
 - Compiled locally with `VITE_API_URL=http://localhost:18081` so all API calls go to the local backend, not the cloud Render URL.
- This fixes the "HTML instead of JSON" error that occurs when the SPA hits a Render 404 and gets back an HTML page.
- Do not change `VITE_API_URL` defaults in vite.config.ts in a way that breaks local builds.

## ngrok tunnel
- `tunnel-config.json` forwards `hardwired-esquire-yapping.ngrok-free.dev` → `192.168.0.118:80` (Hikvision device LAN IP).
- The device host stored in the DB must always be the ngrok domain — never a local 192.168.x.x IP.
- ngrok binary used: `C:\ishield\ngrok.exe` (NOT the winget one).
- Auth registered via: `C:\ishield\ngrok.exe config add-authtoken TOKEN` (saves to `C:\Users\DEFFIZZY\AppData\Local\ngrok\ngrok.yml`).
- tunnel-config.json args: `http 192.168.0.118:80 --url=hardwired-esquire-yapping.ngrok-free.dev` (use `--url`, not `--domain`).
- Config file must be version "2" format: `version: "2"\nauthtoken: TOKEN` — v3 format breaks auth.

## PM2 process names
- `ishield-api` — runs `start-api-win.mjs` via node
- `ishield-tunnel` — runs ngrok tunnel via `tunnel-config.json`
- `ishield-web` — serves built frontend via `npx serve`

## How to apply
- Before touching `start-api-win.mjs`, `vite.config.ts`, or any file that affects `VITE_API_URL` defaults, re-read this file.
- After any code change, remind the user to `git pull` on the gym PC and rebuild if needed.

## Windows workspace dependencies
- The workspace package manager must retain the Windows x64 optional binaries used by Rollup, Tailwind Oxide, LightningCSS, and esbuild while still supporting the Linux Replit workspace.
- Reason: pruning those optional packages can leave the API build passing but make the local Vite frontend fail before PM2 starts.

## Local API port
- iVMS-4200 occupies `127.0.0.1:8080` and `127.0.0.1:8081` on the gym PC; the local iSHIELD API and frontend proxy must use `18081`.
- Reason: iVMS returns HTTP 200 with Hikvision JSON for iSHIELD health requests, which can falsely look like a passing API check.
- Never stop iVMS to free the ports; keep the local PM2 API, proxy, and health checks aligned on `18081`. The proxy must target `127.0.0.1` explicitly because the API is IPv4-loopback only, and local frontend builds must not inherit a production `VITE_API_URL`.

## Verified local-sync readiness
The local channel is ready when the setup checks pass for the API, frontend proxy, database, and tunnel. For terminal diagnostics, use `/ISAPI/System/deviceInfo`; an unauthenticated `401` Digest response confirms LAN reachability.

**Why:** A generic ISAPI status URL may return `404 notSupport` even when the terminal is reachable, while the local sync status check uses `deviceInfo`.

**How to apply:** Diagnose software and LAN readiness from the setup checks first, then verify terminal credentials/activation separately without treating an unsupported diagnostic endpoint as a network failure.
