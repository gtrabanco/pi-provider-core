# Decisions — 09-size-guard-tool-media-pruning

```text
open-questions@1
Unit: 09-size-guard-tool-media-pruning
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none
```

## Ledger entries

- **D1** — 2026-12-26 · Q · design — Path protection justification
  (`path-protection-records@1`), required BEFORE the first edit of the new
  test file `test/request-size-guard-tool-media-pruning.test.ts` (issue #1
  Part 5; AGENTS.md test-corpus rule):
  - **Path**: `test/request-size-guard-tool-media-pruning.test.ts` (new
    file; the issue names this exact path).
  - **Why a new file**: the contract is unit-shaped (8 pinned cases + a
    dedicated fixture recipe, issue Part 4's table) and its forerunner
    lived as exactly this file before the 2026-12-24 removal (memory topic
    `pi-core-perf-pass-2026-12`); `test/core-completion-corrections.test.ts`
    covers only the opt-in user-media fallback (F-perf-1), and
    `test/internals-contract.test.ts` is the issue-directed home for the
    recognition rows only (Part 3: "add the pruning cases there, no new
    suite file" — for the contract cases, not for the pruner suite).
  - **Why not an existing suite**: both candidate homes carry a different
    subject (chain composition order pins; internals exports contract) and
    mixing the 8-case pruner contract into them would blur the RED-first
    evidence the issue demands per-file.
  - **Validator**: the file is the RED-first driver of P1 (validator:
    `bun test test/request-size-guard-tool-media-pruning.test.ts` exits
    non-zero before the wiring lands).
- **D2** — 2026-12-26 · Q · design — The issue's Part 2 premise ("the size
  guard is installed per-provider in provider-factory.ts") is stale: on
  current main the guard installs NOWHERE (rg receipt in the pre-spec row
  3). **Resolution (repository evidence, not a user re-ask)**: execute the
  issue's intent — wire the guard into `composeDefenseChain` (the chain
  the issue Part 2 names and main actually composes), per-provider
  inheritance follows because every provider composes that chain. The
  measured chain in provider-factory.ts stays untouched beyond nothing —
  if the issue's per-provider install ever existed, it would be replaced by
  the chain composition; there is nothing to remove.
- **D3** — 2026-12-26 · Q · design — The issue's Part 3 premise
  ("classifyErrorMessage already maps the marker to `size_limit` — no
  change needed") is stale: the class union is
  overflow|rate_limited|invalid_request|transport|other — no `size_limit`
  exists (pre-spec row 6). **Resolution**: add the `size_limit` class +
  one ERROR_PATTERNS row keyed on the marker text and the old-qdiv0
  compatibility phrase; the DoD checkbox ("sidecar rows keep classifying
  `request_size_limit`") is honored by the existing `error_type` column
  mapping (gateway-side `request_size_limit` rows) plus the mapped-type
  constant — no change needed there; the report-class gap is what gets
  fixed.
- **D4** — 2026-12-26 · Q · design — Old-qdiv0 recognition compat: the
  core marker leaves the provider name from the active profile
  (`exceeds <name> gateway limit`), so a non-qdiv0 profile cannot match the
  historical phrase "exceeds QDivZero gateway limit" (issue Part 2/DoD
  checkbox 3: "keep a compatibility constant so old sidecars still
  recognize the qdiv0 phrasing"). **Resolution ("Decide for me")**: add a
  compilation-time compatibility constant (the old phrase verbatim) used by
  `classifyErrorMessage`'s size_limit row; `isRequestSizeLimitMessage`
  gains the same compat alternative so legacy evidence keeps its meaning.
  Reason: the issue's DoD pins both directions (marker recognized; old
  sidecars keep classifying), the phrase is a frozen historical fact (the
  measured wedge sidecars use it), and `activeProfile().name` varies at
  runtime — a temp-string alternative in the recognizers is the minimal
  honest carrier.
- **D5** — 2026-12-26 · Q · design — Where the chain gets its sessionId for
  spill names: pi-ai forwards `sessionId` in stream options (the guard
  reads it from stream options today, options.sessionId overrides);
  composeDefenseChain adds pass-through option fields (maxBytes /
  spillDir / pruneUserMedia / sessionId) and passes none by default, so
  production behavior resolves exactly as the standalone guard does today
  (env family / stream options), and tests can inject. No new env family,
  no profile change.
- **D6** — 2026-12-26 · leg 2 · design — D4 said "the old phrase verbatim"
  as a compat constant; the owner's vendor-mark sweep
  (`test/core-vendor-marks.test.ts`, unit 02 AC3 + D4 there) forbids any
  `qdiv0|QDivZero|nan|NaN` literal in `src/core` outside the documented
  seams (`profile.ts`, `index.ts`), and it pins the exact string
  `exceeds QDivZero gateway limit` as absent. **Resolution**: recognize
  the pre-rename marker by its SHAPE — `/exceeds [A-Za-z0-9_-]{1,64}
gateway limit/` — the same regex both recognizers (`isRequestSizeLimitMessage`
  and the `size_limit` row of `ERROR_PATTERNS`) use. It matches the
  historical phrase and every profile name with no vendor literal, and
  the vendor-mark sweep stays green untouched (no test was changed). The
  issue's DoD is honored: old sidecars still classify `size_limit`.
  Rejected: adding a seam identifier (would need a test change: forbidden),
  and reading the historical name from a profile field (no profile in the
  core carries a pre-rename alias).
- **D7** — 2026-12-26 · leg 2 · bugfix — `withCacheAnomalyCapture` dropped
  its wrapped `onPayload` hook's return value (`return undefined` after
  calling it), and the size guard returned the chained hook's `undefined`
  instead of its pruned `working` payload. Together they made the composed
  chain ship the ORIGINAL unpruned bytes even though the guard pruned them
  (AC9's composed-chain case failed on exactly that). **Fix**: the cache
  wrapper forwards the hook's return value; the guard falls back to
  `working` when the chained hook yields `undefined` (an observer answers
  nothing; pi-ai then sends whatever the hook returned, so the guard must
  return its decision). Both fixes are additive and pinned by AC9.
