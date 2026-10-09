---
name: Orval codegen version alignment
description: Keep generated OpenAPI code compatible with the workspace's Zod, React Query, and TypeScript DOM library versions.
---

When regenerating API clients, explicitly align Orval's Zod and React Query output majors with the packages that consume the generated code. The default Zod version can follow Orval's own dependency rather than the workspace schema package, and React Query version detection may fail. Generated fetch clients that call `Headers.entries()` also need the TypeScript `DOM.Iterable` library.

**Why:** An Orval update generated Zod 4 APIs for a workspace using Zod 3 and could not reliably infer the installed React Query major, so regeneration failed typechecking until the output versions were pinned.

**How to apply:** If OpenAPI codegen starts producing incompatible types, inspect the consumer package versions and generator overrides first; do not upgrade runtime libraries just to accommodate generator defaults.
