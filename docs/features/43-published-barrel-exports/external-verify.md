# External verification receipt — 43 — published-barrel-exports

EXTERNAL VERIFY — base: 098d64470 · head: dd99825d7
Blockers: 0
Advisories: 1 — docs/features/43-published-barrel-exports/SPEC.md `## Evidence` DIFF row: the recorded invocation `bun run scripts/api-delta.ts --before main-snapshot --after test/public-surface.snapshot.json --fail-on-removal` exits 2 verbatim at head (`api-delta: no dist/ directory under main-snapshot — nothing to diff`; `main-snapshot` is not a readable input — `kindOf` maps it to a directory that does not exist, same refusal at base). The property the row asserts reproduces exactly with real paths: `--before test/public-surface.snapshot.json --after . --fail-on-removal` → `api-delta: no delta` exit 0, and the snapshot-vs-snapshot diff over base/head trees is +19/−0 on `./` and `./core`, ∅ on `./pi`/`./pi-roam`. Receipt citation defect, not a code defect; smallest action: correct the citation (name the two real paths); owner of the correction, per receipt route: /aw-apply.
Known: 0
Sibling sweep: clean — no surface keeps asserting the old truth; remaining "omits/ausentes/only 12 of 31" mentions live only inside this unit doc's narrative of the pre-state; `docs/CAPABILITIES.md` already names `catalog-export.ts`; both sibling changesets (fix-41, fix-68e24020) hold the same trailing-newline shape this fragment's fmt drift is the label for (pre-existing docs/table padding class, SPEC's Known row).
Completeness: S1,S2,S3,S4,S5 resolved — P1 (RED-first proven at c3e4a7f73 on a dedicated worktree: 3 pass / 3 fail with base tree, regressions to frame error only after `bun install`, matching the recorded RED receipt), P2, P3 all carry `(Implements: S#)` with validators re-run green here.
Obligations: O1–O5 all verified; validators re-ran green here (`bun test test/issue-43-fetch-models-barrel.test.ts` 6 pass/0 fail; `bun check` 1197 pass/0 fail, coverage PASS 86.70%/88.70%, typecheck clean 213 files; surface+README gates 9 pass/0 fail; regression ring 24 pass/0 fail).
Independent probes (over the change's own tests): root+core namespace scan — 0 of 31 missing at head; base-differential in mktemp scratch tree at 098d64470 — exactly the 19 S2-listed names missing, nothing else (no unclaimed names); collision identity: `generatedModels` is fetch-models', `isDedicatedModelId`/`responsesTwinBaseId`/`chatCompletionsToolPolicyFor` are catalog-registry's; root namespace equals core namespace; S-wording boundary probes: `NAN_COMPAT_API === "openai-completions"`, `UNKNOWN_MODEL_LIMITS {128_000, 4_096}`, `DEDICATED_MODEL_PREFIX === "dedicated/"`, `NON_CHAT_MODES.has("embedding") && !has("chat")`, `chatCompletionsToolsFor("<unknown>") === undefined` — all reproducing; live smoke from the root barrel: `setLiveCapabilities([row])` → `mergeLiveWithGenerated(ids)` → matched/unknown/nonChat/dedicated buckets, `resetLiveCapabilities()` clean (catalog access + profile installed by the probe, as provider extensions do).
Built dist (AC4, exceeded): `bun run build` up to date; runtime import of the 19 names misses 0 on `dist/index.js`, `dist/core/index.js`, `dist-bun/index.js`, `dist-bun/core/index.js`; type layer announces them via `dist/core/catalog-export.d.ts` → `dist/core/index.d.ts` `export *` chain (src once again authoritative for `dist/index.d.ts`).
Contract text: no removed/rewritten binding sentence in README (rows added, none edited); no lost qualifiers, no modality flips.
package.json byte-identical to base; `exports` map unchanged, version 1.12.1, one changeset fragment (issue 43). Tier `standard` re-classified green by the pinned CLI; `agentic-workflow unit-doc 43-published-barrel-exports validate` → ok/violations[].
Vendor surface: `pi-nan-provider` r15 unblock confirmed only on this repo's side (8 r15-blocking names importable from the published root); its own sweep issue #138/relay stays in its repo — out of this unit's scope, per SPEC non-goals.
Read-only hold: no commit, no push, no branch creation, no forge mutation, no code edit; base evidence from `mktemp -d` scratch, scratch removed after; working tree clean at close (hint of removed worktrees cleared).
Spot check: bun test test/issue-43-fetch-models-barrel.test.ts → match (6 pass / 0 fail / 8 expect() / 119ms vs recorded GREEN 6 pass / 0 fail)
Verdict: VERIFIED

2026-12-30 — external verifier, aw-review@5.0.1 projection (local route — this repository is not the aw-review owner; one-shot routing targets live only there), via @gtrabanco/agentic-workflow@5.1.0-canary.20261227.2 (resolved pin).

## Triage (2026-12-30, triage-issue receipt mode)

```
REVIEW FINDING <advisory, SPEC.md:125 DIFF row> — api-delta citation names an unrunnable input
Checked: `bun run scripts/api-delta.ts --before main-snapshot --after test/public-surface.snapshot.json --fail-on-removal` at head 4691a5581 → stdout "api-delta: no dist/ directory under main-snapshot — nothing to diff", exit 2 (same refusal at base 098d64470 — pre-code path, `kindOf` maps the token to a nonexistent directory). Property reproduces with real paths: `--before test/public-surface.snapshot.json --after . --fail-on-removal` → "no delta", exit 0; snapshot-vs-snapshot diff over base/head trees +19/−0 on ./ and ./core (the exact S2 list). Known-issues crosscheck: not in the agentic-workflow corpus (300 issues scanned 2026-12-30, no `api-delta` row) and not in this repo's docs/LOGS.md, ROADMAP.md Fixes or known-issues records → novel, project-side, doc-citation defect (not fix code).
VERDICT: fix-in-unit 43
Action taken: triage note recorded in this receipt's source-of-truth carrier (this file); row routed to unit 43's own fold at its next fold-able event (PR #46 is the open unit). Smallest action: correct the DIFF row citation to `--before test/public-surface.snapshot.json --after .` (two real delta surfaces).
```

↳ triaged 2026-12-30: fix-in-unit 43 — correction belongs to the unit's own batch, not a new review cycle.
