---
name: iSHIELD Replit workspace vs. gym PC sync
description: The gym PC ("Mirror", C:\ishield) is not reachable from this Replit sandbox — no SSH/network path exists between them.
---

The Replit workspace and the gym PC (`C:\ishield`, PM2-managed) are two separate, unsynced copies of the code. This sandbox cannot reach the gym PC over the network or filesystem (verified: no `powershell.exe`, no mounted `C:\`).

**Why:** They were manually kept in sync in a past session by generating PowerShell here-string patch scripts (CRLF-normalized) for the user to paste into a terminal on the gym PC themselves — never by direct remote execution from Replit.

**How to apply:** Any code change meant for gym PC production (e.g. `artifacts/api-server`, `artifacts/gym-app`) must be:
1. Made and verified in the Replit workspace first (typecheck, code review, or dev-DB testing).
2. Handed to the user as a ready-to-run PowerShell patch script (see `.local/gym-pc-ui-patch.ps1` for the pattern) that they execute on the gym PC, followed by `pnpm run build` + `pm2.cmd restart <process>`.
3. Never assume the gym PC is updated just because the Replit copy is — always confirm with the user or ask them to verify via `pm2.cmd logs` / curl on their machine.

Also: the gym PC's `artifacts/api-server` uses local JSON file persistence (per `replit.md`), while this Replit workspace's dev copy uses Neon PostgreSQL via Drizzle — they are architecturally different environments, not just different deployments of identical code.
