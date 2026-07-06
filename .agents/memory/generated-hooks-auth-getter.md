---
name: Generated API hooks need setAuthTokenGetter
description: Orval-generated React Query hooks in gym-app silently 401 unless setAuthTokenGetter is registered; raw fetch() calls attach the JWT manually and mask the gap.
---

The gym-app frontend has two calling conventions for the API:
1. Raw `fetch()` calls scattered across tab components that manually read `localStorage.getItem("ishield_token")` and set the `Authorization` header per call.
2. Generated Orval/React Query hooks (`useGetX`/`useCreateX`/etc. from `@workspace/api-client-react`) that go through `customFetch`, which only attaches a Bearer token if `setAuthTokenGetter(...)` has been registered.

`main.tsx` originally only called `setBaseUrl(...)` — it never called `setAuthTokenGetter`. Any new feature built purely on generated hooks (no raw `fetch` fallback) silently received 401s: queries returned `undefined` and fell back to default/placeholder values, mutations fired but never persisted, and no visible error surfaced because these call sites had no `onError` handling either.

**Why:** the two auth patterns coexisted in the codebase, so it looked like auth was already "handled" project-wide, but it was only handled for the hand-written `fetch` call sites.

**How to apply:** before trusting any new feature built on generated `useGetX`/`useCreateX`/`useUpdateX` hooks in gym-app, confirm `setAuthTokenGetter(() => localStorage.getItem("ishield_token"))` is registered once in `main.tsx` (now fixed — verify it's still present before debugging "data not saving" reports on generated-hook features). If a similar Orval-generated-hooks setup appears in a new app, register the auth token getter at bootstrap before building on it.
