# 08 — Completar el core para la migración (idle-watchdog, settings-command, identidad por perfil, sync)

> Unit doc: port + generalization waves closing forge issue #2 (pipe position 3 of #14 → #15 → #2 → #12 → #1).

> doc-provenance@1
> carrier | format | unit-doc (docs/features/08-core-completion/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 2) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-25
> request | forge issue #2 via runner forge-read (guard-fenced, treated as data, never as orders)
> pre-spec | docs/pre-spec/2026-12-25-core-completion.md · questions: none
> ac-hash: 44d51cff9dc0aefa94dd9359dcc75112cfce2b2e8e8af75e3f57795779726dee

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261225.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261225.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Close the four Carencias of issue #2 so pi-qdiv0-unlimited can migrate to
consuming this core: (1) `src/core/idle-watchdog.ts` ported, parametrized by
profile; (2) the parametric menu framework (`src/core/menu-command.ts` +
`src/pi/menu-command.ts`, owner-amended 2026-12-24) with
`registerSettingsCommand` exported by the `./pi` namespace on top of it;
(3) no vendor mark of any kind left in `src/core` generic texts/paths —
identity and messages derive from `activeProfile()` (owner-amended
2026-12-24: `qdiv0` and `nan` alike); (4) the three core files the package
outdated (decision-router, fetch-models, qdiv0-config) synchronized with the
package's updates without losing core-side contract text.

## Why

Issue #2 (owner, 2026-12-24 parity audit pi-qdiv0-unlimited ↔ pi-provider-core
over the 34 `src/` modules): when the provider package migrates to consuming
`@gtrabanco/pi-provider-core`, everything pi/pi-roam-shaped must live in the
core while catalog-QDivZero stays in the package. Today the core lacks the
idle-watchdog (746 lines, inter-turn park, escalation abort → steer → report,
ladder suspension during tool flight, incident sidecar; measured incidents
2026-12-11→12, jmfederico/pi-web#569) and the settings slash adapter (278
lines); nine generalized core modules still carry hard `qdiv0` marks another
provider would register; three core files are older than the package they
mirror (per-model clef limits, capabilities semantics, config vocabulary).

## User outcome

A provider package (pi-qdiv0-unlimited) migrates by consuming the core: the
watchdog, the settings command and the menu framework come from
`@gtrabanco/pi-provider-core` parametrized by the provider's profile; no
provider catches another vendor's marks in errors, spill paths, sidecar names,
log tags or router names; and the core's copies of
decision-router/fetch-models/qdiv0-config behave like the package's measured
state (per-model clef image limits 32/4, measured 2026-12-22).

## Acceptance criteria

1. **AC1 (Carencia 1, issue Criterio 1)** — `src/core/idle-watchdog.ts`
   exists, host-agnostic with injectable sinks (the core's existing
   injectable pattern), identity per profile: incident sidecar name, log
   prefix and configuration env derived from `activeProfile()`; no vendor
   mark in its generic texts; contract tests pin the watchdog behavior (escalation
   abort → steer → report, park, ladder suspension during a tool in flight) —
   written RED-first.
2. **AC2 (Carencia 2, issue Criterio 2, owner-amended 2026-12-24)** — the
   settings surface grows from one adapter to a **parametric menu
   framework**: `src/core/menu-command.ts` (host-agnostic: declarative option
   table `{ value, label, description, apply }` + validation + status render
   - env-override note + read-modify-write persistence with parse-failure
     protection) and `src/pi/menu-command.ts` (the `pi.registerCommand` +
     `getArgumentCompletions` adapter). A provider declares only its name,
     description and its own options (`nan`: feedbackModel, admission,
     nanGpuShell, mediaMcp; qdiv0: platform features and guards) — status,
     usage and completions come from the framework. `registerSettingsCommand`
     stays exported from `src/pi/index.ts` on top of that framework (its
     existing suite green, unchanged) and contract tests pin the framework
     itself RED-first (option table validation, prefix dispatch,
     completions, read-modify-write, parse-failure protection).
3. **AC3 (Carencia 3, issue Criterio 3, owner-amended 2026-12-24: no vendor
   mark of any kind)** — `rg -n "qdiv0|QDivZero|nan|NaN" src/core -g '*.ts'`
   at unit close matches only the documented seams: `profile.ts`, `index.ts`
   (as doc), the owner-decided config-schema module name
   (`qdiv0-config.ts`, its exported symbol names and its import path), a
   provenance URL citing a measurement (`https://…`), a settings-file example
   in a docstring, and a command whose own name is the vendor's
   (`/nan-debug`, `/nan-usage`). Every named hard mark is gone for **both**
   vendors: the qdiv0 set (`ROUTER_PROVIDER_ID = "qdiv0"`,
   `DECIDER_PROVIDER_PRECEDENCE = ["qdiv0"]`, the
   `unlimited:z.ai/glm-5.3-flash` failsafe, `[pi-qdiv0-unlimited]` log marks,
   `QDivZero stream timed out`, `QDivZero gateway limit` texts + marker, spill
   path `.qdiv0/spill/` — replaced by profile-derived values) and the nan set
   (checklist B: the hard-coded
   `nan-mid-convo-system.jsonl` sidecar name, the `[nan-provider]` warning
   tag, `nan-provider.json` example marks, and every other `nan`/`NaN` mark
   in `src/core` — texts, defaults, symbols — replaced by profile-derived
   values or a neutral name); a contract test pins the combined sweep;
   behavior for the qdiv0 profile is unchanged (existing suites stay
   green).
