---
name: Hikvision DS-K1T face enrollment — correct endpoint and quirks
description: The working ISAPI endpoint/format for uploading a face photo to DS-K1T-series access control terminals, plus real device timing/auth quirks discovered via live testing.
---

## Correct endpoint

For DS-K1T-series access control terminals (confirmed on DS-K1T321MFWX, firmware V3.9.2), face photo enrollment must use:

`PUT /ISAPI/Intelligent/FDLib/FDSetUp?format=json`

with a `multipart/form-data` body containing two **named** parts:
- `FaceDataRecord` (JSON): `{ faceLibType: "blackFD", FDID, FPID: employeeNo, name }`
- `img` (file): the JPEG bytes

**Why:** Two other endpoints look plausible from Hikvision docs/reference scripts but return HTTP 400 `"notSupport"` on this device model:
- `POST /ISAPI/Intelligent/FDLib/{FDID}/picture` (multipart/mixed, positional parts) — the generic facial-recognition-camera endpoint, not supported by access control terminals.
- `POST /ISAPI/AccessControl/Snapshot/Face/Storage` — also not supported.

**How to apply:** Any future Hikvision face-upload code (new device models, new call sites) should start from `FDSetUp`, not the other two. Verify against a real device before assuming a new model needs a different endpoint — don't guess from ISAPI docs alone.

## Precondition

The `employeeNo` must already exist as a device user (via `createUser` / `UserInfo/SetUp`) **before** the face upload call, or the device returns `subStatusCode: "employeeNoNotExist"`. Always create the user first, then upload the face.

## Door permission — required or device shows "No Permission" at door

Simply creating a user + uploading a face is NOT enough for door access. The device recognises the face/card but shows **"No Permission"** unless the user has a `RightPlan` assignment. Include these fields in the `UserInfo/SetUp` body:

```json
"doorRight": "1",
"RightPlan": [{ "doorNo": 1, "planTemplateNo": "1" }]
```

`planTemplateNo: "1"` is the factory-default "All Day" time template on every Hikvision terminal — the same plan the device's local-UI enrollment assigns automatically. This is why members enrolled via the physical touchscreen work but ISAPI-only enrollments didn't.

**Also required even on patch calls:** `userType` AND `Valid` must be present, or the device rejects with `MessageParametersLack`. The `assignDoorPermission` method on `HikvisionClient` handles this correctly.

**Fixing existing members enrolled without this:** `createUser` uses `SetUp` which is an upsert — re-running sync-to-devices on any member will update their `RightPlan` on the device automatically. No separate migration needed; just re-sync affected members via the UI.

## Timing/auth quirk (real hardware, not a code bug)

The real device — accessed over an ngrok tunnel in this deployment — intermittently rejects an immediate face upload right after a user/card write with either:
- a 401 (looks like a digest-auth nonce race), or
- an empty-bodied 503

**Why:** Observed directly via live testing against production hardware; back-to-back writes without a pause are unreliable, but the same call succeeds when retried after a short delay. This is a device/tunnel-latency characteristic, not an application logic error.

**How to apply:** `uploadFaceBase64` in `artifacts/api-server/src/lib/hikvision.ts` retries up to 3 attempts with backoff (700ms × attempt) on 401 / 503 / empty-body 5xx responses, and callers add a short settle delay (~800ms) after user/card provisioning before attempting the face upload. Keep both — the settle delay reduces how often the retry path is needed, and the retry covers the cases the delay doesn't.

## Testing pattern for live device verification

This sandbox cannot reach the real device or Neon prod DB reliably via `tsx`'s default module resolution for `pg` — resolve it by importing the nested binary directly: `import pgModule from './lib/db/node_modules/pg/lib/index.js'`. Query the `devices` table via `PROD_DATABASE_URL` for real host/port/credentials, then exercise `HikvisionClient` methods directly. Always clean up any test employeeNo created on the real device afterward via `PUT /ISAPI/AccessControl/UserInfoDetail/Delete`.
