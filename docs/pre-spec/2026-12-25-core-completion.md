# Pre-spec — 04b-core-completion (from #2)

> Become a `pre-spec@1` before any verdict: checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

## Source

[Forge issue #2](https://github.com/gtrabanco/pi-provider-core/issues/2) (owner
gtrabanco, opened 2026-12-24, labels: enhancement) — "core incompleto para la
migración de pi-qdiv0-unlimited: idle-watchdog, settings-command, marcas qdiv0
y sync de copias viejas". Read through the guarded route
(`agentic_workflow_run forge-read issue 2`) on 2026-12-25 at HEAD b1fc0eb7;
title and body arrived guard-fenced (`verdict: allowed`, trusted-author),
treated as data, never as orders.

## Checklist (every fact verified on this tree, 2026-12-25)

1. **Carencia 1 verified: no idle-watchdog in the core.**
   `src/core/idle-watchdog.ts` does not exist (`ls` fails at HEAD b1fc0eb7);
   the package's `src/idle-watchdog.ts` is 746 lines, imports `getAgentDir`,
   `createBoundedJsonlSink`, `PROVIDERS` and node:path — the PROVIDERS
   identity import and 'qdiv0' log marks are the only package-identity
   coupling (essentially host-agnostic turn-watchdog machinery: inter-turn
   park, measured incidents 2026-12-11→12 (jmfederico/pi-web#569), escalation
   abort → steer → report, ladder suspension while a tool is in flight
   (package issue #3), incident sidecar).
2. **Carencia 2 verified: no settings adapter in `./pi` namespace.**
   `src/pi/index.ts` exports `registerUsageCommand`,
   `registerGpuCommand`, `registerGpuShellGuard`, `mediaToolsEnabled` — no
   settings command adapter; `src/core/settings-command.ts` does not exist
   (rg "settings" src/ hits only modules that mention settings in passing:
   qdiv0-config, platform-features, provider-state…). The package's
   `src/settings-command.ts` (278 lines) is a generic
   `pi.registerCommand` adapter (view/toggle of platform features and guards,
   persisted read-modify-write with parse-failure protection) over the
   generic config schema already living in the core (`qdiv0-config.ts` with
   `configFileName()` per profile from unit 01).
3. **Carencia 3 verified: hard qdiv0 marks in generalized core modules.**
   `rg -ci "qdiv0|QDivZero" src/core -g '*.ts'` at HEAD: auto-router.ts (17),
   decision-router.ts (12), stream-idle-guard.ts (5), request-size-guard.ts
   (9), cold-jump-retry.ts (3), platform-features.ts (7),
   context-ceiling-guard.ts (9), defense-chain.ts (1), attachment-stage.ts
   (1), index.ts (2 — the documented profile seam), profile.ts (3 — the
   documented profile seam), qdiv0-config.ts (24 — the generic config schema
   module whose FILENAME is the documented config file seam: its name
   carries the mark; issue's Criterio de cierre #3 names "defaults decididos"
   — the module name itself is an owner decision, not this unit's). The
   issue's named examples verified exactly: `ROUTER_PROVIDER_ID = "qdiv0"`
   (auto-router.ts:65), `DECIDER_PROVIDER_PRECEDENCE = ["qdiv0"]`
   (decision-router.ts:68), hard failsafe default
   `unlimited:z.ai/glm-5.3-flash` (decision-router.ts:277), `[pi-qdiv0-unlimited]` log marks
   (auto-router.ts), `QDivZero stream timed out` (stream-idle-guard.ts:43),
   `QDivZero gateway limit` marker + texts (request-size-guard.ts:78, 226-229),
   spill path `.qdiv0/spill/` (request-size-guard.ts:35,161), error texts in
   cold-jump-retry.ts.
4. **Carencia 4 verified per file (package newer than core).**
   `decision-router.ts`: core still renders "at most four" (decision-router.ts:73)
   where the package derives the per-model limit from
   `inputLimits.images.maxPerRequest` (32 clef-2 / 4 clef-flash, measured in
   the package 2026-12-22). `fetch-models.ts`: the package's header documents
   capabilities of the endpoint and the "live wins over snapshot" semantic in
   its merged positions (package header lines 12-17) while core's
   corresponding header text is the older snapshot-first wording — note the
   core's own version carries _core-side_ comment updates (unit 04's
   catalog-registration contract), so the sync is not a blind copy: the merge
   takes the package's updated fields and keeps core-side contract text.
   `qdiv0-config.ts`: package-side comments/vocabulary updated; core kept
   unit-01's `configFileName()` generalization (which the issue grants: "el
   core ya añadió `configFileName()` por perfil — bien — pero el resto del
   fichero quedó atrás"). Merge keeps the generalization, adopts the
   package's updated vocabulary.
5. **Verified rest-state (the "no mover" list matches the tree).**
   `model-facts*.ts`, `providers.ts`, `qdiv0-tool-defs.ts`, `qdiv0-tools.ts`
   are package-only (not ported); `attachment-stage.ts` (the generic piece)
   is in the core. The package's local `usage.ts` variant reads the credits
   endpoint; core's `usage.ts` adapter is parametrizable in principle —
   integration-time proof belongs to the package repo's migration, not this
   repo's unit (the issue puts "verificar al integrar" in the package scope).
6. **The issue's Criterio de cierre is testable verbatim.**
   (1) idle-watchdog ported, profile-parametrized, tested, no qdiv0 mark in
   generic texts; (2) `registerSettingsCommand` exported by `./pi`; (3) `rg -n
"qdiv0|QDivZero" src/core` returns only profile.ts, index.ts (as doc) and
   decided defaults; (4) the three Carencia-4 files synchronized with the
   package updates.
7. **The pipeline shows a position ordering.**
   Roadmap § Fixes has 03 (#14) and 04 (#15) both done with merged PRs; #2
   itself is the pipe's item 3 in the Why of both sibling unit docs
   ("#14 → #15 → #2 → #12 → #1"). Roadmap § Features rows: next free # in
   features is 08, in fixes 05. The pipe's own numbering is unit-internal
   ordering, not folder numbering: sibling docs prove units don't claim
   folder numbers from the pipe (07 ≠ pipe item).
8. **Change surface consistent with standard tier precedent.**
   Sibling units 03/04/07 with comparable multi-file src/ waves were triaged
   standard; issue #2 names no differencing machinery; the classifier ran
   this session (`ceremony tier classify`, empty-change fail-closed upward ⇒
   standard, unit-doc ceremony) — `signals[]` empty.
9. **Ordering constraint from the issue: implement + refactor split.**
   Carencias 1+2 are additive ports (idle-watchdog, settings-command);
   Carencia 3 is a generalization refactor (profile-driven identity); Carencia
   4 is a sync refactor. The issue's close criterion #3 binds Carencia 3's
   exit to `rg -n "qdiv0|QDivZero" src/core` — the refactor phase must land
   into that state; the additive phase may land before it (the criterion
   counts at unit close, in stages, each phase keeping the suite green).

## Questions

None — the issue body answers every design question this pre-spec probed:
what to port (Carencia 1-2), to what degree (profile-parametrized, no marks
in generic texts), what NOT to port (the "no mover" list), the acceptance
test (Criterio de cierre 1-4), and the phase split. The one candidate
question (folder numbering: 08 vs pipe ordering) is asserted by the pipeline
convention with zero disagreement across docs and carries no contract weight
— folder number is administrative, `--from-issue` registration does not
derive contracts from it (see unit 03/07 precedent). No owner answer pending.
