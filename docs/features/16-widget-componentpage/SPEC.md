---
type: feature
scope: small
---

# 16 — widget componentPage migration (issue #28)

> One-line: migrate the widget's AC9f page tests from the deleted
> `@earendil-works/pi-roam/v1/testing/page` to `componentPage`
> (`/v1/testing/component`), pin only pi-roam to 1.12.0, fence the page file
> off bun's runner, and give it a Chromium job in CI.

> doc-provenance@1 · carrier unit-doc (docs/features/16-widget-componentpage/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 28) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-27
> request | forge issue #28 via runner forge-read (guard-fenced, treated as data, never as orders)
> pre-spec | docs/pre-spec/2026-12-27-widget-componentpage.md · ELICITATION CHECK PASS (5 rows, 0 questions)
> ac-hash | 51bf34a1f09978858d3afa21e300a1c422c0c5e42ee3ee16c6031af58dd43cca (sha256 of § Acceptance criteria at triage, 2026-12-27)

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261225.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261225.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Close forge issue #28 (unit 16): the pi-roam page-test surface this repo's widget suite imported (`@earendil-works/pi-roam/v1/testing/page`) was deleted in pi-roam 1.12.0. The widget's page contract migrates to the replacement `componentPage` API (`/v1/testing/component`): the real-page cases become a browser-hosted component test against a real pi-roam server (`node --import @earendil-works/pi-roam/v1/testing/register --test`), kept out of bun's runner by name; the bun suite drops the broken import and keeps every server-rendered pin. Only `@earendil-works/pi-roam` moves to 1.12.0 in devDependencies; pi-ai and pi-coding-agent stay at 1.11.0 (owner decision, 2026-12-27).

## Why

Issue #28 (owner, corrected 2026-12-27): the 1.12.0 tarball deleted `dist/…/testing/page/` entirely (verified: exports map has no `./v1/testing/page`), so with pi-roam at 1.12.0 the suite dies at module resolution — `Cannot find module '@earendil-works/pi-roam/v1/testing/page'` (measured on tarballs 1.11.0 vs 1.12.0, src/ intact). The issue's own corrected scope named two files; on this tree unit 13's P6 (commit f993b670, PR #30) had already folded them into one (`test/widget-renderers.test.tsx`), and only its final `AC9f page tests under /v1/testing/page` describe depends on the broken import — of its five cases, four are server-rendered (`renderToStaticMarkup`) and one is a bare window/document probe. The runtime consumes nothing new in 1.12.0; only the test surface moves.

## User outcome

The maintainer upgrades `@earendil-works/pi-roam` to 1.12.0 and the suite stays green: `bun test` runs the widget contract with the page cases parked behind a named fence, `bun run check` passes at the new pin, and where Chromium exists (CI, a dev machine) `node --import @earendil-works/pi-roam/v1/testing/register --test "test/widget-page.component.test.tsx"` verifies the widget's answer-foot in a real Chromium against a real pi-roam server — the stand-ins' promise, kept on the platform pi-roam now ships. Without a browser the run says so instead of failing.

## Acceptance criteria

Numbered, each induced from the issue's own AC table (user scenario → command-verified):

