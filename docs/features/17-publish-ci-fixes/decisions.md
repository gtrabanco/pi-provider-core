# Decisions — 17-publish-ci-fixes

```text
open-questions@1
id | date | type | question | blocks | search-receipt | options | route
D1 | 2026-12-27 | decision | Q1 — relay legs or inline /execute-phase for the triaged phases? | the lane cannot dispatch or run phases without the owner's route answer | runner unit-route --triage 17-publish-ci-fixes printed relay: bootstrap-needed + relay-seam: ask | relay legs (fresh context per phase, pi-web Relay) | inline (/execute-phase per phase turn) | unit-lane
```

```text
D1 | 2026-12-27 | decision | Q1 | human-owner (ask 820231af, answer "selected relay") | this file | relay legs — one triaged phase per leg (P1→P4 + coherence review), unit doc as the durable plan | inline (owner's explicit choice against it) | unit
```

Earlier lane decisions (pre-triage, recorded in the pre-spec; no open questions):

- Forced-vs-registry authority: the owner's verbatim 2026-12-27 doctrine
  (pre-spec Source section) — npmjs + GitHub releases are the only
  authority; package.json never decides publishability.
- S4 (npm auth) and S5 (FAMILY_TOKEN) are owner config → Non-goals.
