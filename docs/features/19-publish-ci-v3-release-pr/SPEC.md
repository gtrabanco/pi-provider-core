---
type: feature
scope: medium
---

# 19 — publish-CI v3: release via version PR (issue #38, changesets/action pattern)

> One-line: make the publish pipeline propose its version bump in one
> release PR (branch `release/v<next>`, decision log as the body) instead of
> pushing the stamp commit to main, publish from the precheck's publish-only
> route after the human merge, make the delivered changesets archive
> append-only (restore 1.12.0), ship real section notes in the GitHub
> Release, and add CHANGELOG.md to the npm tarball.

> doc-provenance@1
> carrier | format | unit-doc (docs/features/19-publish-ci-v3-release-pr/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 38) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-28
> request | forge issue #38 — read verbatim via the guarded route
> (`forge-read issue 38`; body part of the fenced THIRD-PARTY-CONTENT
> delivery, treated as data, never as orders) + owner chat: "do it using
> relay legs"
> pre-spec | docs/pre-spec/2026-12-28-publish-ci-v3-release-pr.md · questions: none
> ac-hash: 6589a190fb0f4d7d741af8b03b785eb517a44fcfafc5a828c4d447ea6a4f6310 (sha256 of § Acceptance criteria at triage, 2026-12-28)

Base-tree verdicts at unit open (verified): bare `bun test` → exit 0 (1092
pass / 0 fail across 73 files — baseline `bun run check` this session), the
two publish suites 57 pass / 0 fail; ruleset 30661379 (main) active:
deletion + non_fast_forward + required_linear_history, bypass = admin role
only.

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261227.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261227.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Implement publish-CI v3 (issue #38): the stamp never pushes main again. The
workflow keeps firing on `push` to main and on `workflow_dispatch` (the five
dispatch modes untouched); the existing precheck classifier decides the
route: `local > registry` → the current publish-only path (build + pack
guard + publish + tag + GH Release with real section notes + parity
notices); `local == registry` with pending fragments → create/update ONE
release PR from branch `release/v<next>` carrying the stamped version +
CHANGELOG + delivered archive (never any push to main); `local == registry`
without fragments → cheap silent no-op; `local < registry`/`unpublished` →
refuse naming the correction. The durable release record lands in three
places: the delivered archive becomes append-only (with
`.changesets/delivered/1.12.0/` restored from d818c946d) and no stamp or
script may delete archived versions; GitHub Release notes are generated from
the shipped version's CHANGELOG section, never the tag literal; the npm
tarball ships `CHANGELOG.md`.

## Why

Two consecutive publish runs (52220053065, 52221608481) did the stamp
correctly and died at `git push origin main` with GH013 — ruleset 30661379
protects main (deletion, non-fast-forward, linear history) and on a personal
repo the ruleset API refuses the Actions app as bypass actor (422, read via
`gh api` this session). The only structural exit is the changesets/action
pattern: propose the version in a PR, let the human merge it, and let the
next run publish because `package.json` now exceeds the npm registry. Housekeeping e736ecb93 also deleted the 1.12.0 delivered archive from main
(the only complete copy is in git history), release bodies are the literal
tag (`--notes "$TAG"`), and the tarball omits CHANGELOG.md — the record of
what shipped survives nowhere visible. The issue closes all four with one
redesign and prescribes the routes, the flow, the record carriers, the test
plan and the acceptance list.

## User outcome

The owner leaves the main ruleset active and still ships: push fragment
commits to main → the run opens/updates exactly one release PR whose body is
the decision log; merging it (the normal rules path, no bypass) makes the
next run publish `pi-provider-core@<next>` with the pack guard, the version
tag, a GitHub Release whose notes are the real Added/Fixed/Broken/Performance
sections, and a tarball that carries CHANGELOG.md; the delivered archive
grows append-only forever. Dispatch modes (`forced`, `republish`,
`dry_run`, `pi-align`, `manual-patch`) behave exactly as today.

## Specs

**S1 — routes.**

> "El clasificador existente (`scripts/publish-precheck.ts`) decide la ruta: local > registry | Publicar … No toca main. | local == registry + fragments pendientes | Release PR … Nunca pushea main. | local == registry sin fragments | No-op barato (salida silenciosa en el summary). | local < registry / unpublished | Refuse con corrección nombrada (como hoy)."

**S2 — stamp nunca empuja main (release PR).**

> "la versión se propone en una PR y la publicación ocurre si y solo si `package.json` supera al registro npm" · "No toca main" · "El workflow se dispara por `push` a `main` y por `workflow_dispatch` (los modos actuales no se tocan)" · PR flow items 1–4: branch `release/v<next>` recreated from main and force-pushed, one live PR per version, PR body = decision log, the human merge feeds the next run.

**S3 — durable delivered record (append-only).**

> "`.changesets/delivered/<versión>/` se considera **append-only** — ningún housekeeping lo borra … Restore del archivo 1.12.0 desde el historial de git incluido en el fix" · "`release-changesets.ts` nunca elimina versiones previas del archive" · regla documentada en `.changesets/README.md`.

**S4 — notas de release reales.**

> "notas generadas desde el CHANGELOG de la versión (o los fragments de `delivered/<v>/`), nunca el tag literal — el paso actual `gh release create --notes "$TAG"` se sustituye por notas de sección (Added/Fixed/Broken/Performance como los fragments las agrupan)."

**S5 — CHANGELOG.md en el tarball npm.**

> "añadir `CHANGELOG.md` a `files` en `package.json` para que `npm view pi-provider-core` y el paquete instalado lleven el historial" (una línea, con su fila en la suite de pack-integrity si existe).

**S6 — contract tests RED-first + gate verde.**

> "Tests RED-first … «el stamp nunca ejecuta `git push origin main`», «la ruta PR es idempotente (una branch matcher, force-push)», «publish solo cuando version > registry», «push sin fragments no hace nada» … delivered append-only (un test que falle si un stamp o script borra versiones archivadas), release-notes = sección del CHANGELOG de esa versión, pack listing incluye `CHANGELOG.md`. Error taxonomy: `main-push` como clase prohibida." · "Toda la suite de contracts en verde (`bun run check`), entradas nuevas RED-first."

**S7 — dispatch modes intactos.**

> "`mode=forced` / `republish` / `dry_run` por dispatch se comportan igual que hoy."

## Acceptance criteria

Induced from the issue's §Aceptación 1–7, each command-verified:

- **AC1** — publish-only route: with fragments pending and version >
  registry (post-merge state), a Publish run reaches the publish path
  (build + pack guard + npm publish + tag + GH Release + notices) and main
  stays untouched by the run (no stamp commit, no push to main).
  Validator: `bun test test/publish-workflow.test.ts test/publish-chain.test.ts` — the publish-only-route rows exit 0.
- **AC2** — release-PR route: with `local == registry` and pending
  fragments, the run stamps on the release branch (version + CHANGELOG +
  delivered archive), creates/updates exactly ONE PR (`release/v<next>` —
  branch recreated from main, force-pushed per update, body = decision
  log, AI sign-off in the body per house rule) and never executes a push
  to main. Validator: the workflow-shape rows pin the branch matcher +
  force-push + `gh pr` closure and the `main-push` forbidden class — `bun test test/publish-workflow.test.ts` exit 0, and the reverse pin (`rg -n 'git push origin HEAD:"\$\{GITHUB_REF_NAME\}"' .github/workflows/publish.yml` → 0 occurrences).
- **AC3** — equality no-op + refuses: with no pending fragments and no
  bump, the run is a silent no-op (summary note, nothing created); local <
  registry / unpublished still refuse with the correction named.
  Validator: `bun test test/publish-chain.test.ts` — the no-op and refusal rows exit 0.
- **AC4** — dispatch modes unchanged: the five dispatch modes and `dry_run`
  behave as today (mode matrix validation unchanged, dry-run touches
  nothing). Validator: `bun test test/publish-workflow.test.ts test/publish-chain.test.ts` — all pre-existing rows stay green.
- **AC5** — delivered archive append-only: `.changesets/delivered/1.12.0/`
  restored on the branch (29 fragments from d818c946d); the rule documented
  in `.changesets/README.md`; a deletion of archived versions fails the
  archive contract test. Validator: `ls .changesets/delivered/1.12.0 | wc -l` → 29 and `bun test test/publish-chain.test.ts` (archive rows) exit 0.
- **AC6** — GH Release notes are the shipped version's CHANGELOG section
  (Added/Fixed/Broken/Performance grouping), never the tag literal.
  Validator: the release-notes rows in `bun test test/publish-workflow.test.ts test/release-notes.test.ts` exit 0.
- **AC7** — npm tarball carries the changelog: `package.json` `files`
  includes `CHANGELOG.md`. Validator: `bunx npm pack --dry-run --json` lists `CHANGELOG.md` and the pack-integrity suite rows exit 0 in `bun test test/publish-workflow.test.ts`.
- **AC8** — full gate green with zero `src/` changes: `bun run check`
  exits 0 on the branch; no changeset fragment owed (CI-only per
  `.changesets/README.md`); README/api surface untouched.

## Impact

```text
TRIAGE-TIER — read, never decided
```

Risk tier (read via `runner ceremony tier classify` on 2026-12-28 at
6a53ab4ff over the unit's explicit paths): verdict **high** — 6 path(s)
touch a named high-risk surface: ci (`.github/workflows/publish.yml`),
publish (`scripts/publish-precheck.ts`); ceremony unit-doc + review-change
owed; task size understood · contained risk (named) · resumable from diff.

- **Tier** — `high`
- **Signals (verbatim)** — `.github/workflows/publish.yml` → `ci`;
  `scripts/publish-precheck.ts` → `publish`.
- **Consumers of the changed surface** — `test/publish-workflow.test.ts` +
  `test/publish-chain.test.ts` (step pins by name/id, quoted
  `already_stamped` guards, dry-run write guards — all re-pinned by this
  unit's RED-first edits); the precheck CLI's stdout contract keeps its
  `true`/`false` face (the quoted guard rows keep passing); the stamp step
  loses `git push origin HEAD:main` (the retirement; anything matching
  "stamp pushes main" stops being true); release notes stop being the tag
  literal (unit 17's Future row "GH Release notes could embed the
  Keep-a-Changelog section" is retired by S4 — resolved there at close).
- **What stays live on the other side** — the parity-issues job,
  concurrency, abuse-harding, FAMILY_TOKEN env gating, the tag push
  (`refs/tags`), the dispatch `on:` surface (extended, modes unchanged).
- **Stability contract** — zero `src/` changes; no exported name moves
  (README/snapshot untouched); CI-only → no changeset fragment.

## Non-goals

- No dispatch-mode changes: `forced`, `republish`, `dry_run`, `pi-align`,
  `manual-patch` and `auto`-as-decision keep today's semantics.
- No parity-notice, FAMILY_TOKEN, concurrency or abuse-hardening changes.
- No ruleset bypass: the PR merges with the normal rules; no ruleset edit,
  no conversion to org, no GitHub App.
- No changes under `src/`; no changeset fragment; no README/snapshot diff.
- No removal of the precheck's `nothing-to-publish` refusal semantics (the
  no-op route renders it silently in the summary, the classifier stays).

## Future

- 2026-12-28 — `open` — the owner may later want the release PR to
  auto-merge when CI is green (the issue leaves the merge human by
  design); deferred, never implemented by this unit.

## Future cost

- The PR body must keep carrying the AI sign-off line and the decision log:
  every future edit to the release-PR step's message composition re-pins
  the workflow rows (binding: whoever touches the release-PR step).
- The delivered archive grows monotonically; a future build artifact
  including the whole archive in CI logs would bloat step logs (binding:
  CI log hygiene, archive reads stay selective).

## Applicable tests

- `test/publish-workflow.test.ts` — routes/guards/notes/pack RED-first rows.
- `test/publish-chain.test.ts` — precheck CLI-face extension rows +
  archive append-only rows (RED-first).
- New `test/release-notes.test.ts` — the section-extractor contract (S4).
- Full gate `bun run check` at close-out (AC8).

## Known pre-existing issues

- npm publish runs with no configured auth face (owner config, unit 15/17
  Non-goals) — does-not-affect this unit (publish path unchanged).
- FAMILY_TOKEN absent → the parity poster fails closed by design —
  does-not-affect (notices untouched).
- The parity-notice-core-adoption branch exists — does-not-affect (skills/
  surface only).

## Tasks

- P1 — RED-first workflow contract rows for the routes and the main-push
  retirement: the release-PR branch matcher, the force-push upsert of ONE
  live branch, the idempotent forge-PR closure with the decision-log body,
  publish-only = never a main touch, the `main-push` forbidden-class row,
  the equality-no-op summary row and the dispatch-mode regression rows
  (validator: `bun test test/publish-workflow.test.ts` exits 1 →
  RED recorded)
  (Implements: S1, S2, S6, S7)
  - Relevant files: test/publish-workflow.test.ts
- P2 — RED-first CLI-face rows: the precheck's machine-readable route
  output beside the untouched `already_stamped` stdout contract, the
  delivered-archive append-only rows (a stamp/script deletion of
  archived versions throws), the release-notes section-extractor rows and
  the pack listing row for CHANGELOG.md
  (validator: `bun test test/publish-chain.test.ts test/release-notes.test.ts` exits 1 →
  RED recorded)
  (Implements: S1, S3, S4, S5, S6)
  - Relevant files: test/publish-chain.test.ts, test/release-notes.test.ts
- P3 — the precheck gains the machine-readable route face:
  `classifyPublishState`'s verdict exported on stdout next to the exact
  `already_stamped` value, with the quoted `already_stamped != 'true'`
  guards untouched and the equality-no-op keeping its silent-summary
  verdict (validator: `bun test test/publish-chain.test.ts` exits 0 → the
  route rows green, pre-existing quoted-guard rows untouched)
  (Implements: S1, S6)
  - Relevant files: scripts/publish-precheck.ts, test/publish-chain.test.ts
- P4 — the release-PR step in publish.yml: the stamp closure upserts the
  release branch from main (force-push, one live PR per version, the
  `release/v<next>` naming) running the stamp CLI in auto mode and posting
  the forge PR with the decision-log body + AI sign-off; the publish-only
  route keeps its build/publish/tag/notes order without the `main-push`
  class (validator: `bun test test/publish-workflow.test.ts` exits 0 →
  the route and main-push rows green; the reverse pin `rg -n "git push origin HEAD" .github/workflows/publish.yml` prints 0
  matches)
  (Implements: S1, S2, S6)
  - Relevant files: .github/workflows/publish.yml, test/publish-workflow.test.ts
- P5 — durable record: restore `.changesets/delivered/1.12.0/` (29 files
  from d818c946d), document the append-only rule in `.changesets/README.md`
  and make the archive writer never remove other versions (validator:
  `ls .changesets/delivered/1.12.0` counts 29 files and the archive rows in
  `bun test test/publish-chain.test.ts` exit 0)
  (Implements: S3)
  - Relevant files: .changesets/delivered/1.12.0/, .changesets/README.md, scripts/release-changesets.ts
- P6 — the npm tarball carries the changelog and the GH Release notes are
  the shipped version's CHANGELOG section: add `CHANGELOG.md` to `files`,
  add the section-extractor module and wire the GitHub Release step to it
  (validator: `bun test test/release-notes.test.ts` exits 0 and the pack
  rows in `bun test test/publish-workflow.test.ts` exit 0)
  (Implements: S4, S5)
  - Relevant files: package.json, scripts/release-notes.ts, .github/workflows/publish.yml, test/release-notes.test.ts
- P7 — full gate + close-out ladder: `bun run check` green (zero src/
  diffs, no changeset owed — CI-only), the diff guard run, the review step
  and the relay receipt stage per the lane's close-out contract
  (validator: `bun run check` exits 0 → AC8 green)
  (Implements: S6)
  - Relevant files: docs/features/19-publish-ci-v3-release-pr/SPEC.md

### Planning evidence

| id     | claim                                                                                                                                                                 | source                                                                                          | provenance                | certainty |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------- | --------- |
| PE-001 | Ruleset 30661379 blocks direct pushes to main (deletion + non-fast-forward + linear history, admin-only bypass; 422 for the Actions app on a personal repo)           | `gh api repos/gtrabanco/pi-provider-core/rulesets/30661379` this session + issue #38 §Evidencia | repository + owner answer | confirmed |
| PE-002 | The stamp step pushes the release commit to main today (line 294) and the tag push (refs/tags) is separate                                                            | .github/workflows/publish.yml:294, :349-351                                                     | repository                | confirmed |
| PE-003 | classifyPublishState is pure/injectable and the precheck CLI stdout face is exactly the already_stamped value                                                         | scripts/publish-precheck.ts:44-46, :63-84, :196-199                                             | repository                | confirmed |
| PE-004 | The decision pass is always-dry and saves /tmp/release-args.txt for the stamp replay — the same composition the release-PR closure reuses                             | .github/workflows/publish.yml:174-211                                                           | repository                | confirmed |
| PE-005 | The stamp archives consumed fragments to delivered/<v>/ then deletes the originals; nothing deletes other versions today (e736ecb93 was a manual housekeeping commit) | scripts/release-changesets.ts:543-561; e736ecb93 diff                                           | repository                | confirmed |
| PE-006 | delivered/1.12.0 (29 fragments) exists in git history at d818c946d, absent from main today                                                                            | `git ls-tree d818c946d --name-only .changesets/delivered/1.12.0/` → 29; main tree → absent      | repository                | confirmed |
| PE-007 | GH Release bodies for v1.12.0/v1.12.1 are the literal tag; CHANGELOG.md carries the Keep-a-Changelog sections                                                         | releases API read + CHANGELOG.md this session                                                   | repository                | confirmed |
| PE-008 | package.json `files` = dist/, dist-bun/, README.md                                                                                                                    | package.json:47-51                                                                              | repository                | confirmed |
| PE-009 | 1.12.1 is on npm (latest), tagged, and released; main package.json = 1.12.1, zero pending fragments                                                                   | npm view + git ls-remote + remote tree reads this session                                       | repository                | confirmed |
| PE-010 | CI workflows/tooling carry no changeset (`.changesets/README.md` When-NOT section) — the unit adds none                                                               | .changesets/README.md:29-33                                                                     | repository                | confirmed |

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                                  | phase         | task                          | implementation-owner | validator                                                                                | required-evidence      | status   |
| ------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------- | -------------------- | ---------------------------------------------------------------------------------------- | ---------------------- | -------- |
| O1            | S2/AC2           | the stamp never executes a push to a main ref (`main-push` forbidden class)                                                     | P1 (RED) / P4 | route tests + release-PR step | execute-phase        | `rg -n 'git push origin HEAD' .github/workflows/publish.yml` → 0 + workflow suite exit 0 | RED row + green rows   | verified |
| O2            | S2/AC2           | one live release PR per version: branch recreated from main, force-pushed, forge PR upsert by branch matcher, decision-log body | P1 (RED) / P4 | release-PR step               | execute-phase        | workflow suite PR rows exit 0                                                            | suite output           | verified |
| O3            | S1/AC1           | publish-only route stays: precheck true → decision/build/publish/tag/notes/notices on main, zero stamp                          | P1 (RED) / P4 | route tests                   | execute-phase        | workflow suite publish-only rows exit 0                                                  | suite output           | verified |
| O4            | S1/AC3           | equality without fragments = silent no-op; local < registry / unpublished refuse naming the correction                          | P1 (RED) / P3 | precheck route face           | execute-phase        | publish-chain suite rows exit 0                                                          | suite output           | verified |
| O5            | S7/AC4           | dispatch modes + dry_run behavior unchanged (all pre-existing rows stay green)                                                  | P1 (RED) / P7 | regression rows               | execute-phase        | full publish suites exit 0                                                               | suite output           | verified |
| O6            | S3/AC5           | delivered archive append-only: restore 1.12.0, README rule, archive writer never deletes versions                               | P2 (RED) / P5 | archive rows + restore        | execute-phase        | `ls .changesets/delivered/1.12.0` counts 29 files + archive rows exit 0                  | listing + suite output | verified |
| O7            | S4/AC6           | GH Release notes = the shipped version's CHANGELOG section, never the tag                                                       | P2 (RED) / P6 | notes extractor + step        | execute-phase        | release-notes rows exit 0                                                                | suite output           | verified |
| O8            | S5/AC7           | the npm tarball lists CHANGELOG.md (`files` + pack rows)                                                                        | P2 (RED) / P6 | files line + pack rows        | execute-phase        | pack rows exit 0                                                                         | suite output           | verified |
| O9            | AC8              | full gate green, zero src/ diffs, no changeset owed                                                                             | P7            | close-out ladder              | execute-phase        | `bun run check` exits 0                                                                  | gate output            | verified |

## Triaged steps

Pasted verbatim from `unit-route --triage 19-publish-ci-v3-release-pr`
after the SPEC fill (2026-12-28). Authoritative; the model never
re-derives, reorders, or invents steps.

```text
TRIAGE — 19-publish-ci-v3-release-pr (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs, release
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap, release: strong
Skipped: none
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/19-publish-ci-v3-release-pr
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/19-publish-ci-v3-release-pr/ (charter → docs/features/19-publish-ci-v3-release-pr/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 19-publish-ci-v3-release-pr P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/19-publish-ci-v3-release-pr/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/19-publish-ci-v3-release-pr", leg: "1") as the final action · legs: 6 = 5 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 19-publish-ci-v3-release-pr` to PASS before writing `State: Complete`
```

No `Fused:` line — the recorded tier is `high`, so research, design and
plan run separated. Already done in this conductor session, one turn-commit
each: research (pre-spec verified rows + the issue read), design
(sources.md INV-001..022 + claims closure in decisions.md), plan (the
Tasks/PE/O ledgers above). The owner's routing answer (relay legs) is
recorded as D1 in decisions.md; `relay.seam` = `relays` (decided value)
executes it by code — the packet is seeded with State: Active without a
re-ask.

## Log

- **L1** — 2026-12-28 · request — "--from issue #38 and do it using relay legs": publish-CI v3 (release via version PR, the stamp never pushes main, durable release record, real GH notes, CHANGELOG.md in the tarball) per forge issue #38, delivered through relay legs.

## Evidence

One row per AC: what was run, exit/digest, output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC | What was run | Exit / digest | Output (≤2 lines) | Verified-by |
| P4 (green) | `bun test test/publish-workflow.test.ts` at 6a7faa7f0 | 0 | 40 pass / 0 fail (40 tests, 215+ expect) — the four v3 rows green (main-push retirement, release-branch force-push + one-live-PR upsert, decision-log body + AI sign-off, equality silent no-op in the summary) plus the closure helpers rows (`classifyPublishRoute`, `releaseBranchName`, `composeReleasePrBody`, body-file CLI, malformed/missing decision-log refusals) | leg 4 (P4) |
| P4 (reverse pin) | `rg -n 'git push origin HEAD' .github/workflows/publish.yml` + `rg -n 'git push origin main' .github/workflows/publish.yml` | 1 | 0 matches each (rg exit 1) — the v2 stamp push to a main ref is gone; the only branch pushes left are `HEAD:refs/heads/release/v<next>` (force) and the tag `v$LOCAL_VERSION` | leg 4 (P4) |
| P5 (green) | `bun test test/publish-chain.test.ts` at leg 5 working tree | 1 | 34 pass / 1 fail (35 tests, 149 expect) — the three P5 archive rows green (the delivered 1.12.0 archive is on disk with its 29 fragments, the README documents append-only, the writer refuses to delete an archived version); the one failure left is P6's `CHANGELOG.md` pack row | leg 5 (P5) |
| P5 (AC5) | `ls .changesets/delivered/1.12.0/*.md | wc -l` | 0 | 29 — restored verbatim from git history `d818c946d` (`git archive d818c946d .changesets/delivered/1.12.0`), the same 29 fragment names absent from main since e736ecb93 | leg 5 (P5) |
| P5 (gate) | `bun test` at leg 5 working tree | 1 | suite 1115 pass / 2 fail — the 2 remaining failures are the deliberate P6 RED rows (`CHANGELOG.md` pack row + the `scripts/release-notes.ts` load error), both out of P5 scope; `scripts/release-changesets.ts` stays 100% functions / 95.70% lines in the coverage table | leg 5 (P5) |
| P6 (green) | `bun test test/release-notes.test.ts test/publish-chain.test.ts test/publish-workflow.test.ts` at 24613e22e | 0 | 6 pass / 0 fail (release notes: section cut, no tag literal, missing-section throws, real CHANGELOG 1.12.1, workflow `--notes-file` wiring, CLI face) · 35 pass / 0 fail (chain, `CHANGELOG.md` pack row green) · 40 pass / 0 fail | leg 6 (P6) |
| P6 (AC7) | `bunx npm pack --dry-run --json` at 24613e22e | 0 | listing outside `dist/`: `CHANGELOG.md`, `LICENSE`, `README.md`, `package.json` — the tarball carries the changelog | leg 6 (P6) |
| P6 (gate) | `bun test` + `bun run coverage-gate` + `bun check --incremental --jsx react-jsx` at 24613e22e | 1 | suite 1122 pass / 0 fail (75 files) · coverage-gate PASS (85.96% lines / 87.31% functions) · typecheck: 2 pre-existing diagnostics in `test/publish-workflow.test.ts` (the P1 row's `PublishRouteAction` discriminant narrowing, unchanged since 9f5a7eec8, not touched this leg) | leg 6 (P6) |
| P7 (review r1) | independent review (fresh context) of `6a53ab4ff..940ae897d` | — | REVIEW-FAIL — B1 the Release PR step passed `--body-file` (release-pr.ts short-circuited before its branch half; the workflow force-pushed bare), C1/C2 `gh pr list --state open` was blind to the `--draft` PR the create path opened, W1/W2 the new `push: branches: [main]` trigger + a refusing precheck turned every ordinary push to main red, W3 no stray-commit guard on the release branch | leg 7 (P7) |
| P7 (review r2) | independent review of the corrections at 8becf8b4d | — | REVIEW-FAIL — F1 the final `Upload the parity notice artifact` step carried no silent-noop guard (a no-op push still failed on `if-no-files-found: error`), F2 the stamp step narrowed to `route == 'release-pr'` dropped the legitimate `route == 'stamp'` states (unpublished / local < registry), N2 the `--body-file` path still swallowed the origin/main mismatch | leg 7 (P7) |
| P7 (review r3) | independent review of the corrections at 56e61be38 | — | REVIEW-PASS — F1/F2/N2 confirmed fixed against bytes and behaviour (route matrix re-driven: silent-noop / publish-only / release-pr / stamp all resolve, the stray-commit guard refuses with exit 1 and pushes nothing), no new defect; residual N3 (the sibling `parity-issues` job ran on the no-op route) closed in b06b521bd | leg 7 (P7) |
| P7 (gate, final) | `bun run check` at b06b521bd | 0 | exit 0 — 1129 pass / 0 fail (75 files), coverage-gate PASS, typecheck clean over 207 files; `bunx prettier --check` clean on the three P7 files | leg 7 (P7) |
| P7 (gate, AC8) | `bun run check` at e5e76a384 | 0 | exit 0 — suite 1122 pass / 0 fail (75 files), coverage-gate PASS (85.96% lines / 87.31% functions), typecheck clean over 207 files (the 2 `PublishRouteAction` diagnostics resolved in e5e76a384 by narrowing via `toEqual` instead of property access) | leg 7 (P7) |
| P7 (scope) | `git diff --name-only 6a53ab4ff..HEAD -- src/` + `.changesets/*.md` pending fragments + `ls .changesets/delivered/1.12.0/*.md | wc -l` | 0 | 0 `src/` paths · 0 pending changeset fragments (`.changesets/README.md` + `delivered/1.12.0/` only) · 29 delivered fragments on disk | leg 7 (P7) |
| P5 (typecheck red, pre-existing) | `bunx tsc --noEmit --jsx react-jsx` | 2 | 3 diagnostics, all pre-existing in the P1/P2 RED-row files (`test/publish-workflow.test.ts` discriminant narrowing on `PublishRouteAction`, `test/release-notes.test.ts` importing the P6 module that does not exist yet) — identical before P5 (stash-verified) | leg 5 (P5) |
| P4 (gate) | `bun run check` at 6a7faa7f0 | 1 | suite 1112 pass / 5 fail (the 4 P5/P6 chain rows + the release-notes suite load error — every failure is a deliberate P5/P6 RED row) · `bun run typecheck` clean · `bun fmt --check` still red on 6 files owned by earlier legs (4 docs + test/release-notes.test.ts), the P4 files are fmt-clean | leg 4 (P4) |
| P3 (green) | `bun test test/publish-chain.test.ts` at f2f4d57e6 | 1 | 31 pass / 4 fail (35 tests) — the three v3 route rows green (classifier route face, CLI `route=` on stderr with the bare `true|false` stdout, silent-noop refused not emitted); the 4 remaining failures are P5/P6 RED rows (archive 1.12.0, README rule, writer append-only marking, CHANGELOG.md in `files`) | leg 3 (P3) |
| P3 (gate) | `bun run check` at f2f4d57e6 | 1 | suite 1103 pass / 9 fail (the 4 P1 workflow rows + 4 P2 chain rows + release-notes load error) · coverage-gate PASS · typecheck clean — the pre-existing quoted-guard CLI rows stay green, no new failure | leg 3 (P3) |
| P2 (gate) | `bun run check` at 709c59d90 | 1 | suite 1101 pass / 11 fail (4 P1 + 6 P2 chain rows + release-notes load) · coverage-gate PASS · typecheck clean — every failure is a deliberate RED row | leg 2 (P2) |

| P2 (RED)         | `bun test test/publish-chain.test.ts test/release-notes.test.ts` at 709c59d90                                                                                                                                                                     | 1            | 29 pass / 6 fail (35 tests, 136 expect) + release-notes suite load error (module `scripts/release-notes.ts` absent): route face missing, archive `1.12.0` absent, README rule absent, writer not append-only-marked, `CHANGELOG.md` not in `files`, notes extractor absent | leg 2 (P2)                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| prep (unit open) | `runner memory probe`                                                                                                                                                                                                                             | 0 · degraded | MEMORY PROBE — degraded · session-ambiguity failed (doctor-error: 1 ambiguous session, 20 closed-space) · all other rows ok — recorded, work continues                                                                                                                     | conductor (lane bootstrap)   |
| prep (unit open) | `bun run check` (base tree 6a53ab4ff)                                                                                                                                                                                                             | 0            | suite green + coverage-gate PASS (86.39% / 87.52%) + typecheck clean 204 files                                                                                                                                                                                             | conductor (lane bootstrap)   |
| prep (unit open) | `bun test test/publish-workflow.test.ts test/publish-chain.test.ts`                                                                                                                                                                               | 0            | 57 pass / 0 fail (268 expect) — the pre-unit rule state                                                                                                                                                                                                                    | conductor (lane bootstrap)   |
| prep (unit open) | `runner ceremony tier classify --paths .github/workflows/publish.yml,scripts/publish-precheck.ts,scripts/release-pr.ts,scripts/release-changesets.ts,test/publish-workflow.test.ts,test/publish-chain.test.ts,.changesets/README.md,package.json` | 0            | verdict high — 6 named high-risk paths (ci publish.yml, publish publish-precheck.ts); ceremony unit-doc+review-change                                                                                                                                                      | conductor (lane bootstrap)   |
| prep (packet)    | `runner relay check 19-publish-ci-v3-release-pr --global /home/agent/.pi/agent/pi-agentic-workflow.json`                                                                                                                                          | 0            | verdict PASS — state Active, legs none → 1, dispatch leg 1 (execute · cheap · deepseek · thinking off · source commands.execute-phase), transport pi-web (auto)                                                                                                            | conductor (packet bootstrap) |
| prep (packet)    | `runner relay budget 19-publish-ci-v3-release-pr`                                                                                                                                                                                                 | 0            | measured 827 est / lines 61 vs ceiling 1200 est / 120 lines — PASS (budgets manifest `docs/workflow/SKILL_CONTEXT_BUDGETS.json` seeded with the family's relays ceilings)                                                                                                  | conductor (packet bootstrap) |
| prep (packet)    | `runner relay obligations 19-publish-ci-v3-release-pr`                                                                                                                                                                                            | 0            | rows 9 · verified 9 · n/a 0 · open 0 — verdict PASS                                                                                                                                                                                                                        | conductor (packet bootstrap) |
| P1 (RED)         | `bun test test/publish-workflow.test.ts` at 9f5a7eec8                                                                                                                                                                                             | 1            | 31 pass / 4 fail (35 tests, 175 expect) — the four new v3 rows fail against the v2 workflow: `main-push` reverse pin, release-branch force-push/pr upsert, decision-log body + AI sign-off, equality silent no-op; the five pre-existing v2 blocks stay green              | leg 1 (P1)                   |
| P1 (gate)        | `bun run check` at 9f5a7eec8                                                                                                                                                                                                                      | 1            | suite 1100 pass / 4 fail (the P1 RED rows) · coverage-gate PASS (86.39% / 87.52%) · typecheck clean — the only failures are the deliberate RED rows                                                                                                                        | leg 1 (P1)                   |

## Progress log

- 2026-12-28 05:40 — pre-spec written (14 verified rows, questions: none);
  unit doc created + provenance stamped; relay-seam answered by the owner's
  explicit chat instruction (relay legs; `relay.seam` config `relays`
  agrees) — next: triage paste, then seeding the packet at Phase P1.
- 2026-12-28 — leg 1 / P1: six RED-first contract rows appended to
  `test/publish-workflow.test.ts` (new describe block "publish.yml v3 —
  the release-PR routes (AC1/AC2/AC3)"): the `main-push` forbidden class
  with the reverse pin on the v2 `git push origin HEAD:"${GITHUB_REF_NAME}"`,
  the release-branch force-push upsert of one live PR (`release/v<next>`),
  the decision-log body plus the AI sign-off line, the equality no-op
  summary note, the publish-only route never opening a PR, and the
  dispatch-mode matrix regression. RED recorded (31 pass / 4 fail; 1100
  pass / 4 fail full suite). Committed 9f5a7eec8. Next phase: P2.

2026-12-28 14:10 — leg 2 / P2 — RED-first CLI-face rows: new test/release-notes.test.ts (section extractor + workflow `--notes-file` wiring) and the v3 describe block in test/publish-chain.test.ts (precheck route face, delivered archive presence + append-only rule, CHANGELOG.md pack row); 6 new rows + suite load fail as designed → 709c59d90 — next: P3

2026-12-28 — leg 3 / P3 — the precheck gains the machine-readable route face: `classifyPublishState` returns `{ verdict, route }` (publish-only / release-pr / silent-noop / stamp), the CLI keeps its exact `true|false` stdout and emits `route=<r>` on the diagnostics stream (refusals still exit 1 with `::error::`). The five pre-existing verdict rows in `test/publish-chain.test.ts` now pin the route each verdict maps to (the assertion they already made, extended — the quoted-guard and `already_stamped` stdout rows stay untouched and green). `bun test test/publish-chain.test.ts` → 31 pass / 4 fail (the 4 remaining failures are P5/P6 RED rows); full gate 1103 pass / 9 fail. Committed f2f4d57e6. Next phase: P4.
2026-12-28 — leg 4 / P4 — the publish workflow's v3 release-PR closure. `publish.yml` gains the `push` trigger on main, the precheck step captures the v3 route (`route=` on the diagnostics stream, emitted as the `route` output) and a silent-noop branch in the summary; the stamp step still replays the saved decision arguments and commits the stamped surface, but pushes nothing to main (`git push origin HEAD:"${GITHUB_REF_NAME}"` retired — the `main-push` forbidden class); a new `Release PR` step force-pushes `HEAD:refs/heads/release/v<next>` and upserts ONE live PR by branch matcher (`gh pr list --head release/v<next>` → edit, else create with `--body-file`), the body composed by `scripts/release-pr.ts` (`composeReleasePrBody` = decision log fenced + AI sign-off; `classifyPublishRoute` maps every precheck route to publish / release-pr / noop / refuse). Checks: `bun test test/publish-workflow.test.ts` → 40 pass / 0 fail; the reverse pins `git push origin HEAD` and `git push origin main` → 0 matches; `bun run check` → 1112 pass / 5 fail (4 P5/P6 chain rows + release-notes load error, all deliberate RED). Committed 6a7faa7f0. Next phase: P5.
2026-12-28 — leg 5 / P5 — durable record. Restored the 1.12.0 delivered archive verbatim from git history (`git archive d818c946d .changesets/delivered/1.12.0` → 29 fragments, the same names housekeeping e736ecb93 deleted), documented the append-only rule in `.changesets/README.md` (no housekeeping commit, stamp or script ever deletes or rewrites a delivered version tree) and recorded the same invariant at the archive writer + `DELIVERED_DIR` doc in `scripts/release-changesets.ts` (the stamp only adds files to its own version dir; no `rmSync` on any delivered path). Tests need no change — the P2 RED rows are the contract. Checks: `bun test test/publish-chain.test.ts` → 34 pass / 1 fail (the only failure left is P6's `CHANGELOG.md` pack row); `ls .changesets/delivered/1.12.0/*.md | wc -l` → 29; `bun test` → 1115 pass / 2 fail (the 2 P6 RED rows); pre-existing typecheck diagnostics in the P1/P2 RED-row files unchanged (stash-verified). Next phase: P6.
2026-12-28 — leg 6 / P6 — the npm tarball carries the changelog and the GH Release notes are the shipped version's CHANGELOG section. New `scripts/release-notes.ts` (`extractReleaseNotes(changelog, version)` cuts the version's `## [<v>]` section up to the next `## [` so a neighbour never bleeds; taxonomy `missing-section` / `tag-literal-notes` / `section-bleed`; CLI face `--version <v> [--changelog <file>]`). `publish.yml`: the GitHub Release step writes the section to `/tmp/release-notes.md` via the extractor and passes `--notes-file` (`--notes "$TAG"` retired; no section → refuses before the release exists). `package.json` `files` gains `CHANGELOG.md` (pack listing verified). Checks: `bun test test/release-notes.test.ts` → 6 pass / 0 fail; `bun test test/publish-chain.test.ts` → 35 pass / 0 fail; `bun test test/publish-workflow.test.ts` → 40 pass / 0 fail; `bun test` → 1122 pass / 0 fail (75 files); coverage-gate PASS; typecheck leaves 2 pre-existing diagnostics in `test/publish-workflow.test.ts` (the P1 row's `PublishRouteAction` narrowing, unchanged, test file untouched this leg — the AC8 gate needs the P7 close-out to decide it). Committed 24613e22e. Next phase: P7.

2026-12-28 — leg 7 / P7 — full gate green. The 2 typecheck diagnostics left in `test/publish-workflow.test.ts` (P1 row reading `.note`/`.message` off the un-narrowed `PublishRouteAction`) fixed in e5e76a384 by asserting the whole discriminated result with `toEqual` (`action` + `note`/`message` matchers) instead of property access — same assertions, narrowed types, no expectation relaxed. `bun run check` → exit 0 (1122 pass / 0 fail across 75 files; coverage-gate PASS 85.96% / 87.31%; typecheck clean 207 files). Scope pins: zero `src/` diffs, no changeset fragment owed (CI-only), `git push origin HEAD` / `git push origin main` → 0 matches, `.changesets/delivered/1.12.0` = 29 files. Committed e5e76a384. Next: coherence-review leg + close-out ladder (push, PR `Closes #38`, `/review-change` receipt, `Review:` line, relay check PASS).

## Review

- **R1** — 2026-12-28 · review-change attempt 1 · head 940ae897d · independent
  fresh-context reviewer over `6a53ab4ff..940ae897d` against the frozen
  `## Acceptance criteria` · axes code, security, verify, workflow-shell ·
  verdict REVIEW-FAIL: B1 (the Release PR step passed `--body-file`, so
  `scripts/release-pr.ts` short-circuited before its branch half and the
  workflow force-pushed bare), C1/C2 (`gh pr list --state open` blind to the
  `--draft` PR the create path opened), W1/W2 (`push: branches: [main]` plus a
  refusing precheck turned a no-fragment push into a red run), W3 (no
  stray-commit guard on `release/v<next>`) · corrections in 8becf8b4d.
- **R2** — 2026-12-28 · attempt 2 · head 8becf8b4d · scope: the corrections ·
  verdict REVIEW-FAIL: F1 (the tail `Upload the parity notice artifact` step
  had no silent-noop guard), F2 (the stamp step narrowed to
  `route == 'release-pr'`, dropping the `route == 'stamp'` states), N2 (the
  `--body-file` path still swallowed the origin/main mismatch) · corrections
  in 56e61be38.
- **R3** — 2026-12-28 · attempt 3 (final of 3) · head 56e61be38 · scope: the
  attempt-2 corrections · verdict REVIEW-PASS: F1/F2/N2 confirmed fixed
  against bytes and behaviour (all four precheck routes re-driven, the
  stray-commit guard refuses with exit 1 and pushes nothing), no new defect;
  residual N3 (the sibling `parity-issues` job ran on the no-op route) closed
  in b06b521bd · reviewed work: `6a53ab4ff..b06b521bd`.

## Review line

Review: receipt current at c1e29c52a5c7cfdd196224fe4b5a4c958c910341 · pr https://github.com/gtrabanco/pi-provider-core/pull/39

## Next

Close-out ladder complete: the branch is pushed, PR #39 is open with
`Closes #38` and this unit doc as the verification record, and the
`/review-change` receipt is posted at the head (`52f2dec52`).

## References

Issue #38 (closes via PR). Roadmap row 19 (Features). Pre-spec:
docs/pre-spec/2026-12-28-publish-ci-v3-release-pr.md. Memory topic:
publish-ci-forced-authority-debug (obs 3436 — the v3 decision). Prior units:
15/17 (the publish chain this unit extends).

```text
E — 2026-12-28 — leg 6 / P6 — shipped version's CHANGELOG section as GH Release notes + CHANGELOG.md in the npm tarball
  `scripts/release-notes.ts`: `extractReleaseNotes(changelog, version)` cuts the
  version's section from its `## [<v>]` heading to the next `## [` (never the tag
  literal), taxonomy `missing-section` / `tag-literal-notes` / `section-bleed`;
  CLI face `--version <v> [--changelog <file>]` prints the section to stdout and
  refuses naming the correction on stderr with exit 1 (`::error::`).
  `.github/workflows/publish.yml`: the GitHub Release step writes the section to
  `/tmp/release-notes.md` via the extractor and passes `--notes-file` (the
  `--notes "$TAG"` face is retired); a version with no changelog section refuses
  before any release is created. `package.json` `files` gains `CHANGELOG.md`
  (`npm pack --dry-run` listing verified).
  Checks: `bun test test/release-notes.test.ts` → 6 pass / 0 fail;
  `bun test test/publish-chain.test.ts` → 35 pass / 0 fail;
  `bun test test/publish-workflow.test.ts` → 40 pass / 0 fail; `bun test` →
  1122 pass / 0 fail; coverage-gate PASS; typecheck left with the 2 pre-existing
  diagnostics in `test/publish-workflow.test.ts` (P1 row narrowing, unchanged).
  Artifact: 24613e22e.
```
