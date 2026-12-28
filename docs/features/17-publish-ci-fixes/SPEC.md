---
type: fix
scope: medium
---

# 17 — publish-CI fixes: npm as publish authority, build before pack, GitHub Release (from the 2026-12-27 debug)

> Unit doc: fix the publish CI so a forced 1.12.0 publishes the already-stamped
> release — the version authority is npmjs + GitHub releases (owner doctrine,
> 2026-12-27), never package.json — and a green run ships a real tarball
> (built dist), a GitHub Release, and a dry-run verification route.

> doc-provenance@1
> carrier | format | unit-doc (docs/features/17-publish-ci-fixes/SPEC.md)
> writer | agent | pi session (unit-lane) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-27
> request | owner session 2026-12-27 (debug run 52143950703 + fix order)
> pre-spec | docs/pre-spec/2026-12-27-publish-ci-1-12-0.md · questions: none

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261227.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261227.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Make `mode=forced version=1.12.0` publish the initial 1.12.0 (now stamped on
main, absent from every registry: npm latest = 1.11.0, GitHub releases = 0):

- **P1 (RED-first)** — decision contract tests for forced-vs-registry:
  `forced --version X` refuses only when X ≤ npm latest; X == package.json
  with npm latest < X = publishable (already stamped; no stamp); tests pin
  the registry probe as injected, never live network in tests.
- **P2** — `scripts/release.ts` + `release-changesets.ts`: forced validates
  against the npm registry (reuse `npmProbe`), not package.json; the stamp
  refusal (equal version) keeps guarding only the real stamp path; the
  workflow's already-stamped precheck (local > registry → skip stamp,
  publish) stays the single classifier at workflow level.
- **P3** — `publish.yml` ordering + build: the registry precheck runs
  BEFORE the decision step; a build step (`bun run build`) precedes publish
  with a pack-integrity guard (tarball carries dist/index.js); GitHub
  Release created after a successful publish.
- **P4** — gates + evidence + review + close-out.

## Why

Publish run 52143950703 failed: forced compares package.json (already 1.12.0)
instead of npmjs (1.11.0) — the owner's doctrine makes npmjs + GitHub
releases the only authority, so the refusal is wrong. Worse, a green run
would ship a 3-file tarball without dist/ (B2, reproduced in a pristine
clone) and the precheck that classifies this exact case never runs (B4,
ordering). The family's release pipeline is the unit the whole cadence runs
on; these are latent release-blocking bugs, not cosmetic ones.

## User outcome

The owner dispatches Publish with mode=forced version=1.12.0 (dry_run=true
first), reads a correct decision in the summary, then runs it for real: the
tarball ships with built dist/, a GitHub Release exists, and npmjs carries
1.12.0 — matching package.json ever after.

## Acceptance criteria

1. **AC1 (P1, RED-first)** — the decision contract suite pins:
   forced ≤ npm latest refused; forced == package.json && > npm latest
   accepted as "already stamped, publish only"; probe injected (no network).
2. **AC2 (P2)** — `release.ts --mode forced --version 1.12.0` exits 0 on
   this tree (dry-run), decision "publish 1.12.0, no stamp needed";
   forced > npm latest still stamps when package.json < forced; forced ≤
   npm latest still refuses naming both sides.
3. **AC3 (P3)** — publish.yml: precheck before decision; build + pack
   guard before publish; GitHub Release step after publish; the workflow
   contract suite (`test/publish-workflow.test.ts`) pins all three.
4. **AC4** — `bun run check` green; dry-run dispatch-argument simulation
   (`release.ts --mode forced --version 1.12.0 --dry-run` + summary
   content) demonstrates the S7 route without publishing.

## Impact

- **Risk tier** — read via `runner ceremony tier classify` on 2026-12-27 at
  HEAD 5a2bca223 with explicit paths: verdict **high** (verbatim signals:
  `.github/workflows/publish.yml` → `ci`; `scripts/release-changesets.ts` →
  `publish`; reason "5 path(s) touch a named high-risk surface"). Ceremony:
  unit-doc + review-change owed.
- **Stability contract** — no `src/` changes; the released surface (exports)
  is untouched; behavior change is the release CLI's forced-mode validation
  authority (package.json → npm registry) and the workflow's step order.
