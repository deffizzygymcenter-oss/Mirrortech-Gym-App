---
name: pnpm container deployment
description: Workspace packaging constraint for the production API container.
---

When packaging this monorepo with `pnpm deploy` under pnpm 10, use legacy deploy
mode unless the workspace is deliberately converted to injected workspace
packages.

**Why:** pnpm 10 rejects a normal deploy from this workspace because it does
not enable injected workspace packages; legacy mode creates the required
production dependency layout without changing the workspace dependency model.

**How to apply:** Keep the container packaging command in legacy deploy mode,
or deliberately adopt and validate injected workspace packages before removing
it.