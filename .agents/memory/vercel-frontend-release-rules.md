---
name: Vercel frontend release rules
description: Vercel routing, access, and Git-deployment decisions for the gym frontend.
---

The public Vercel frontend must use its same-origin `/api/*` proxy to reach Railway, rather than falling back to a legacy direct API URL. Its SPA fallback must continue to target `/index.html` without `cleanUrls`, because Vercel redirects that entry file to `/` and otherwise deep-link refreshes fail.

**Why:** Production routing needs to work for both ordinary API calls and attendance SSE while retaining SPA routes such as `/dashboard`. `cleanUrls` caused Vercel to redirect the fallback document, producing 404s on deep links.

**How to apply:** Keep the external `/api/:path*` Railway rewrite before the SPA fallback. Keep `vercel.json` UTF-8 without a byte-order mark. For local/gym-PC builds, set `VITE_API_URL` explicitly; hosted builds should leave it unset and use the proxy.

Vercel deployment protection is intentionally disabled for this project so the gym app's own login controls access, and Git deployments accept unsigned commits.

**Why:** The public gym login cannot be reached when Vercel requires a separate Vercel account. GitHub API-created release commits are unsigned and Vercel otherwise cancels them before a build.

**How to apply:** Do not re-enable these Vercel settings without a deliberate access-control and signed-commit rollout plan.