---
name: Hikvision sync always-200 bug
description: The /hik/members/:id/sync-to-devices route reported success even when every device push failed, causing UI to falsely show face/card enrollment succeeded.
---

## The bug

`sync-to-devices` looped over configured Hikvision devices, tried `createUser`/`addCard`/`uploadFaceBase64` per device, collected per-device `{ userPush, cardPush, facePush, error }` results — but always responded `res.json({ results, synced, total })` with an implicit HTTP 200, regardless of whether any device actually succeeded.

Frontend call sites (`face-tab.tsx`'s `uploadFaceBase64`, and to a lesser extent `credential-enrollment-dialog.tsx`) only checked `!res.ok` to decide success/failure. Since the response was always 200, a totally unreachable/misconfigured device (or zero devices configured) still produced a "Face enrolled" success toast, and the DB's `hasFaceEnrolled` flag stayed correctly `false` — but the user had no way to know the sync silently did nothing.

**Why:** Aggregating multiple downstream (device) calls into one endpoint response needs an explicit `success` boolean reflecting whether the actual thing the caller asked for happened — HTTP status alone (from the route handler's perspective, "no exception was thrown") is not the same as "the requested operation succeeded downstream."

**How to apply:** For any route that fans out to multiple external devices/services and aggregates results, compute an explicit `success` field based on the specific credential/action requested (e.g. "was a face requested AND did at least one device accept it"), return a non-2xx status (502 was used here) when it's false, and surface a real error message string. Frontend code that blindly trusts `res.ok` without checking `success` on 200 responses is the same class of bug — audit both sides together.