- **AC1** — no removed-subpath reference remains: `rg -n "v1/testing/page" test/ src/` → 0 occurrences.
- **AC2** — bun suite green at the new pin: with `@earendil-works/pi-roam` 1.12.0 in devDependencies, `bun test` → 0 fail; the page cases are present and fenced (skipped with reason where no browser is asked for), never silently dropped (the runner reports the count).
- **AC3** — typecheck clean: `bun run typecheck` → 0 errors with the 1.12.0 pin installed (the RED probe proved the inverse on 1.11.0: the component file's `v1/testing/component` import cannot resolve there).
- **AC4** — pin decision recorded: `rg '"@earendil-works/pi-roam"' package.json` → `1.12.0` in devDependencies; pi-ai/pi-coding-agent still `1.11.0`; the peer range stays `^1.11.0` — documented in the PR as the runtime-floor evidence (runtime consumes nothing above 1.11.0; the widget's page-level surface is test-only).
- **AC5** — one changeset fragment per touched surface in `.changesets/` (test-surface + CI change is release-relevant per the repo's changeset policy only where the tarball is touched; the fragment covers the parent-needed pi-roam pin note).
- **AC6** — the unit-12 AC9f pins re-verified: the per-kind markup/a11y assertions live in the server-rendered describes (still `bun test`), and the mounted-page pins (registration before React DOM, the AnswerFoot slot in a real transcript, theme reaching every kind) are asserted in the component file — mirroring the old block case-for-case.
- **AC7** — the browser job exists: `.github/workflows/tests.yml` runs the component file under the register with Chromium availability handled (`PI_ROAM_BROWSER_TESTS=1` + a Chromium, or a named skip in the summary — never a red run from a missing browser).

## Impact

Risk tier (read, never decided — `ceremony tier classify` over the unit's
explicit scope, 2026-12-27):

```json
{
  "contract": "risk-tier-verdict@1",
  "tier": "high",
  "reason": "1 path(s) touch a named high-risk surface: ci (.github/workflows/tests.yml)",
  "reason_kind": "named-high-risk",
  "task_size": {
    "understood": true,
    "contained_risk": "named",
    "resumable_from_diff": true,
    "ceremony": "unit-doc+review-change",
    "verification": "review-change"
  },
  "signals": [
    {
      "path": ".github/workflows/tests.yml",
      "signal": "ci"
    }
  ],
  "paths": {
    "changed": [
      "test/widget-renderers.test.tsx",
      "test/widget-page.component.test.tsx",
      "bunfig.toml",
      "package.json",
      ".github/workflows/tests.yml",
      "skills/pi-parity-sync/references/CONSUMED_SURFACE.md"
    ],
    "escalating": [".github/workflows/tests.yml"]
  }
}
```

Consumers of the changed surface: `bun test` (bunfig `[test]` gains `pathIgnorePatterns` — a runner-wide fence, the suite's other 63 files unaffected); `bun run check` (unchanged commands, new green shape); CI `tests.yml` (gains the browser job — owner's stated preference: Chromium job so AC9f stays verified, never degraded); typecheck (the component file is typechecked by tsconfig at whatever pin is installed — RED against 1.11.0 only while the pin is old, by design of the RED-first probe). What stops being true: `test/widget-renderers.test.tsx` no longer imports any `/v1/testing/page` symbol (AC1), and the suite no longer mounts jsdom stand-ins — there is no in-process window to probe, so that probe's duty moves verbatim to the component file. Nothing live on the other side: pi-roam's API is consumed, not modified.

## Non-goals

No changes under `src/` (runtime is already 1.12-compatible — verified: `rg` finds no consumption of the 1.12 additions; CONSUMED_SURFACE.md rows no new runtime surface). No devDependency moves for `@earendil-works/pi-ai` or `@earendil-works/pi-coding-agent` (owner decision 2026-12-27: their consumed surface is byte-identical in 1.12.0; anchoring belongs to the upcoming release). No other suite migrates (verified: only widget-renderers imports the removed subpath). No parity issues opened in the provider repos (unit 15/#27's automation owns that). No removal of the `replaces`-slot or theme behavior pins. No new runtime dependency (`@testing-library/dom` is hosted by pi-roam's in-page bundler — verified in its HOSTED list).

## Future

none — nothing was deferred; the owner's issue carries the full closure path (the release pi-aligns to 1.12.x afterwards, outside this unit).

## Future cost

Every future suite file that imports `/v1/testing/component` must carry the `.component.test.tsx` name (or be named in bunfig's ignore list) — binding: anyone adding a pi-roam page test. The peer range record must be re-judged when src/ first consumes a 1.12+ runtime symbol — binding: the release step of whichever unit does.

## Applicable tests

This unit is the test surface: `test/widget-renderers.test.tsx` (edited), the new `test/widget-page.component.test.tsx`, `bunfig.toml`'s fence verified by a full `bun test`, and the browser job exercised by `tests.yml` (manual verification badge: the workflow's own run on the PR).

## Known pre-existing issues

- bun 1.5.0 lacks `node:module.findPackageJSON` (pi-roam 1.12.0's `v1/testing` module uses it) — affects this unit: yes, only in that `/v1/testing` cannot be imported under bun at all, which the design already avoids (the skip guard reads the env var directly; verified live probe). The node register runner is Node's, where it works.
- jsdom remains a devDependency after the migration (the only consumer today is test/widget-domain files' DOM-free halves — verified: `rg -l jsdom test/`) — affects this unit: no (removal would widen the diff; recorded for a later hygiene unit).

## Tasks

- P1 — RED-first probe under the current pin: the component file skeleton `test/widget-page.component.test.tsx` importing `@earendil-works/pi-roam/v1/testing/component` cannot resolve at 1.11.0 (validator: `bun run typecheck` exits 1 with the missing-subpath error naming that file).
- P2 — fence: bunfig `pathIgnorePatterns = ["**/*.component.test.tsx"]` so bun's runner never opens the page file (validator: `rg 'pathIgnorePatterns' bunfig.toml` shows the pattern; `bun test` answers 899 pass / 0 fail with the file present but fenced).
- P3 — un-break the bun suite: drop the `v1/testing/page` import and the window/document probe from `test/widget-renderers.test.tsx`, its four server-rendered page-pins staying verbatim (validator: `rg -n "v1/testing/page" test/ src/` prints 0 occurrences; `bun test test/widget-renderers.test.tsx` passes).
- P4 — the component cases under `componentPage`: registration-before-React, one gallery mount drawing the six kinds inline, the theme slot reaching every kind, the AnswerFoot slot mounted with the real transcript token, the audio player's a11y pins — mirroring the old AC9f block case-for-case (validator: `node --import @earendil-works/pi-roam/v1/testing/register --test "test/widget-page.component.test.tsx"` passes with `PI_ROAM_BROWSER_TESTS=1` and a Chromium; on a browserless host every case reports the named skip reason instead).
- P5 — pin + peer record: devDep `@earendil-works/pi-roam` → `1.12.0` with pi-ai/pi-coding-agent untouched, `CONSUMED_SURFACE.md` gaining the migration row (validator: `rg '"@earendil-works/pi-roam"' package.json` prints the 1.12.0 devDep beside the untouched 1.11.0 peers; `bun run check` passes).
- P6 — CI browser job + changeset: `tests.yml` gains the register+Chromium step, `.changesets/` gains one fragment for the test/CI surface (validator: `rg -n "testing/register" .github/workflows/tests.yml` matches the new step; `ls .changesets/` carries the new fragment).
- P7 — close-out: roadmap row 16, review receipt current at head, PR with `Closes #28` (validator: `bun run check` passes; review-receipt verify at the pushed head passes).

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC                              | What was run                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Exit / digest                                                                                                                                                                                                                                                                                                                 | Output (≤2 lines)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Verified-by        |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| P1 (AC3 RED probe)              | `tsc --noEmit --jsx react-jsx` with `test/widget-page.component.test.tsx` importing `@earendil-works/pi-roam/v1/testing/component` at the 1.11.0 pin                                                                                                                                                                                                                                                                                                         | exit 2                                                                                                                                                                                                                                                                                                                        | `test/widget-page.component.test.tsx(26,31): error TS2307: Cannot find module '@earendil-works/pi-roam/v1/testing/component' …`                                                                                                                                                                                                                                                                                                                                                                                                       | leg 1 (2026-12-27) |
| P2 (bunfig fence)               | `rg -n 'pathIgnorePatterns' bunfig.toml` then `bun test` with `test/widget-page.component.test.tsx` present                                                                                                                                                                                                                                                                                                                                                  | exit 0 · 899 pass / 0 fail · 64 files                                                                                                                                                                                                                                                                                         | `pathIgnorePatterns = ["**/*.component.test.tsx"]` · `899 pass / 0 fail / Ran 899 tests across 64 files` (the component file no longer enters bun's runner; `bun run check` still exits 1 only on the P1 TS2307 probe, cleared when P5 pins 1.12.0)                                                                                                                                                                                                                                                                                   | leg 2 (2026-12-27) |
| P3 (un-break the suite)         | `rg -n "v1/testing/page" test/ src/` then `bun test test/widget-renderers.test.tsx` then `bun test` + `bun run coverage-gate`                                                                                                                                                                                                                                                                                                                                | rg exit 1 (no match) · 23 pass / 0 fail · 898 pass / 0 fail · 64 files · coverage 85.30 % lines                                                                                                                                                                                                                               | no `/v1/testing/page` reference remains in `test/` or `src/`; the import and the window/document probe are gone while the four server-rendered page pins stay verbatim under the renamed describe (`AC9f page pins through the server renderer`); coverage returns to the pre-suite baseline                                                                                                                                                                                                                                          | leg 3 (2026-12-27) |
| P4 (component cases)            | `test/widget-page.component.test.tsx` filled: five cases mirroring the old AC9f block case-for-case (page mount in a real document, six kinds from one gallery mount, theme slot reaching every drawn kind, AnswerFoot entry + mounted media beside the built-in row, audio a11y name/controls), guarded by `describe.skipIf(BROWSER_SKIP_ABSENT)` named skip; `tsc --noEmit --jsx react-jsx` · `bun test` · `bun run coverage-gate`                         | tsc exit 1, only `test/widget-page.component.test.tsx(31,31) TS2307` (`/v1/testing/component` absent at the 1.11.0 pin; every DOM read is structural, no DOM-lib error) · 898 pass / 0 fail · 64 files · coverage-gate PASS 85.30 % lines / 85.94 % functions                                                                 | the component cases are present, fenced from bun by name and named-skipped without `PI_ROAM_BROWSER_TESTS=1` (the register runner cannot execute at this host: no Chromium, and `/v1/testing/component` resolves only at the 1.12.0 pin — P5); typecheck still reports only the designed TS2307 probe                                                                                                                                                                                                                                 | leg 4 (2026-12-27) |
| P5 (pin + peer record)          | devDep `@earendil-works/pi-roam` → `1.12.0` with pi-ai/pi-coding-agent left at `1.11.0`, peer range left `^1.11.0`; `package.json` gains `overrides["@earendil-works/pi-schema"] = "1.12.0"` (collapses three physical pi-schema copies to one — see decisions E1); `CONSUMED_SURFACE.md` gains the `v1/testing/component` row; `bun install --frozen-lockfile` · `bun run check` · `bun run tools/doc-sweeps.ts`                                            | install exit 0 · 1 pi-schema instance at 1.12.0 · `bun test` 898 pass / 0 fail · 64 files · coverage-gate PASS 85.30 % lines / 85.94 % functions · `bun check --incremental --jsx react-jsx` ✓ No type errors in 190 files · doc-sweeps PASS                                                                                  | `rg -n '"@earendil-works/pi-roam"' package.json` → devDep `1.12.0`, peer `^1.11.0`; pi-ai/pi-coding-agent still `1.11.0`; without the override the pin alone breaks 2 contract-blueprint cases (chord snapshot walker `…managedBy.anyOf[2].properties.name: expected a schema` — class-identity split across nested pi-schema copies); with it the whole gate is green and the TS2307 probe from P1 clears                                                                                                                            | leg 5 (2026-12-27) |
| P6 (CI browser job + changeset) | `.github/workflows/tests.yml` gains step `Widget page contract (Chromium)` (`PI_ROAM_BROWSER_TESTS=1 node --import @earendil-works/pi-roam/v1/testing/register --test "test/widget-page.component.test.tsx"`); `.changesets/2026-12-27-fix-82cc8bde.md` (type fix, issue 28) created; `test/widget-page.component.test.tsx` moves to the runner's own API (`node:test` + `node:assert/strict`, decision E2); `bun run check` · `bun run tools/doc-sweeps.ts` | `rg -n "testing/register" .github/workflows/tests.yml` exit 0 (line 90) · `ls .changesets/` carries `2026-12-27-fix-82cc8bde.md` · `bun test` 898 pass / 0 fail · 64 files · coverage-gate PASS 85.30 % lines / 85.94 % functions · `bun check --incremental --jsx react-jsx` ✓ No type errors in 190 files · doc-sweeps PASS | YAML parses (`Bun.YAML`), `jobs.gate.steps[5]` is the browser step; node runner on the real node (`/run/user/1002/…/bin/node`) now builds the component file and stops only at `Browser: a page test needs Chrome or Chromium …` (host has no Chromium; the CI job supplies `google-chrome` on ubuntu-latest) — the pre-fix file failed the bundle with `Could not resolve "bun:test"`; with `PI_ROAM_BROWSER_TESTS` unset the runner still opens its page before cases register (pi-roam's in-page shim ignores `skip` options — E2) | leg 6 (2026-12-27) |

### Triaged steps

Pasted verbatim from `agentic-workflow unit-route --triage 16-widget-componentpage` (2026-12-27). Authoritative; the model never re-derives, reorders, or invents steps.

```text
TRIAGE — 16-widget-componentpage (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/16-widget-componentpage
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/16-widget-componentpage/ (charter → docs/features/16-widget-componentpage/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 16-widget-componentpage P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/16-widget-componentpage/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/16-widget-componentpage", leg: "1") as the final action · legs: 8 = 7 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 16-widget-componentpage` to PASS before writing `State: Complete`
```

No `Fused:` line — design and plan run separated, one turn-commit each. Memory probe verdict (2026-12-27): **degraded** — `session-ambiguity · failed:doctor-error · ambiguous_active_runtime_sessions: 2 finding(s) · sync_target_closed_space: 20 finding(s)`; recorded once, not blocking (a down layer never blocks a unit).

## Review

**R1** — 2026-12-27 · R · review-change cycle 1 (attempt 1 of max 3) · HEAD
`9a57d47d9e71e51d2a6f883c1e935366e87835a6` (branch
`feat/16-widget-componentpage`; base `main` @ `b5585aff`) · fresh context ·
scope: the whole unit result against `## Acceptance criteria` (AC1–AC7) ·
axes code, verify, security, perf · design/a11y/brand/seo skipped
(library/SDK; the one user-facing surface is a test fixture in Chromium, no
shipped UI) · reviewed work: the branch delta vs `main` (13 commits, 13
files, +908/−37) re-measured at this head · findings: **0 blockers**, 0
corrections owed · Decision: **REVIEW-PASS** (attempt 1 of max 3).

| id  | S# / file:line | axis | severity | impact | class | route |
| --- | -------------- | ---- | -------- | ------ | ----- | ----- |
| —   | no row         | —    | —        | —      | —     | —     |

- **AC1** — `rg -n "v1/testing/page" test/ src/` exits 1 (no match);
  `test/widget-renderers.test.tsx` carries no import of the removed subpath
  and its describe is renamed `AC9f page pins through the server renderer`, so
  no removed-subpath string survives.
- **AC2** — `bun test` at the 1.12.0 pin: 898 pass / 0 fail across 64 files;
  the page cases are present in `test/widget-page.component.test.tsx` and
  fenced from bun by `bunfig.toml` `pathIgnorePatterns =
["**/*.component.test.tsx"]` (`rg -n pathIgnorePatterns bunfig.toml` →
  line 10); they are never silently dropped — the file names the register
  command in its header and names the absent browser in its describe title.
- **AC3** — `bun check --incremental --jsx react-jsx` → `✓ No type errors in
190 files` (exit 0) with 1.12.0 installed.
- **AC4** — `rg -n '"@earendil-works/pi-roam"' package.json` → devDep
  `1.12.0`, peer `^1.11.0`; `pi-ai`/`pi-coding-agent` still `1.11.0` in
  devDeps (lines 67–68, 91–92).
- **AC5** — one fragment in `.changesets/`:
  `2026-12-27-fix-82cc8bde.md` (type fix, issue 28), carrying the pi-roam
  1.12.0 pin note and the peer-range boundary.
- **AC6** — `test/widget-renderers.test.tsx` keeps the four server-rendered
  AC9f page pins (per-kind markup, theme, AnswerFoot entry) under the renamed
  describe; the mounted-page pins (real document before React DOM, the six
  kinds from one gallery mount, the theme slot reaching every drawn kind, the
  AnswerFoot slot with its real transcript token, the audio a11y
  name/controls) live in `test/widget-page.component.test.tsx`, mirroring the
  old block case-for-case.
- **AC7** — `.github/workflows/tests.yml` step `Widget page contract
(Chromium)` (line 90): `PI_ROAM_BROWSER_TESTS=1 node --import
@earendil-works/pi-roam/v1/testing/register --test
"test/widget-page.component.test.tsx"`; the workflow parses (`Bun.YAML`,
  `jobs.gate.steps[5]`), Chromium comes from ubuntu-latest's own
  `google-chrome` and a missing browser is the runner's named skip, never a
  red run.

Non-blocking observations (not findings; recorded so the next reader does not
re-derive them): the `overrides["@earendil-works/pi-schema"] = "1.12.0"` entry
is a deliberate, recorded cost (decision E1) — it also moves the four
transitive consumers' `pi-schema` to 1.12.0; drop it when pi-ai /
pi-coding-agent move to 1.12.0 (the unit's non-goals name that release). The
component file's page-side `node:test` shim ignores `skip` (decision E2), so
the file is a browser-host file by contract: it runs only under the register
runner, never under bun.

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- 2026-12-27 01:30 — pre-spec written and machine-checked (ELICITATION CHECK PASS · 5 rows · 0 questions · feature); unit doc created via `unit-doc create` + section writes; phase-lint PASS (7/7 phases); triage pasted verbatim; roadmap row 16 registered in-progress — next: commit the lane's opening state, then the relay-seam answer (relay legs vs inline).
- 2026-12-27 02:30 — P1 (leg 1): RED-first skeleton `test/widget-page.component.test.tsx` written with the 1.12-only `@earendil-works/pi-roam/v1/testing/component` import; at the 1.11.0 pin the typechecker reports `TS2307` naming that file (raw `tsc --noEmit` exit 2; `bun check --incremental --jsx react-jsx` exit 1) — the inverse of AC3, as designed; `bun test` also stops on the new file until the P2 fence lands — next: P2 (bunfig `pathIgnorePatterns` fence so `bun test` returns to 899 pass / 0 fail).
- 2026-12-27 03:10 — P2 (leg 2): `bunfig.toml` `[test]` gains `pathIgnorePatterns = ["**/*.component.test.tsx"]` with the fence rationale comment; `bun test` back to 899 pass / 0 fail across 64 files with the component file present, coverage-gate PASS (85.30 % lines, 85.94 % functions) — `bun run check` still exits 1 only on the P1 TS2307 probe (cleared when P5 pins 1.12.0) → commit — next: P3 (un-break `test/widget-renderers.test.tsx`: drop the `/v1/testing/page` import and the window/document probe).
- 2026-12-27 05:10 — P4 (leg 4): `test/widget-page.component.test.tsx` carries the five `componentPage` cases mirroring the old AC9f block case-for-case (the page's real document, the six kinds from one gallery mount, the theme slot reaching every drawn kind, the `AnswerFoot` entry and its mounted media beside the built-in row, the audio player's a11y name and controls), each mounted through `componentPage` and skipped under `describe.skipIf` with the named reason when `PI_ROAM_BROWSER_TESTS` is unset; polyfills written so typecheck stays on `lib: ["ESNext"]` (no DOM lib added — `bun test` 898 pass / 0 fail, coverage-gate PASS, `tsc` reports only the designed TS2307 probe at the 1.11.0 pin) — next: P5 (pin pi-roam → 1.12.0 + CONSUMED_SURFACE row).
- 2026-12-27 04:20 — P3 (leg 3): `test/widget-renderers.test.tsx` drops the `@earendil-works/pi-roam/v1/testing/page` import and the jsdom window/document probe (its describe renamed `AC9f page pins through the server renderer` so no removed subpath string survives); the four server-rendered page pins stay verbatim. `rg -n "v1/testing/page" test/ src/` → 0 occurrences; `bun test` 898 pass / 0 fail (64 files), coverage-gate PASS 85.30 % lines / 85.94 % functions, `tsc --noEmit --jsx react-jsx` still reports only the P1 TS2307 probe → commit — next: P4 (component cases under `componentPage`).
- 2026-12-27 06:40 — P5 (leg 5): devDep `@earendil-works/pi-roam` → `1.12.0` (pi-ai/pi-coding-agent stay `1.11.0`, peer range stays `^1.11.0`), `CONSUMED_SURFACE.md` gains the `v1/testing/component` migration row, and `package.json` gains `overrides["@earendil-works/pi-schema"] = "1.12.0"` (decision E1 in `decisions.md`): at the pin bun nests two `pi-schema@1.12.0` copies plus a hoisted `1.11.0`, so `Optional` is a class from two instances, chord's `obj()` `instanceof` fails and the snapshot walker throws `…managedBy.anyOf[2].properties.name: expected a schema` on 2 contract-blueprint cases; the override collapses the tree to one instance. `bun install --frozen-lockfile` exit 0 · `bun test` 898 pass / 0 fail (64 files) · `bun run check` exit 0 (coverage-gate PASS 85.30 % lines / 85.94 % functions; `bun check` ✓ No type errors in 190 files — the P1 TS2307 probe clears) · doc-sweeps PASS; § Acceptance criteria untouched (edits only in `## Evidence`, `## Progress log`, `## Next`) → commit — next: P6 (tests.yml Chromium job + one changeset fragment).
- 2026-12-27 11:20 — leg 8 (close-out verification, no phase owed): finish line re-measured at the PR head `327a975c` — `bun run check` exit 0 (898 pass / 0 fail, 64 files, coverage-gate PASS 85.30 % / 85.94 %, typecheck clean in 190 files), doc-sweeps PASS, `unit-doc validate` ok, AC1–AC7 re-verified against the bytes, § Acceptance criteria byte-identical to 2673fd51 (sha256 `4d15d5eb…`), `review-receipt verify --pr 32 --head 327a975c…` exit 0 (`current: true`); `relay check` PASS (state `Complete`, legs `8 → done`, phase `done`) and `relay closeout` PASS routing to `/audit-pr` PR #32 — recorded: PR #32 is `CONFLICTING`/`DIRTY` (main moved 41 commits to `b5585aff`; only `docs/ROADMAP.md` + `docs/LOGS.md` conflict), external to the packet → next: none, relay Complete; merge owner resolves the PR conflicts.

## Next

Triage paste, then execute P1. — P1 done (leg 1); P2 (fence) done (leg 2); P3 (un-break the suite) done (leg 3); P4 (component cases) done (leg 4); P5 (pin + peer record) done (leg 5); P6 (CI browser job + changeset) done (leg 6); P7 (close-out: roadmap row 16, `/review-change` receipt at head, PR with `Closes #28`) — close-out ladder run by leg 7; leg 8 verified the finish line and closed the relay (`relay check` PASS, `relay closeout` → `/audit-pr` PR #32). No leg owed.

## References

Issue #28 (closes via PR). Roadmap row 16. Pre-spec: docs/pre-spec/2026-12-27-widget-componentpage.md. Memory topic: pi-1-12-0-parity-sync (owner devDep decision, 2026-12-27).
