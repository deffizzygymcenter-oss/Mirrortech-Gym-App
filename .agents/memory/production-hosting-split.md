---
name: Production hosting split
description: The production deployment separates the static frontend from the persistent API runtime.
---

The production architecture uses Vercel for the frontend and Railway for the persistent API. The API remains responsible for long-lived SSE attendance connections, Hikvision polling, notification schedulers, and database access.

**Why:** Vercel serverless functions are not a safe replacement for the API's persistent process, background jobs, or long-lived SSE stream.

**How to apply:** Keep `VITE_API_URL` pointed at the Railway API URL, keep Neon and API environment variables on Railway, and do not move the API runtime into Vercel Functions without a deliberate architectural redesign.