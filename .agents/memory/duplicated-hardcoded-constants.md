---
name: Duplicated hardcoded constant arrays instead of live API data
description: Multiple components in this app redefine the same static data (e.g. package lists) instead of fetching the real backend source of truth, so edits in the admin CRUD tab don't propagate anywhere else.
---

Several features in this codebase were built by copy-pasting a hardcoded array (e.g. gym membership packages: name/price/duration) into every screen that needed to reference it, instead of having all screens read from the one real API-backed source of truth. The admin CRUD tab for that data (e.g. "Package Studio") does call the real API and persists correctly, but sibling screens (onboarding wizard, renewal dialog, approval flows, public self-registration page) kept their own frozen copy of the same array, so edits made in the CRUD tab silently never appeared anywhere else.

**Why:** This is easy to miss because each screen "works" in isolation and the values only diverge after the admin edits the CRUD tab — the bug is silent and only surfaces as "my changes aren't showing up," not a crash or console error.

**How to apply:** When a user reports "I edited X in [studio/admin tab] but it doesn't show up in [other flow]," grep the whole app for the literal values (e.g. a specific price/name) to find all hardcoded duplicates, not just the one screen mentioned. Fix by creating one shared module exporting a mutable array + a subscriber-based `useX()` hook (works for both React components and any standalone/module-level helper functions that read the same data outside of render), fetching from the real API on first use, so all consumers share one live reference instead of N frozen copies.
