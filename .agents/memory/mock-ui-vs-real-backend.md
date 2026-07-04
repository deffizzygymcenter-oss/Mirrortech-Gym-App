---
name: Mock UI vs. real backend
description: How to spot and fix admin/CRUD tabs that look functional but are actually disconnected localStorage mocks.
---

Some dashboard tabs in this codebase were originally built as visual mockups that persist state to `localStorage` instead of calling the real API. They look and behave like real CRUD screens (add/edit/delete, filters, forms) but never touch the backend, so anything created through them silently fails to work elsewhere in the system (e.g. a "staff" account created via a mock tab could not actually log in, because no real user row was ever created).

**Why:** These mocks are convincing because they have full interactivity and persist across reloads (via localStorage), so it's easy to assume they're wired up. The failure only surfaces downstream — e.g. a login attempt — making it look like a bug in an unrelated part of the system.

**How to apply:** Before trusting or extending any admin/data-management tab, grep for `localStorage` in its component file and confirm whether it calls `fetch`/API hooks. If it's a mock, find the real reference implementation elsewhere in the same app (often a similarly named tab, e.g. a "User Management" tab that already does the real API calls) and port its data-layer pattern (auth token usage, endpoint shapes, field mapping) into the mock tab rather than inventing a new backend contract.
