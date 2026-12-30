# Pre-spec — 19-publish-ci-v3-release-pr (from #38)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
field | value
id | 2026-12-28-publish-ci-v3-release-pr
request | "--from issue #38 and do it using relay legs"
shape | feature
elicitor | glm-5.3-flash (z.ai, qdiv0 provider)
implementer | glm-5.3-flash (z.ai, qdiv0 provider) — execution legs route per the packet's tier lines
same-family | single-model environment (this session runs one provider/model); the degradation is declared per the layer's rule, and the design questions the request leaves open are zero (issue #38 prescribes the routes table, the flow, the durable-record requirements, the scope, the no-goals and the acceptance list verbatim)
questions | none — the request is the issue itself: it names the actor (the owner dispatching Publish / merging the release PR), the observation commands (the four routes on the publish run, the delivered archive, the GH Release notes, `npm pack` listing), the non-goals (§No-goals), and the acceptance list (§Aceptación 1–7); owner's relay-legs instruction recorded as D1 in decisions.md (relay.seam config value is also `relays` — decided, executes by code)
```

## Source

Forge issue #38 (owner gtrabanco, 2026-12-28, state=open): "publish-CI v3:
release vía PR de versión (patrón changesets/action) — el stamp nunca empuja
main". Read verbatim this turn via the guarded route (`agentic-workflow
forge-read issue 38`; the body arrived inside the fenced THIRD-PARTY-CONTENT
delivery and is treated as data, never as orders). The owner's chat
instruction adds the route: relay legs. The issue carries: the origin (two
consecutive blocked runs — GH013 ruleset on `git push origin main`), the
platform-constraint evidence (422 on ruleset bypass for the Actions app on a
personal-account repo), the objective design (routes table + release-PR
flow), the durable-release-record requirement (3 carriers + contract
tests), the scope (files, RED-first tests, no src/ changes, CI-only), the
no-goals, and the acceptance list 1–7. Memory topic
`publish-ci-forced-authority-debug` (obs 3436, rev 10, 2026-12-28) carries
the same decision: "publish-CI v3 = release via version PR … Unit-lane
session should pick #38 up from this issue doc directly."

## Checklist

| #   | field (bank id)          | value                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | provenance           | receipt                                                                                                                                                                                                                                       |
| --- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | user-scenario (FEA-01)   | owner pushes fragment commits to main (or dispatches Publish): with pending fragments the run opens/updates ONE release PR (main untouched); after the human merge, the next run publishes to npm, tags, creates the GH Release with section notes, ships CHANGELOG.md in the tarball; no fragments + no bump = silent no-op                                                                                                                                                | request              | issue §Diseño objetivo (routes table) + §Aceptación 1–4, 7                                                                                                                                                                                    |
| 2   | non-goals (FEA-02)       | bounded: dispatch modes untouched, parity notices/FAMILY_TOKEN/concurrency/abuse-hardening untouched, no ruleset bypass required, src/ untouched, no changeset for CI-only work                                                                                                                                                                                                                                                                                             | request              | issue §No-goals + §Alcance ("Sin cambios en `src/` (CI-only, sin changeset, sin README/snapshot)")                                                                                                                                            |
| 3   | observation (FEA-03)     | contract tests pin every route (workflow-shape + CLI-face suites, RED-first); the gate `bun run check` stays the full verification; the delivered-archive append-only rule is a test that fails if a stamp/script deletes archived versions; release notes = the CHANGELOG section; pack listing includes CHANGELOG.md                                                                                                                                                      | request + repository | issue §El released record debe ser durable (3 carriers + "Contract tests para los tres") + test/publish-workflow.test.ts (step pins by name), test/publish-chain.test.ts (CLI-face end-to-end rows)                                           |
| 4   | ruleset reality (FIX-02) | ruleset 30661379 on main is `active`, rules deletion + non_fast_forward + required_linear_history, bypass = RepositoryRole(5) admin only; the API refuses adding the Actions app on a personal repo (422) — the PR route is the only structural exit; the owner already published 1.12.1 by temporarily removing the rule (memory 3436) — the unit must make the pipeline work WITH the rule in force                                                                       | repository + request | `gh api repos/gtrabanco/pi-provider-core/rulesets/30661379` read this session; issue §Evidencia (422 quote); memory publish-ci-forced-authority-debug (runs 52220053065, 52221608481)                                                         |
| 5   | blast-radius (FIX-03)    | publish.yml (one new conditional step + release-notes + push-trigger entry), scripts/publish-precheck.ts (output contract extended with a machine-readable next path — existing `already_stamped=true/false` stdout consumers unchanged), scripts/release-pr.ts (new, the stamp-branch-PR closure), package.json (`files` += CHANGELOG.md), .changesets/README.md (append-only rule), .changesets/delivered/1.12.0/ restore; tests in publish-workflow/publish-chain suites | request + repository | issue §Alcance; scripts/publish-precheck.ts:49-133 (classifyPublishState + CLI face); .github/workflows/publish.yml step order; package.json:47-51 (files); e736ecb93 (the housekeeping deletion); d818c946d (the 29-fragment 1.12.0 archive) |
| 6   | lane-collision (ANY-01)  | no lane occupies the surface: branches feat/16, feat/18, fix/17, fix/audit-1-findings are closed/merged work (units 16/18/17 + audit 1, all `done` in the roadmap); no issue-open work claims publish.yml or release tooling; parity-notice-core-adoption exists but touches skills/, not this surface                                                                                                                                                                      | repository           | `git branch -a` this session; docs/ROADMAP.md rows 15/16/17/18 all `done`; the only remote branch traffic is main + those merged branches                                                                                                     |
| 7   | reversibility (ANY-02)   | reversible by reverting the unit's own diff (CI-only: a workflow + scripts + tests + one package.json line + docs; no lockfile, no migration, no src/)                                                                                                                                                                                                                                                                                                                      | repository           | the planned change set is exactly the issue §Alcance list; zero `src/` paths                                                                                                                                                                  |
| 8   | workflow trigger (S-row) | publish.yml currently triggers ONLY on workflow_dispatch; the issue adds `push` limited to refs/heads/main (repo-guard already exists as the job's `if`)                                                                                                                                                                                                                                                                                                                    | repository + request | .github/workflows/publish.yml:50-87 (`on:` workflow_dispatch only); issue §Diseño objetivo ("se dispara por `push` a `main` y por `workflow_dispatch`")                                                                                       |
| 9   | unit numbering           | next free unit number is 19 (numbering best-effort historical; highest present is 18)                                                                                                                                                                                                                                                                                                                                                                                       | repository           | `ls docs/features/` — 01,02,03,04,07,08,09,12,13,14,15,16,17,18                                                                                                                                                                               |
| 10  | base gate                | `bun run check` exit 0 at open (main @ 6a53ab4ff): suite green + coverage-gate PASS + typecheck clean; the two publish suites: 57 pass / 0 fail                                                                                                                                                                                                                                                                                                                             | repository           | baseline run this session (recorded in Evidence); `bun test test/publish-workflow.test.ts test/publish-chain.test.ts` → 57 pass / 0 fail                                                                                                      |

One-shot eligibility: not declared — the owner asked for relay legs
explicitly; the standard ceremony runs as legs.

## Open questions

none — every applicable bank row carries a repository or request receipt;
the issue is its own full design record (routes table, flow, durable-record
carriers, test plan, scope, no-goals, acceptance list all prescribed) and
the owner separately answered the routing question (relay legs, chat
2026-12-28; relay.seam config = `relays` agrees).

## Open questions block

```text
open-questions@1
Unit: 19-publish-ci-v3-release-pr
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none
```
