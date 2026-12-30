# Decisions — 19-publish-ci-v3-release-pr

```text
open-questions@1
id | date | type | question | blocks | search-receipt | options | route
D1 | 2026-12-28 | decision | Q1 — relay legs or inline /execute-phase for the triaged phases? | the lane cannot dispatch or run phases without the owner's route answer | docs/pre-spec/2026-12-28-publish-ci-v3-release-pr.md (checklist row 10); `runner config get relay.seam` → relays (decided value); issue #38 read via forge-read this session | relay legs (fresh context per phase, one triaged phase per leg) | inline (/execute-phase per phase turn) | unit-lane
```

```text
D1 | 2026-12-28 | decision | Q1 | human-owner (chat 2026-12-28: "--from issue #38 and do it using relay legs") | this file + docs/features/19-publish-ci-v3-release-pr/SPEC.md ## Tasks | relay legs — one triaged phase per leg, unit doc as the durable plan (relay.seam = relays executes the same answer by code) | inline (owner's explicit instruction against it) | unit
```

## Preconditions (design closure, DESIGN.md §Precondition closure)

| prerequisite                                                               | resolution                                                         | receipt                                                                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| npm registry is reachable from the publish run (the precheck probe)        | exists (path:line)                                                 | .github/workflows/publish.yml:121-122 (`bunx npm view` live probe, the v2 authority)                         |
| the release branch push is allowed to create/update a PR with GITHUB_TOKEN | exists (documented permission)                                     | .github/workflows/publish.yml:68-72 (`contents: write` on the publish job — PR creation is a contents write) |
| `.changesets/delivered/1.12.0/` recoverable                                | exists (git history)                                               | d818c946d carries all 29 fragments (INV-009)                                                                 |
| CHANGELOG.md parseable for section extraction                              | exists (path:line)                                                 | CHANGELOG.md `## [1.12.1] - 2026-12-28` structure (INV-012)                                                  |
| dispatch-on-push recursion                                                 | confirmed-absent (GitHub's documented GITHUB_TOKEN anti-recursion) | issue #38 §Diseño objetivo item 4 (owner answer, INV-015)                                                    |

## Assumptions

- 2026-12-28 — the release branch name reads `release/v<next-version>` exactly
  as the issue's example (`release/v1.12.1`); the branch matcher approaches
  merge in one key branch (`heads/release/`), the step still matching the
  concrete version for idempotency. Correctable by the owner.

## Retirements

`git push origin HEAD:"${GITHUB_REF_NAME}"` (the stamp's main push,
publish.yml:294) is retired by this unit: its replacement is the PR route
(the stamp lands on the release branch; main moves only through the human
merge). The plan carries the retirement's three pieces — negative pin (no
`git push` of a main ref survives the workflow), sweep grep, before/after
count. Nothing else retires: dispatch modes, parity notices, the tag push,
precheck stdout all stay.

## Residual promises (additive surfaces)

```text
residual-promise@1
surface | consumer | date | owner
scripts/release-pr.ts (release-PR closure CLI) | row:publish.yml release-PR step (the workflow's stamp-branch closure) | 2026-12-28 | unit:19-publish-ci-v3-release-pr
changelog section extractor (release-notes source) | row:publish.yml GitHub Release notes step | 2026-12-28 | unit:19-publish-ci-v3-release-pr
```

## Questions resolution

| Asked                                                                                                                                                         | Resolution |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| none — no questions: every claim was settled by provenance or the issue's own answers (routing D1 closed by the owner's chat instruction + the `relays` seam) | —          |