- **Owner config not in this unit (Non-goals)** — npm auth (trusted
  publisher vs NPM_TOKEN) and FAMILY_TOKEN.

## Non-goals

- No npm auth configuration in code/travis-style (S4: owner chooses trusted
  publisher on npmjs.com or adds NPM_TOKEN; the workflow keeps
  `bunx npm publish` + OIDC intent).
- No FAMILY_TOKEN setup (S5; poster keeps failing closed).
- No changes to pi-align/auto/manual-patch/republish decision logic.
- No source changes under `src/`.
- No GitHub-environment or branch-protection changes.

## Future

- GitHub Release notes could embed the Keep-a-Changelog section of the
  released version (deferred; tag+release body "v<version>" for now).

## Future cost

- The GH Release body is plain `v<version>` for now; embedding the
  Keep-a-Changelog section later means reading CHANGELOG.md in CI (cheap,
  deferred to the Future row above).
- Forced-vs-registry makes `bun run release --mode forced` hit the network
  on every forced run (one `npm view`); acceptable — pi-align/auto already
  probe npm.

## Applicable tests

- `test/release-changesets.test.ts` — forced-mode authority rewrite (P1/P2).
- `test/publish-workflow.test.ts` — workflow ordering/build/release steps
  (P3).
- Full gate `bun run check` at close-out (P4).

## Known pre-existing issues

- npm publish runs with no configured auth (owner config); the workflow
  relies on Trusted Publishing OIDC intent (`id-token: write`).
- FAMILY_TOKEN absent → the parity poster fails closed every release by
  design (unit 15 adoption checklist pending).

## Tasks

- P1 — RED-first forced-vs-registry contract tests: rewrite the two
  forced-mode tests in the release suite to pin the NEW authority (npm
  latest, injected probe) and add the already-stamped case (forced ==
  current && forced > registry latest = publishable, nothing
  consumed, no stamp); record the RED output. (Implements: AC1)
  (validator: `bun test test/release-changesets.test.ts` exits 1 — RED,
  the two rewritten rows fail on the current engine)
  - Relevant files: test/release-changesets.test.ts
- P2 — implement forced-vs-registry in `scripts/release-changesets.ts`
  (decideVersion gains a `registryLatest` option: refuse forced ≤
  registry, already-stamped decision when forced == current, else stamp
  all) and `scripts/release.ts` (probe its own package via the existing
  `npmProbe`, wire the option, print the publish-only path, skip the
  stamp call when already stamped). Reuses `npmProbe` and
  `compareSemver` — no new dependencies. No retirement: the old refusal
  message path is replaced and its test rewritten (replace-implies-delete
  with the negative pin: a forced ≤ registry refusal message names the
  registry, never package.json).
  (Implements: AC2)
  (validator: `bun run release -- --mode forced --version 1.12.0
--dry-run` exits 0 printing the already-stamped publish decision;
  `bun test test/release-changesets.test.ts` green)
  - Relevant files: scripts/release-changesets.ts, scripts/release.ts,
    test/release-changesets.test.ts
