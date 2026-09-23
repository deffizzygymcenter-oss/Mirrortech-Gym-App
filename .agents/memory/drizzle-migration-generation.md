---
name: Drizzle migration generation
description: Safe handling of generated PostgreSQL migrations when the Drizzle snapshot history is incomplete or out of sync
---

When Drizzle generates a migration that repeats existing baseline tables or columns, do not apply the generated file unchanged. Reduce it to the intended schema delta and make additive changes idempotent where the project’s migration style supports it.

**Why:** The workspace’s schema snapshot history can lag behind the actual baseline migrations, causing a small column change to produce a large replay of already-applied DDL. Applying that replay would fail or risk production startup.

**How to apply:** Review every generated migration against the existing SQL migration history before restarting the API. Keep the journal/snapshot entry, but ensure the SQL file contains only the requested change.