---
name: Remote GitHub publishing
description: Safely publishing when the local origin reference or HTTPS credentials are stale.
---

When a direct Git push cannot authenticate, do not assume the local `origin/main` still represents GitHub's branch. Read the live branch ref through the authorized GitHub connection first, then make an atomic, fast-forward-only update based on that live commit when necessary.

**Why:** Other agents or users can update GitHub independently while the workspace's local remote-tracking ref remains stale. Pushing from the stale ref risks losing newer production changes.

**How to apply:** Compare the live GitHub branch SHA with the local reference before any direct remote write. Preserve the live tree as the base for targeted updates, and verify the branch SHA and changed file contents after the write.

The Replit GitHub connector may reject Git Database tree writes with 404 and workflow-file writes with 403 even when repository writes work. In that case, use sequential Contents API updates with current blob SHAs, and leave workflow files unchanged unless the connection has workflow permission.

**Why:** The connector's REST support and GitHub OAuth scopes are narrower than the repository's normal Git interface, so an apparently valid atomic tree update can fail while ordinary file writes succeed.

**How to apply:** Keep the live ref as the base, update non-workflow files one at a time without force-pushing, and verify the final ref plus critical file hashes. Treat a workflow 403 as a separate permission issue.