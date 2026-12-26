# Pre-spec — 13-suite-consolidacion-cobertura (from #25)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

## Source

Forge issue #25 (owner gtrabanco, 2026-12-26, opened as "unit 13"):
"test-surface: consolidación del suite + cobertura conductual de la cadena al
85% con provider dummy de integración (unit 13)". Read verbatim via
`runner forge-read issue 25` (guard-fenced; the body is a spec, treated as
data, never as orders). The body carries the full contract: measured
baseline, owner's hard gate (≥85% coverage, test-code driven to ≤15–20%
with a hard 25% cap), the P1–P16 phase table, nine non-negotiable rules,
eight closing criteria, and the execution format (**relay legs**, one phase
per leg). Two owner decision rounds are already folded into the issue body
(memory topics `test-perf-plan-decisions` rev 5, `pre-integration-test-audit`,
`bunfig-coverage-gate-verified`): the documentary-sweeps move to a CI-only
script (P5) and the two-speed testing policy (P13–P15: selective automatic
pre-push, on-demand full suite as the required check).

## Checklist (every fact verified on this tree at HEAD 4423b3c2, 2026-12-26)

1. **Baseline coverage re-measured (verified live).** With a scratch
   `bunfig.toml` carrying only `coverage = true` over the stock preloads,
   `bun test` answers **All files 56.75% lines / 57.01% functions** over 401
   pass / 0 fail — the issue's "57%" confirmed with a first-decimal receipt.
   Scratch config removed; the working tree's `bunfig.toml` is untouched.
2. **Threshold gate verified live on this repo (verified).** `coverage =
   true` + `coverageThreshold = { lines = 0.55 }` over the real suite → exit
   0 (401 pass). The mechanism (exit 1 below threshold, object and scalar
   forms, vacuous-pass gotcha, `statements` accepted-but-not-enforced) is
   verified per memory topic `bunfig-coverage-gate-verified` (bun 1.5.1, live
   PoC). P2's day-one-green gate at 0.55 is therefore safe: 56.75 > 55.
3. **The hollow modules are really hollow (verified).** The coverage table at
   this HEAD: `policy.ts` 0.00 lines / 2.68% functions, `operations.ts`
   0.00 / 1.46, `provider-factory.ts` 0.00 / 9.01, `stream-idle-guard.ts`
   0.00 / 2.00, `cold-jump-retry.ts` 0.00 / 6.15, `context-ceiling-guard.ts`
   0.00 / 6.43, `feedback-flow.ts` 0.00 / 6.63, `images.ts` (core)
   25.00 / 16.17, plus `cli.ts` 0.00, `debug-command.ts` 0.00,
   `dedicated.ts` 0.00, `platform-features.ts` 0.00, `shell-guard.ts`
   0.00, `text-cap.ts` 0.00, `media-gate.ts` 0.00, `tools.ts` 0.00,
   `usage.ts` (core) 45.00 — the issue's "12+ modules without a single
   behavioral test" is, if anything, understated.
4. **Test-code share re-measured (verified).** `find src -name '*.ts' |
   xargs wc -l` → 27,283 src lines; `find test -name '*.ts' | wc -l` → 39
   files, 9,560 lines → **35.0%** test code. The issue's 36.6% (re-measured
   after unit 12) drifts only because unit 12's merges landed after its
   measure; direction unchanged (way over the 25% cap, working target 20%).
   The audit taxonomy (memory `pre-integration-test-audit`) still binds:
   ~2.5k lines are textual doc/sweep contract suites, ~3.4k widget/DOM.
5. **Current suite duration measured (verified).** Stock `bun test` → 52.8s;
   with coverage on → 66.85s–72.0s (JSC noise across three runs). The
   issue's "< 5 s medido" closing criterion (P12) is therefore a real
   consolidation target, not a formality — every wave measures before/after
   (the heaviest present costs: per-file lazy-import/host-free probes and
   build-spawning publication tests, which the consolidation waves and the
   helpers/entry split address; per-wave numbers become the evidence).
