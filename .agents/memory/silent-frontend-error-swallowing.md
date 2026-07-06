---
name: Silent frontend error swallowing
description: Generic catch blocks in gym-app mutations hide the real API error, wasting debugging time on "X failed, please try again" reports.
---

Several dashboard components (onboarding-tab, credential-enrollment-dialog, access-control-tab bulk-sync) wrap API calls in `try/catch` or React Query `onError` handlers that discard the thrown error and show a generic message ("Failed to create member. Please try again.") or just set an empty results array. The `customFetch`/`ApiError` layer (`lib/api-client-react/src/custom-fetch.ts`) already builds a detailed message (`HTTP <status> <statusText>: <server message>`) via `err.message` — it's available, just not surfaced.

**Why:** When a user reports "X failed" with only the generic banner text, there's no way to distinguish a validation error, a DB constraint, a network issue, or a stale deployment without reproducing the exact conditions yourself (which may not be possible from the dev sandbox alone, e.g. production-only data).

**How to apply:** When investigating a "failed, please try again"-style bug report in this app, first check whether the relevant `onError`/`catch` block swallows `err.message` — if so, fix it to surface the real error (`err instanceof Error ? err.message : ...`) before spending time trying to reproduce blind. Onboarding's `handleNext` onError was fixed this way; other similar spots (credential-enrollment-dialog `handleSync`/`handleSyncAll`, access-control-tab `handleBulkSync`) still swallow errors and are candidates for the same fix if they come up again.