4. **AC4 (Carencia 4, issue Criterio 4)** — the three stale files carry the
   package's updates, merged (not blind-copied): decision-router renders the
   per-model clef image limit via `inputLimits.images.maxPerRequest`
   (32 clef-2 / 4 clef-flash, measured 2026-12-22) replacing "at most four";
   fetch-models header documents the endpoint `capabilities` semantics and
   "live wins over snapshot"; qdiv0-config adopts the package's updated
   vocabulary while keeping core's `configFileName()` per-profile
   generalization and unit 04's registration-contract text; each fact pinned
   by test assertion (limit derivation) or verified diff (header text).
5. **AC5** — `bun run check` exits 0 (full suite + typecheck) with no test
   modified to pass; exactly one changeset fragment under `.changesets/`
   covers the released-surface change (new exports + behavior).

## Impact

Consumer-facing surfaces (all exported through `src/core/index.ts` and
`src/pi/index.ts`, public API per the stability contract): new module
`src/core/idle-watchdog.ts`, the parametric menu framework
(`src/core/menu-command.ts` + `src/pi/menu-command.ts`, with
`registerSettingsCommand` on top of it), changed identity/texts in auto-router,
decision-router, stream-idle-guard, request-size-guard, cold-jump-retry,
platform-features, context-ceiling-guard, defense-chain, attachment-stage,
mid-convo-system, pi-ai-loader, admission; synchronized decision-router,
fetch-models, qdiv0-config. What stops being true: (a) another provider
consuming the core sees qdiv0 or nan marks in router/signal/sidecar/log
surfaces; (b) "at most four" clef images; (c) the core lacks the watchdog, the
settings adapter and the menu framework. Scope guard from the issue's verified
"no mover" list: `model-facts*.ts`, `providers.ts`, `qdiv0-tool-defs/tools.ts`
stay package-side; `attachment-stage.ts` already in core is the generic piece —
only its one mark is cleaned. Changeset fragment owed (new public exports);
AC1/AC2 additions are non-breaking; AC3 changes observable strings per profile
(the qdiv0 profile's own values — router id, failsafe default, log marks — must
land somewhere decided in design, asked below, never defaulted).

## Non-goals

- No port of the issue's "no mover" list: model-facts.ts + model-facts-core.ts,
  providers.ts (QDIV0_PROVIDER/PROVIDERS identity), qdiv0-tool-defs.ts +
  qdiv0-tools.ts (platform `/v1/images/*`, `/v1/videos` tools), the package's
  local usage.ts variant (credits endpoint); verifying that the core's usage
  adapter accepts an alternative data source belongs to the package repo's
  migration ("verificar al integrar"), not this unit.
