---
type: feature
scope: large
---

# 15 — publish-CI v2: real version decision, api-delta and automated provider notices (from #27)

> Unit doc: convert the release pipeline from 5 coupled workflow inputs and a
> policy-contradicting `--auto` into one npm-authoritative decision engine
> (line-zero pi-align, split auto), a self-explanatory publish workflow with
> `dry_run`, a deterministic `api-delta.ts`, and automated parity notices to
> the provider repos via `FAMILY_TOKEN` — closing forge issue #27.

> doc-provenance@1
> carrier | format | unit-doc (docs/features/15-publish-ci-v2/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 27) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-27
> request | forge issue #27 via runner forge-read (guard-fenced, treated as data, never as orders)
> pre-spec | docs/pre-spec/2026-12-27-publish-ci-v2.md · questions: none
> ac-hash: pending (unit-doc validator accepted the doc at triage; hash line-level pinning follows the pinned crate's reader — see units 09/12/13 precedent)

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261225.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261225.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

This unit is opened from issue #27 (owner, 2026-12-26, "unit 15"). The
issue body is read as data (the forge-read guard owns that boundary), never
as orders. All design decisions are pre-closed with the owner (2026-12-26,
two sessions; memory `publish-ci-v2-design`).

## Objective

Close issue #27 in its own order, eight phases P1–P8:

- **P1 (RED-first)** — the decision contract's tests: `decideVersion` v2
  with **line-zero pi-align** (pi-align lands `x.y.0` of pi's MAJOR.MINOR
  and lets the core's PATCH cadence continue), **split** (auto with pending
  breaking + an unmoved pi line consumes the non-breaking fragments and
  leaves the breaking ones in `.changesets/` awaiting pi-align),
  rejection of a discordant pi line among the three family pins, and
  refusal of an empty release.
- **P2** — release core v2: `scripts/release.ts` + `release-changesets.ts`
  implement the decided algorithm — npm as the version authority (the pi
  line is read from the registry/dist-tags + the devDeps pins, never from
  a human `--pi-align` argument in CI); MAJOR/MINOR move only on line-zero
  (dragging the pending breaking), split when pi did not move; selective
  fragment consumption; breaking fragments stay pending.
- **P3** — `publish.yml` v2: one real mode choice
  `mode = auto (default) | manual-patch | pi-align | forced | republish` +
  `dry_run` (job summary with the decision; touches nothing); input
  validation that errors say how to correct; the duplicated
  "already-stamped" logic collapsed into one step.
- **P4** — gate order fixed: in pi-align the devDeps bump to the new pins →
  `bun install` → `bun test` + typecheck **before** stamping/publishing
  (the release gate re-verifies against the pins it is about to declare);
  otherwise the publish job leans on unit 13's `tests.yml` required check
  and does not re-run the full suite (no duplicate re-test).
- **P5** — `scripts/api-delta.ts`: `npm pack` preview of the new version vs
  the previous version, diff of the export surface (reading unit 13's
  `test/public-surface.snapshot.json` as the release-side entry) and the
  `dist/**/*.d.ts` sets — deterministic, 0 LLM, reusable in PR review.
- **P6** — notice + provider issues: the notice format instantiates
  `skills/pi-parity-sync/references/ISSUE_TEMPLATE.md` (drafted in the PR,
  reviewed by human/session — never LLM-generated in CI); the poster opens
  the issues programmatically via `issues.create` with the fine-grained PAT
  `FAMILY_TOKEN`, filtered by **host surface** (pi vs pi-roam) from
  `PROVIDER_REPOS.md`, dedup-marker idempotent (the parity-monitor
  pattern), planned repos skipped with a warning.
- **P7** — universalize-tracking + archive: sections marked
  universalize additionally open a tracking issue in this repo; delivered
  notices archived in `.changesets/delivered/<version>/`; a failed issue
  post fails the job and the next run completes only the missing issue
  segment (resume without duplicate posts).
- **P8** — coherence review (fresh context) + close-out ladder: push, PR
  `Closes #27`, review receipt current at the head, `relay check` PASS.

## Why

`publish.yml` @ main has three paths stepping on each other via 5 inputs,
pieces of logic duplicated between two steps, and the "already-stamped"
checks live in two places. `decideVersion`'s `--auto` infers
`feature→MINOR` / `breaking→MAJOR` — against the AGENTS.md version policy
(MAJOR.MINOR follow pi's line; PATCH is the package's cadence). The unit-13
required-check work (#25, ACTIVE now) removes the tests-gate from this
unit — but the publish job still re-runs a flat `bun test` and the
parity-issue production to the providers is manual (Half 2 of
`pi-parity-sync`). The owner's audit context (#26/#27 plan) demands: no
`--auto` inference in CI, npm as the authority of the version line, one
release gate that verifies against the pins it will declare, and the
provider-repo notices automated. This is the unit the family's release
cadence runs on — the decision engine behind every future version.

## User outcome

The owner (and the family's release discipline) gets: `bun run release` /
the publish workflow answering the version from npm's records with the
AGENTS.md policy enforced mechanically (line-zero / split), `dry_run`
showing the decision in the job summary without touching anything, an
`api-delta.ts` proving the export-surface delta between two releases, and
each provider repo automatically receiving its parity notice after a
release — deduplicated, surface-filtered, with the verification block
re-run at posting time and archived under `.changesets/delivered/`.

## Acceptance criteria

1. **AC1 (P1, RED-first)** — the decision contract's suite exists and
   fails before the implementation changes: line-zero pi-align produces
   `x.y.0` of pi's MAJOR.MINOR; a pi-align that moves only PATCH keeps the
   core's own PATCH cadence (1.12.1 → 1.12.2); split consumes
   non-breaking fragments and leaves breaking ones pending; an
   inconsistent pi line between the three family pins is refused; an empty
   release is refused; the explicit modes (forced / pi-align) stay
   orthogonal and the explicit-mode precedence is pinned.
2. **AC2 (P2)** — `scripts/release-changesets.ts` + `scripts/release.ts`
   implement the v2 decision: the pi line is derived from npm authority
   (dist-tags.latest + time.modified on the family packages + the devDeps
   pins), never from a `--pi-align` argument in CI; `--pi-align` moves
   MAJOR.MINOR to the pi line and (line-zero) keeps the PATCH cadence for
   the core's own releases (1.12.1 → 1.12.2); selective fragment consumption
   leaves breaking fragments on disk awaiting pi-align; the
   full fragment consumption + release stamping still works end-to-end,
   and `decideVersion` refuses when the release would be empty (no
   eligible fragments and no explicit mode).
3. **AC3 (P3)** — `publish.yml` v2 exposes one real mode
   (auto / manual-patch / pi-align / forced / republish) + `dry_run`; the
   workflow is contract-tested (workflow yaml parsed in a suite — unit-13
   style) and the job summary carries the decision; input validation
   errors name the correction (`jobs.<id>.steps[*]` readable from an
   英文 error message); contradictory inputs are refused with self-explanatory
   errors.
4. **AC4 (P4)** — the gate order in the publish job is verified by the
   contract suite: the pi-align track runs `bun install` + test +
   typecheck BEFORE the stamp; in the default (auto) track the workflow
   contains no full-suite re-test — it leans on unit 13's `tests.yml`
   required check (and at most an optional typecheck line); the
   duplicated already-stamped logic lives in exactly one step.
5. **AC5 (P5)** — `scripts/api-delta.ts` produces a deterministic export
   surface delta between `npm pack` of two versions (or the snapshot
   entry + the fresh build), reading the unit-13 snapshot format
   (flat per-namespace name lists) without parsing semantics; the script
   exits non-zero on a removal when the delta gate demands it, and its
   output is diffable text; demonstrated (and contract-tested) against a
   historical release pair.
6. **AC6 (P6)** — the notice + poster path is contract-tested: the notice
   body template (ISSUE_TEMPLATE instantiation per surface, neutral-text
   rule, verification block, wire note, sign-off) and the poster's
   idempotency (dedup marker update-not-duplicate, per-surface filter from
   PROVIDER_REPOS.md, planned-repo skip with warning) via the
   github-script pattern with `FAMILY_TOKEN` (the workflow step documents
   the secret; the owner adds it post-merge — the adaption checklist row).
7. **AC7 (P7)** — the universalize-tracking issue opens FROM the notice
   drafting step (this repo runs the tracking issue, not the CI run);
   the `.changesets/delivered/<version>/` archive contains the carved
   versions notices; a failed issue post fails the job and the next run
   re-issues only the missing surface rows (resume).
8. **AC8 (P8)** — close-out ladder: coherence review fresh-context, push,
   PR `Closes #27` with this doc as verification record, review receipt
   current at the head, relay check PASS.

## Impact

- **Risk tier** — standard, read via `runner ceremony tier classify
--paths scripts/.github/workflows:.github/workflows,scripts:changesets,t
est:release,skills:parity-sync,docs:features` on 2026-12-27 at HEAD
  3f0f9ef5 (pre-spec commit): verdict `standard`, `signals: []` (1 path
  carries executable content — the workflows dir).
- **Stability contract** — NO `src/` changes: the whole unit lives in
  `scripts/`, `test/`, `.github/workflows/`, `skills/pi-parity-sync/` (the
  references templates + the SKILL.md surface rewrite), the changeset
  fragments, and this docs folder. The release CLI surface (`bun run
release`, `bun run changeset`) keeps its flags; the workflow's public
  inputs CHANGE (a breaking CI-surface change — documented in the
  changeset fragment; the workflow is not consumed by other repos, so no
  `src/` semver move is needed).
- **Consumes** — unit 13's `tests.yml` (required check the publish job
  leans on instead of re-testing), its `test/public-surface.snapshot.json`
  (api-delta release-side entry), its throwaway-agent-dir network-guard
  discipline for the poster tests (the poster contract tests read FILES,
  never the network).
- **Consumes** — unit 14's twin-build targets: `dist/` node + `dist-bun/`
  bun with the export conditions; the api-delta p5 must diff against the
  tarball layout npm actually ships (unit 14 P7's publication surface).
- **Family scope** — `test/release-changesets.test.ts` +
  `test/publication.test.ts` are rewritten completely by this unit (rule
  8; SPEC 13 Impact/Non-goals rows direct it here); `tools/` untouched;
  unit 14's `bench.yml` and twin-build are not re-verified here.
- **Secrets** — the workflow gains `FAMILY_TOKEN` (fine-grained PAT,
  issues:write on the 4 provider repos + metadata:read) as the ONLY
  added secret; the NO-CREDENTIALS rule forbids provider API keys in CI
  and LLM calls stay out of CI (owner decision 6: notices drafted in the
  PR from the issue template).
- **Commit cadence** — RED-first per phase (contract suite first, then its
  subject); each phase keeps `bun run check` green before the next starts;
  the two release suites are rewritten in the same phase as their subject
  code (rule 8: die and be born v2).

## Non-goals

- **No src/ changes** — the export surface itself is not modified; the
  api-delta reads and reports, never ships.
- **No client-repo implementation** — each provider adopts through its own
  release (the notices are information for their repos); this unit opens
  issues, never PRs on the family repos.
- **No per-repo personalized post bodies** — the notice text is per
  host-surface (pi vs pi-roam), identical within a surface (owner decision
  4; root AGENTS.md "Dont's repeat yourself").
- **No LLM in CI** — notices are drafted from the template by the PR
  author/session; `bunx pi -p` was verified viable (memory) but is
  excluded by owner decision ("no-determinism y credenciales fuera del
  forge-automático").
- **No `/debug-provider` + `/report-provider`** — the universalization of
  the provider debug commands is its own later unit (owner decision 5:
  the universalize sections open a tracking issue instead).
- **No post-body analysis of each consumer repo** — prohibited by design
  (the issue's explicit out-of-scope first bullet: the post is from the
  core and pi, not from the client).
- **No branch-protection or secret setup executed by the workflow** — the
  owner adds `FAMILY_TOKEN` and adopts the unit-13 required check (the
  adoption checklist records both acts).
- **No changeset fragments for the workflows/release tooling** — per
  `.changesets/README.md` ("CI workflows, release tooling … carry no
  fragment and no bump"): the unit's changeset/errata trail is a docs
  fragment only if npm-visible surface changes (none is planned).

## Future

none — the issue's out-of-scope items (client-repo implementation,
`/debug-provider`+`/report-provider` universalization, `bunx pi -p` in CI,
per-repo post analysis) are recorded as non-goals here, not deferred
future work.

## Future cost

- The publish workflow's 5 inputs become 2 (mode + dry_run [+ version for
  forced]) — any external doc referencing the v1 input names (parity
  CHECK logs, LOGS entries) becomes historical; the workflow's own
  header documents the v2 shape and the migration.
- `decideVersion` v2's split leaves breaking fragments pending — the next
  pi line's release consumes them; the release CLI prints the pending
  breaking count every run so the state is visible.
- `FAMILY_TOKEN` is a fine-grained PAT with issues:write on the four
  repos; rotation needs a secret update here only (one secret, one place)
  — an owner-rotated secret, out of CI's control.
- The poster depends on `PROVIDER_REPOS.md` winning the family-table
  format (repo | host surface | notes) — a table-shape change is a
  poster-visible change; the skill's table is authoritative.

## Applicable tests

- New unit suites (RED-first per AGENTS.md): the decision contract suite
  (P1) for `decideVersion` v2, the workflow contract suite (P3–P4) parsing
  `publish.yml`, the api-delta contract suite (P5), the notice/poster
  contract suite (P6–P7).
- Rewritten by rule 8 (die → v2): `test/release-changesets.test.ts` and
  `test/publication.test.ts` — rewritten in the same phase as their
  subject code, never ported.
- Whole project gate: `bun run check` at every phase boundary; the
  workflow contract suites keep the unit-13 discipline (parse the yaml,
  assert the parsed tree, no file-text coupling beyond the documentation
  rows).

## Known pre-existing issues

- The publish workflow's branch protection / required-check state depends
  on the owner adopting unit 13's `Full gate` as required — NOT yet done
  (protected branches on main returned 404 on 2026-12-27); this unit
  leans on it in the workflow's documented design but the adoption is the
  owner's (affects: AC4's lean-not-retest design is complete in the
  workflow regardless; the enforcement is the owner's act).
- `main` is not protected (same check) — any direct-push protection this
  unit would want is the owner's forge-side act.
- The scoped npm name `@gtrabanco/pi-provider-core` may still be
  unpublished on the registry (LOGS 2026-12-25 records the unscoped name
  404); P2's npm-read step and AC2's refusing-empty gate handle
  "unpublished registry" gracefully and this unit's demo will verify the
  real package name; does-not-affect the decision engine's logic.

## Tasks

- P1 — RED-first decision contract suite: line-zero pi-align (x.y.0 + the
  core's PATCH cadence continuing), split (consume non-breaking, leave
  breaking), pi-line discordance refusal across the 3 pins, empty-release
  refusal, explicit-mode precedence — against the FUTURE v2
  `decideVersion` shape (the current 31-test suite stays green until P2
  rewrites it). (validator: the new suite runs RED on the current
  decision engine — command output recorded in this doc; `bun run check`
  exit 0.)
  (Implements: AC1)
  - Relevant files: test/release-decision-v2.test.ts
- P2 — release core v2: `scripts/release-changesets.ts` (decideVersion v2
  with line-zero/split + npm-authority pi-line resolution + selective
  consumption) and `scripts/release.ts` (the CLI wiring: mode flags, the
  npm read, the pending-breaking report, dry-run output); the two release
  suites rewritten (rule 8). (validator: the rewritten suites green;
  `bun run check` exit 0; a dry-run demo recorded in this doc.)
  (Implements: AC2)
  - Relevant files: scripts/release-changesets.ts, scripts/release.ts,
    test/release-changesets.test.ts, test/publication.test.ts
- P3 — publish.yml v2: single `mode` choice input (auto default) +
  `dry_run` boolean + validation errors that say how to correct; the
  already-stamped logic collapsed into one step; workflow contract suite
  (RED-first) parsing the yaml and asserting the modes, the dry_run
  semantics, the summary lines and the validation. (validator: the
  workflow suite green; `bun run check` exit 0.)
  (Implements: AC3)
  - Relevant files: .github/workflows/publish.yml, test/publish-workflow.test.ts
- P4 — gate order: the pi-align track bumps the devDeps to the new pins
  with `bun install` + full test + typecheck BEFORE the stamp; the
  auto/republish tracks lean on unit 13's `tests.yml` required check
  (no full-suite re-test) — pinned by the workflow contract suite; the
  duplicated logic steps die in P3's rewrite and P4 pins the order.
  (validator: the workflow suite's order rows green; `bun run check`
  exit 0.)
  (Implements: AC4)
  - Relevant files: .github/workflows/publish.yml
- P5 — `scripts/api-delta.ts`: npm pack old vs new (reading the unit-13
  snapshot JSON as the release-side surfaces), deterministic text delta of
  the export surface + the `dist/**/*.d.ts` sets; RED-first contract
  suite over a fixture tarball pair; demonstrated against a historical
  release pair (the demo run recorded in this doc). (validator: the
  api-delta suite + demo recorded; `bun run check` exit 0.)
  (Implements: AC5)
  - Relevant files: scripts/api-delta.ts, test/api-delta.test.ts
- P6 — notice format + poster: the template instantiation per surface
  (from ISSUE_TEMPLATE.md + the fragments), the poster contract suite
  (dedup marker, surface filter from PROVIDER_REPOS.md, planned-repo
  skip, resume with no duplicates), the `FAMILY_TOKEN`-documented
  workflow step + repository README/process note. (validator: the
  poster contract suite green; `bun run check` exit 0.)
  (Implements: AC6)
  - Relevant files: skills/pi-parity-sync/references/, .github/workflows/publish.yml, test/parity-notice.test.ts
- P7 — archive + universalize tracking: `.changesets/delivered/<version>/`
  written by the release stamp (the consumed fragments' final copy);
  the universalize rows' tracking-issue step (this-repo REST call with the
  default token, dedup by title search); the notice-post failure contract
  (job fails, the next run completes only the missing surface rows)
  pinned in the poster contract suite. (validator: the release + poster
  suites green with the archive rows; `bun run check` exit 0.)
  (Implements: AC7)
  - Relevant files: scripts/release-changesets.ts,
    .github/workflows/publish.yml, test/parity-notice.test.ts
- P8 — review of coherence (fresh context) + the close-out ladder: push,
  PR `Closes #27` with this doc as verification record, `/review-change`
  receipt current at the head, `relay check` PASS. (validator:
  `runner review-receipt verify --pr <N> --head <40-hex>` exit 0; `relay
check` PASS output.)
  (Implements: AC8)

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                                  | phase | task               | implementation-owner | validator                                  | required-evidence                      | status   |
| ------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------ | -------------------- | ------------------------------------------ | -------------------------------------- | -------- |
| O1            | AC1              | the decision contract (line-zero pi-align, split, discordance refusal, empty refusal) is RED-first and the tests pin the policy | P1    | contract suite     | execute-phase        | the suite RED then GREEN over the v2 shape | suite output + discriminated-at record | verified |
| O2            | AC2              | npm authority: the pi line comes from dist-tags.devDeps pins, never a CI argument; selective consumption; breaking left pending | P2    | release core v2    | execute-phase        | rewritten suites green + dry-run demo      | suite output + demo                    | verified |
| O3            | AC3              | one real mode + dry_run; self-explanatory validation; no duplicated already-stamped logic                                       | P3    | publish.yml v2     | execute-phase        | workflow contract suite green              | suite output                           | verified |
| O4            | AC4              | pi-align gates against the NEW pins before publishing; auto leans on tests.yml without re-testing                               | P4    | gate order         | execute-phase        | workflow suite order rows green            | suite output                           | verified |
| O5            | AC5              | api-delta deterministic, 0 LLM, reuses the unit-13 snapshot format                                                              | P5    | api-delta.ts       | execute-phase        | suite + demo against a historical pair     | suite output + demo                    | verified |
| O6            | AC6              | notice template instantiation per surface; poster idempotent; FAMILY_TOKEN documented, no provider creds in CI                  | P6    | notice + poster    | execute-phase        | poster contract suite green                | suite output                           | verified |
| O7            | AC7              | delivered archive written by the stamp; universalize tracking issue; failed post → resume-only-missing                          | P7    | archive + tracking | execute-phase        | release + poster suites green              | suite output                           | verified |
| O8            | AC8              | close-out ladder receipts                                                                                                       | P8    | review + ladder    | execute-phase        | receipt current; relay check PASS          | receipt + relay check output           | verified |

## Triaged steps

```text
TRIAGE — 15-publish-ci-v2 (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs, release
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap, release: strong
Skipped: none
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/15-publish-ci-v2
relay-seam: ask (relay.seam; absent = relays) — the question stays open
```

relay-next (from the triage block): create the packet at
`.agentic-workflow/relays/15-publish-ci-v2/` (charter → this SPEC) and ASK
the owner relay legs vs inline `/execute-phase 15-publish-ci-v2 P1` — legs:
9 = 8 phases + 1 coherence review; final duty (coherence-review leg): push,
PR `Closes #27`, `/review-change` receipt at the head, `Review: receipt
current at <40-hex>` · pr <url>, `relay check` PASS before `State:
Complete`. The route question is answered here for the owner by the
precedent + the issue's P8 wording (see decisions.md D1) only if the owner
confirms it — the lane asks via the triage's relay-seam = ask.

## Evidence

(One row per AC at execution: `| AC | command | exit/digest | output ≤2 lines | verified-by |` — filled by the legs.)

| AC            | What was run                                                                                                                                                                           | Exit / digest          | Output (≤2 lines)                                                                                                                                                                                                                                      | Verified-by |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------- |
| AC1 (P1 RED)  | `bun test test/release-decision-v2.test.ts`                                                                                                                                            | exit 1                 | `0 pass / 11 fail` — the pre-v2 engine has no v2 shape                                                                                                                                                                                                 | leg 1       |
| AC1 (P1 gate) | `bun test`                                                                                                                                                                             | exit 1, new suite only | `899 pass / 11 fail / 910 tests` — the new suite is the ONLY failure                                                                                                                                                                                   | leg 1       |
| AC1 (P1 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.30% / functions 85.94% (threshold 85.00%)`                                                                                                                                                                                                   | leg 1       |
| AC2 (P2)      | `bun test`                                                                                                                                                                             | exit 0                 | `910 pass / 0 fail` — the P1 contract (11/11) is green over the v2 engine                                                                                                                                                                              | leg 2       |
| AC2 (P2 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.39% / functions 86.17% (threshold 85.00%)`                                                                                                                                                                                                   | leg 2       |
| AC2 (P2)      | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 190 files`                                                                                                                                                                                                                          | leg 2       |
| AC2 (P2 demo) | `bun run release --dry-run`                                                                                                                                                            | exit 0                 | `v1.11.0 -> v1.11.1 (auto (split): PATCH +27 fragment(s), 1 pending for the next pi-align)`; `pi line 1.11 (pins + npm)`                                                                                                                               | leg 2       |
| AC3 (P3 RED)  | `bun test test/publish-workflow.test.ts`                                                                                                                                               | exit 1                 | `2 pass / 15 fail` — v1 `publish.yml` carries the 5 coupled inputs and two already-stamped probes                                                                                                                                                      | leg 3       |
| AC3 (P3)      | `bun test test/publish-workflow.test.ts`                                                                                                                                               | exit 0                 | `17 pass / 0 fail` — mode choice + dry_run + summary + one probe                                                                                                                                                                                       | leg 3       |
| AC3 (P3 gate) | `bun test`                                                                                                                                                                             | exit 0                 | `927 pass / 0 fail` (66 files)                                                                                                                                                                                                                         | leg 3       |
| AC3 (P3 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.39% / functions 86.17% (threshold 85.00%)`                                                                                                                                                                                                   | leg 3       |
| AC3 (P3 gate) | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 191 files`                                                                                                                                                                                                                          | leg 3       |
| AC4 (P4 RED)  | `bun test test/publish-workflow.test.ts`                                                                                                                                               | exit 1                 | `18 pass / 4 fail` — the v3 workflow has no pin gate, no line-moved signal, no order rows                                                                                                                                                              | leg 4       |
| AC4 (P4)      | `bun test test/publish-workflow.test.ts`                                                                                                                                               | exit 0                 | `24 pass / 0 fail` — gate before stamp, no flat `bun test`, decision pass always dry, lockfile staged                                                                                                                                                  | leg 4       |
| AC4 (P4)      | `bun test test/release-changesets.test.ts`                                                                                                                                             | exit 0                 | `29 pass / 0 fail` — the `pi line moved x.y -> x.y` gate signal fires only on a real line move                                                                                                                                                         | leg 4       |
| AC4 (P4 gate) | `bun test`                                                                                                                                                                             | exit 0                 | `936 pass / 0 fail` (66 files)                                                                                                                                                                                                                         | leg 4       |
| AC4 (P4 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.39% / functions 86.17% (threshold 85.00%)`                                                                                                                                                                                                   | leg 4       |
| AC4 (P4 gate) | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 191 files`                                                                                                                                                                                                                          | leg 4       |
| AC5 (P5 RED)  | `bun test test/api-delta.test.ts`                                                                                                                                                      | exit 1                 | `0 pass / 1 fail` — `scripts/api-delta.ts` does not exist yet (module-not-found)                                                                                                                                                                       | leg 5       |
| AC5 (P5)      | `bun test test/api-delta.test.ts`                                                                                                                                                      | exit 0                 | `28 pass / 0 fail` — snapshot reader, declaration parser, delta, CLI exit contract, snapshot entry                                                                                                                                                     | leg 5       |
| AC5 (P5 demo) | `bun run api-delta --before test/public-surface.snapshot.json --after . --fail-on-removal`                                                                                             | exit 0                 | `api-delta: no delta` — the build's declaration surface reproduces the 407/407/20/71 snapshot names exactly                                                                                                                                            | leg 5       |
| AC5 (P5 demo) | `bun run api-delta --before <1.11.0 build> --after . --fail-on-removal`                                                                                                                | exit 1                 | `+137 names, -23 names, 25 declaration(s) added, 0 removed, 50 changed`; exit 1 on the gated removals (`composeDefenseChain` dropped from `./pi-roam`)                                                                                                 | leg 5       |
| AC5 (P5 gate) | `bun test`                                                                                                                                                                             | exit 0                 | `964 pass / 0 fail`                                                                                                                                                                                                                                    | leg 5       |
| AC5 (P5 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.32% / functions 86.40% (threshold 85.00%)`                                                                                                                                                                                                   | leg 5       |
| AC5 (P5 gate) | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 193 files`                                                                                                                                                                                                                          | leg 5       |
| AC6 (P6 RED)  | `bun test test/parity-notice.test.ts`                                                                                                                                                  | exit 1                 | `0 pass / 1 fail` — `scripts/parity-notice.ts` does not exist yet (module-not-found)                                                                                                                                                                   | leg 6       |
| AC6 (P6)      | `bun test test/parity-notice.test.ts test/parity-poster.test.ts`                                                                                                                       | exit 0                 | `41 pass / 0 fail` — notice render (per surface, neutral-text guard, marker, verification block, wire note + sign-off), repo table filter, dedup update-not-duplicate, planned skip, resume, REST client + missing-secret                              | leg 6       |
| AC6 (P6 demo) | `bun run scripts/parity-notice.ts --pi 1.12.0 --date 2026-12-27 --repos skills/pi-parity-sync/references/PROVIDER_REPOS.md --input /tmp/items.json --out /tmp/parity-notice-demo.json` | exit 0                 | 4 rows: `pi-nan-provider`, `pi-qdiv0-unlimited` (pi), `pi-roam-nan-provider` (pi-roam) posted, `pi-roam-qdiv0-provider` planned skipped; body opens with `<!-- parity-dedup: … -->` + the verification block                                           | leg 6       |
| AC6 (P6 gate) | `bun test`                                                                                                                                                                             | exit 0                 | `1005 pass / 0 fail` (69 files)                                                                                                                                                                                                                        | leg 6       |
| AC6 (P6 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.06% / functions 86.24% (threshold 85.00%)`                                                                                                                                                                                                   | leg 6       |
| AC6 (P6 gate) | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 197 files`                                                                                                                                                                                                                          | leg 6       |
| AC7 (P7 RED)  | `bun test test/release-changesets.test.ts`                                                                                                                                             | exit 1                 | `30 pass / 3 fail` — no `.changesets/delivered/<version>/` archive written by the stamp                                                                                                                                                                | leg 7       |
| AC7 (P7)      | `bun test test/release-changesets.test.ts`                                                                                                                                             | exit 0                 | `33 pass / 0 fail` — the stamp archives the consumed fragments' final copy (never the pending breaking ones, no dir on a zero-fragment release); `collectFragments` never reads the archive as pending                                                 | leg 7       |
| AC7 (P7 RED)  | `bun test test/parity-notice.test.ts`                                                                                                                                                  | exit 1                 | `31 pass / 6 fail` — no universalize section/row and no tracking pass in the poster                                                                                                                                                                    | leg 7       |
| AC7 (P7)      | `bun test test/parity-notice.test.ts test/parity-poster.test.ts`                                                                                                                       | exit 0                 | `47 pass / 0 fail` — universalize render (neutral-text rule applied, no section when empty), tracking issue created in this repo, dedup by title, failure recorded + named in `resumeReport`, workflow passes `--tracking-repo` with the default token | leg 7       |
| AC7 (P7 demo) | `bun run scripts/parity-notice.ts --pi 1.12.0 --date 2026-12-27 --repos … --input /tmp/items-p7.json --out …`                                                                          | exit 0                 | 4 rows + 1 universalize: body carries `### Universalize (tracked in this core repo)`; archive demo: consumed `frag-fix.md` → `.changesets/delivered/1.11.1/`, the breaking fragment stays pending                                                      | leg 7       |
| AC7 (P7 gate) | `bun test`                                                                                                                                                                             | exit 0                 | `1015 pass / 0 fail` (69 files)                                                                                                                                                                                                                        | leg 7       |
| AC7 (P7 gate) | `bun run coverage-gate`                                                                                                                                                                | exit 0                 | `lines 85.09% / functions 86.28% (threshold 85.00%)`                                                                                                                                                                                                   | leg 7       |
| AC7 (P7 gate) | `bun run typecheck`                                                                                                                                                                    | exit 0                 | `No type errors in 197 files`                                                                                                                                                                                                                          | leg 7       |
| AC7 (P7 gate) | `bun run tools/doc-sweeps.ts`                                                                                                                                                          | exit 0                 | `doc-sweeps: PASS`                                                                                                                                                                                                                                     | leg 7       |

## Review

**R1** — 2026-12-27 · R · review-change cycle 1 (attempt 1 of max 3) · HEAD
91e54c88 (branch `feat/15-publish-ci-v2`; base `main` @ cff90498) · fresh
context · scope: the whole unit result against `## Acceptance criteria`
(AC1–AC8) · axes code, verify, security, perf · design/a11y/brand/seo skipped
(library/SDK, no UI surface) · reviewed work: the branch delta vs `main` (24
commits, 24 files, +6147/−767) re-measured at this head · findings: **0
blockers**, 0 corrections owed · Decision: **REVIEW-PASS** (attempt 1 of max
3).

| id  | S# / file:line | axis | severity | impact | class | route |
| --- | -------------- | ---- | -------- | ------ | ----- | ----- |
| —   | no row         | —    | —        | —      | —     | —     |

- **AC1 (P1)** — `test/release-decision-v2.test.ts` (11 rows) is the RED-first
  contract; its rows still pin the v2 shape over the P2 engine (line-zero
  pi-align `x.y.0`, `1.12.1` → `1.12.2` on an unmoved line, split, all-breaking
  refusal, empty-release refusal, discordant/unreadable pi line refusal,
  forced > pi-align > auto, manual-patch orthogonal). Verified at this head:
  suite green.
- **AC2 (P2)** — `scripts/release-changesets.ts` `decideVersion`/`resolvePiLine`
  take the line from the three family pins and the npm dist-tags probe (no
  `--pi-align` argument exists in the CLI surface: `rg '--pi-align'` finds
  none); `stampChangelogAndPackage` consumes the `only` list and returns
  `{ consumed, pending }`; `scripts/release.ts` reads the npm probe and
  refuses an unreadable/discordant line. `bun run release -- --mode auto
--dry-run` at this head prints `pi line 1.11 (pins + npm)` and `v1.11.0 ->
v1.11.1 (auto (split): PATCH +27 fragment(s), 1 pending for the next
pi-align)` and writes nothing (`git status` clean after).
- **AC3 (P3)** — `.github/workflows/publish.yml` parsed: inputs `mode` (choice,
  default `auto`) + `version` + `dry_run`; no retired input (`version_mode`,
  `pi_align`, `confirm_pi_align`, `skip_changesets`); every rejection path
  prints an `::error::` naming the correction (unknown mode, forced without
  version, version outside forced); the decision is written into
  `$GITHUB_STEP_SUMMARY`; the already-stamped probe lives in exactly one step
  (`Already stamped or nothing to publish`, guarded off on dry_run/republish).
- **AC4 (P4)** — the gate order is in the parsed tree: `Read the release
decision` is always a dry probe and emits `line_moved`; `Gate the new pins
(test + typecheck)` (`id: gate`) is guarded on `line_moved == 'true'` and
  runs `bun install` + `bun test` + `bun run typecheck` before the stamp, whose
  `if:` requires `gate.outputs.pin_gate == 'pass'` when the line moved; the
  default track carries no flat `bun test` (the only `bun test` in the job is
  inside the gate step).
- **AC5 (P5)** — `scripts/api-delta.ts` (+ `bun run api-delta`) reads the
  unit-13 snapshot or a build dir, diffs the value surface + the `dist/**/*.d.ts`
  set, prints diffable text or `--json`, exits 1 on a gated removal and 2 on
  an unreadable input; deterministic (sorted names, no clock, no network, no
  LLM). Suite 28 rows green; the snapshot-vs-build pair is `api-delta: no
delta` (the declaration reader reproduces the 407/407/20/71 names), the
  1.11.0-vs-today pair is `+137 names, -23 names` with the gated removals.
- **AC6 (P6)** — `scripts/parity-notice.ts` instantiates `ISSUE_TEMPLATE.md`
  per host surface from the table `skills/pi-parity-sync/references/PROVIDER_REPOS.md`,
  refuses any field naming the core or a module path (`assertNeutral` over
  every field including the universalize rows), opens each body with the
  `<!-- parity-dedup: … -->` marker, and calls out an empty verification block
  instead of shipping it blank. `scripts/parity-poster.ts` lists the open
  `parity-monitor` issues and updates the marker-matched one / creates only
  when absent, skips `planned` rows with a warning, and builds its client over
  `fetch` + `FAMILY_TOKEN` from the env (never printed; a non-2xx error echoes
  no header). The workflow step fails closed when the secret is absent.
- **AC7 (P7)** — `stampChangelogAndPackage` copies each consumed fragment to
  `.changesets/delivered/<version>/` before deleting it (a split archives only
  what it consumed; the pending breaking fragment stays on disk; a
  zero-fragment forced release writes no archive dir) and `collectFragments`
  never reads the archive as pending. The item file's `universalize[]` renders
  its own notice section and the poster opens one tracking issue per item in
  this repo (`--tracking-repo`, title `pi <version> parity — universalize:
<item>`, deduped by title) through a separate client built from
  `GITHUB_TOKEN` (never `FAMILY_TOKEN`), recorded in `result.tracking` and
  counted by `resumeReport` as `tracking:<title>` so a failed post fails the
  run and the next run opens only the missing one.
- **AC8 (P8)** — the close-out ladder runs in the leg that owns this line
  (push, PR `Closes #27` with this doc as the verification record,
  `review-receipt` at the pushed head, `Review:` line, `relay check` PASS).

**V1** — 2026-12-27 · V · FINDING-VERIFY at 91e54c88 · candidates re-checked 0
(no finding row), the gate re-run at this head instead: `bun run check` exit
0 — 1015 pass / 0 fail, 3,858 expect(), 69 files; coverage-gate: PASS (lines
85.09% 13730/16136, functions 86.28% 1157/1341 vs 85.00% gate); no type errors
in 197 files; `bun run tools/doc-sweeps.ts` exit 0 (`doc-sweeps: PASS`);
`phase-lint` PASS 8/8 (fingerprint c6998c9f…); `unit-doc 15-publish-ci-v2
validate` ok:true (0 violations); `relay check` PASS; `bunx prettier --check`
clean on every changed `.ts`, the workflow and the reference doc (the
pre-existing docs debt — `docs/LOGS.md`, `docs/ROADMAP.md`, this SPEC,
`decisions.md`, the pre-spec — is untouched and does not block).

**P1** — 2026-12-27 · P · REVIEW-PASS (attempt 1 of max 3) at HEAD 91e54c88 ·
no PR yet, so no receipt is emitted; the close-out ladder (push, PR
`Closes #27`, receipt current at the pushed head, `Review:` line, `relay
check` PASS, `State: Complete`) is the remaining work. Review budget: 1 of 3
used, latest result REVIEW-PASS, reviewed work 91e54c88.

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next:
<what is next>`

- 2026-12-27 — pre-spec (docs/pre-spec/2026-12-27-publish-ci-v2.md, 14 verified rows, questions: none) + unit doc created from issue #27 via forge-read at HEAD cff90498 (= origin/main); branch feat/15-publish-ci-v2; risk tier read via ceremony tier classify: standard (signals: []) — commit 3f0f9ef5 — next: triage.
- 2026-12-27 — triage run (`unit-route --triage 15-publish-ci-v2`): 9 steps, tiers cheap/strong, budget strong, relay 9 legs = 8 phases + 1 coherence review; block pasted verbatim under `## Triaged steps`; decisions.md D1 carries the relay-seam question — commit 0248b106; roadmap row 15 in-progress — commit 01e1ef15 — next: owner answer on the route.
- 2026-12-27 — owner answered D1 (ask 8bfba529): **relay legs** (9 = 8 phases + coherence review). Packet bootstrapped at `.agentic-workflow/relays/15-publish-ci-v2/` (git-excluded); `relay check` PASS; memory probe degraded (session-ambiguity) recorded at lane start, work continues — next: leg 1 = P1 (RED-first decision contract suite), dispatched via the relay seam.
- 2026-12-27 — leg 1 = P1: `test/release-decision-v2.test.ts` written (11 rows: line-zero pi-align x.y.0 + the core's PATCH cadence 1.12.1→1.12.2; auto split consumes non-breaking and leaves breaking; all-breaking → refuse with the pi-align instruction; empty release → refuse; pi-line discordance across the three family pins → refuse; unreadable pi line → refuse; forced > pi-align > auto precedence; manual-patch orthogonal). RED verified against the pre-v2 `decideVersion`: `0 pass / 11 fail`; `bun test` → `899 pass / 11 fail` (the new suite is the ONLY failure), `bun run coverage-gate` PASS (85.30% / 85.94%) → commit b22af535 — next: P2 (release core v2 + the two rule-8 rewrites).
- 2026-12-27 — leg 2 = P2: `decideVersion` v2 (pi-align lands x.y.0 of the pi line and keeps the PATCH cadence when the line did not move; auto splits a breaking backlog and leaves the breaking fragments pending; all-breaking and empty releases refused; discordant/unreadable pi line refused; forced > pi-align > auto, manual-patch orthogonal) + npm-authority `resolvePiLine` (dist-tags `latest` + the three devDeps pins, injected probe) + selective consumption in `stampChangelogAndPackage` (`only` list, `{ consumed, pending }`) in `scripts/release-changesets.ts`; `scripts/release.ts` CLI wired to the v2 `--mode` surface (auto default, manual-patch, pi-align, forced + `--version`, republish) with dry-run and the pending-breaking report, no `--pi-align` CI argument. Rule-8 rewrites: `test/release-changesets.test.ts` (27 rows: fragments, resolvePiLine, stamp, the CLI end to end with a stub `npm` on PATH) and `test/publication.test.ts` (9 rows: manifest/tarball surface, the unscoped `pi-provider-core` identity, the three family pins the npm read uses, the version sitting on its pins' line). Registry fact confirmed: `pi-provider-core` is published, latest 1.11.0 (time.modified 2026-12-24T17:29:21.818Z). Checks: P1 contract 11/11 GREEN; `bun test` → `910 pass / 0 fail`; `bun run coverage-gate` PASS (85.39% / 86.17%); `bun run typecheck` clean; `bun run tools/doc-sweeps.ts` PASS; dry-run demo recorded (28 pending → 27 consume + 1 breaking pending, pi line 1.11 from pins+npm) → commit eb54d9fb — next: P3 (publish.yml v2 + workflow contract suite).
- 2026-12-27 — leg 3 = P3: `.github/workflows/publish.yml` rewritten to the v2 surface: ONE `mode` choice (auto default, manual-patch, pi-align, forced, republish) + `version` (forced only, empty default) + `dry_run` boolean, the five coupled v1 inputs and the colliding `Compute release arguments` step deleted. A `Read the release decision` step validates the matrix (unknown mode, forced without version, version outside forced — each an `::error::` naming the correction), composes `--mode <mode> [--version x.y.z] [--dry-run]` and runs `bun run release` once with the decision logged to a file; the `Release decision summary` step writes the CLI's own decision text (version move, pi line, pending fragments) plus the dry-run marker into `$GITHUB_STEP_SUMMARY`. The already-stamped probe now lives in exactly ONE step (`Already stamped or nothing to publish`, skipped on dry_run and on `republish`, whose decision path the CLI owns) and the stamp/publish steps carry the dry_run guard. Contract suite `test/publish-workflow.test.ts` written RED-first (17 rows: parsed yaml — inputs, no retired flags, no `--pi-align` argument, v2 `--mode` invocation, correction-naming validation, dry_run plumbing + guarded writes, summary carries the decision, one already-stamped step). Checks: `bun test test/publish-workflow.test.ts` → `2 pass / 15 fail` before the rewrite, `17 pass / 0 fail` after; `bun test` → `927 pass / 0 fail`; `bun run coverage-gate` PASS (85.39% / 86.17%); `bun run typecheck` clean (191 files); `bun run tools/doc-sweeps.ts` PASS → commit bc08810d — next: P4 (gate order + the `bun test` re-test retirement).
- 2026-12-27 — leg 4 = P4: `.github/workflows/publish.yml` gate order pinned. The decision step is now ALWAYS a dry probe (`probe_args` appends `--dry-run`) so the one real write stays in the stamp step; it emits `line_moved` from the CLI's own `pi line moved x.y -> x.y` signal and saves the real args. New `Gate the new pins (test + typecheck)` step (`id: gate`, guarded on `line_moved == 'true'`) bumps the three family devDeps + peer ranges to the decided line, `bun install`, `bun test`, `bun run typecheck` — BEFORE the stamp, whose guard is `line_moved != 'true' || gate.outputs.pin_gate == 'pass'`. No flat `bun test` in the job head (unit 13's `tests.yml` `Full gate` owns the default track). The stamp now also stages `bun.lock` beside `package.json` so the bump and the lockfile ship in the same release commit. `scripts/release.ts` prints the `pi line moved <from> -> <to>` signal when the decision lands a new line (pi-align or a forced version on a new line), verified against real CLI output for the auto/split and pi-align tracks. Contract rows: `test/publish-workflow.test.ts` +7 (RED `18 pass / 4 fail` → GREEN `24 pass / 0 fail`), `test/release-changesets.test.ts` +2 (the gate signal fires on a line move, stays silent on an unmoved line). Checks: `bun test` → `936 pass / 0 fail`; `bun run coverage-gate` PASS (85.39% / 86.17%); `bun run typecheck` clean (191 files); `bun run tools/doc-sweeps.ts` PASS; `phase-lint` PASS 8/8 (fingerprint c6998c9f…) → commit 86f51f38 — next: P5 (`scripts/api-delta.ts` + its contract suite).
- 2026-12-27 — leg 5 = P5: `scripts/api-delta.ts` (+ `bun run api-delta`) — deterministic export-surface delta between a previous release side (the unit-13 snapshot `test/public-surface.snapshot.json`, or a build/tarball directory's `dist/`) and a next side; the surface is the VALUE surface (the same names `Object.keys(import(entry))` yields at runtime: declarations are read from `dist/**/*.d.ts`, `export *` chains resolved relative to the importing file, `export {}` / `export type {}` lists read literally, type-only names excluded so the count matches the snapshot instead of inflating it). Output is diffable text (`namespace ./` + `+ name` / `- name`, the declaration add/remove/change block, one summary line) or `--json`; `--fail-on-removal` exits 1 on any removed name or vanished declaration, an unreadable input exits 2. Contract suite `test/api-delta.test.ts` written RED-first (`0 pass / 1 fail` module-not-found) then GREEN `28 pass / 0 fail`: snapshot parsing (flat lists, ordering, semantics refused, unparseable refused), declaration parsing (named/`export *`/`export {…}`/duplicate collapse), the delta (namespaces, `.d.ts` set, `hasRemoval`, `isDeltaSpace`), the text form, `extractSurface` for both kinds, and the CLI exit contract (0 clean, 1 gated removal, 2 unreadable). Demo against a real historical pair: the 1.11.0 tree's declaration build (`dist/` laid out as the publish layout) vs today's build → `+137 names, -23 names, 25 declaration(s) added, 0 removed, 50 changed`; the gated run exits 1 naming the 23 removals (`composeDefenseChain`/`wrapApiForStrictSanitization` dropped from `./pi-roam` among them). The snapshot-vs-build pair is `no delta`, proving the declaration reader reproduces the 407/407/20/71 snapshot names exactly. Checks: `bun test` → `964 pass / 0 fail`; `bun run coverage-gate` PASS (85.32% / 86.40%); `bun run typecheck` clean (193 files); `bun run tools/doc-sweeps.ts` PASS → commit 41a4adaf — next: P6 (notice format + poster + `FAMILY_TOKEN` step + `test/parity-notice.test.ts`).
- 2026-12-27 — leg 6 = P6: notice format + poster. `scripts/parity-notice.ts` (`bun run parity-notice`): parses `PROVIDER_REPOS.md` (repo | host surface | notes; a `planned` note marks a planned row), derives the surface list from that table, renders one body per host surface from `ISSUE_TEMPLATE.md` — the verification block verbatim, the adopt-now/later/not-applicable/workaround sections, the independent adoption checklist, the wire note and the AI sign-off last — refusing any field that names the core, a module path or `scripts/` (neutral-text rule), opening every body with `<!-- parity-dedup: <repo>:<version>:<surface> -->`, and calling out an empty verification block instead of shipping it blank; builds the `parity-notice.json` artifact (one title/marker/body row per repo). `scripts/parity-poster.ts` (`bun run parity-poster`): lists the open `parity-monitor` issues per repo and UPDATES the marker-matched one / CREATES only when absent, skips planned rows with a warning, records a failed row without stopping the rest, exits 1 while any row is missing (resume-only-missing on the next run), and builds its client over `fetch` + `FAMILY_TOKEN` read from the env (never printed; a non-2xx error carries no token). `publish.yml` gains three steps after publish: `Draft the parity notice artifact` (reads the pi line from the decision, `.github/parity-notice-items.json` if present, renders with the family table fetched from main), `Upload the parity notice artifact`, and `Post the parity notices (FAMILY_TOKEN)` (secret absent → `::error::` + exit 1, artifact read from the FILE, no `${{ }}` expression inside the run body). Process note `.github/PARITY_NOTICES.md` + reference `skills/pi-parity-sync/references/NOTICE_FORMAT.md` + README pointer + SKILL.md Half-2 note. Contract suites `test/parity-notice.test.ts` (31 rows) written RED-first (module-not-found) and `test/parity-poster.test.ts` (10 rows: argv, repo split, REST shape + auth header, non-2xx without the token, runPoster exit codes, planned-only artifact, render edges). Checks: `bun test test/parity-notice.test.ts test/parity-poster.test.ts` → `41 pass / 0 fail`; `bun test` → `1005 pass / 0 fail` (69 files); `bun run coverage-gate` PASS (85.06% / 86.24%); `bun run typecheck` clean (197 files); `bun run tools/doc-sweeps.ts` PASS; demo artifact: 4 rows (3 to post, 1 planned skipped). `FAMILY_TOKEN` is still not a repo secret — the poster fails closed and the owner adds it post-merge (adoption checklist row) → commit 462ab4bd — next: P7 (delivered archive + universalize tracking issue).
- 2026-12-27 — leg 7 = P7: delivered archive + universalize tracking. `stampChangelogAndPackage` (`scripts/release-changesets.ts`) copies every consumed fragment to `.changesets/delivered/<version>/` before deleting it (a split's pending breaking fragments are never archived; a zero-fragment forced release writes no archive dir) and `collectFragments` never reads the archive as pending — `.changesets/README.md` rewritten to the v2 surface (the stale `--auto`/`--pi-align`/`--breaking` inference text is gone). `scripts/parity-notice.ts`: the item file gains `universalize[]` ({item, detail, gate}); a universalize item renders its own notice section (same neutral-text rule: a core name or path throws) and the artifact carries the list. `scripts/parity-poster.ts`: one tracking issue in THIS repo per universalize item (title `pi <version> parity — universalize: <item>`, deduped by title — update not duplicate) through a separate client built from the default `GITHUB_TOKEN` (the provider PAT never opens issues here), recorded in `result.tracking` and counted by `resumeReport` as `tracking:<title>`, so a failed tracking post fails the run and the next run opens only the missing one; the CLI gains `--tracking-repo` (default `gtrabanco/pi-provider-core`) and the workflow's poster step passes `${github.repository}`. Docs: `NOTICE_FORMAT.md` (universalize rows + artifact schema), `.github/PARITY_NOTICES.md` (tracking issues + the delivered archive). Contract suites extended RED-first: `test/release-changesets.test.ts` +4 archive rows (`30 pass / 3 fail` before), `test/parity-notice.test.ts` +6 universalize/tracking rows (`31 pass / 6 fail` before). Checks: `bun test` → `1015 pass / 0 fail` (69 files); `bun run coverage-gate` PASS (85.09% / 86.28%); `bun run typecheck` clean (197 files); `bun run tools/doc-sweeps.ts` PASS; `phase-lint` PASS 8/8 (fingerprint c6998c9f…); `unit-doc 15-publish-ci-v2 validate` ok; `relay check` PASS → commits 20affbad (code), 91166243 (evidence), 0f10bddc (format) — next: P8 (coherence review + close-out ladder).

- 2026-12-27 — leg 8 (P8) coherence review (first pass, fresh context, attempt 1 of max 3): read the branch delta against `## Acceptance criteria` AC1–AC8, re-verified each criterion against the bytes (suite counts, the parsed `publish.yml` gate order and single already-stamped probe, the workflow's `mode`/`dry_run`/correction-naming validation, the `resolvePiLine` npm-authority read with no `--pi-align` argument, the archive + universalize tracking + resume contract, the notice neutral-text guard and marker dedup), and re-ran the whole gate at this head: `bun run check` exit 0 — 1015 pass / 0 fail, 3,858 expect(), 69 files, coverage-gate PASS (lines 85.09% 13730/16136, functions 86.28% 1157/1341 vs 85.00% gate), no type errors in 197 files; `bun run tools/doc-sweeps.ts` PASS; `phase-lint` PASS 8/8 (fingerprint c6998c9f…); `unit-doc 15-publish-ci-v2 validate` ok:true; `relay check` PASS; `bunx prettier --check` clean on every changed .ts + the workflow + the reference doc (pre-existing docs debt untouched). Finding rows: none — **REVIEW-PASS**, attempt 1 of max 3, reviewed work 91e54c88. Receipts recorded under `## Review` (R1/V1/P1). **No receipt is emitted yet: the PR does not exist** — the close-out ladder is this leg's second half (push the branch, open the PR `Closes #27` with this doc as the verification record, `review-receipt emit --pr <N> --head <sha> --scope-base origin/main`, re-verify current, write the `Review:` line, `relay check` PASS, `State: Complete`) — next: close-out ladder in the same leg.

- 2026-12-27 — leg 8 (P8) close-out ladder (AC8): branch `feat/15-publish-ci-v2` pushed to `origin` (26 commits ahead of `origin/main` cff90498; 24 files, +6147/−767, head 513ef915); PR #31 opened with `Closes #27` and this doc as the verification record (`https://github.com/gtrabanco/pi-provider-core/pull/31`). `/review-change` receipt emitted at the PR head (`review-receipt emit --pr 31 --head 513ef91508c4f1002d3833180c32c33ffb6170e2 --scope-base origin/main`) and re-verified current (`review-receipt verify …` → `current: true`); `Review:` line in the relay baton carries `receipt current at 513ef91508c4f1002d3833180c32c33ffb6170e2 · pr https://github.com/gtrabanco/pi-provider-core/pull/31`. O8 flipped `planned` → `verified`; `relay check` PASS; `relay closeout` → pending `State: Complete` in the packet. Gate at this head: `bun run check` exit 0 — 1015 pass / 0 fail, 3,858 expect(), 69 files, coverage-gate PASS (lines 85.09% 13730/16136, functions 86.28% 1157/1341 vs 85.00% gate), sin errores de tipo en 197 files; `bun run tools/doc-sweeps.ts` PASS; `phase-lint` PASS 8/8 (fingerprint c6998c9f…); `unit-doc 15-publish-ci-v2 validate` ok:true — next: merge PR #31 (owner).

## Next

Merged: PR https://github.com/gtrabanco/pi-provider-core/pull/31 (unit 15,
`Closes #27`) — O8 verified, ladder complete.

## References

- Forge issue #27 (read via the guarded forge route, 2026-12-27).
- docs/pre-spec/2026-12-27-publish-ci-v2.md (14 verified rows; live
  measurements on this tree at cff90498).
- Parent memory: `publish-ci-v2-design` (obs-63dbd6677615a3f0 — the 6
  owner decisions, 2026-12-26), `test-perf-plan-decisions` rev 5 (the gate
  moved to unit 13; unit 15 consumes it).
- Precedent units: 13 (this unit's tests.yml, snapshot, workflow-contract
  discipline), 14 (twin-build targets, publication surface), 09/12/13
  (relay-leg route precedent).
- `skills/pi-parity-sync/` (Half 2 manual process this unit automates) +
  `references/PROVIDER_REPOS.md` + `references/ISSUE_TEMPLATE.md`.
- `.github/workflows/parity-check.yml` (the dedup-marker pattern the
  poster clones).
