# 42 — decider-core-primitive

> One core primitive resolves the active provider's System One decision model from the host catalog and exposes typed decision helpers, wired into the overflow/retry and tool-policy hook surfaces with their existing heuristics preserved as the silent fallback.

type: feature
scope: large

## Objective

Land `src/core/decider.ts`: `resolveDecider(registry, ctx?)` resolves a
`ClassifierModel` from the host registry in availability order (explicit
`router.decider` config pin, then `DECIDER_MODEL_CANDIDATES` under the active
profile's provider precedence, then any available classifier), cached per
profile id and returning `undefined` when nothing qualifies. Typed helpers on
top of the registry's `classify()` (`decideComplexity`, `decideRetry`,
`decideBlock`, `decideContinue`, `decideCompaction`) apply the calibrated 20 s
timeout and fail soft to `undefined`. The core wires the decision helpers into
the overflow/retry path, the cold-jump retry path, the tool-call policy
prefilter (before the deterministic shell guard, escalating the gray band to
`ui.confirm`), the compaction boundary and a recommendation skill, keeping
every existing fallback byte-identical when no classifier entry exists in the
catalog.

## Why

`src/core/decision-router.ts` already contains router-private resolution glue
(pin first, active-profile provider precedence, soft fallback), while the rest
of the core uses fixed heuristics. pi's own docs guarantee that a catalog
entry with `type: "classifier"` runs on the built-in `typesafe-system-one` API
(and `llama-cpp-classify`, `openai-decisions`, `pi-decision`) with no extra
implementation; the missing piece is the shared resolver and typed decision
helpers. The feature is opt-in by catalog presence: a provider whose gateway
has no System One model catalogs nothing and keeps today's behavior.

### Frozen request (verbatim from issue #42)

- **S1** — "Incorporate a single core primitive that resolves a System One decision model (`classifier` type) from the active provider's catalog and exposes typed decision helpers, then wire it into the pi hook surfaces where the core currently uses heuristics. The decider must be **opt-in by catalog presence**: if a `classifier` entry exists in the catalog (e.g. `typesafe-system-one` API), every integration point uses it with zero configuration; if not, each point degrades to its current rule with a silent soft fallback — never a credit spend, never a startup failure."
- **S2** — "This is **core work, not provider work**: the resolution and the helpers live in `src/core/`, so every provider package (`@gtrabanco/pi-nan-provider`, `pi-qdiv0-unlimited`, `pi-roam-nan-provider`) inherits them with no code change, per the provider recipe."
- **S3** — "### 1. `src/core/decider.ts` — the primitive (new)

