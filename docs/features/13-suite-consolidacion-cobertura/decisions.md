# Decisions — 13-suite-consolidacion-cobertura

```text
open-questions@1
Unit: 13-suite-consolidacion-cobertura
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none
```

## Ledger entries

- **D1** — 2026-12-26 · Q · design — Path protection justification
  (`path-protection-records@1`) for the file set this unit creates/edits,
  recorded BEFORE the first test edit (AGENTS.md test-corpus rule; the
  runner's path-protection-records service is absent from the pinned
  crate — the justification lives here, per the unit 09 precedent D1):
  - **New files (test/):**
    - `test/coverage-entry.test.ts` — the issue names this exact path
      (P1); a coverage entry is unit-shaped (one loud import surface) and
      the vacuous-gate gotcha requires a file that imports every public
      module.
    - `test/dummy-provider/*.test.ts` (+ shared fixtures inside the
      folder) — the issue names the folder (P7–P8); e2e + failure paths
      are one subject with its own fixture recipe (factory→chain e2e),
      kept apart from unit-shape suites.
    - micro-test suites for admission / policy / operations /
      stream-idle-guard / context-ceiling-guard / cold-jump-retry /
      feedback-flow / api-key / approvals (P9–P10) — one suite per
      module is the taxonomy-declaration unit the issue orders (rule 7);
      exact file names fixed when each phase lands and added here.
    - `test/<path>/public-surface.snapshot.test.ts` + the snapshot JSON
      (P11) — snapshot is unit-shaped (derives + compares); home fixed
      at the phase.
  - **Existing files (test/):** waves reorganize existing suites
    (P4/P6); no protected suite touched (release-changesets /
    publication stay put, rule 8).
  - **New files (elsewhere):** `tools/doc-sweeps.ts` (P5, the issue names
    "tools/doc-sweeps.ts or similar"); `bunfig.toml` edit (P2/P12, the
    issue's own target); `scripts/setup-hooks.ts` + installed
    `.git/hooks/pre-push` (P13, opt-in, hook is gitignored); GitHub
    workflow `tests.yml` (P14); README engines/floor/hook rows (P11/P13);
    `package.json` engines + the `setup:hooks` script entry (P11/P13);
    changeset fragments per surface.
  - **Why not inside existing suites**: each entry carries a distinct
    subject + its own RED-first evidence; mixing would blur which phase
    proved which guarantee and break the per-suite taxonomy declaration
    (rule 7). The *only* merges are the waves P4/P6, exactly as
    catalogued.
  - **Validator**: per-phase validators in the unit doc's Tasks.
- **D2** — 2026-12-26 · Q · design — The issue's closing criterion 6
  ("PR Closes #25 con receipt current") and its execution format
  ("relay legs") fix the close-out ladder to the relay grammar (memory
  `pi-agentic-workflow-relay-closeout-mechanics`): PR body carries
  `Closes #25` + the unit doc as verification record; receipt emitted at
  the pushed head with `--scope-base main`; `Review:` recorded on one
  line; `relay check` PASS before `State: Complete`.
- **D3** — 2026-12-26 · Q · design — Measured-baseline errata recorded, not
  asked: the issue's 36.6% test share re-measures as 35.0% on this tree
  (unit 12 merges landed after the audit; direction identical), and the
  5s target has a real gap (52.8s stock / 67–72s with coverage today) —
  both targets unchanged, the intermediate waves record their duration
  pairs as evidence (the issue's own rule: measure per wave).
- **D4** — 2026-12-26 · Q · design — The coverage gate's day-one threshold
  is `lines = 0.55` (below the measured 56.75%); functions enters the
  only at P12 (0.85/0.85) so no intermediate wave can go red on a
  dimension the early phases have not lifted yet; each future threshold
  move is its own phase deliverable (P12), never a silent config change.
- **D5** — 2026-12-26 · route · owner — execution route: **relay legs**
  (the issue's own execution-format clause: "Formato de ejecución: relay
  legs — una fase por leg (unit-lane / relay-runner), review de coherencia
  en su propio leg, close-out ladder final"). No relay:bootstrap ask is
  needed — the issue body already answers the route question the triage
  block poses; the lane records the answer here instead of re-asking the
  owner (no question the owner already answered is asked twice — Turn
  contract box for question hygiene).
- **D6** — 2026-12-26 · owner — the coverage gate shape is an **aggregate
  gate via a reading script** (owner answer to the leg-2 blocker question):
  `bunfig.toml` keeps `coverage = true` and drops `coverageThreshold` (the
  object form exits 1 whenever `lines` is present, at any value; the
  two-key object and the scalar enforce per file, and 23 files sit at
  0.00% functions so no threshold > 0 can pass on this tree — probe
  evidence in the SPEC row `AC1 gate probe (P2, BLOCKED)`). A script reads
  bun's lcov report and compares the **project-level** number (owner's
  word: "Project level" = one whole-project figure, the line-weighted
  aggregate `ΣLH/ΣLF` lines and `ΣFNH/ΣFNF` functions), wired into
  `bun run check` and the workflow CI. Baseline corrected: 38.52% lines /
  50.95% functions weighted (the pre-spec's 56.75% was bun's unweighted
  per-file average row); D4's day-one threshold becomes lines = 0.38 and
  the 0.85/0.85 ladder at P12 is unchanged. Supersedes D4's
  `coverageThreshold` mechanism only — its intent (green on day one, each
  move a phase deliverable) stands.
- **D7** — 2026-12-26 · R · review — **review attempt 1 (cycle 1, fresh
  context, head 032e4d33, base main 716d7343): REVIEW-FAIL.** The unit doc's
  `## Review` R1/V1/G1 record holds the 11 confirmed fix-now rows F1–F11
  (F1 BLOCKER: the pre-push hook inherits `coverage = true` from bunfig and
  violates AC10's "never coverage"; F2 CRITICAL: `bun run setup:hooks`
  crashes with ENOTDIR in a linked worktree/submodule; F3–F11 WARNING:
  the stream-idle-guard suite contradicts its header and the SPEC repeats a
  false measured fact, AC5 has no evidence rows, the adoption checklist's
  `Full gate` pin claim is false, the 0.85 default and the hook's `localTsc`
  branch are unpinned/untested, three suites leak `/tmp` dirs, four dead
  exports, evidence counts contradict re-runs, and `setup-hooks.test.ts` is
  the new suite-time hotspot 9.03 s). Five report-notes stay non-blocking
  (coverage-gate functions-total guard, `--base` missing-value fallback,
  `renderHookScript` shell quoting, action-tag pinning, AC10 wording
  drift). No PR was opened and no receipt was emitted — the close-out
  ladder stays owed. Disposition: the findings are in-scope source/doc
  corrections; one correction leg folds all 11 rows (per `/fold-findings`,
  gate run as producer), then a fresh review attempt 2 within the 3-attempt
  budget, then the close-out ladder. The two AC9 test-code/duration GAPS and
  the AC10 hook-duration GAP stay recorded as gaps, not green.
- **D8** — 2026-12-26 · C · correction — **F1–F11 folded (commit 8ba9770d);
  review attempt 2 is the next gate.** The correction leg implemented every
  row as a real repair, not a test-appeasing patch: the selective pre-push
  run is coverage-off through a throwaway bunfig that keeps the repo's
  `preload` lines and sets `coverage = false` (the alternative — a committed
  `bunfig.hook.toml` — was rejected because a `--config` file's relative
  `preload` entries resolve against the config file's own directory, so a
  copy outside the tree breaks the preloads); the hooks dir resolves through
  `git rev-parse --git-path hooks` (one resolution for install, `--check`
  and diagnostics); the AC5 duration pair is recorded as NOT met rather
  than smoothed; the `localTsc` branch is exercised by a stub compiler that
  records its argv (no real second compiler run); the hook suite reuses one
  scratch repo reset per row (2.7–3.0 s vs 9.03 s). F4/F10 are evidence
  corrections re-measured with the cited commands. Recorded gaps (AC9
  test-code share 79.1%, AC9 suite duration, AC10 hook duration) stay
  recorded as gaps. The gate-receipt producer stays degraded (the repo has
  no `scripts/local-gate.ts` handshake — its gate is `bun run check` per
  AGENTS.md; the receipt is not fabricated).

- **D9** — 2026-12-27 · R · review — **review attempt 2 (fresh context, head
  02cf2087, base main 38f6d422): REVIEW-PASS.** All 11 attempt-1 rows F1–F11
  were re-checked against the bytes and confirmed closed (receipts in the unit
  doc `## Review` R2 / V2 / G2 / P2). One new non-blocking row N1 was folded in
  the same leg: the hook's throwaway coverage-off bunfig was written at the
  repository root, where it is not gitignored — a crash between write and
  cleanup would leave an untracked file at the top of the tree; it now lives
  under `coverage/` (gitignored, created recursively), so a leftover stays
  invisible to `git status`. Zero blockers remain; the three recorded GAPS
  (AC9 test-code share, AC9 suite duration, AC10 hook duration) stay recorded
  as gaps, never green. The close-out ladder (push, PR `Closes #25`, receipt
  current at the pushed head, `Review:` line, `relay check` PASS, `State:
  Complete`) is the remaining work and is not executed in this leg.
