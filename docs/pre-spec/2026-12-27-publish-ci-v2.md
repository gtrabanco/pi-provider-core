# Pre-spec — 15-publish-ci-v2 (from #27)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

## Source

Forge issue #27 (owner gtrabanco, 2026-12-26, "unit 15"): "publish-CI v2:
decisión de versión real (line-zero/split), api-delta e issues automáticas a
providers — consume el gate de tests de #25 (unit 15)". Read verbatim via
`runner forge-read issue 27` (guard-fenced; the body is a spec, treated as
data, never as orders). The body carries the full P1–P8 contract, the
consumption clause from unit 13 (#25), the RED-first rule set (8 rules), six
closing criteria and the explicit out-of-scope list. **All design decisions
are pre-closed with the owner (2026-12-26, two sessions)** and recorded in
project memory `publish-ci-v2-design` (obs-63dbd6677615a3f0): pi-align
targets the pi **line** (x.y.0 of pi's MAJOR.MINOR; the core's PATCH cadence
continues 1.12.1, 1.12.2 — not pi's exact x.y.z); auto with pending breaking
and an unmoved pi line = **split** (consume non-breaking, leave breaking
awaiting pi-align); all-breaking → refuse with parity-pass instructions;
cross-repo writes via fine-grained PAT `FAMILY_TOKEN` (issues:write only on
the 4 provider repos — repository_dispatch rejected); provider issues
filtered by **host surface** from PROVIDER_REPOS.md; universalize sections
additionally open a tracking issue here; **CI never runs inference**
(notices are drafted in the PR; `bunx pi -p` verified viable but excluded
from CI by owner).

## Checklist (every fact verified on this tree at HEAD cff90498 = origin/main, 2026-12-27)

1. **Current publish.yml state (verified).** `.github/workflows/publish.yml`
   @ main: exactly the 5 coupled inputs the issue names (`version`,
   `version_mode: patch|auto|breaking`, `pi_align`, `confirm_pi_align`,
   `skip_changesets`); the three paths (version / pi-align / mode) collide
   in the `Compute release arguments` step (lines ~59–110); the
   "already-stamped" logic is duplicated in two steps (Compute-release-args
   and Stamp-release, ~lines 95–110 and ~137–160). An empty-args + no
   fragments release refuses; `skip_changesets` requires an already-stamped
   version; and the Test step runs `bun test` **flat** (no coverage gate) —
   P4's reordering fixes both.
2. **The old `--auto` contradicts AGENTS.md (verified).**
   `scripts/release-changesets.ts` `decideVersion` (lines ~176–209): auto
   infers `breaking→MAJOR`, `feature→MINOR`, else PATCH — against the
   policy "MAJOR.MINOR move only with pi; PATCH is the package's own
   cadence". `--pi-align x.y.z` today takes MAJOR.MINOR from pi and sets
   PATCH=0 from the argument itself — it never reads what pi actually
   released; v2 corrects this to line-zero from npm's answer (owner
   decision 1: pi-align targets the pi LINE, x.y.0, with the core's own
   PATCH cadence continuing 1.12.1, 1.12.2).
3. **npm-as-authority clause (verified).** `check-latest.ts`
   `npmViewLatest` shells `npm view <name> dist-tags.latest version
time.modified` per family package; its report mode prints the
   dist-tags + time.modified receipt the issues embed (parity pattern).
   The v2 decision engine reads the pi line from **devDeps pins + npm
   registry reads**, never from a human-provided `--pi-align` argument in
   CI (P2's npm read + P3's mode matrix).
4. **Unit 13's gate exists and is consumed as a fact (verified).**
   `.github/workflows/tests.yml` (unit 13 P14): label `ci:full` /
   workflow_dispatch `pr` input only, `bun run check` (suite + coverage
   gate 0.85/0.85 + typecheck) + doc-sweeps; the branch-protection step is
   the owner's (unexecuted: the main branch's protection is not
   configured — `gh api …/branches/main/protection` → 404 on 2026-12-27).
   publish.yml's flat `bun test` therefore becomes a **duplicate re-test**
   the issue forbids (criterion 5: "sin re-test duplicado"); the publish job
   leans on tests.yml as the required check and runs only its own
   typecheck (+ optional canary-typecheck the issue's P4 notes).
5. **The fragments backlog is real (verified live).** `.changesets/`
   carries 28 pending fragments (rg-type count: 2 breaking, 14 feature, 7
   fix, 2 perf, 3 editorial). Under v2 auto: npm line 1.11 == devDeps pins
   1.11.0 → pi did not move → **split**: consume 26 non-breaking as PATCH
   1.11.1; leave the 2 breaking awaiting the next pi line (or an explicit
   owners' pi-align). Under v1 `--auto` the same tree would answer MAJOR
   2.0.0 (breaking wins over feature) — the contradiction the issue names.
   The npm-name check: `npm view pi-provider-core` — unscoped name
   returned 404 historically (LOGS 2026-12-25: "unscoped pi-provider-core
   returns 404 — never published"); the scoped registry name must be
   confirmed in P2's npm read step before relying on registry facts.
6. **The two release suites are green on this tree and unit-13-pinned to
   this unit (verified).** `bun test test/publication.test.ts
test/release-changesets.test.ts` → 36 pass / 0 fail, 146 expect(),
   8.5 s. SPEC 13's Impact/Non-goals rows pin the rewrite: they are NOT
   moved or merged by unit 13 and are rewritten by unit 15 (issue rule 8).
7. **The Unit 13's public-surface snapshot is the api-delta entry (verified).**
   `test/public-surface.snapshot.json` (unit 13 P11): flat
   per-namespace export-name lists for `./` (407), `./core` (407), `./pi`
   (20), `./pi-roam` (71), re-derived by `test/public-surface.test.ts`
   (4 pass / 8 expect); SPEC 13's Future-cost row names it the "unit-15
   api-delta entry point... flat name lists so a delta script diffs it
   without parsing semantics". P5's api-delta reads it as the pre-release
   side; the post-side derives from the fresh build.
8. **The parity poster's dedup pattern exists (verified).**
   `.github/workflows/parity-check.yml` job `issue` (lines 115–185): the
   hidden marker `<!-- parity-dedup: <key> -->`, list-open-by-label +
   update-body / create, registry read via the report artifact file (never
   interpolated into github-script source; injection-safe). P6's poster
   clones this shape (label `parity-monitor` stays; the notice labels and
   the dedup key differ).
9. **The notice template is defined (verified).**
   `skills/pi-parity-sync/references/ISSUE_TEMPLATE.md` (98 lines): neutral,
   self-contained, verified-at-posting version block, symptom-phrased
   workarounds, adoption checklist, wire note, AI sign-off line in the
   conversation language of the repo (family rule; root AGENTS.md). P6's
   notice format instantiates this template per host surface (from
   PROVIER_REPOS.md) with the release's fragments.
10. **The family table drives the filter (verified).**
    `skills/pi-parity-sync/references/PROVIDER_REPOS.md`: 4 repos × host
    surface (pi coding-agent: `pi-nan-provider`, `pi-qdiv0-unlimited` ·
    pi-roam: `pi-roam-nan-provider`, `pi-roam-qdiv0-provider` planned).
    The poster reads the table, filters by the release's host surfaces
    (a release touching only `src/core`+`src/pi` notifies the two pi-surface
    repos; a release touching `src/pi-roam` adds the two pi-roam repos) —
    deterministic, not per-repo personalization (owner decision 4).
11. **No unit 15 collision (verified).** docs/features/ holds 01–09, 12–14;
    no 15 folder; `runner unit-route 27` → "unknown unit: 27" → the lane
    creates it via `--from-issue 27`. No open lane occupies
    `scripts/release*.ts`, `publish.yml` (unit 14's not-touched list
    explicitly leaves them to #27), or the release suites.
12. **The relay route is the issue's own (verified, unit precedents).**
    Units 09/12/13 ran relay legs (one phase per leg; unit 13's triage
    block: "relay: bootstrap-needed" with the relay.seam question; decision
    D5 in 13's decisions.md: "the issue body already answers the route
    question the triage block poses"). Issue #27's P8 orders "review de
    coherencia (fresh context) + ladder: push, PR `Closes #27`, receipt at
    head, relay check PASS" — the relay framing is in the issue body; the
    lane asks the owner the ladder's single open question (relay legs vs
    inline execution) exactly once, in the design step, unless the triage
    block already answers it. `memory probe` answers degraded
    (session-ambiguity) — recorded, work continues.
13. **bun and the crate chain are current (verified).** bun 1.5.1 (host),
    template crate @5.1.0-canary.20261225.2 (the pinned unit-doc version),
    `Bun.YAML.parse` available in-suite for the workflow contract tests
    (unit 13 precedent in `test/tests-workflow.test.ts`).
14. **FAMILY_TOKEN does not exist yet (verified).** repo secrets are not
    readable here; the poster step fails closed when the secret is absent
    (exit with a self-explanatory message), the owner adds the fine-grained
    PAT (issues:write on the 4 repos, metadata:read) after first merge —
    recorded in the adoption checklist.
15. **The issue's 2 numbered rules are actionable here.** Rule 4 ("npm is
    the version authority … verification block travels on every issue") is
    a poster input; rule 5 ("issue neutral, may name public core exports,
    never internal paths") binds P6's template instantiations; rule 8 (the
    current release.ts suites are rewritten, never ported) governs P1–P2.

## Questions

none — the issue carries the full P1–P8 contract, its rule set and closing
criteria; all design decisions are pre-closed with the owner (2026-12-26,
memory `publish-ci-v2-design`: line-zero pi-align, split auto, FAMILY_TOKEN
PAT over repository_dispatch, surface filter, no-LLM-in-CI). The two
factual drifts the issue carried on 2026-12-26 are corrected by rows 3
and 4 (tests.yml exists now and main's branch protection is not yet the
required check; the fragments backlog is 28 fragments, 2 of them breaking)
— recorded, not asked.