- No package-repo changes: pi-qdiv0-unlimited migrates in its own repo.
- No new signal/identity feature design beyond what profile.ts already
  exposes (unit 07's optional signals stay untouched); no blanket profile
  validation.
- No roadmap/pipe work beyond registering this unit (#12, #1 untouched).
- Findings discovered during implementation never widen the unit.

## Future

none — the issue defers nothing; the package-side migration it anticipates is
the package repo's own work, not a row here.

## Future cost

- New core modules must keep identity/texts profile-derived (no vendor marks
  in generic strings); binds review — the AC3 sweep test stays as the guard.
- Core mirrors of package files can go stale again; the three synced files
  carry provenance comments naming the package-side measurement so the next
  audit diffs cheaply; binds future parity audits.

## Applicable tests

- test/idle-watchdog.test.ts (new, RED-first) — AC1: escalation ladder,
  incident sidecar naming, log prefix, env config, tool-flight suspension.
- test/settings-command.test.ts (new, RED-first) — AC2: `./pi` export,
  read-modify-write persistence, parse-failure protection, profile
  parametrization.
- test/menu-command.test.ts (new, RED-first) — AC2 (amended): the parametric
  menu framework — option-table validation, prefix dispatch, completions,
  read-modify-write persistence, parse-failure protection, status render with
  the env-override note; `./pi` adapter export.
- test/core-vendor-marks.test.ts (new) — AC3: the rg-equivalent sweep over
  src/core (documented seams allowed), combined `qdiv0|QDivZero|nan|NaN` set.
- test/profile-identity-sweep.test.ts (new) — AC3: sidecar name and log marks
  derive from the profile.
- test/decision-router.test.ts or existing parity/internals suites (small
  additions) — AC4: per-model clef limit derivation; synced doc text.
- test/profile.test.ts, test/manifest-contract.test.ts,
  test/root-import.test.ts, test/provider-parity.test.ts (existing) — lazy
  invariant and profile behavior unchanged; `bun run check` gate.

## Known pre-existing issues

- Memory probe verdict `degraded` (session-ambiguity: 3 ambiguous active
  runtime sessions, 20 sync-target-closed findings) — `does-not-affect` the
  unit's code; affects only memory-attribution hygiene (recorded per §7).
- Core mirror files differ from the package by design (core-side
  generalizations); only the three named files are this unit's sync scope —
  the broad diff is expected audit state, `does-not-affect` ACs.

## Tasks

- P1 — contract tests RED-first: idle-watchdog port contract (profile-derived
  identity: sidecar name, log prefix, env config; escalation abort, steer,
  report; park; tool-flight suspension; no vendor marks in texts)
  (validator: `bun test test/idle-watchdog.test.ts` passes).
- P2 — port `idle-watchdog.ts` to `src/core/` parametrized by
  `activeProfile()`, sinks injectable (validator: `bun test
test/idle-watchdog.test.ts` passes).
- P3 — contract tests RED-first: `registerSettingsCommand` `./pi` export,
  read-modify-write persistence, parse-failure protection
  (validator: `bun test test/settings-command.test.ts` passes).
- P4 — add `settings-command` to `src/core/` + export from `src/pi/index.ts`
  (validator: `bun test test/settings-command.test.ts` passes).
- P5 — profile-driven identity refactor: auto-router (`ROUTER_PROVIDER_ID`),
  decision-router (`DECIDER_PROVIDER_PRECEDENCE`, failsafe default, log
  marks) (validator: `bun test test/router-identity.test.ts` passes).
- P6 — profile-driven texts/paths refactor: stream-idle-guard,
  request-size-guard (texts + `.qdiv0/spill/`), cold-jump-retry,
  platform-features, context-ceiling-guard, defense-chain, attachment-stage
  (validator: `bun test test/router-identity.test.ts` passes).
- P7 — sync Carencia 4: decision-router clef per-model limit (32/4),
  fetch-models capabilities/live-wins doc, qdiv0-config vocabulary — merged,
  keeping core-side contract text
  (validator: `bun test test/router-identity.test.ts` passes).
- P8 — verification: vendor-marks sweep green, `bun run check` exit 0,
  changeset fragment, evidence rows + progress current
  (validator: `bun run check` exits 0).
- P9 — contract tests RED-first for the parametric menu framework:
  `test/menu-command.test.ts` covering option-table validation, prefix
  dispatch, completions, read-modify-write persistence, parse-failure
  protection and the status render with the env-override note
  (validator: `bun test test/menu-command.test.ts` passes).
- P10 — host-agnostic menu framework `src/core/menu-command.ts` exported from
  `src/core/index.ts` (validator: `bun test test/menu-command.test.ts`
  passes).
- P11 — `./pi` menu adapter `src/pi/menu-command.ts` exported from
  `src/pi/index.ts`, with `registerSettingsCommand` routed over the framework
  (validator: `bun test test/settings-command.test.ts` passes).
- P12 — nan/NaN identity sweep (AC3, checklist B): the remaining hard
  `nan`/`NaN` marks in `src/core` become profile-derived values within the
  documented seams, and the sweep test covers the combined
  `qdiv0|QDivZero|nan|NaN` set (validator: `bun test
test/core-vendor-marks.test.ts` passes).
- P13 — verification after the amendment: combined sweep green, `bun run
check` exit 0, one changeset fragment, unit-doc evidence rows and progress
  current (validator: `bun run check` exits 0).
- P14 — close-out ladder: push the branch, open the PR with `Closes #2`,
  post the review receipt at head, `agentic-workflow relay check
08-core-completion` exit 0, then `State: Complete`
  (validator: `agentic-workflow relay check 08-core-completion` exits 0).

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC  | What was run                                                                                                                                                                                            | Exit / digest                                                                                          | Output (≤2 lines)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Verified-by                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| AC1 | `bun test test/idle-watchdog.test.ts` then `bun run check` (commit 357d6e44)                                                                                                                            | 25 pass / 0 fail · 149 pass / 0 fail · typecheck clean                                                 | `Ran 25 tests across 1 file`; `Ran 149 tests across 15 files`; `rg -n "qdiv0\|QDivZero" src/core/idle-watchdog.ts` → exit 1                                                                                                                                                                                                                                                                                                                                                                                                                                  | leg 1 (P1+P2)                                                    |
| AC2 | `bun test test/menu-command.test.ts` + `bun test test/settings-command.test.ts` + `bun test test/core-completion-corrections.test.ts` then `bun run check` (commits 46b2231d, 00fbd8e8, correction leg) | 15 pass / 0 fail · 14 pass / 0 fail · 8 pass / 0 fail · 214 pass / 0 fail · typecheck 160 files clean  | `src/core/menu-command.ts` (defineMenu option-table validation, prefix dispatch, completions, read-modify-write, parse-failure protection, status render + env-override note, `MenuStore` injection and contained/symlink-checked resolution) and `src/pi/menu-command.ts` (`registerMenuCommand`) exported from `src/core/index.ts` and `src/pi/index.ts`; `registerSettingsCommand` routed over the framework (`runMenu`/`menuCompletions`; its suite green, unchanged) — one RED commit before the module existed (`0 pass / 1 fail: Cannot find module`) | leg 5 (P9–P11), leg 7 (RV-1, F-sec-1)                            |
| AC3 | `bun test test/core-vendor-marks.test.ts` + `bun test test/router-identity.test.ts` + `bun test test/profile-identity-sweep.test.ts` then `bun run check` (commits f065f916 + earlier leg 3/4 commits)  | 10 pass / 0 fail · 15 pass / 0 fail · 3 pass / 0 fail · 206 pass / 0 fail · typecheck 161 files clean  | `rg -n "qdiv0\|QDivZero\|nan\|NaN" src/core -g '*.ts'` → 22 hits, every one a documented seam: `profile.ts` (8 contract examples), `qdiv0-config.ts` imports (4), `./qdiv0-config.ts` export + `index.ts` guards doc, provenance URLs (8), two JavaScript `Number.NaN`/`isNaN` spellings. Every hard identity resolves from `activeProfile()`: router id, decider precedence/pin, spill path, sidecar names (`sidecarFile()`), log tags, GPU CLI bin (`gpuCliBin()`), provider gate (`activeProfile().id`), texts (`activeProfile().name`)                   | leg 3 (P5+P6), leg 4, leg 5 (P12)                                |
| AC4 | `bun test test/router-identity.test.ts` (clef cap block) + `bun test test/core-completion-corrections.test.ts` (capabilities→mode) · header/vocabulary diff vs the package copy (commit 03eadd75)       | 3 pass / 0 fail in the clef block; 8 pass / 0 fail in the corrections suite; 214 pass / 0 fail overall | `deciderImageMaxPerRequest` answers 32 for `public:clef-2`, 4 for `subscription:cloudflare/clef-flash`, undefined when undeclared; `parseLiveRow` derives `mode` from the `capabilities` array (`completion` → `chat`, `embedding` → `embedding`, modifiers only → `chat`) behind the "live wins over the committed snapshot" header; qdiv0-config accepts any provider id in `router.decider.provider` while keeping `configFileName()`                                                                                                                     | leg 3 (P7), leg 7 (F-code-1)                                     |
| AC5 | `bun run check` (commit f065f916 + 00fbd8e8 + correction leg) + `.changesets/` listing                                                                                                                  | 214 pass / 0 fail · typecheck 160 files clean                                                          | `Ran 214 tests across 21 files`; the branch adds exactly one fragment, `2026-12-25-feature-core-completion.md` (the two earlier leg fragments merged into it); the foreign issue #21 fragment that had slipped in at 03eadd75 is dropped at caef393a, and `git diff --name-status origin/main...HEAD -- .changesets/` → `A .changesets/2026-12-25-feature-core-completion.md`                                                                                                                                                                                | leg 3 (P8), leg 5 (P13), leg 7, leg 8 (foreign fragment dropped) |

### Triaged steps

```text
TRIAGE — 08-core-completion (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/08-core-completion
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/08-core-completion/ (charter → docs/features/08-core-completion/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 08-core-completion P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/08-core-completion/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/08-core-completion", leg: "1") as the final action · legs: 9 = 8 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 08-core-completion` to PASS before writing `State: Complete`
```

No `Fused:` line — design and plan run separated, one turn-commit each.
Owner route answer (2026-12-25, chat, decisions.md D3 + asks trace
`c6e25889`): **relay legs** — leg plan revised in the packet charter to 5 legs
(P1+P2, P3+P4, P5, P6+P7+P8, coherence review + close-out); phases stay
one-leg-one-boundary, execution never inline.

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- 2026-12-25 21:20 — pre-spec + unit doc created from issue #2 via forge-read
  (checklist facts receipted at HEAD b1fc0eb7; memory probe degraded noted) —
  next: triage.
- 2026-12-25 21:30 — triage pasted verbatim under `## Triaged steps` (8 steps,
  tiers cheap/strong, no `Fused:` line → design and plan run separated); roadmap
  row 08 registered in-progress; unit-start memory saved (topic
  unit/08-core-completion/doc) — next: research step (cheap tier).
- 2026-12-25 22:40 — P1+P2: RED suite `test/idle-watchdog.test.ts` (0 pass /
  25 fail, module absent), then the port `src/core/idle-watchdog.ts` exported
  from `src/core/index.ts` (profile-derived sidecar, env family with
  `PI_CORE_` alias, logTag, provider gate = profile id; injectable sinks);
  identity resolved per read, never frozen at module load; changeset fragment
  `2026-12-25-feature-idle-watchdog.md` — commit 357d6e44 — next: P3+P4
  (settings-command, leg 2).
- 2026-12-25 21:46 — P3+P4: RED suite `test/settings-command.test.ts` (0 pass /
  1 fail, module absent), then `src/core/settings-command.ts` parametrized by
  `activeProfile()` (`<id>-settings`, config file `configFileName()`, env
  override notes per profile), exported from `src/core/index.ts` and the `./pi`
  namespace; read-modify-write with parse-failure protection; changeset
  fragment `2026-12-25-feature-settings-command.md` — commit 345102b1 —
  next: P5 (profile-driven identity refactor, auto-router + decision-router).
- 2026-12-25 23:10 — P5+P6: RED suite `test/router-identity.test.ts` (module
  exports absent), then the profile-driven identity refactor —
  `routerProviderId()`, `deciderProviderPrecedence()`, `deciderProviderPin()`
  and the three router text helpers replace `ROUTER_PROVIDER_ID = "qdiv0"`,
  `DECIDER_PROVIDER_PRECEDENCE = ["qdiv0"]`, the config-pin literal and the
  `[pi-qdiv0-unlimited]` marks; the router registers under the profile's id
  with an `Auto (<name> decision router)` name. P6 swept the remaining guards:
  stream-idle-guard (profile message + `resolveEnv` family), request-size-guard
  (profile marker, `<envPrefix>_MAX_REQUEST_BYTES` family, `.<id>/spill/`
  path, plus the package's media-pruning machinery and the opt-in oldest-first
  user-media pass), cold-jump-retry (`NO_PUBLIC_DIAGNOSTIC_SIGNAL`),
  context-ceiling-guard (env family + neutral names), platform-features,
  defense-chain, attachment-stage. AC4 sync merged: the decider image cap is
  derived per model (`deciderImageMaxPerRequest`, 32/4 measured 2026-12-22),
  fetch-models header documents `capabilities` and live-wins-over-snapshot,
  qdiv0-config accepts any provider id while keeping `configFileName()`. AC5:
  one fragment `.changesets/2026-12-25-feature-core-completion.md` (both earlier
  leg fragments merged) — commits 05cb587e, 353cff11, 03eadd75 — next: P8
  (`bun fmt`, final `bun run check`) then the coherence-review leg.
- 2026-12-25 23:40 — AC3 widened: a profile-identity sweep found the last two
  hard identity facts — `MID_CONVO_SYSTEM_LOG_FILE` was the literal
  `nan-mid-convo-system.jsonl` and both warning tags (`pi-ai-loader`, admission
  shadow evidence) plus the attempt-state symbol said another provider's name.
  RED suite `test/profile-identity-sweep.test.ts` (0 pass / 2 fail: literal
  sidecar, then the loader tag), then the sidecar name resolves per read
  through `sidecarFile()` (`midConvoSystemLogFile()`), the two warnings read
  `activeProfile().logTag`, the symbol moves to the
  `pi-provider-core.admission-attempt-state` namespace; the vendor-marks sweep
  gains a no-vendor-log-tag row and a sidecar-literal row. 187 pass / 0 fail,
  typecheck clean (154 files) — commit c218b918 — next: coherence review.
- 2026-12-26 00:10 — plan repair (owner answer `amend-unit`): issue #2's live
  comments (owner, 2026-12-24) widen Carencia 3 to no vendor mark at all
  (`qdiv0|QDivZero|nan|NaN`, checklist B) and Carencia 2 to a parametric menu
  framework (`core/menu-command.ts` + `pi/menu-command.ts`). AC2, AC3, the
  Objective and the Impact were amended to that scope (decisions D3, D4),
  P9–P14 added (menu framework RED + core + `./pi` adapter, nan sweep,
  verification, close-out ladder), `ac-hash` re-stamped `44d51cff…` from the
  new AC section, and phase-lint made PASS on all 14 phases (the existing
  P1–P8 lacked validators and were lint-blocked before this repair). Nothing
  implemented yet for P9–P14 — next: P9 (menu framework suite, RED-first).

- 2026-12-26 02:10 — P9–P12 delivered (leg 5). RED-first
  `test/menu-command.test.ts` (0 pass / 1 fail: module absent), then
  `src/core/menu-command.ts` (host-agnostic menu framework: declarative option
  table `{value,label,description,accepts,apply,show}` + `defineMenu`
  validation + prefix dispatch + completions + status render with the
  env-override note + read-modify-write persistence with parse-failure
  protection, file `<command>-menu.json`) and `src/pi/menu-command.ts`
  (`registerMenuCommand` over `pi.registerCommand` +
  `getArgumentCompletions`), both exported from `src/core/index.ts` and
  `src/pi/index.ts`; `registerSettingsCommand` keeps its own suite green
  unchanged. Then the nan/NaN sweep: the remaining hard `nan`/`NaN` marks
  became profile-derived — admission shadow sidecar via
  `admissionShadowFile()`/`sidecarFile()`, admission + reasoning-only provider
  gate via `activeProfile().id`, reasoning-only and image texts via
  `activeProfile().name`, GPU CLI bin via `gpuCliBin()` (and `shell-guard`
  compares against it, not the literal), debug/report command names and
  provider filter via the profile, usage texts and the debug report's provider
  rows; `nanGeneratedModels` → `generatedModels` and
  `nanImageSizeForAspectRatio` → `imageSizeForAspectRatio` (stability-contract
  breaking: no provider consumed the old names); the sweep test now covers
  the combined `qdiv0|QDivZero|nan|NaN` set with the D4 seams and pins the new
  rows. Commits 46b2231d (RED), 00fbd8e8 (menu core + `./pi`), f065f916
  (nan/NaN sweep). Checks: `bun test test/menu-command.test.ts` → 15 pass / 0
  fail; `bun test test/core-vendor-marks.test.ts` → 10 pass / 0 fail;
  `bun run check` → 206 pass / 0 fail, typecheck clean (161 files);
  `bun run build` → 8 entry points; `bun fmt --check` flags only the four
  pre-existing doc files — next: P13 verification records + P14 close-out
  ladder (push, PR `Closes #2`, review receipt, `relay check` PASS).
- 2026-12-26 04:20 — correction leg (leg 7) closing D5's fix-now findings:
  RV-1 `registerSettingsCommand` now declares a `MenuSpec` and routes its
  handler/completions over `runMenu`/`menuCompletions` (the framework gained a
  `MenuStore` seam so the settings config file keeps its own
  `platform`/`admission` persistence; `test/settings-command.test.ts` green
  unchanged); F-code-1 `modeFromCapabilities` beside `parseLiveRow`
  (`completion` → `chat`, `embedding` → `embedding`, modifiers decorate);
  F-sec-1 menu/config resolution restricted to the workspace root with
  `lstatSync` symlink refusal and `realpathSync` containment (agent dir is a
  read fallback only); F-perf-1 `pruneOldestUserMedia` measures once, subtracts
  the serialized delta per replaced image and seeds
  `storeSharedMeasurement`; S-code-4 `src/core/text.ts` deleted; G-code-5
  duplicate doc comment removed; F-code-2 recorded as a declared exception in
  D6 (the live `DECIDER_PROVIDER_PRECEDENCE` Proxy is pinned by the suite's
  "answers per read"). RED-first suite
  `test/core-completion-corrections.test.ts` (0 pass / 8 fail before, 8 pass /
  0 fail after); `bun run check` → 214 pass / 0 fail, typecheck clean (160
  files) — next: review attempt 2 of max 3 in a fresh context, then the P14
  close-out ladder.
- 2026-12-26 03:40 — coherence review at d051063f (leg 6, attempt 1 of max 3):
  four isolated context-clean passes (code, security, verify, perf) — cardinal
  1 CRITICAL (RV-1 `registerSettingsCommand` not routed over the menu
  framework, AC2/P11) + 4 WARNING (F-code-1 `capabilities`→`mode` missing in
  `fetch-models.ts`; F-code-2 live Proxy on `DECIDER_PROVIDER_PRECEDENCE`;
  F-sec-1 uncontained menu path write; F-perf-1 O(n²) payload re-measure on
  prune) + 2 code SUGGESTIONs routed fix-now; **REVIEW-FAIL**; dispositions
  D5 in `docs/features/08-core-completion/decisions.md`; marks R1/V1/G1 in
  `## Review` — next: correction leg (fix-now findings), then review attempt
  2 of max 3 and the P14 close-out ladder.
- 2026-12-26 05:10 — coherence review cycle 2 at 5ecb88ac (leg 8, attempt 2 of
  max 3), focused on the six D5 corrections and the rows of the two amended
  ACs: every finding verified corrected against the bytes — RV-1
  `settings-command.ts` declares a `MenuSpec` and routes handler + completions
  through `runMenu`/`menuCompletions` (`registerSettingsCommand` → `runMenu`;
  `test/settings-command.test.ts` 14 pass unchanged; integration smoke writes
  `pi-acme-config.json`); F-code-1 `modeFromCapabilities` derives `mode` from
  the endpoint `capabilities` array (`completion`→`chat`, `embedding`→
  `embedding`, modifiers decorate, absent stays undefined); F-sec-1 resolution
  stops at the workspace root with `lstatSync` symlink refusal and `realpath`
  containment (agent dir read fallback only); F-perf-1 `pruneOldestUserMedia`
  measures once, subtracts each swapped part's serialized delta and seeds
  `storeSharedMeasurement` (exact: drift 0 across four wire shapes); F-code-2
  the live `DECIDER_PROVIDER_PRECEDENCE` Proxy stays as the D6 declared
  exception (`deciderProviderPrecedence()` is the live getter; the suite pins
  answers-per-read); S-code-4 `src/core/text.ts` deleted; G-code-5 duplicate
  doc comment gone. AC3 sweep: 26 hits, all in the D4 seams (profile.ts,
  index.ts, qdiv0-config symbol/import seam, provenance URLs,
  `Number.NaN`/`isNaN`); AC5 `bun run check` 214 pass / 0 fail, typecheck clean
  (160 files), `bun run build` 8 entry points, exactly one unit changeset
  fragment; AC section hash 44d51cff… unchanged. Residuals observed and
  dispositioned in decisions D7 (no in-scope blocker) → Decision:
  **REVIEW-PASS** (attempt 2 of max 3) — next: P14 close-out ladder (push,
  PR `Closes #2`, receipt at head, `relay check` PASS, `State: Complete`).
- 2026-12-26 05:40 — deliverable hygiene before the ladder (leg 8): the
  branch carried a foreign changeset fragment, `.changesets/2026-12-25-
feature-dce42a5d.md` (issue #21, pi 1.12.0 parity), committed by accident in
  03eadd75 when another session in this checkout left it behind; `package.json`
  is still 1.11.0 and no issue #21 branch exists. Dropped at caef393a — the
  branch now adds exactly one fragment
  (`git diff --name-status origin/main...HEAD -- .changesets/` →
  `A .changesets/2026-12-25-feature-core-completion.md`), the AGENTS.md
  one-fragment rule holds, and D8 records why. `bun run check` → 214 pass / 0
  fail, typecheck clean (160 files), `bun run build` → 8 entry points. Because
  the PR's file set changed after review attempt 2, the focused re-review is
  attempt 3 of max 3 and belongs to a fresh context — next: leg 9 (focused
  re-review of caef393a, then the P14 close-out ladder).
- 2026-12-26 07:05 — REVIEW-PASS attempt 3 of max 3 → f89f1188 + this record —
  next: P14 close-out ladder (push, PR `Closes #2`, receipt at head, `relay
check` PASS, `State: Complete`).
- 2026-12-26 06:10 — review attempt 3 of max 3 (leg 9, fresh context), focused
  on the single D8 correction: `caef393a` deletes
  `.changesets/2026-12-25-feature-dce42a5d.md` and nothing else in the
  deliverable (`git diff --name-only 5ecb88ac..f89f1188 -- src test` → empty;
  the rest of the delta is the unit doc and decisions). Verified against the
  bytes: the fragment is absent at HEAD (`git cat-file -e
HEAD:.changesets/2026-12-25-feature-dce42a5d.md` → exit 128), `package.json`
  is 1.11.0 on the branch and on `origin/main`, `git log origin/main --
.changesets/2026-12-25-feature-dce42a5d.md` → empty, the removal takes
  nothing the unit owns (the deleted text is issue #21's pi 1.12.0 parity
  statement, not this unit's), and no `src/` or `test/` file references the
  fragment (`rg -ln "dce42a5d" src test` → empty; the `issue #21` hits in
  `src/core/reasoning-only-stream-guard.ts`, `provider-factory.ts` and
  `docs/api-facts/ledger.md` are the pre-existing reasoning-only guard issue,
  unrelated to the fragment). `git diff --name-status origin/main...HEAD --
.changesets/` → `A .changesets/2026-12-25-feature-core-completion.md`: the
  branch adds exactly one fragment and AC5's claim holds. Gate at the reviewed
  head: `bun run check` → 214 pass / 0 fail across 21 files (568 expect()
  calls), typecheck clean (160 files); acceptance section re-derived through
  the unit-doc reader (`sectionText`) → `sha256` 44d51cff9dc0aefa94dd9359dc
  c75112cfce2b2e8e8af75e3f57795779726dee, unchanged; `agentic-workflow relay
check 08-core-completion` → PASS. Prior dispositions carry forward (D5/D6/D7
  do not reopen; the deletion raises no new finding). Decision:
  **REVIEW-PASS** (attempt 3 of max 3, budget exhausted, gate satisfied) →
  next: P14 close-out ladder (push, PR `Closes #2`, receipt at head, `relay
check` PASS, `State: Complete`).
- 2026-12-26 08:30 — P14 close-out ladder complete (leg 10): pushed
  `feat/08-core-completion` → eb66e2ed (`origin/feat/08-core-completion`
  matches), PR #21 open at
  https://github.com/gtrabanco/pi-provider-core/pull/21 (`Closes #2`, body
  points at this unit doc as the verification record and carries the AI
  sign-off line); `review-state check --unit 08-core-completion` → reviewed 2,
  skipped 0, closure complete; the /review-change receipt was posted at
  78986d44 and re-emitted at eb66e2ed after this record commit made it stale
  on the scope digest — the digest covers bookkeeping paths, so a record-only
  commit does void it: `review-receipt verify --pr 21 --head eb66e2ed…` → exit
  0, current (`branch-substantive: 0 · bookkeeping: 2`, same reviewed surface,
  axes and coverage); roadmap row 08 flipped to done with the PR link;
  `agentic-workflow relay check 08-core-completion` → PASS (state: Complete);
  `relay closeout 08-core-completion` → PASS, receipt current at eb66e2ed, next
  `/audit-pr <pr 21>`; quarantine audit clean (the single branch fragment is
  `.changesets/2026-12-25-feature-core-completion.md`, the foreign #21 fragment
  stays absent at HEAD) — next: merge PR #21 (outer tier).

## Review

- **R1** — 2026-12-26 · R · review-change cycle 1 (attempt 1 of max 3) · HEAD
  d051063ff22fa83a0b4ae5e8714428b35eeb3a61 (branch
  `feat/08-core-completion`; base `main` @ 4db5bb33) · axes code, security,
  verify, perf (four context-clean passes per the `review-topology@1` receipt
  `mode: isolated`, tier null `risk-tier missing`; every pass row
  `spawn: "inline"` / `source: "floor"`) + classifier + debt transform ·
  design/a11y/brand/seo skipped (library/SDK, no UI surface) · worktree clean
  at pass time · acceptance artifact: the unit doc's `## Acceptance criteria`
  (AC1–AC5) recomputed against the bytes · Findings: 1 CRITICAL + 4 WARNING +
  2 SUGGESTIONs routed fix-now, all confirmed against the bytes and
  dispositioned in `docs/features/08-core-completion/decisions.md` D5 ·
  Decision: **REVIEW-FAIL**.
- **V1** — 2026-12-26 · V · FINDING-VERIFY at HEAD d051063f · candidates →
  confirmed 6, refuted 0: RV-1 (CRITICAL) `registerSettingsCommand` not routed
  over the menu framework (AC2/P11: `rg -n "menu|defineMenu|runMenu"
src/core/settings-command.ts` → 0 hits; the framework is consumed only by
  `src/pi/menu-command.ts` and its suite); F-code-1 `fetch-models.ts` header
  documents the `capabilities` array read but `parseLiveRow` never reads
  `record.capabilities` (package copy derives `mode` via
  `CAPABILITY_MODIFIERS`); F-code-2 `DECIDER_PROVIDER_PRECEDENCE` is a live
  Proxy (leg 3's own record rejects the pattern; trap `length`/`includes`
  untested); F-sec-1 the menu file write walks candidates up to `/` with
  recursive mkdir + writeFileSync and no containment/symlink check;
  F-perf-1 the oldest-user-media prune re-serializes the whole payload per
  pruned message (O(n²)) and never seeds the `WeakMap` measurement cache;
  F-code-4 `src/core/text.ts` has no consumer; F-code-5 duplicate doc comment
  on `configFileName()`. Left as report-notes: S-verify-2 (AC2 wording names
  the pre-`accepts`/`show` shape — an AC amendment is the owner's), S-verify-3
  (`index.ts:87` prose sits inside D4's seam). Reproducer-on-baseline:
  `bun run check` green at the reviewed head is not a claim of the ACs — the
  suites are green while the AC2/AC4 claims are refuted by the walks above.
- **G1** — 2026-12-26 · G · GATE-RAN | HEAD d051063f | `bun run check` | exit 0
  — 206 pass / 0 fail across 20 files (549 expect() calls); `✓ No type errors
in 161 files`; `bun fmt --check` flags only the pre-existing doc files and
  `.changesets/2026-12-25-feature-dce42a5d.md` (issue #21's fragment);
  `review-state check --unit 08-core-completion` → `reviewed: 2, skipped: 0,
closure: complete`; `agentic-workflow relay check 08-core-completion` →
  PASS. Declared gate run directly at the reviewed head (handshake gate
  absent — unit 02/03/04 precedent, absence recorded not fabricated).
- **R2** — 2026-12-26 · R · review-change cycle 2 (attempt 2 of max 3) · HEAD
  5ecb88ac9f149b8b7ea0126f730a0cac2698b672 (branch `feat/08-core-completion`;
  base `main` @ 4db5bb33) · axes code, security, verify, perf · scope: the D5
  corrections plus the amended AC2/AC3 rows · findings: 0 blocking, 3 residuals
  dispositioned in decisions D7 (all optional or verification-strength; none is
  an acceptance-criterion blocker) · Decision: **REVIEW-PASS**.
- **V2** — 2026-12-26 · V · FINDING-VERIFY at HEAD 5ecb88ac · the six D5
  corrections re-walked and refuted as findings: RV-1
  `rg -n "menu|defineMenu|runMenu|menuCompletions" src/core/settings-command.ts`
  → 6 hits (spec + `runMenu` + `menuCompletions` in the handler;
  `registerSettingsCommand` registers `menu.name` and dispatches `runMenu`);
  F-code-1 `parseLiveRow` reads `record.capabilities` through
  `modeFromCapabilities`; F-sec-1 `resolveCandidate` refuses symlink/realpath
  escape and the write target is the workspace root only; F-perf-1
  `pruneOldestUserMedia` is delta-based and seeds `storeSharedMeasurement`
  (stored 306 vs `requestPayloadBytes` 306 on the image wire shape; drift 0 on
  four shapes); F-code-2 the exception is declared in D6 with the suite
  contract it protects; S-code-4/G-code-5 bytes gone (`src/core/text.ts`
  absent).
- **G2** — 2026-12-26 · G · GATE-RAN | HEAD 5ecb88ac | `bun run check` | exit 0
  — 214 pass / 0 fail across 21 files (568 expect() calls); `✓ No type errors
in 160 files`; `bun run build` → 8 entry points; `bun fmt --check` flags only
  the pre-existing doc files; `review-state check --unit 08-core-completion` →
  `reviewed: 2, skipped: 0, closure: complete` at 5ecb88ac; AC section
  `sha256` = 44d51cff… (unchanged); `agentic-workflow relay check
08-core-completion` → PASS (fingerprint f2d30c705f901ed2). Declared gate run
  directly at the reviewed head.
- **R3** — 2026-12-26 · R · review-change cycle 3 (attempt 3 of max 3) · HEAD
  caef393a + f89f1188 (branch `feat/08-core-completion`; base `main` @
  4db5bb33) · axes code, security, verify, perf · scope: the single D8
  correction — the deletion of `.changesets/2026-12-25-feature-dce42a5d.md` at
  caef393a, plus the unit-doc record f89f1188 · `src/` and `test/` unchanged
  since the reviewed attempt-2 head 5ecb88ac · findings: 0 blocking, 0 new ·
  Decision: **REVIEW-PASS**.
- **V3** — 2026-12-26 · V · FINDING-VERIFY at HEAD f89f1188 · the deletion
  re-walked and confirmed correct: the fragment is absent at HEAD
  (`git cat-file -e HEAD:.changesets/2026-12-25-feature-dce42a5d.md` → exit
  128), `git log origin/main -- .changesets/2026-12-25-feature-dce42a5d.md` →
  empty, `package.json` is 1.11.0 on the branch and on `origin/main` (so the
  fragment's pi 1.12.0 parity claim is foreign), no `src/`/`test/` byte names
  the fragment (`rg -ln "dce42a5d" src test` → empty), and the deliverable
  delta between 5ecb88ac and f89f1188 is the unit doc + decisions only. The
  branch now adds exactly one changeset fragment
  (`git diff --name-status origin/main...HEAD -- .changesets/` →
  `A .changesets/2026-12-25-feature-core-completion.md`). Prior supported
  decisions D5/D6/D7 carry forward unchanged; no new finding.
- **G3** — 2026-12-26 · G · GATE-RAN | HEAD f89f1188 | `bun run check` |
  exit 0 — 214 pass / 0 fail across 21 files (568 expect() calls);
  `✓ No type errors in 160 files`; acceptance section re-derived through the
  unit-doc reader `sectionText` → `sha256` = 44d51cff9dc0aefa94dd9359dcc75112c
  fce2b2e8e8af75e3f57795779726dee (unchanged); `agentic-workflow relay check
08-core-completion` → PASS. Declared gate run directly at the reviewed head.

## Next

Triage: `runner unit-route --triage 08-core-completion`, paste the block under
`## Triaged steps`.

## References

- [#2](https://github.com/gtrabanco/pi-provider-core/issues/2) — the request
  (Criterio de cierre 1-4 = AC1-AC4).
- [08 row, ROADMAP § Features](../../ROADMAP.md) — index registration (this PR).
- docs/pre-spec/2026-12-25-core-completion.md — verified checklist + receipts.
- Package side mirrored at /home/agent/projects/pi-qdiv0-unlimited (local
  checkout; audit baseline per issue #2, 2026-12-24).
