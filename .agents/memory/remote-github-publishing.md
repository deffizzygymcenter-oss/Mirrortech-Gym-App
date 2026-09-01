---
name: Remote GitHub publishing
description: Safely publishing when the local origin reference or HTTPS credentials are stale.
---

When a direct Git push cannot authenticate, do not assume the local `origin/main` still represents GitHub's branch. Read the live branch ref through the authorized GitHub connection first, then make an atomic, fast-forward-only update based on that live commit when necessary.

**Why:** Other agents or users can update GitHub independently while the workspace's local remote-tracking ref remains stale. Pushing from the stale ref risks losing newer production changes.

**How to apply:** Compare the live GitHub branch SHA with the local reference before any direct remote write. Preserve the live tree as the base for targeted updates, and verify the branch SHA and changed file contents after the write.