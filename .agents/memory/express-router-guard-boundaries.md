---
name: Express router guard boundaries
description: Prevent router-wide authorization middleware from blocking unrelated API paths in a flat Express router composition.
---

In the shared API router, child routers mounted without a path receive requests for all namespaces. A child router's unscoped `router.use` guard must pass through paths outside its own namespace before enforcing its authorization policy; route exceptions should match concrete paths, not placeholder strings.

**Why:** An attendance admin guard intercepted Hikvision staff credential pushes because it handled every request entering the shared router. This took several tests to trace because the response looked like a Hikvision admin-role failure.

**How to apply:** When a later API endpoint unexpectedly returns an earlier router's authorization error, check unscoped middleware in router composition order. Add a staff-token request test against the actual endpoint to verify it reaches the intended handler.