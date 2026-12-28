# Decisions — 18-onpayload-hook-await

open-questions@1
id | date | type | question | blocks | search-receipt | options | route

## Ledger entries

- **D1** — 2026-12-28 · Q · design — Path protection justification
  (`path-protection-records@1`), required BEFORE the first edit of the new
  test file `test/request-size-guard-hook-await.test.ts` (AGENTS.md
  test-corpus rule; unit 09 D1 precedent):
  - **Path**: `test/request-size-guard-hook-await.test.ts` (new file).
  - **Why a new file**: the contract is pi-ai-hooks-contract-shaped — a
    receiver replica (await + replace-only-if-`!==`-undefined, the exact
    semantics pi-ai 1.12.0 applies at
    `node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:127-130`)
    drives the issue's 5 prescribed cases with unit 09's wedge fixture.
  - **Why not an existing suite**: `test/internals-contract.test.ts` is
    the exports/recognition contract home — it receives only the hook-
    return contract rows (P2), per the issue's scope; the pruning pin
    table (`test/request-size-guard-tool-media-pruning.test.ts`) answers
    AC1/AC2 already at the guard's own return boundary and must not
    absorb a receiver-contract suite. Mixing would blur the per-file
    RED-first evidence AGENTS.md demands.
  - **Validator**: the file is the RED-first driver of P1 (validator:
    `bun test test/request-size-guard-hook-await.test.ts` exits non-zero
    before the await lands).
- **D2** — 2026-12-28 · Q · design — The sync-observing-hook case (issue
  case 2) does NOT reproduce in this repo's composed chain; verified
  against the bytes before the suite was written. Derivation: the guard
  wraps `opts.onPayload` (its wrapper assigned onto the options object
  pi-ai calls), calls the user hook, and — pre-fix — returns `hooked` when
  it is `!== undefined`, else `working`. A sync observer returns
  `undefined`, so the guard already returns `working` (a plain object);
  cache-anomaly/http-attempts forward the return raw (cache-anomaly.ts:297-305,
  http-attempts.ts:490-507, by design) and pi-ai awaits the outer value —
  it receives `working`, the pruned payload. No loss. The Promise
  injection (issue case 1 / AC1) is the live defect here: an ASYNC
  observer makes `hooked = Promise`, `Promise === undefined` is false, so
  the guard returns the Promise; cache-anomaly forwards it (its own hook
  is sync-forwarding, so the Promise survives unchanged) and pi-ai's
  `nextParams !== undefined` is true → `params = Promise` → serialized
  garbage. The parent repo's sync-case loss (unpruned original ships)
  arises from its installation order (guard not outermost); this repo's
  chain pins the guard outermost in the hook composition, so AC1 is the
  defect that reproduces and AC2 is pinned as a regression guard (the
  replica receiver keeps the guard honest if chain order ever changes).
  The issue's chain-structure facts (who awaits, who forwards raw) were
  verified line-by-line and stand; only its sync-case reachability
  reading differs for this tree, recorded here per the no-silent-drift
  rule.
- **D3** — 2026-12-28 · Q · unit-lane — Lane record: unit opened from
  tracked issue #35 via `--from-issue 35`, full ceremony (standard tier,
  verified by `ceremony tier classify` — 4 executable paths, no signals);
  the routing question (relay legs vs inline `/execute-phase 18 P1`) goes
  to the owner per the triage block's `relay: bootstrap-needed` line;
  one-shot not declared (owner consent not sought for a silent full lane).
- **D3.a** — 2026-12-28 · Q · unit-lane — Pre-spec row-9 correction
  (self-caught, same turn): the first row-9 draft claimed "16 fail / suite
  mismatch" for the bare `bun test` before running it; the run exits 0
  (1075 pass / 0 fail, 72 files, 25.89 s — coverage on). The row, the SPEC
  stamp paragraph, and this ledger were corrected to the verified receipts
  before this unit's first commit; the unit's work never inherited the
  false claim. Recorded for the ceremony-failure record (implement-too-
  fast pattern, caught in the authoring turn).
