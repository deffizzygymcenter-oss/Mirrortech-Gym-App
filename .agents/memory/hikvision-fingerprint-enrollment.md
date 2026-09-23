---
name: Hikvision fingerprint enrollment
description: Rules for reliably sending USB-captured fingerprint templates to DS-K1T terminals.
---

Always create or update the member's terminal user record before attempting to add a fingerprint template. A DS-K1T can reject a fingerprint for an employee number that is absent or has not yet propagated to its biometric store.

For template upload, prefer `PUT /ISAPI/AccessControl/FingerPrint/SetUp?format=json` with a `FingerPrintCfg` body and `fingerPrintID`. Keep `FingerPrint/Record` with `FingerPrintInfo` only as a fallback for older firmware.

**Why:** The terminal requires a valid access-control user before it accepts a fingerprint. Current DS-K1T firmware returns HTTP 400 `notSupport` for the older `Record` contract even when USB capture succeeded. Device writes may also return transient authentication, tunnel, or service failures immediately after user provisioning.

**How to apply:** Serialize writes per device, provision the user, allow a short settle delay, then try `SetUp` before the legacy fallback. Use bounded retries for transient 401/502/503/504 or connection errors. A bulk endpoint may use a non-2xx status for partial failure, so its frontend must still parse and display each device result instead of replacing it with a generic HTTP error.