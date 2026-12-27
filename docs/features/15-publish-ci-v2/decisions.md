# Decisions — 15-publish-ci-v2 (open-questions@1)

```text
open-questions@1
Unit: 15-publish-ci-v2
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none — Q1 answered (owner, ask 8bfba529, 2026-12-27): "selected relay"
```

## Ledger entries

- **D1** — 2026-12-27 · Q · lane — the triage block carries `relay-seam:
  ask` (+ `relay: bootstrap-needed`, 9 = 8 phases + 1 coherence review).
  The issue's P8 wording ("review de coherencia (fresh context) + ladder
  … relay check PASS") names the relay shape but never literally answers
  the route question the unit-13 precedent answered in its body
  ("Formato de ejecución: relay legs"); unlike unit 13, the lane may not
  read the route as owner-decided — the relay-seam says ask.
- **D1 · resolution** — 2026-12-27 · D · owner — the owner chose **relay
  legs** (ask_user ask 8bfba529-9d37-4dc7-be7a-70381e51dbe8, answer
  "selected relay"): one triaged phase per leg, 9 legs = 8 phases + 1
  coherence review; the packet lives at
  `.agentic-workflow/relays/15-publish-ci-v2/` (charter/status/log,
  git-excluded); final leg = coherence review + close-out ladder (push,
  PR `Closes #27`, `/review-change` receipt current at the head,
  `relay check` PASS, `State: Complete`). Same grammar as units 09/12/13.

## Notes (design conclusions, not owner answers)

- Path protection (the unit-13 D1 discipline, applied): the unit
  creates/edits `scripts/release.ts`, `scripts/release-changesets.ts`,
  `scripts/api-delta.ts` (new), the two release suites (rewritten per
  rule 8 — protected by SPEC 13's rows, released to this unit exactly
  here), new contract suites (`test/publish-workflow.test.ts`,
  `test/api-delta.test.ts`, `test/parity-notice.test.ts` — names fixed at
  their phases), `.github/workflows/publish.yml`, the
  `skills/pi-parity-sync/references/` notice-template surface, and this
  docs folder. No `src/` file is touched (the non-goals pin it).
- The decision engine's npm-read shape: one module (`resolvePiLine` or
  equivalent) reading dist-tags.latest + time.modified for the three
  family packages and comparing the devDeps pins — the same files
  `check-latest.ts` already reads; its contract suite stubs the registry
  exactly like `test/check-latest.test.ts` does (no network in tests,
  per AGENTS.md).