- `resolveDecider(registry, ctx?)`: resolves a `ClassifierModel` by probing, in availability order:
  1. `router.decider` config pin (`provider` + optional `model`) — user pinned it, always wins;
  2. `DECIDER_MODEL_CANDIDATES` under the active profile's provider (`deciderProviderPrecedence()`), deduped;
  3. any available classifier via `findOfType(\"classifier\", …)` / `getModelsOfType(\"classifier\")` as last resort without credit-pricing preference.
     Returns the resolved model or `undefined` (soft contract, mirrors jev-router.ts's `if (!jev) return TERRA`).
- Typed decision helpers on top of `ctx.modelRegistry.classify()` with the calibrated timeout (default 20 s per `qdiv0-config.ts` measurement — each call site may pass a tighter budget for latency-critical points):
  - `decideComplexity(prompt, {signal})` → `complex | standard` (reuses / delegates to the phase router's question shape);
  - `decideRetry(failure, {signal})` → `retry | fallbackModel | abort`;
  - `decideBlock(call, {signal})` → `allow | block | escalate` (probability threshold to be pinned in tests);
  - `decideContinue(outcome, {signal})` → `continue | stop`;
  - `decideCompaction(preparation, {signal})` → `compact | defer | cancel`.
- All helpers fail soft: on `stopReason !== \"stop\"`, timeout, or missing decider, callers get `undefined` and apply their existing heuristic.
- Never `process.env` directly — profile/env resolution via `profile.ts` per the namespace rule."
- **S4** — "### 2. Integration points (each keeps its current fallback)

Ordered by value/effort, from pi's documented hook list:

| Point                     | Hook                                      | Behavior when decider present                                                                                                        | Fallback when absent                                                                    |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Complexity phase          | virtual model `route()`                   | current `decision-router` behavior                                                                                                   | current                                                                                 |
| Overflow recovery         | error classification + retry path         | `decideRetry` on `context-overflow-classifier` outcomes                                                                              | existing rules                                                                          |
| Cold jump / idle watchdog | `after_provider_response` / stream guards | `decideRetry` for retry vs abort                                                                                                     | existing rules                                                                          |
| Tool policy prefilter     | `tool_call`                               | `decideBlock` before `shell-guard`/`gate`; escalate to human `ui.confirm` when probability is in the gray band                       | existing guards only                                                                    |
| Mid-conversation system   | `context`/`context_with_system`           | `decideContinue`-style question when deciding to inject                                                                              | existing heuristic                                                                      |
| Compaction boundary       | `session_before_compact`                  | `decideCompaction` to compact/defer/cancel; never write custom summaries with the decider (it is a decision model, not a summarizer) | pi default                                                                              |
| Skill for recommendations | new skill                                 | thin skill body calling codemode `models.classify()` with the resolved catalog model for \"recommend an approach\" requests          | skill unavailable if codemode disabled (`defaultTools: [\"+codemode\"]` remains opt-in) |

Explicitly out of scope: using the decider as compaction summarizer, as image model, or as chat model."

- **S5** — "### 3. Catalog contribution

Ensure the provider catalogs that the profiles serve list at least one `type: \"classifier\"` entry (preferred + fallback ids per `DECIDER_MODEL_CANDIDATES`), so \"exists in the catalog → usable with nothing else\" holds end-to-end. If the gateway exposes no current System One model for a profile, catalog nothing and the whole feature silently no-ops there."

- **S6** — "## Constraints

- Tests first (contract test of `resolveDecider` against a registry with and without a classifier; availability-order and pin-wins cases). Network guard and agent-dir isolation apply.
- Suite stays under ~5 s; classify calls in tests are injected/stubbed, never live.
- Any exported name added to `src/core/index.ts` is public API: changeset fragment with the release, README row with `**Since x.y.z**`, snapshot refresh only when deliberate.
- README discipline applies: the recipe section and the export table move in the same commit as the implementation.
- Performance: resolution is cached per profile id; no `classify()` call on hot paths that already have a cheap definitive rule."
- **S7** — "## Acceptance

- [ ] `resolveDecider` + typed helpers exported from `src/core/index.ts` with contract tests (pin wins, availability order, soft undefined, timeout)
- [ ] At least the overflow/retry and tool-policy integration points wired with preserved fallback behavior
- [ ] Provider catalogs define classifier entries for profiles that have one at the gateway; feature no-ops gracefully elsewhere
- [ ] Recommendation skill added, no extra config needed beyond codemode
- [ ] `bun run check`, `bun fmt`, changeset + README snapshot done"

## User outcome

A provider package built on `pi-provider-core` gets one resolver and five typed
decision helpers from the core root: when the host catalog carries a
`classifier` entry, overflow recovery, cold-jump retry, tool-call policy and
the compaction boundary ask the System One decider (with a 20 s soft timeout
and a call-site budget) and act on its typed answer; when no classifier is
catalogued, every point keeps its existing deterministic heuristic and spends
no credit. The recommendation skill reaches the same catalog model through
codemode with no extra configuration beyond `defaultTools: ["+codemode"]`.

## Acceptance criteria

1. **AC1 (S1, S3)** — `resolveDecider(registry, ctx?)` probes in exact availability order: explicit `router.decider` pin wins, then `DECIDER_MODEL_CANDIDATES` under `deciderProviderPrecedence()`, then any available classifier via `findOfType`/`getModelsOfType`; returns the resolved `ClassifierModel` or `undefined`; caches per profile id; never reads `process.env` — `bun test test/decider.test.ts` exits 0.
2. **AC2 (S3)** — the typed helpers `decideComplexity`, `decideRetry`, `decideBlock`, `decideContinue`, `decideCompaction` return their typed decisions, honour the default 20 s timeout and per-call override, apply the pinned block/escalate probability thresholds, and fail soft to `undefined` on `stopReason !== "stop"`, timeout, throw, or missing decider — `bun test test/decider.test.ts` exits 0.
3. **AC3 (S4)** — overflow recovery and cold-jump retry consult `decideRetry` when a decider is present and keep their existing behavior when it is absent or returns `undefined`; the tool-call policy prefilter runs `decideBlock` before the deterministic shell guard, escalates the gray band to `ui.confirm`, skips classification on cheap definitive-allowed tools, and leaves the shell guard's existing behavior unchanged — `bun test test/decider-integration.test.ts test/shell-guard.test.ts` exits 0.
4. **AC4 (S4)** — the compaction boundary asks `decideCompaction` (cancel/defer cancel the pass, compact keeps pi's default; never writes a custom summary) and the mid-conversation guard asks `decideContinue` when a decider is present — `bun test test/decider-integration.test.ts` exits 0.
5. **AC5 (S5)** — the core catalog contract supports classifier catalog entries (`GeneratedModelEntry.type` and `inputLimits`), exposes `baselineClassifierModels(source)` returning the classifier entries from the installed or injected catalog in candidate order and `[]` when none exists, and keeps chat baseline/merge paths excluding classifier rows — `bun test test/decider-catalog.test.ts test/fetch-models.test.ts` exits 0.
6. **AC6 (S4)** — a recommendation skill (`skills/decider-recommend/SKILL.md`) documents the thin codemode `models.classify()` path with no configuration beyond enabling codemode — `test -f skills/decider-recommend/SKILL.md` exits 0 and `bun test test/decider.test.ts` exits 0.
7. **AC7 (S6)** — public API documentation stays in sync: every new exported name is documented in `README.md` with its pending-release citation, the snapshot is deliberately refreshed, one changeset fragment exists, and the full gate passes — `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0 and `bun run check` exits 0.

## Impact

- **Files:** `src/core/decider.ts` (new primitive, helpers, runtime seam, hooks, classifier catalog helper), `src/core/decision-router.ts` (delegates resolution to the primitive, keeps its router-private return shape), `src/core/context-overflow-classifier.ts`, `src/core/cold-jump-retry.ts`, `src/core/shell-guard.ts`, `src/core/mid-convo-system.ts`, `src/core/auto-router.ts`, `src/core/catalog-entry.ts`, `src/core/catalog-access.ts`, `src/core/fetch-models.ts`, `src/core/index.ts`, `src/pi/index.ts`, `skills/decider-recommend/SKILL.md`, `README.md`, `test/public-surface.snapshot.json`, `.changesets/<one-fragment>`, `docs/ROADMAP.md`, and this unit doc.
- **Consumers:** every provider package importing the core root (`@gtrabanco/pi-nan-provider`, `pi-qdiv0-unlimited`, `pi-roam-nan-provider`); `pi` hosts that call `registerDeciderHooks(pi)`; codemode-capable sessions through the recommendation skill.
- **Consumes:** pi-ai's `ClassifierModel` / `ClassifierContext` / `ClassifierResult` contract (verified against pinned 1.12.0), pi's `ModelRegistry.findOfType` / `getModelsOfType` / `classify` contract, `ctx.ui.confirm`, `session_before_compact` / `tool_call` hook shapes.
- **Stops being true:** the resolution glue stays router-private; overflow, cold-jump, tool policy, mid-convo and compaction have no shared decider seam.
- **Ask-before-touch:** none — the feature is additive and opt-in by catalog presence.

## Surfaces

- `src/core/decider.ts` (new), `src/core/index.ts`, `src/pi/index.ts`
- `src/core/decision-router.ts`, `src/core/auto-router.ts`
- `src/core/context-overflow-classifier.ts`, `src/core/cold-jump-retry.ts`, `src/core/shell-guard.ts`, `src/core/mid-convo-system.ts`
- `src/core/catalog-entry.ts`, `src/core/catalog-access.ts`, `src/core/fetch-models.ts`
- `skills/decider-recommend/SKILL.md`, `README.md`, `test/public-surface.snapshot.json`, `.changesets/`

## Non-goals

- No live classify calls in tests; every classify seam is injected/stubbed.
- No decider use as compaction summarizer, image model or chat model.
- No new provider package code; provider catalog manifests live in their own repos, the core supplies the classifier catalog contract and conversion helper.
- No breaking change to existing exports; `decision-router.ts`'s router-private `resolveDecider` keeps its three-argument wrapper shape for existing callers.
- No `process.env` reads in the decider module; profile/env resolution stays in `profile.ts`.

## Future

None — the feature is complete when the primitive, the wired hooks and the catalog contract land; follow-up provider catalogs are their own units.

## Future cost

| Rule                                                                                                                                                                                                            | Binds                                                                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| A new classifier-catalog entry type must stay excluded from every chat surface and included by `baselineClassifierModels`                                                                                       | future sessions touching `src/core/catalog-entry.ts`, `src/core/fetch-models.ts`, `src/core/decider.ts` |
| The decider stays opt-in by catalog presence: no classify call when no classifier is resolved and no credit spend on fallback                                                                                   | future sessions wiring a new integration point                                                          |
| `decision-router.ts`'s router-private `resolveDecider(registry, config, providers)` keeps its three-argument wrapper shape while the public `resolveDecider(registry, ctx?)` returns the bare `ClassifierModel` | future sessions editing either resolver                                                                 |

## Applicable tests

- `test/decider.test.ts` (new, RED-first — AC1, AC2, AC6)
- `test/decider-integration.test.ts` (new, RED-first — AC3, AC4)
- `test/decider-catalog.test.ts` (new, RED-first — AC5)
- `test/shell-guard.test.ts`, `test/cold-jump-retry.test.ts`, `test/gateway-signals.test.ts`, `test/router-identity.test.ts`, `test/fetch-models.test.ts`, `test/public-surface.test.ts`, `test/readme-api-surface.test.ts` (regression ring)

## Known pre-existing issues

- `bun fmt --check` has pre-existing drift in hand-padded docs (`SPEC.md`, `README.md` table padding); the changed TS files are kept formatted without reformatting unrelated files.

## Tasks

- [x] P1 — RED-first contract suite `test/decider.test.ts` pinning `resolveDecider` (pin wins, availability order, last resort, soft undefined, cache per profile, no env reads), the five typed helpers (typed answers, thresholds, timeout, soft failure) and the exported skill file; fails before implementation (validator: `bun test test/decider.test.ts` exits 0 after P1 implementation; expected exit 1 at cut)
      (Implements: S1, S3, S4, S6)
  - Relevant files: test/decider.test.ts
- [x] P2 — Implement `src/core/decider.ts` and wire overflow/retry, cold-jump retry and the tool-policy prefilter; refactor `decision-router.ts`/`auto-router.ts` to consume the primitive without changing their behavior; add RED-first integration suite `test/decider-integration.test.ts` (validator: `bun test test/decider.test.ts test/decider-integration.test.ts test/shell-guard.test.ts test/cold-jump-retry.test.ts test/gateway-signals.test.ts` exits 0)
      (Implements: S1, S3, S4)
  - Relevant files: src/core/decider.ts, src/core/decision-router.ts, src/core/auto-router.ts, src/core/context-overflow-classifier.ts, src/core/cold-jump-retry.ts, src/core/shell-guard.ts, src/core/mid-convo-system.ts, test/decider-integration.test.ts
- [x] P3 — Catalog classifier contract (`GeneratedModelEntry.type`/`inputLimits`, classifier baseline helper, chat exclusion), compaction/mid-convo wiring, recommendation skill; RED-first `test/decider-catalog.test.ts` (validator: `bun test test/decider-catalog.test.ts test/fetch-models.test.ts` exits 0 and `test -f skills/decider-recommend/SKILL.md` exits 0)
      (Implements: S4, S5)
  - Relevant files: src/core/catalog-entry.ts, src/core/catalog-access.ts, src/core/fetch-models.ts, src/core/mid-convo-system.ts, src/core/decider.ts, src/core/index.ts, src/pi/index.ts, skills/decider-recommend/SKILL.md, test/decider-catalog.test.ts
- [x] P4 — Settle: refresh `README.md` + `test/public-surface.snapshot.json`, one changeset fragment, roadmap row, full gate + regression ring + differential against base (validator: `bun run check` exits 0 and `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0)
      (Implements: S6, S7)
  - Relevant files: README.md, test/public-surface.snapshot.json, .changesets/, docs/ROADMAP.md, docs/features/42-decider-core-primitive/SPEC.md

### Planning evidence

| id     | authority-kind | claim                                                                                                                                                                                                                                                                                                                    | source                                                                                                                                               | freshness                                               | affected-decision-or-obligation |
| ------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------- |
| PE-001 | repository     | `decision-router.ts` already holds router-private resolution glue (`resolveDecider`, `DECIDER_MODEL_CANDIDATES`, `deciderProviderPrecedence`) while the core barrel does not export `decision-router.ts`.                                                                                                                | `src/core/decision-router.ts:62-280`; `src/core/index.ts` export list                                                                                | fresh at unit open                                      | O1, O2                          |
| PE-002 | documented     | pi-ai 1.12.0 types expose `ClassifierModel<TApi>` with `type: "classifier"`, `ClassifierContext { state, images?, questions }`, choice/probability answers, `ClassifierResult.stopReason: "stop" \| "error" \| "aborted"`; `ModelRegistry` exposes `findOfType`, `getModelsOfType`, `classify`, `getProviderAuthStatus`. | `node_modules/@earendil-works/pi-ai/dist/types.d.ts:487-540,723`; `node_modules/@earendil-works/pi-coding-agent/dist/core/model-registry.d.ts:30-47` | verified 2026-12-30 against pinned devDependency 1.12.0 | O1, O2, O3                      |
| PE-003 | documented     | pi's ExtensionContext carries `modelRegistry`, `signal`, `ui.confirm`; hooks `tool_call` (result `{block?, reason?}`), `session_before_compact` (result `{cancel?, compaction?}`), `context_with_system` are registered through `pi.on`; `ToolCallEvent` is `{type, toolCallId, toolName, input}`.                       | `node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/types.d.ts:239-279,650,983,1133-1190,1255,1297`                                   | verified 2026-12-30 against pinned devDependency 1.12.0 | O3, O4, O5                      |
| PE-004 | repository     | `qdiv0-config.ts` already calibrates the default classify deadline at 20 000 ms from a measured 1.7–21 s System One latency; `DEFAULT_ROUTER_CONFIG.classifyTimeoutMs = 20_000`.                                                                                                                                         | `src/core/qdiv0-config.ts:183-203`                                                                                                                   | fresh at unit open                                      | O2                              |
| PE-005 | repository     | `src/core/index.ts` is the public core barrel; root re-exports it verbatim; every snapshot name must be backticked in README; `bun run check` enforces tests + coverage gate + typecheck.                                                                                                                                | `test/public-surface.test.ts`; `test/readme-api-surface.test.ts`; `package.json` scripts                                                             | fresh at unit open                                      | O7                              |
| PE-006 | repository     | `GeneratedModelEntry` currently has no `type` or `inputLimits` field; `baselineModels` filters non-chat through the catalog adapter table only; the qdiv0 provider already carries classifier rows with `type: "classifier"` in its own generated catalog.                                                               | `src/core/catalog-entry.ts`; `src/core/fetch-models.ts:215-240`; `/home/agent/projects/pi-qdiv0-unlimited/src/catalog-entry.ts`                      | fresh at unit open                                      | O5                              |
| PE-007 | tool-verdict   | The planned paths classify as tier `standard` (10 executable paths, no escalating signals).                                                                                                                                                                                                                              | `bunx -y @gtrabanco/agentic-workflow@6.0.0-canary.20261230.1 ceremony tier classify --paths <planned set>` output pasted in `## Risk tier`           | fresh at unit open                                      | O7                              |

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                                                                                                                           | phase | task | implementation-owner | validator                                                                                                     | required-evidence    | status   |
| ------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- | ---- | -------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------- | -------- |
| O1            | S1, S3           | `resolveDecider` probes pin → candidates under profile precedence → any available classifier, deduped, returns the model or `undefined`, caches per profile id, and reads no env directly                                | P1    | P1   | implement phase      | `bun test test/decider.test.ts` exits 0                                                                       | Evidence row AC1     | verified |
| O2            | S3               | typed decision helpers return their typed unions, apply the 20 s default / per-call timeout and pinned block thresholds, and fail soft to `undefined`                                                                    | P1    | P1   | implement phase      | `bun test test/decider.test.ts` exits 0                                                                       | Evidence row AC2     | verified |
| O3            | S4               | overflow recovery and cold-jump retry consult `decideRetry` when present and preserve their existing behavior when absent                                                                                                | P2    | P2   | implement phase      | `bun test test/decider-integration.test.ts test/gateway-signals.test.ts test/cold-jump-retry.test.ts` exits 0 | Evidence row AC3a    | verified |
| O4            | S4               | tool-call prefilter runs `decideBlock` before the shell guard, escalates the gray band to `ui.confirm`, skips cheap definitive rules, and preserves shell-guard behavior                                                 | P2    | P2   | implement phase      | `bun test test/decider-integration.test.ts test/shell-guard.test.ts` exits 0                                  | Evidence row AC3b    | verified |
| O5            | S4, S5           | compaction and mid-convo boundaries ask their decision helpers (never writing a summary); classifier catalog contract supports `type: "classifier"` rows and returns `[]` when none exists while chat reads exclude them | P3    | P3   | implement phase      | `bun test test/decider-integration.test.ts test/decider-catalog.test.ts test/fetch-models.test.ts` exits 0    | Evidence row AC4/AC5 | verified |
| O6            | S4               | recommendation skill exists and uses codemode `models.classify()` with no config beyond enabling codemode                                                                                                                | P3    | P3   | implement phase      | `test -f skills/decider-recommend/SKILL.md` exits 0 and `bun test test/decider.test.ts` exits 0               | Evidence row AC6     | verified |
| O7            | S6               | README rows with pending-release citation, snapshot refresh, one changeset fragment, and the full gate                                                                                                                   | P4    | P4   | implement phase      | `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0 and `bun run check` exits 0    | Evidence row AC7     | verified |

## Risk tier

- **Tier** — `standard` (`runner ceremony tier classify --paths src/core/decider.ts,src/core/decision-router.ts,src/core/context-overflow-classifier.ts,src/core/shell-guard.ts,src/core/cold-jump-retry.ts,src/core/idle-watchdog.ts,src/core/mid-convo-system.ts,src/core/auto-router.ts,src/core/index.ts,README.md,test/decider.test.ts,docs/features/42-decider-core-primitive/SPEC.md`: 10 executable paths, task size understood/contained/resumable, signals `[]`) · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Evidence

| AC   | What was run                                                                                                                                                                                                            | Exit / digest | Output (≤2 lines)                                                                                                                                                     | Verified-by        |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| AC1  | `bun test test/decider.test.ts`                                                                                                                                                                                         | exit 0        | 21 pass / 0 fail — pin wins, candidate order, last-resort classifier, soft undefined, per-profile cache, no direct env read                                           | implement phase P1 |
| AC2  | `bun test test/decider.test.ts`                                                                                                                                                                                         | exit 0        | 21 pass / 0 fail — five typed helpers, thresholds 0.75/0.35, 20 s default + 25 ms abort probe, non-stop/throw/timeout/missing soft undefined                          | implement phase P1 |
| AC3a | `bun test test/decider-integration.test.ts test/gateway-signals.test.ts test/cold-jump-retry.test.ts`                                                                                                                   | exit 0        | 51 pass / 0 fail — overflow retry/abort + cold-jump retry/abort with explicit and runtime seams; absent decider keeps existing rules                                  | implement phase P2 |
| AC3b | `bun test test/shell-guard.test.ts test/decider-integration.test.ts`                                                                                                                                                    | exit 0        | 25 pass / 0 fail — block/allow/escalate thresholds, ui.confirm deny/allow/no-UI, cheap read skips classify, shell guard fallback + prefilter order                    | implement phase P2 |
| AC4  | `bun test test/decider-integration.test.ts`                                                                                                                                                                             | exit 0        | 14 pass / 0 fail — compaction cancel/defer/compact (never a custom summary), mid-convo stop surfaces gateway error                                                    | implement phase P3 |
| AC5  | `bun test test/decider-catalog.test.ts test/fetch-models.test.ts`                                                                                                                                                       | exit 0        | 36 pass / 0 fail — classifier catalog conversion/order/`[]`, chat baseline/merge/overlay exclusion, composer keeps classifiers, lazy classifier loader soft undefined | implement phase P3 |
| AC6  | `test -f skills/decider-recommend/SKILL.md` + `bun test test/decider.test.ts`                                                                                                                                           | exit 0        | skill present and asserts `models.classify` / `classifier` / `+codemode`; 21 pass / 0 fail                                                                            | implement phase P3 |
| AC7  | `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` + `bun run check`                                                                                                                                | exit 0        | 9 pass / 0 fail; full gate 1245 pass / 0 fail across 84 files, coverage-gate PASS (86.77 % lines / 88.80 % functions), typecheck clean 217 files                      | implement phase P4 |
| DIFF | `git show origin/main:test/public-surface.snapshot.json > /tmp/aw42/old-snapshot.json && bun run scripts/api-delta.ts --before /tmp/aw42/old-snapshot.json --after test/public-surface.snapshot.json --fail-on-removal` | exit 0        | api-delta: +27 names, -0 names, 0 declarations removed — ./ and ./core +27 each, ./pi +2, 0 removals                                                                  | implement phase P4 |
| FMT  | `bun fmt --check --no-script <changed code/test/new docs>`                                                                                                                                                              | exit 0        | All 21 files are formatted; repo-wide `bun fmt --check` retains pre-existing drift in unrelated hand-padded docs                                                      | implement phase P4 |

## Progress log

- **L1** — 2026-12-30, the request, verbatim: "Apply to this repository: issue #42" — "Apply to this repository: issue #42"
- 2026-12-30 — unit open: branch `feat/42-decider-core-primitive`; planning ledgers frozen; tier `standard` computed → next: P1 RED-first decider contract suite
- 2026-12-30 — P1 RED-first `test/decider.test.ts` (module absent → 1 error / 0 pass), then `src/core/decider.ts` primitive + helpers + skill; GREEN 22 pass / 0 fail → next: P2 integration
- 2026-12-30 — P2 RED-first `test/decider-integration.test.ts`, then overflow/cold-jump/tool-policy wiring (`shell-guard` prefilter first), router delegation to the shared primitive, runtime capture in auto-router; GREEN 14 pass / 0 fail and regression ring green → next: P3 catalog
- 2026-12-30 — P3 catalog classifier contract (`GeneratedModelEntry.type`/`inputLimits`, `baselineClassifierModels`, chat exclusions, lazy typesafe loader + provider-factory auto-wire), mid-convo/compaction wiring, recommendation skill; `test/decider-catalog.test.ts` GREEN 12 pass / 0 fail → next: P4 settle
- 2026-12-30 — P4 settle: README recipe + export tables (`**Since: pending**`/`**Changed in: pending**`), snapshot refreshed (+27 core / +2 pi), one feature changeset fragment `.changesets/2026-12-30-feature-4434131a.md`; `bun run check` exit 0 (1245 pass / 0 fail; coverage 86.77 % / 88.80 %; typecheck 217 files); `bench:check` identical; roadmap Features row writer refused (`invalid-document`) and was routed to the owner (no hand edit) → next: external verifier handoff

## Review

- **R0** — 2026-12-30 · apply inline (aw-apply) · self-verification only; the human is the external verifier. No self-approval.

## Next

- Hand off to the owner as external verifier: branch `feat/42-decider-core-primitive`, full diff, obligations ledger all verified, verification block below. The ROADMAP Features row write was refused by the resolved writer (`invalid-document — Roadmap table header not found (expected line with | NN |)`); routed to the owner, never hand-edited.

## References

- Forge issue #42 — https://github.com/gtrabanco/pi-provider-core/issues/42
- Precedent unit: docs/features/43-published-barrel-exports/SPEC.md (README marker + snapshot discipline).
- AGENTS.md § README discipline, § Version policy, § The stability contract.
- pi-ai classifier contract: `node_modules/@earendil-works/pi-ai/README.md` §Decision models; pi extension hooks: `node_modules/@earendil-works/pi-coding-agent/docs/extensions.md` / `virtual-models.md` / `codemode.md`.
