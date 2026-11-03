---
name: iSHIELD Replit workspace vs. gym PC sync
description: The gym PC ("Mirror", C:\ishield) is not reachable from this Replit sandbox — no SSH/network path exists between them. Also covers gym-PC-specific pm2/Windows debugging lessons.
---

The Replit workspace and the gym PC (`C:\ishield`, PM2-managed) are two separate, unsynced copies of the code. This sandbox cannot reach the gym PC over the network or filesystem (verified: no `powershell.exe`, no mounted `C:\`).

**Why:** They were manually kept in sync in a past session by generating PowerShell here-string patch scripts (CRLF-normalized) for the user to paste into a terminal on the gym PC themselves — never by direct remote execution from Replit.

**How to apply:** Any code change meant for gym PC production (e.g. `artifacts/api-server`, `artifacts/gym-app`) must be:
1. Made and verified in the Replit workspace first (typecheck, code review, or dev-DB testing).
2. Handed to the user as a ready-to-run script (PowerShell or Git Bash — see below) that they execute on the gym PC.
3. After any code pull, the gym PC needs an explicit **rebuild** (`pnpm --filter @workspace/api-server run build`) before `pm2 restart` — pm2 just re-runs the existing compiled `dist/index.mjs`, so a plain restart after `git pull` silently keeps running the old bundle.
4. Never assume the gym PC is updated just because the Replit copy is — always confirm with the user or ask them to verify via `pm2 logs` / curl on their machine.

Both the Replit dev copy and the gym PC now use Neon PostgreSQL via Drizzle (migrated from local JSON file persistence — see `neon-db-migration.md`). They are the same architecture, just separate Neon connection strings/databases.

## Gym PC terminal quirks (Windows)
- User has both Git Bash (MINGW64) and PowerShell/cmd available. PowerShell's script execution policy blocks `pm2.ps1` — always use Git Bash or plain `cmd.exe` for pm2 commands, never PowerShell, unless running a plain inline `-Command` (not a `.ps1`) which is unaffected by that policy.
- Multi-line command blocks pasted into Git Bash or cmd often get mangled/joined onto one line by the terminal — send one command per message/turn when a user is relaying output back, rather than multi-line blocks.
- Git Bash performs history expansion on `!` even inside heredocs/quoted strings when pasted interactively — avoid `!` in any inline script given to the user for Git Bash; PowerShell has no such issue.
- `pm2 show <name>` reveals real exec cwd/script path/args — use it to sanity-check what a process is actually running before assuming a config or code change took effect.

## ECONNREFUSED debugging lesson
An **instant** `ECONNREFUSED` (not a timeout) almost always means nothing is listening at the resolved host:port — e.g. a malformed connection string causing a silent fallback to `localhost`, not a network/firewall/DNS routing problem. Before chasing IPv6/DNS-order theories, verify the actual runtime value of the connection string (e.g. `node --env-file=<path> -e "console.log(process.env.DATABASE_URL.slice(...))"`, redacting credentials) rather than just the `.env` file on disk.
**Why:** In this project, `pm2` launched `node` with `--env-file=<package>/.env` (Node's native env-file loader), which runs *before* the app's own `dotenv` fallback logic and can silently supply a corrupted value (e.g. a duplicated `postgresql:` prefix) that never gets caught by root-`.env` inspection alone. Raw `net.connect` / `Test-NetConnection` tests succeeding while the app still fails is a strong signal the app isn't using the value you think it's using.

## Architecture decision: no local API server on the gym PC
The gym PC frontend now always calls the live Render API (`https://ishield-api.onrender.com`) directly instead of running a local `api-server` process. `artifacts/gym-app/src/main.tsx` already has a built-in fallback: if `VITE_API_URL` isn't set at build time and the host isn't localhost/Replit, it defaults to that same Render API URL.

**Why:** The gym PC's local `ishield-api` pm2 process was crash-looping (1850+ restarts) yet the app still worked, because the frontend was silently falling back to Render's API the whole time — the local API was dead weight. Removing it eliminated the crash loop and the need to keep a local Neon-connected `.env` in sync on the gym PC.

**How to apply:** Don't reintroduce a local API server or local `DATABASE_URL` on the gym PC unless the user explicitly wants offline capability. Render's Neon DB is the single shared source of truth for Render, the gym PC, and any other mirror — user accounts/permissions created anywhere are instantly visible everywhere since they share one database, but *code* changes still require a pull+rebuild+restart on each host independently.

## Gym PC auto-update (Windows Task Scheduler polling)
The gym PC (rebuilt from scratch once already) runs a PowerShell script (`C:\ishield\auto-update.ps1`, not committed to the repo) registered as Windows Scheduled Task "iSHIELD Auto-Update", polling `git fetch origin main` every 5 minutes. On a new commit it runs `git pull` → `pnpm install` → `pnpm --filter @workspace/gym-app run build` → `pm2 restart ishield-web`, logging to `C:\ishield\auto-update.log`.

**Why:** the user wanted zero-touch deploys to the gym PC without setting up a webhook receiver; polling was chosen as the simpler option.

**How to apply:** Future changes destined for the gym PC just need a normal push to `main` — no manual PowerShell handoff step is needed anymore for code updates (schema/DB changes still need a manual `pnpm --filter @workspace/db run push` against the target DATABASE_URL, since that isn't part of the auto-update script).

## Production frontend runs a custom static server, not `vite preview`
The gym PC's `ishield-web` pm2 process runs `node artifacts/gym-app/serve-local.mjs` (a small hand-rolled static file server with SPA fallback) — NOT `vite preview`. This is presumably also how Render serves the built frontend.

**Why:** A Vite plugin using `configurePreviewServer` was added to solve a problem (relaying `/ISAPI/*` requests to a LAN device through the production frontend process) but silently never ran, because production never invokes `vite preview` at all. The plugin was dead code; the fix had to be added directly to `serve-local.mjs`'s request handler instead.

**How to apply:** Before adding any Vite plugin/middleware meant to affect production request handling for this app, verify what actually serves the built output in production (check `pm2 describe <name>` → `script path` on the gym PC, and the artifact/Render start command) rather than assuming `vite preview` is used.

## This sandbox's git push to GitHub is not reliable — verify before relying on it
`git push origin main` from this Replit sandbox hung indefinitely (no stored credentials) even though local commits existed and `replit.md` describes an "auto-commit/push to GitHub" pipeline. The user had to reconnect the GitHub integration before `origin/main` caught up to local `HEAD`.

**Why:** Whatever normally pushes commits to GitHub for this project is not guaranteed to be live/connected every session — a stale/disconnected GitHub integration silently leaves `origin/main` behind while local commits keep accumulating.

**How to apply:** Whenever telling the user "the fix will sync to GitHub" for gym-PC/Render deployment, verify it actually happened first — `git fetch origin && git log --oneline -1 origin/main` vs local `HEAD` — before telling them to pull on the gym PC. If `origin/main` is behind, tell the user to check/reconnect the GitHub integration rather than assuming a delay will resolve it.

## Permanent public URL options
- `trycloudflare.com` "quick tunnels" are ephemeral — the hostname changes every time the `cloudflared` process restarts. Not suitable for a stable production URL.
- Free alternative without buying a domain: ngrok's free static domain (`*.ngrok-free.app` / `*.ngrok-free.dev`), claimed once from the ngrok dashboard, then used with `ngrok http --domain=<domain> <port>`.
- `pm2`-spawned processes on Windows run with a different environment/profile context than the interactive shell (confirmed via `pm2 show`'s "Divergent env variables" section) — a `ngrok config add-authtoken` saved from a manual shell run may not be visible to the pm2-spawned process. Fix: `export NGROK_AUTHTOKEN=<token>` in the same shell right before `pm2 start`, so the token is passed via env var instead of relying on the config file location.
- The ngrok version available via `winget install ngrok.ngrok` can be old and pinned (`winget upgrade` reports "no upgrade found", `ngrok update` refuses in-place upgrades). If ngrok reports an "agent version too old" auth error, download the current build directly from ngrok.com and point `pm2 start` at that binary's full path instead of relying on PATH resolution.

## Member face pushes must use the staff-PC local helper
For a member-specific push to the gym's local Hikvision terminal, call the member sync endpoint through `localSyncUrl` so the request reaches the front-desk PC helper. The helper's `HIKVISION_LOCAL_MODE` switches configured devices to their LAN `localIp`. Do not send a local-push action to the hosted API, where it may target the cloud/ngrok host instead.

**Why:** The gym PC is the only machine with direct LAN access to the terminal. The hosted API and the front-desk helper share the route shape but target different device addresses.

**How to apply:** Local-push UI actions should use the loopback/same-origin local-sync client, select the saved profile photo explicitly when face enrollment is required, and report when the staff-PC helper cannot be reached.

## Member sync with optional face data
Member local sync must send whatever terminal-supported member details are available, including a saved card, even when no profile photo exists. Face upload is optional and should only be requested when a saved profile photo is available; the server may still use a cached face image if one exists.

**Why:** Staff need to provision members at the terminal before or without taking a profile photo. Blocking the whole member sync because face data is missing prevents access setup unnecessarily.

**How to apply:** Keep member/card sync independent of photo availability. Do not mark a face push as requested when there is no member profile photo, and report only details that were actually pushed.
