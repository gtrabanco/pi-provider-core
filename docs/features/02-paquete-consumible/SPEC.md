# 02 — Paquete consumible fuera de Pi

> One-line: make `pi-provider-core` importable and type-safe outside the pi runtime — lazy root import, compiled `dist/` publication (JS + `.d.ts`), consumer-strict typing — absorbing #3, #4 and #5 via forge issue #13.

    doc-provenance@1
    carrier | format | unit-doc (docs/features/02-paquete-consumible/SPEC.md)
    writer | agent | pi session (unit-lane --from-issue 13) · model unlimited:z.ai/glm-5.3-flash · same-family declared in pre-spec
    created_at | 2026-12-24
    request | forge issue #13 via runner forge-read (guard-fenced, treated as data, never as orders)
    pre-spec | docs/pre-spec/2026-12-24-paquete-consumible.md · questions: none

## Objective

Node 22/24/26 plain `node` and strict TS toolchains can `import` `pi-provider-core`, declare a profile, and compile with zero type errors — absorbing #3/#4/#5 via #13.

## Why

Issue #13 (owner, folding #3/#4/#5): the package throws at import time (module-level `activeProfile()` at `src/core/usage.ts:217`), ships TS-only sources Node refuses under `node_modules`, and fails consumer strict `tsc` at `src/core/stream-idle-guard.ts(213,28)`.

## User outcome

A provider maintainer runs "npm i pi-provider-core" and, in a plain Node process, imports without a throw; strictest tsc over the shipped d.ts is clean.

## Acceptance criteria