- P3 — publish.yml ordering + build + release: the already-stamped
  precheck step moves BEFORE the decision step and the decision step
  gains the skip condition on the already-stamped verdict; a build step
  with a tarball integrity guard (the two entry bundles present in the
  pack listing) runs before publish; an idempotent GitHub Release
  creation step runs after publish. RED-first: the workflow contract
  suite's four new rows run first (they break on the current yaml), then
  the workflow edit turns them green. No full-suite re-test added
  (unit 13's tests.yml stays the required check; non-goal guards it).
  (Implements: AC3)
  (validator: `bun test test/publish-workflow.test.ts` exits 0 with the
  four new order rows passing; `bun run check` exits 0)
  - Relevant files: .github/workflows/publish.yml,
    test/publish-workflow.test.ts
- P4 — verification + evidence + docs: full gate (`bun run check`), the
  S7 dry-run decision demo recorded in the unit doc, docs updated
  (README version line untouched — version stays 1.12.0), the memory
  observation updated at close. (Implements: AC4)
  (validator: `bun run check` exits 0; the recorded dry-run shows
  "publish 1.12.0, no stamp")
  - Relevant files: docs/features/17-publish-ci-fixes/SPEC.md

### Planning evidence

| id     | claim                                                                            | source                                                                                                    | provenance                                               | certainty |
| ------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------- |
| PE-001 | npm latest for pi-provider-core is 1.11.0; no 1.12.0 exists                      | `npm view pi-provider-core dist-tags --json`, 2026-12-27 session                                          | registry read                                            | confirmed |
| PE-002 | GitHub releases = 0 and no remote tags                                           | `gh api repos/gtrabanco/pi-provider-core/releases --jq length` → 0; `git ls-remote --tags origin` → empty | registry/forge read                                      | confirmed |
| PE-003 | package.json on main = 1.12.0, stamped by d818c946d (29 fragments to delivered/) | `git show d818c946d -- package.json`                                                                      | repository                                               | confirmed |
| PE-004 | pristine-checkout npm pack = 3 files / 6.9 kB (no dist)                          | clone --no-hardlinks + `npm pack --dry-run`, session                                                      | repository runtime fact                                  | confirmed |
| PE-005 | publish.yml has no build step and no npm auth face                               | `rg "build\|npm publish\|NPM_TOKEN\|registry-url" .github/workflows/publish.yml`                          | repository                                               | confirmed |
| PE-006 | forced validation compares package.json (decideVersion)                          | scripts/release-changesets.ts:267–286                                                                     | repository                                               | confirmed |
| PE-007 | the workflow's precheck already classifies local > registry                      | publish.yml step "Already stamped or nothing to publish"                                                  | repository                                               | confirmed |
| PE-008 | decision step runs before the precheck (ordering defect)                         | publish.yml step order + run 52143950703 log                                                              | repository                                               | confirmed |
| PE-009 | npmProbe exists in release.ts, injected in tests (network-guard)                 | scripts/release.ts:75–105 + test/network-guard.ts                                                         | repository                                               | confirmed |
| PE-010 | CI workflows + release tooling carry no changeset fragment / no bump             | .changesets/README.md                                                                                     | repository                                               | confirmed |
| PE-011 | the workflow contract suite pins steps by name, no build pin                     | test/publish-workflow.test.ts:137–470                                                                     | repository                                               | confirmed |
| PE-012 | the old forced tests pin forced-vs-local (superseded policy)                     | test/release-changesets.test.ts:279,545–559                                                               | repository + owner doctrine (pre-spec quote, 2026-12-27) | confirmed |

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                     | phase | task               | implementation-owner | validator              | required-evidence | status   |
| ------------- | ---------------- | -------------------------------------------------------------------------------------------------- | ----- | ------------------ | -------------------- | ---------------------- | ----------------- | -------- |
| O1            | AC1              | forced validates against npm latest with an injected probe; already-stamped publishable            | P1    | contract tests RED | execute-phase        | suite RED recorded     | RED output        | verified |
| O2            | AC2              | `bun run release -- --mode forced --version 1.12.0 --dry-run` exits 0 on this tree                 | P2    | release core       | execute-phase        | CLI demo + suite green | dry-run output    | verified |
| O3            | AC3              | workflow: precheck before decision; decision skipped when already stamped; build+guard; GH release | P3    | workflow edits     | execute-phase        | workflow suite green   | suite output      | verified |
| O4            | AC4              | full gate green + S7 demo recorded, nothing published                                              | P4    | verification       | execute-phase        | `bun run check` exit 0 | gate output       | verified |

## Evidence

| AC            | command                                                                                                                                    | exit | output                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | verified-by                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| prep          | `runner memory probe`                                                                                                                      | 0    | MEMORY PROBE — degraded · session-ambiguity failed (ambiguous_active_runtime_sessions ×1, sync_target_closed_space ×20) · all other rows ok · "record this in Evidence, keep working"                                                                                                                                                                                                                                                                                                                                                                                                                             | conductor (lane bootstrap) |
| AC1 (P1 RED)  | `bun test test/release-decision-v2.test.ts test/release-changesets.test.ts`                                                                | 1    | 43 pass / 8 fail — the 8 forced-vs-registry rows fail on the current engine (decideVersion compares package.json; CLI refuses forced == current; no `registryLatest` option). Rows: 4 in the new `forced validates against the npm registry` block + the rewritten precedence row (release-decision-v2), 3 CLI rows + the `registryLatest` contract row (release-changesets)                                                                                                                                                                                                                                      | leg 1                      |
| AC2 (P2)      | `bun test test/release-decision-v2.test.ts test/release-changesets.test.ts`                                                                | 0    | 51 pass / 0 fail — forced validated against the injected registry latest: refuse forced ≤ registry naming both sides, `alreadyStamped` publish-only when forced == package.json above registry, stamp-all when package.json is behind, refusal when no registry reading. Engine: `DecideOptions.registryLatest` + `VersionDecision.alreadyStamped`; CLI probes its own package with `npmProbe`, prints the publish-only path, never calls the stamp                                                                                                                                                               | leg 2                      |
| AC2 (P2 CLI)  | `bun run release -- --mode forced --version 1.12.0 --dry-run`                                                                              | 0    | `release: pi line 1.12 (pins + npm)` · `release: v1.12.0 -> v1.12.0 (forced by --version: already stamped at v1.12.0 and above the npm registry latest 1.11.0 — publish only, no stamp)` · `release: dry-run, nothing written`                                                                                                                                                                                                                                                                                                                                                                                    | leg 2                      |
| AC3 (P3 RED)  | `bun test test/publish-workflow.test.ts`                                                                                                   | 1    | 25 pass / 4 fail — the four new rows fail on the pre-P3 yaml: precheck after decision (B4 order), decision step carries no already-stamped skip, no build step before publish, no GitHub Release step. Guard row + `package.json files` row green from the start                                                                                                                                                                                                                                                                                                                                                  | leg 3                      |
| AC3 (P3)      | `bun test test/publish-workflow.test.ts`                                                                                                   | 0    | 29 pass / 0 fail — publish.yml: precheck (the one already-stamped probe) moved BEFORE the decision step and the decision step skipped on `already_stamped=true` with the summary rendering the publish-only verdict instead of a missing DECISION_LOG; `Build the package before packing` runs `bun run build` + `npm pack --dry-run --json` listing guard requiring dist/index.js, dist/core/index.js, dist/pi/index.js, dist/pi-roam/index.js, dist-bun/index.js (108 files in the real listing, all present); `GitHub Release (idempotent)` after publish (`gh release view` → skip, else `gh release create`) | leg 3                      |
| AC3 (P3 pack) | `bunx npm pack --dry-run --json`                                                                                                           | 0    | npm 12 returns a name-keyed object (array on older npm) — the guard reads both; real listing 108 files, all five required entry bundles present; the guard script run verbatim exits 0 with `pack integrity: 108 files, entries present`                                                                                                                                                                                                                                                                                                                                                                          | leg 3                      |
| AC4 (gate)    | `bun run check`                                                                                                                            | 0    | 1054 pass / 0 fail across 71 files · coverage-gate PASS (lines 86.67% / functions 87.63%) · typecheck clean 200 files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | leg 3                      |
| AC5 (P4)      | `bun run check` + `bun run release -- --mode forced --version 1.12.0 --dry-run` + `agentic-workflow unit-doc 17-publish-ci-fixes validate` | 0    | P4 re-run at bfa395190 on branch `fix/17-publish-ci-fixes`: 1054 pass / 0 fail across 71 files, coverage-gate PASS (86.67% lines / 87.63% functions), typecheck clean 200 files; forced dry-run prints `v1.12.0 -> v1.12.0 (forced by --version: already stamped at v1.12.0 and above the npm registry latest 1.11.0 — publish only, no stamp)` + `dry-run, nothing written` (exit 0 — nothing published); `README.md` version line untouched (1.12.0), `package.json` 1.12.0; unit doc validates ok, zero violations                                                                                             | leg 4                      |

## Triaged steps

```text
TRIAGE — 17-publish-ci-fixes (fix)
Steps: plan, implement, tests, evidence, review, docs
Tiers: plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: research: trivial scope, design: trivial scope, release: not a feature
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/17-publish-ci-fixes
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/17-publish-ci-fixes/ (charter → docs/features/17-publish-ci-fixes/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 17-publish-ci-fixes P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/17-publish-ci-fixes/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/17-publish-ci-fixes", leg: "1") as the final action · legs: 1 = 0 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 17-publish-ci-fixes` to PASS before writing `State: Complete`
```

(The relay question was asked and answered: the owner chose **relay legs**
— recorded in decisions.md D1.)

## Progress log

- 2026-12-27 — unit doc created from the owner's debug order (pre-spec
  written, tier high read) → next: triage
- 2026-12-27 — P1 (RED-first): forced-vs-registry contract tests written.
  `test/release-decision-v2.test.ts` gains the `forced validates against the
npm registry, never package.json` block (refuse forced ≤ registry naming
  both sides and never package.json; forced == package.json && > registry =
  already-stamped, `alreadyStamped: true`, nothing consumed; forced >
  registry with package.json behind = stamp all; no registry reading =
  refused) and the precedence row now asserts the registry refusal.
  `test/release-changesets.test.ts` CLI rows: forced > npm latest stamps,
  forced ≤ npm latest refuses naming both sides, forced at the already-stamped
  package.json version prints `v1.12.0 -> v1.12.0` + publish-only and writes
  nothing, plus a `registryLatest` contract row. RED: `bun test` on both
  suites exits 1 with 43 pass / 8 fail (the 8 new/changed rows).
  → next: P2 implements forced-vs-registry in `scripts/release-changesets.ts`
  - `scripts/release.ts`.
- 2026-12-27 — P2: forced-vs-registry implemented.
  `DecideOptions.registryLatest` (validated, refused when unreadable) +
  `VersionDecision.alreadyStamped`; `scripts/release.ts` probes its own
  package with `npmProbe` in forced mode, prints the publish-only note and
  never calls the stamp when already stamped. `bun run release -- --mode
forced --version 1.12.0 --dry-run` exits 0 with the already-stamped
  publish decision; `bun run check` green (1049 pass / 0 fail).
  → next: P3 (publish.yml ordering + build + GitHub Release, RED-first in
  `test/publish-workflow.test.ts`).
- 2026-12-27 — P3: publish.yml ordering + build + GitHub Release (AC3).
  RED first: `test/publish-workflow.test.ts` gains the `publish order and the
built tarball` block (precheck before decision; decision skipped on
  `already_stamped`; build step + pack-integrity guard before publish; the
  idempotent GitHub Release after publish; `package.json files` ships
  dist/+dist-bun/) → 25 pass / 4 fail on the pre-P3 yaml. Workflow edit: the
  one already-stamped precheck moves ahead of the decision step, the decision
  step is skipped when already stamped and the summary renders the
  publish-only verdict (no `cat` of an unset DECISION_LOG), `Build the package
before packing` runs `bun run build` then `npm pack --dry-run --json` and
  refuses unless the entry bundles are in the listing, and `GitHub Release
(idempotent)` runs after the publish (`gh release view` → skip, else `gh
release create`). The pack listing guard was run verbatim: npm 12 returns a
  name-keyed object (array on older npm) so both shapes are read; 108 files,
  all five required entries present. `bun test
test/publish-workflow.test.ts` → 29 pass / 0 fail; `bun run check` → 1054
  pass / 0 fail, coverage PASS, typecheck clean.
  → next: P4 (verification + evidence + docs).
- 2026-12-27 — P4: verification + evidence + docs (AC4). Full gate re-run at
  bfa395190 (`bun run check` → 1054 pass / 0 fail, coverage-gate PASS 86.67%
  lines / 87.63% functions, typecheck clean 200 files); S7 dry-run demo
  re-confirmed (`bun run release -- --mode forced --version 1.12.0 --dry-run`
  exits 0 with the already-stamped publish-only verdict, nothing written, no
  network publish); README version line untouched at 1.12.0, package.json
  1.12.0; unit doc validates ok (zero violations). Obligations O1/O2/O4 set
  verified; AC4 (P4) evidence row recorded. Nothing published by this leg.
  → next: coherence review leg (leg 5) + close-out ladder.

## Next

Triage the unit (`runner unit-route --triage 17-publish-ci-fixes`), paste
the block verbatim, then run the triaged steps in order — P1's contract
tests first (RED).

## References

- docs/pre-spec/2026-12-27-publish-ci-1-12-0.md
- debug: memory `publish-ci-forced-authority-debug` (obs 3436)
- run: https://github.com/gtrabanco/pi-provider-core/actions/runs/52143950703