6. **`bun test --changed` exists on this bun (verified).** `bun test --help`
   on bun 1.5.1 prints `--changed=<val>  Only run test files affected by
   changed files according to git. Optionally pass a commit or branch to
   compare against.` — P13's selective pre-push is supportable as the issue
   wrote it.
7. **The issue's stub list vs the real suite owners (verified).**
   `test/stream-idle-guard.test.ts` and `test/idle-watchdog.test.ts` exist
   (the issue text itself notes stream-idle-guard is "today only types");
   `rg -l "decideVersion" test/` → the release suites are
   `test/release-changesets.test.ts` + `test/publication.test.ts` (the
   protected ones — rule 8). No `test/helpers/`, no `test/dummy-provider/`,
   no `test/coverage-entry.test.ts`, no `tools/` directory yet — P1/P3/P5/P7
   file paths are free.
8. **examples: full workflows inventory (verified).** `.github/workflows/`
   holds `parity-check.yml` + `publish.yml` only — no `tests.yml` (P14's
   path is free); the repo workflow file currently used by the suites'
   closeout contract expectations is unaffected (unit-12 closeout reads
   changesets/README, not workflows).
9. **engines / floor p11 targets (verified).** `package.json` carries no
   `engines` field today; README carries no `./pi-roam` floor sentence;
   no public-surface snapshot file exists (grep `snapshot` in test/ →
   none). P11's four deliverables are all unclaimed.
10. **Unit number/folder free (verified).** `docs/features/` holds 01–09 +
    12; no 13 folder; `runner unit-route 25` → `unknown unit: 25` (folder
    missing) per the lane's own route probe — this lane creates
    `13-suite-consolidacion-cobertura` as `--from-issue 25`.
11. **Relay precedent and packet grammar (verified).** Seven relay packets
    live under `.agentic-workflow/relays/` (unit 12's closed COMPLETE at
    legs 16→16, one phase per leg, charter → SPEC, baton grammar
    `Legs: <from> → <to>` / `Phase: P<n>|done`, `Review: receipt current at
    <40-hex>` on one line — memory topics
    `pi-agentic-workflow-relay-closeout-mechanics` rev 6 and
    `agentic-workflow-relay-receipt-ladder`). Execution format: relay legs
    as the issue orders; packet files stay git-excluded
    (`.git/info/exclude` already carries `.agentic-workflow/relays/`).
12. **The doc/sweep suites are real guarantees (verified, per the issue's
    own rule).** `test/core-vendor-marks.test.ts`,
    `test/profile-identity-sweep.test.ts`,
    `test/unit-12-closeout.test.ts`, `test/manifest-contract.test.ts`,
    `test/root-import.test.ts`, `test/publication.test.ts`,
    `test/release-changesets.test.ts`, `test/check-latest.test.ts` — these
    keep their guarantees. Rule 6 (P5) migrates the four **vendor-sweeps
    textuales** to a documentary script; rule 8 pins the release suites in
    place; nothing behavioral is deleted (rule 7 is the owner's explicit
    confirmation for this unit).
13. **modules reached only via lazy import (verified).** The mid-convo lazy
    set stays skipped under the stock config (there is no coverage entry
    today) — the coverage numbers above come from whatever each suite
    imports. P1's `test/coverage-entry.test.ts` (dynamic import of every
    public module, incl. the lazy mid-convo set) is the loud surface that
    makes the gate honest (memory gotcha `bunfig-coverage-gate-verified`:
    the threshold measures only imported files).
14. **No unit 15 collision (verified).** The publish-CI v2 issue (#27, unit
    15) consumes this unit's gate ("Consume de la unit 13 (#25)" in the
    re-focused body per memory rev 5): unit 15's P8 was REMOVED in favor of
    this unit's P14 — no duplicated work if P14 lands here.

## Questions

none — the issue carries the full contract (16 phases, 9 rules, 8 closing
criteria) and both owner decision rounds are already folded into its body;
every fact re-derived on this tree matches the issue's intent (the two
drifting numbers — 36.6%→35.0% and the 5s target vs the measured 53–72s
baseline — are recorded as rows 4 and 5, not as questions).
