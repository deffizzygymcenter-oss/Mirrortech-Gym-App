---
name: New feature wired into only one of several parallel entry-point flows
description: A feature (e.g. registration fee) can be fully implemented (DB column, API route, UI) but only wired into one of several places that create the same kind of record, so it silently doesn't apply elsewhere.
---

The gym app has multiple parallel flows that can create a member record (e.g. QR Studio's public-application approval flow vs. the Onboarding tab's direct new-member wizard). When a new charge/field (e.g. one-time `registrationFee` from `/api/settings`) was added, it was wired end-to-end into only ONE of these flows (the approval dialog) — including the DB column, the POST route accepting it, and the UI breakdown/receipt. The other flow (onboarding wizard's direct `POST /members`) had no knowledge of the field at all: the route didn't destructure/store it, and the UI never fetched or displayed it.

**Why:** Each flow "works" independently and looks complete in isolation, so this class of bug doesn't surface until a user notices the feature is simply absent in one specific screen — same underlying cause as the hardcoded-constants duplication issue, but for *feature logic* rather than static data.

**How to apply:** When a user reports "X isn't showing up in [some other flow]" for a feature that already works somewhere, grep for the field name (e.g. `registrationFee`) across the whole app first to enumerate every place that should reference it, not just the one flow mentioned. Check: (1) the OpenAPI schema / generated types include the field for every relevant request body, (2) every server route that creates/updates that entity accepts and persists it, (3) every UI entry point that creates that entity fetches and applies it.