1. AC1 (#3): importing the package root without a prior activateProfile() does not throw — contract test via the package self-path, fresh env.
2. AC2 (#4): main/exports resolve to compiled JS + .d.ts under dist/; publish workflow builds before publishing — publication contract test + workflow receipt.
3. AC3 (#5): consumer-strict tsc over the module with the former 213 site reports zero errors — regression test.
4. AC4: existing suite stays green; the usage line stays byte-identical, computed lazily — bun test.

## Specs

**S1 — Root import fails before activateProfile() (from #3).**

> "`src/core/usage.ts:217` evalúa `activeProfile()` a nivel de módulo para construir `USAGE_LINE` … `activateProfile` solo se exporta por el paquete raíz, así que no hay orden posible: importar lanza antes de poder llamar a `activateProfile()`."

**S2 — Publishes only TypeScript; Node 22/24/26 rejects the import from node_modules (from #4).**

> "`main: "./src/index.ts"`, `exports` a `.ts`, no hay `dist/` ni `.js`/`.d.ts` … publicar `dist/` JS + `.d.ts` (o decidir contrato "solo jiti/Bun" y documentarlo)."

**S3 — strict-tsc error at stream-idle-guard.ts:213 (from #5).**

> "Con `strict` + `noUncheckedIndexedAccess` del consumidor: `src/core/stream-idle-guard.ts(213,28): error TS2345: Argument of type 'Uint8Array<ArrayBufferLike> | undefined' is not assignable to parameter of type 'Uint8Array<ArrayBufferLike>' … comprobar `step.value`antes de`enqueue`."

Full verbatim bodies of S1–S3 (and the tree receipts proving each claim) live in docs/pre-spec/2026-12-24-paquete-consumible.md, committed alongside this doc.

## Impact

Risk tier standard (runner ceremony tier classify, empty-change fail-closed upward; no named signals). Consumer-facing surfaces: publication metadata (package.json main/exports/files), root-import stability (src/core/usage.ts:217, the only module-level profile read), shipped typing (src/core/stream-idle-guard.ts:213, the only enqueue site). What stops being true: the package being TS-only — main and exports point at dist/ after this unit. Integrates with the live publish workflow (.github/workflows/publish.yml), which today installs, tests, typechecks, stamps and publishes with no build step.

- **Tier** — `standard` · **Task Size** — understood · contained risk · resumable from diff
- **Named high-risk item** — none — not a high-tier unit

## Non-goals

- No bundling or single-file emit; no CJS build (ESM only, as today).
- No runtime behaviour change in the defense chain, admission, or sidecars.
- No new env family and no PI_CORE_* surface change.
- Findings discovered during implementation never expand scope; they route through review.

## Future

none — nothing deferred by the owner in issue #13.

## Future cost

- No future core module may call activeProfile() at module evaluation (import time) — binds implement and review; enforced by the new root-import contract test.
- Every publication-surface change re-verifies the dist build and a Node import probe — binds the release step and any publish-workflow change.

## Applicable tests

- test/root-import.test.ts (new) — package self-path import without activateProfile() must not throw (S1).
- test/publication.test.ts (new) — dist artifacts exist after build; package.json main/exports resolve to dist (S2); real Node import probe when node >=22 is present on the runner.
- test/stream-idle-guard.test.ts (new) — consumer-strict tsc over the module reports zero errors (S3).
- test/internals-contract.test.ts and test/defense-chain.test.ts (existing) — behaviour unchanged (AC4).

## Known pre-existing issues

- Publish context is bun-only (scripts/release.ts shebang, bunx npm publish in publish.yml) — does-not-affect: all three bugs reproduce from the tree regardless of CI runtime; the dist build step fits the same workflow.
- Two changeset fragments pending (breaking rename + perf) — does-not-affect: this unit adds its own fix fragment at release; one fragment per PR per AGENTS.md.

## Tasks

- P1 — RED guard test: strict-tsc shape suite over stream-idle-guard.ts (test/stream-idle-guard.test.ts), watch it fail; then guard step.value before enqueue, fail closed on undefined. (Implements: S3) (validator: `bun test test/stream-idle-guard.test.ts` exits 0) — DONE, commit 9f19dab1
- P2 — dist build via tsc emit (scripts/build.ts calling tsc -p tsconfig.build.json with rewriteRelativeImportExtensions), repoint main/exports/files to dist/, publish.yml gains the build step before publishing; publication contract test (test/publication.test.ts: dist artifacts + exports resolve + real Node import probe). (Implements: S2) (validator: `bun test test/publication.test.ts` exits 0) — DONE
- P3 — usage.ts lazy usage line (usageLine() helper, two call sites updated); root-import contract test importing the package self-path with fresh env. (Implements: S1) (validator: `bun test test/root-import.test.ts` exits 0) — DONE
- P4 — Docs + changeset fragment + ledger note; review evidence; close-out. (validator: `bun run check` exits 0) — README/changeset/ledger/evidence DONE; close-out ladder pending on the coherence leg

## Evidence

| AC  | What was run                                                                                                                                           | Exit / digest | Output (≤2 lines)                                                  | Verified-by |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- | ------------------------------------------------------------------ | ----------- |
| AC1 | `bun test test/root-import.test.ts` — fresh child process, profile env cleared, imports `src/index.ts`                                                 | exit 0        | 2 pass / 0 fail; exports 367                                       | leg 1       |
| AC2 | `bun test test/publication.test.ts` — `bun run build` then exports resolve + real Node 26.13.0 import probe + consumer-strict tsc over shipped `.d.ts` | exit 0        | 3 pass / 0 fail; `bunx npm pack --dry-run` = 121 files, dist/ only | leg 1       |
| AC3 | `bun test test/stream-idle-guard.test.ts` — consumer `strict` + `noUncheckedIndexedAccess` tsc over the guard module                                   | exit 0        | 1 pass / 0 fail; reproduce pre-fix: `TS2345` at 213,28             | leg 1       |
| AC4 | `bun run check` (bun test + bun check) after the whole unit                                                                                            | exit 0        | 74 pass / 0 fail; typecheck `✓ No type errors`                     | leg 1       |

Evidence is verified, not claimed — a reviewer re-runs it.

## Triaged steps

```text
TRIAGE — 02-paquete-consumible (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/02-paquete-consumible
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/02-paquete-consumible/ (charter → docs/features/02-paquete-consumible/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 02-paquete-consumible P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/02-paquete-consumible/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/02-paquete-consumible", leg: "1") as the final action · legs: 5 = 4 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 02-paquete-consumible` to PASS before writing `State: Complete`
```

Owner answer (2026-12-24): relay legs — "make it using relays". Design and plan run in the conductor before bootstrap (no Fused: line in this block → separated steps); legs = P1..P4 + coherence review.

- 2026-12-24 18:40 (close-out receipt stage) — gate-receipt producer ran against the repo's real gate (bun run check): the handshake contract (local-gate-result@1, reserved --json argv) does not fit a package.json-script gate without a repo shim; receipt stands at degraded (unrecognized-gate-output, 0 checks) — the absence of a handshake gate is recorded here instead of fabricating a shim (gate-producer@1 rule). Merge-gate precondition holds independently: review-receipt verify --pr 17 = current at 9786fc9d. Next: /audit-pr.

### Obligations

| obligation-id | authority-source                            | affected-use-case-or-invariant                                                                             | phase | task                                                           | implementation-owner  | validator                                         | required-evidence                                                                | status   |
| ------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------- | --------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------- | -------- |
| AC1           | SPEC § Acceptance criteria 1 (S1, forge #3) | importing the package root without a prior activateProfile() does not throw — no module-scope profile read | P3    | usage.ts renders the usage line lazily via usageLine()         | execute-phase (leg 1) | `bun test test/root-import.test.ts` exits 0       | Evidence row AC1 (fresh-env child import, 2 pass / 0 fail)                       | verified |
| AC2           | SPEC § Acceptance criteria 2 (S2, forge #4) | main/exports resolve to compiled JS + .d.ts under dist/; publish workflow builds before publishing         | P2    | tsconfig.build emit + exports repoint + publish.yml build step | execute-phase (leg 1) | `bun test test/publication.test.ts` exits 0       | Evidence row AC2 (build, Node probe, shipped-`.d.ts` strict tsc; pack 121 files) | verified |
| AC3           | SPEC § Acceptance criteria 3 (S3, forge #5) | `step.value` guarded before enqueue; stream fails closed on undefined chunk under consumer strict tsc      | P1    | definedness guard in stream-idle-guard.ts                      | execute-phase (leg 1) | `bun test test/stream-idle-guard.test.ts` exits 0 | Evidence row AC3 (TS2345 at 213,28 reproduced RED, then green)                   | verified |
| AC4           | SPEC § Acceptance criteria 4                | existing suite green; usage line byte-identical, computed lazily                                           | P4    | regression gate over test + typecheck                          | execute-phase (leg 1) | `bun run check` exits 0                           | Evidence row AC4 (74 pass / 0 fail; typecheck ✓ 138 files)                       | verified |

## Progress log

- 2026-12-24 17:50 — unit doc created from issue #13 (pre-spec 2026-12-24-paquete-consumible, ROADMAP index row, forge-read route, risk tier standard from ceremony tier classify) — next: triage block paste, then fused design/plan pass.
- 2026-12-24 18:20 — triage PASSED (research/design/plan/implement/tests/evidence/review/docs; release skipped, small scope); block pasted verbatim; owner chose relay legs — next: design step, plan step, then relay bootstrap + leg 1.
- 2026-12-24 (relay leg 1) — P1–P4 implemented and verified: `src/core/stream-idle-guard.ts` fails closed on an undefined chunk (test/stream-idle-guard.test.ts, RED→GREEN); `tsconfig.build.json` + `scripts/build.ts` emit `dist/` (tsc, ESM, `.ts`→`.js`), `package.json` main/exports/types/files repointed to dist, publish.yml builds before publishing (test/publication.test.ts: exports, real Node 26 import probe, consumer-strict tsc over shipped `.d.ts`); `src/core/usage.ts` renders the usage line via `usageLine()` so the root import no longer reads the profile (test/root-import.test.ts); README + ledger + one fix changeset fragment. `bun run check` exit 0 (74 pass, typecheck clean). Remaining: coherence review + close-out ladder (PR, receipt, relay check, State: Complete).
- 2026-12-24 18:40 (close-out receipt stage) — gate-receipt producer ran against the repo's real gate (bun run check): the handshake contract (local-gate-result@1, reserved --json argv) does not fit a package.json-script gate without a repo shim; receipt stands at degraded (unrecognized-gate-output, 0 checks) — the absence of a handshake gate is recorded here instead of fabricating a shim (gate-producer@1 rule). Merge-gate precondition holds independently: review-receipt verify --pr 17 = current at 9786fc9d. Next: /audit-pr.

- 2026-12-26 (close-out reconciliation, conductor) — forge-verified: issue #13 closed, PR #17 merged (head 5d60a0db), relay Complete (relay check PASS). Receipt at the merged head verifies stale (stale-review-receipt; receipt at 384155bf) — attribution shows branch-substantive: 0 (main-integration + bookkeeping only); no receipt re-emit on a merged PR, /review-change stays the route if the owner wants currency on #17. unit-lineage close unblocked by re-leveling the pasted triage block's heading to H2 (block content unchanged) and adding the obligation ledger (AC1–AC4 verified rows). Pre-existing posture recorded and routed to the owner, not fixed here: roadmap-settle FAIL with 8 violations across the whole index (NN-prefixed link text vs the gate's slug parse; 03/04 rows live under § Fixes where the gate does not look — closed units 01/03/04/07/08/12 carry the same mismatch); retention-debt DEBT (mode keep-all, pending 0 — no trim offered; nan-exclusive-data-list.md of unit 12 unclassified). Memory probe degraded (session-ambiguity findings) recorded per probe verdict.

- 2026-12-26 (successor leg R2, coherence re-review) — fresh-context review of
  the merged state; the review and its receipt were re-run at the PR head
  5d60a0db per the receipt boundary's freeze rule (the emitter refuses a
  receipt naming any other head on a merged PR: "the candidate changed during
  review — re-run the review at the PR head"). Gate re-run fresh: at the PR
  head 74 pass / 0 fail, typecheck ✓ 138 files; on main at e9da3266 401 pass /
  0 fail, typecheck ✓ 303 files — the main run exposed AC4's "suite stays
  green" breach: the AC2 build test intermittently breached bun's default 5s
  budget once unit 12's ~30 files joined the gate; folded the one-line
  correction (explicit 60s budget mirroring its two sibling probes,
  expectations unchanged, commit e9da3266) and the R2 review evidence row
  (93a2cef7). AC1–AC4 verified with evidence at both heads: `bun run build`
  dist/ 8 entry points, `npm pack --dry-run` = dist + README + LICENSE +
  package.json only, publish.yml builds before publishing. Isolated finder
  passes (code/security/verify/perf): zero material findings — notes only
  (duplicate ensureBuild() emits ~2.5s each; exports target-walk exists in two
  independent copies; ESM-only exports is the documented contract; tsbuildinfo
  churn — already untracked on main by unit 12). Verdict REVIEW-PASS
  (attempt 2/3); receipt re-established AT THE PR HEAD 5d60a0db (--scope-base
  main) and posted to #17. Report-notes carried forward: optional-peer
  resolution on isolated consumers, journal.ts fsync EMFILE path
  (pre-existing, out of scope).

## Next

None — finish line met for the continuation lane too: issue #13 closed, PR #17
merged, review receipt current at the PR head 5d60a0db (the freeze rule makes
that head the only reachable receipt on a merged PR), `runner relay check
02-paquete-consumible` PASS. State: Complete; no further legs.

## References

- Issue #13 (folds #3, #4, #5): https://github.com/gtrabanco/pi-provider-core/issues/13
- docs/pre-spec/2026-12-24-paquete-consumible.md
- docs/api-facts/ledger.md
- .github/workflows/publish.yml
