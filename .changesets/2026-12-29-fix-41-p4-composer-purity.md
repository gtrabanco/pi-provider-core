---
type: fix
issue: 41
---

Composer purity: `createServedSetComposer` composes without a catalog install — the #32 stale non-chat filter reads the table from `deps.nonChatModelIds` (default: the installed access, `{}` when none is installed, via the new lenient `installedNonChatModelIds`), so the compose path no longer calls `catalogRegistry()` and never throws for a missing install; every #65 contract (same-array healthy set, `not.toBe` for sets needing work, non-chat drop, kill-switch, attribution strip) holds with and without a catalog install.
