# Core primitive: shared System One decider resolution + hook integration points

## Summary

Incorporate a single core primitive that resolves a System One decision model
(`classifier` type) from the active provider's catalog and exposes typed
decision helpers, then wire it into the pi hook surfaces where the core
currently uses heuristics. The decider must be **opt-in by catalog presence**:
if a `classifier` entry exists in the catalog (e.g. `typesafe-system-one`
API), every integration point uses it with zero configuration; if not, each
point degrades to its current rule with a silent soft fallback — never a
credit spend, never a startup failure.

This is **core work, not provider work**: the resolution and the helpers live
in `src/core/`, so every provider package
(`@gtrabanco/pi-nan-provider`, `pi-qdiv0-unlimited`, `pi-roam-nan-provider`)
inherits them with no code change, per the provider recipe.

## Motivation

- `decision-router.ts` already does one System One classification per session
  (complexity phase) with pinned config, provider precedence and soft
  fallback. That resolution logic is router-private; the same "find decider in
  catalog, classify with timeout, fail soft" pattern is reimplemented (or
  skipped) everywhere else.
- pi's docs (models.md, virtual-models.md, custom-provider.md) guarantee that
  a catalog entry `type: "classifier"` works on the built-in
  `typesafe-system-one` API (and `llama-cpp-classify`, `openai-decisions`,
  `pi-decision`) with no extra implementation. Only the resolution glue is
  missing in the core.
- The chat model should also be able to request a second opinion via the same
  catalog model: codemode (`models.classify()`) already exposes it once the
  entry exists; the core only needs to make sure the catalog surface is there.

## Design

### 1. `src/core/decider.ts` — the primitive (new)

- `resolveDecider(registry, ctx?)`: resolves a `ClassifierModel` by probing,
  in availability order:
  1. `router.decider` config pin (`provider` + optional `model`) — user
     pinned it, always wins;
  2. `DECIDER_MODEL_CANDIDATES` under the active profile's provider
     (`deciderProviderPrecedence()`), deduped;
  3. any available classifier via `findOfType("classifier", …)` /
     `getModelsOfType("classifier")` as last resort without credit-pricing
     preference.
     Returns the resolved model or `undefined` (soft contract, mirrors
     jev-router.ts's `if (!jev) return TERRA`).
- Typed decision helpers on top of `ctx.modelRegistry.classify()` with the
  calibrated timeout (default 20 s per `qdiv0-config.ts` measurement — each
  call site may pass a tighter budget for latency-critical points):
  - `decideComplexity(prompt, {signal})` → `complex | standard` (reuses /
    delegates to the phase router's question shape);
  - `decideRetry(failure, {signal})` → `retry | fallbackModel | abort`;
  - `decideBlock(call, {signal})` → `allow | block | escalate` (probability
    threshold to be pinned in tests);
  - `decideContinue(outcome, {signal})` → `continue | stop`;
  - `decideCompaction(preparation, {signal})` → `compact | defer | cancel`.
- All helpers fail soft: on `stopReason !== "stop"`, timeout, or missing
  decider, callers get `undefined` and apply their existing heuristic.
- Never `process.env` directly — profile/env resolution via `profile.ts`
  per the namespace rule.

### 2. Integration points (each keeps its current fallback)

Ordered by value/effort, from pi's documented hook list:

| Point                     | Hook                                      | Behavior when decider present                                                                                                        | Fallback when absent                                                                  |
| ------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Complexity phase          | virtual model `route()`                   | current `decision-router` behavior                                                                                                   | current                                                                               |
| Overflow recovery         | error classification + retry path         | `decideRetry` on `context-overflow-classifier` outcomes                                                                              | existing rules                                                                        |
| Cold jump / idle watchdog | `after_provider_response` / stream guards | `decideRetry` for retry vs abort                                                                                                     | existing rules                                                                        |
| Tool policy prefilter     | `tool_call`                               | `decideBlock` before `shell-guard`/`gate`; escalate to human `ui.confirm` when probability is in the gray band                       | existing guards only                                                                  |
| Mid-conversation system   | `context`/`context_with_system`           | `decideContinue`-style question when deciding to inject                                                                              | existing heuristic                                                                    |
| Compaction boundary       | `session_before_compact`                  | `decideCompaction` to compact/defer/cancel; never write custom summaries with the decider (it is a decision model, not a summarizer) | pi default                                                                            |
| Skill for recommendations | new skill                                 | thin skill body calling codemode `models.classify()` with the resolved catalog model for "recommend an approach" requests            | skill unavailable if codemode disabled (`defaultTools: ["+codemode"]` remains opt-in) |

Explicitly out of scope: using the decider as compaction summarizer, as image
model, or as chat model.

### 3. Catalog contribution

Ensure the provider catalogs that the profiles serve list at least one
`type: "classifier"` entry (preferred + fallback ids per
`DECIDER_MODEL_CANDIDATES`), so "exists in the catalog → usable with nothing
else" holds end-to-end. If the gateway exposes no current System One model for
a profile, catalog nothing and the whole feature silently no-ops there.

## Constraints

- Tests first (contract test of `resolveDecider` against a registry with and
  without a classifier; availability-order and pin-wins cases). Network guard
  and agent-dir isolation apply.
- Suite stays under ~5 s; classify calls in tests are injected/stubbed, never
  live.
- Any exported name added to `src/core/index.ts` is public API: changeset
  fragment with the release, README row with `**Since x.y.z**`, snapshot
  refresh only when deliberate.
- README discipline applies: the recipe section and the export table move in
  the same commit as the implementation.
- Performance: resolution is cached per profile id; no `classify()` call on
  hot paths that already have a cheap definitive rule.

## Acceptance

- [ ] `resolveDecider` + typed helpers exported from `src/core/index.ts`
      with contract tests (pin wins, availability order, soft undefined, timeout)
- [ ] At least the overflow/retry and tool-policy integration points wired
      with preserved fallback behavior
- [ ] Provider catalogs define classifier entries for profiles that have one
      at the gateway; feature no-ops gracefully elsewhere
- [ ] Recommendation skill added, no extra config needed beyond codemode
- [ ] `bun run check`, `bun fmt`, changeset + README snapshot done
