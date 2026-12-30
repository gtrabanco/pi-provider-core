# 40 — midconvo-guard-result

> Lazy buffered stream of the mid-convo repair path exposes `result()` — repair-candidate streams satisfy the full pi-ai stream contract.

type: fix
scope: small
ac-hash: 88c899de722f86700ae20bee7f362a9ca286e0d297df4adaec5524525cb9c33f

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261227.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261227.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
created_by: {"tool":"pi-coding-agent","model":{"name":"GLM 5.3 Flash","version":"unlimited:z.ai/glm-5.3-flash"},"reasoning_effort":"medium"}
```

## Objective

`lazyStream()` — the repair path's substitute stream in `src/core/mid-convo-system.ts`
— gets a `result()` method, so every consumer that resolves a stream's terminal
message (`withAdmissionLayer`, `withCacheAnomalyCapture`, `withHttpAttemptCapture`,
`withContextOverflowClassification`, `withColdJumpRetry`, pi-ai's own
`forwardStream`) works on the repair-candidate path. The buffered proxy stops
crashing a whole turn with `TypeError: n.result is not a function` before any
HTTP request leaves.

## Why

Forge issue #40 (owner, 2026-12-29, observed in production on 1.12.1): the
mid-convo guard returns `lazyStream()` — a hand-built handle with `push`, `end`
and `Symbol.asyncIterator` — on every repair-candidate stream. The outer defense
chain resolves terminal messages with `stream.result()` unconditionally
(`context-overflow-classifier.ts:372`, `reasoning-only-stream-guard.ts:553`,
`cache-anomaly.ts:425`, `http-attempts.ts:651`, `cold-jump-retry.ts:126,131`),
so the turn crashes at ~43 ms with `stopReason: "error"` and no HTTP attempt.
pi-ai's official `forwardStream` guards with `hasResult(source)` before
awaiting (`@earendil-works/pi-ai/dist/api/lazy.js:22-37`); the local helper
copied the buffering but left the method out. The parity oracle
(pi-nan-provider's identical guard) calls `createAssistantMessageEventStream()`
directly and never failed — but the core's issue-#14 contract forbids resolving
the host package eagerly, so the lazy proxy stays and must grow the missing
method.

## User outcome

A turn hit by the opaque gateway 400 on a mid-conversation-system transcript
either repairs transparently or surfaces the gateway's own error — never
crashes the assistant turn with a minified `n.result is not a function` before
the request leaves. `result()`-only consumers over the composed chain observe
the same terminal message the iterator reports.

## Acceptance criteria

1. The stream returned by `withMidConvoSystemGuard(...).stream(...)` on a
   repair-candidate context exposes `result()` as a function and awaiting it
   resolves to the terminal assistant message the replayer produced.
2. A `result()`-only consumer (no `for await`) over that stream observes the
   repair path's terminal message — the `pi-nan-provider`-equivalent contract —
   for both the repair-success path and the no-repair passthrough of a
   terminal error.

## Impact

- Consumers: the whole defense chain downstream of the mid-convo guard —
  classifiers and wrappers that call `stream.result()` unconditionally
  (`rg '\.result\(\)' src/core`); pi-ai hosts consuming
  `withMidConvoSystemGuard` directly; `provider-factory.ts:605,626` and
  `defense-chain.ts:266` wire it into every served request.
- Consumed: `createAssistantMessageEventStream` semantics
  (`AssistantMessageEventStream.result()` resolves the terminal message pushed
  via the final `done`/`error` event or `end(result)`), and the issue-#14
  lazy-import contract (`test/mid-convo-lazy-import.test.ts` pins: pi-ai
  absent ⇒ the iterator still ends with the gateway's error).
- Stops being true: nothing — the fix is strictly additive (a method on a
  hand-built handle); no comment, doc or validator names the old shape.
- Ask-before-touch: none — no live surface on the other side (the family
  oracle in pi-nan-provider is untouched; this repo owns its core copy).

## Surfaces

- src/core/mid-convo-system.ts

## Integration surfaces

| Surface or consumer                                       | Wiring this unit delivers                                                                                               | Status                                                                                                                         |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `composeDefenseChain` / `provider-factory` chain wrappers | the guard's return value satisfies the `AssistantMessageEventStream` shape those wrappers resolve (`result()` included) | `n/a` — those wrappers own their calls; this unit only fixes the guard's return to meet the shape the wrappers already require |

## Non-functional requirements

| Requirement         | Applies to                     | Status                                                                                                                            |
| ------------------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| security-by-default | `src/core/mid-convo-system.ts` | `n/a` — no payload, env or I/O change; the stale-`result`-promise hygiene note in `## Future cost` covers the one behavioral edge |
| error states        | the repair path                | covered by AC1/AC2 — every terminal state (repair success, no-repair passthrough error) resolves `result()` instead of crashing   |
| performance         | `src/core/mid-convo-system.ts` | covered — no allocation on the passthrough path; the fix is closure-scoped                                                        |
| a11y, i18n-and-copy | this unit                      | `n/a` — library code, no UI or copy                                                                                               |

## Retirements

Strictly additive: nothing is removed. Surface inventory via the diff — one
method object on `lazyStream()`'s handle, no exported symbol changes, so
`residual-classify --inventory` has no added public surface to classify.

## Non-goals

- Not touching the repair logic itself (collapse, retry-once, sidecar receipts,
  kill-switch, overflow stand-down) — issue #58's contract stays.
- Not switching `lazyStream()` to the real `createAssistantMessageEventStream`
  eagerly — that re-opens issue #14 (host-free server consumers).
- Not adding `hasResult`-style conditionals in the sibling wrappers — the
  wrappers' unconditional `result()` on a complete stream shape is upstream
  behavior worth keeping; the guard's return is the defect.
- No changes to any wrapper outside `mid-convo-system.ts`.

## Risk tier

- **Tier** — `standard` (`runner ceremony tier classify`: 2 executable paths —
  `src/core/mid-convo-system.ts`, `test/mid-convo-guard-result.test.ts`;
  task_size understood/contained/resumable; signals empty) · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Future

none

## Future cost

| Rule                                                                                                                                                                                                                  | Binds                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Any edit inside `lazyStream()` must keep both the iterator spin-guard on `ended` (F1) and a resolvable `result()` (this unit) — the pair is the handle's completeness contract                                        | future sessions touching `src/core/mid-convo-system.ts`  |
| The stale-`result`-promise hygiene: `result()` resolves even when a consumer iterates before the lazy module loads or the pi-ai import never resolves — pin it with tests when the failure-path suite is next touched | future sessions touching `test/mid-convo-lazy-*.test.ts` |

## Applicable tests

- `test/mid-convo-guard-result.test.ts` (new, RED-first — the two ACs)
- `test/mid-convo-lazy-success.test.ts` (regression — repair path still forwards)
- `test/mid-convo-lazy-import.test.ts` (regression — F1 contract unchanged)
- `test/defense-chain.test.ts` (regression — chain order/behavior unchanged)

## Known pre-existing issues

- pi installed crate 5.1.0-canary.20261227.2 stamps `doc-provenance@1` with a
  canary version its own strict-semver reader refuses (`stamp-invalid`,
  `malformed-version` on `written_by`/`schema`) — workflow-tooling defect, not
  this repo's code. does-not-affect this unit's deliverable.
- Engram probe verdict `degraded` (session-ambiguity findings) at unit open —
  mirror pending; recorded in Evidence. does-not-affect.

## Tasks

- P1 — Add `result()` to the `lazyStream()` handle in `src/core/mid-convo-system.ts` so the repair-candidate stream satisfies the full pi-ai stream contract (validator: `bun test test/mid-convo-guard-result.test.ts` exits 0 with `2 pass`)
  (Implements: S1, S2)
  - Relevant files: src/core/mid-convo-system.ts, test/mid-convo-guard-result.test.ts
- P2 — Run the regression ring around the guard and the composed chain to prove no behavior moved (validator: `bun test test/mid-convo-lazy-success.test.ts test/mid-convo-lazy-import.test.ts test/defense-chain.test.ts` exits 0)
  (Implements: S1, S2)
  - Relevant files: src/core/mid-convo-system.ts

### Planning evidence

| id  | claim                                                                                                          | authority                                                                                                                                      | receipt        |
| --- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| PE1 | The repair path's return value lacked `result()` (issue repro on shipped 1.12.1 dist; same shape on this tree) | src/core/mid-convo-system.ts:234 — `lazyStream()` builds push/end/iterator only                                                                | read this turn |
| PE2 | Sibling guards call `stream.result()` unconditionally                                                          | context-overflow-classifier.ts:372, reasoning-only-stream-guard.ts:553, cache-anomaly.ts:425, http-attempts.ts:651, cold-jump-retry.ts:126,131 | rg this turn   |
| PE3 | pi-ai's own lazy forward guards with `hasResult(source)` before awaiting                                       | node_modules/@earendil-works/pi-ai/dist/api/lazy.js:22                                                                                         | read this turn |
| PE4 | The family oracle resolves the factory stream directly and never failed                                        | /pi-nan-provider/src/mid-convo-system.ts:248                                                                                                   | read this turn |

### Obligations

| obligation-id | authority-source                                           | affected-use-case-or-invariant                                                                                              | phase | task | implementation-owner | validator                                            | required-evidence         | status   |
| ------------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | -------------------- | ---------------------------------------------------- | ------------------------- | -------- |
| OB1           | AC1 (issue #40 expected behaviour)                         | the repair-candidate stream exposes a callable result() resolving to the terminal assistant message                         | P1    | P1   | implement leg        | bun test test/mid-convo-guard-result.test.ts exits 0 | Evidence row AC1          | verified |
| OB2           | AC2 (pi-nan-provider parity contract)                      | a result()-only consumer observes the repair-success terminal message and the no-repair passthrough error without iterating | P1    | P1   | implement leg        | bun test test/mid-convo-guard-result.test.ts exits 0 | Evidence row AC2          | verified |
| OB3           | issue #14 F1 contract (test/mid-convo-lazy-import.test.ts) | host-free failure path unchanged: the iterator still ends with the gateway error when pi-ai cannot resolve                  | P2    | P2   | implement leg        | bun test test/mid-convo-lazy-import.test.ts exits 0  | Evidence row — regression | verified |
| OB4           | chain behavior contract (test/defense-chain.test.ts)       | composed chain order and guards unchanged                                                                                   | P2    | P2   | implement leg        | bun test test/defense-chain.test.ts exits 0          | Evidence row — regression | verified |

## Triaged steps

```text
TRIAGE — 40-midconvo-guard-result (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
Fused: design + plan — one investigate→orient→ask→decide pass, carriers separated (activity-fusion@1)
relay: bootstrap-needed — no packet at .agentic-workflow/relays/40-midconvo-guard-result
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: ASK the owner: relay legs, or inline — the full relay-next line and leg duties live in the triage run recorded in the Progress log
```

Pasted from `runner unit-route --triage 40-midconvo-guard-result`
(2026-12-29, after the unit doc was filled; the full relay-next line — packet
path, leg count 3 = 2 phases + 1 coherence review, and the coherence-review
leg's final duties — is honored verbatim at the hand-off, owner of the wording:
`skills/unit-lane/references/RELAY.md` §Bootstrap). The block is authoritative;
the lane executes only what it lists.

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC | What was run | Exit / digest | Output (≤2 lines) | Verified-by |
| R1 | rg -n 'result' node_modules/@earendil-works/pi-ai/dist/api/lazy.js + src reads | exit 0 | repo-answered — lazy.js:22-37 hasResult guard; core lazyStream() lacks result() (mid-convo-system.ts:234-281) | glm-5.3-flash (design/research pass) |
| R-AC1 | RED at 755aae370 (pre-fix) then GREEN after the fix: `bun test test/mid-convo-guard-result.test.ts` | RED exit 1 · GREEN exit 0 | RED: `TypeError: stream.result is not a function` (3 fail) → GREEN: 3 pass / 0 fail — `typeof result !== "function"` → `"function"`, resolves to the repaired terminal message | leg 1 (P1) |
| R-AC2 | `bun test test/mid-convo-guard-result.test.ts` | exit 0 | 3 pass / 0 fail — AC2a result()-only consumer observes the repair-success terminal message; AC2b result()-only consumer observes the no-repair passthrough error | leg 1 (P1) |
| R-REG | `bun test test/mid-convo-lazy-success.test.ts test/mid-convo-lazy-import.test.ts test/defense-chain.test.ts` | exit 0 | 6 pass / 0 fail — F1 host-free failure path and composed chain unchanged | leg 1 (P1) |
| R-P2 | `bun run check` at 766cf9f52 (P2 re-run: ring + full gate) | exit 0 | 1139 pass / 0 fail across 76 files; coverage-gate PASS (lines 85.97 % / funcs 87.32 %); typecheck clean 208 files | leg 2 (P2) |

| R-P2-changeset | `bun run changeset --type fix --issue 40 --text …` + `prettier --check` on the fragment and the unit's code files | exit 0 | fragment `.changesets/2026-12-29-fix-68e24020.md` written (fix, issue 40, prettier-formatted); prettier-check clean on `src/core/mid-convo-system.ts`, `test/mid-convo-guard-result.test.ts`, the fragment; repo-wide `bun fmt --check` still lists 8 pre-existing offenders (none of them the unit's files) | leg 2 (P2) |
| -------------- | ----------------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- **L1** — 2026-12-29, the request, verbatim:
  ```
  --from-issue #40
  ```
- **E2** — 2026-12-29, `runner unit-route --triage 40-midconvo-guard-result` · exit 0 · steps research..docs, Fused design+plan, Budget strong
- **E3** — 2026-12-29, `runner elicitation check --bank …/ELICITATION.md --spec docs/pre-spec/2026-12-29-40-midconvo-guard-result.md` · exit 0 · 5 rows, 0 questions, questions: none
- **E4** — 2026-12-29, `runner memory probe` · exit 0 · MEMORY PROBE — degraded (session-ambiguity findings recorded; work continues)
- **E5** — 2026-12-29, `runner ceremony tier classify --paths src/core/mid-convo-system.ts,test/mid-convo-guard-result.test.ts` · exit 0 · tier standard, task_size understood/contained/resumable, signals []
- **E6** — 2026-12-29, `runner unit-doc 40-midconvo-guard-result create|validate` · exit 0 · unit-doc-template@1 created; validate ok true (violations: none)
- **E7** — 2026-12-29, `runner phase-lint docs/features/40-midconvo-guard-result/SPEC.md` · exit 0 · P1 PASS (6/6), P2 PASS (6/6), verdict PASS
- **E8** — 2026-12-29, `runner unit-doc 40-midconvo-guard-result section-hash "Acceptance criteria"` · 88c899de722f…33f · frozen into frontmatter ac-hash
- 2026-12-29 05:20 — unit opened, pre-spec pass, triage recorded → 158d2c57b — next: fused design+plan output, then P1
- **P1** — 2026-12-29 05:3 — fused research+design+plan pass done: sources.md INV-001..011 + CLAIM-001..004 journal, decisions.md questions: none, R1 evidence row, AC hash frozen → (this commit) — next: relay/inline hand-off question, then /execute-phase P1
- **P1-exec** — 2026-12-29 15:5 — P1 executed: RED-first `test/mid-convo-guard-result.test.ts` (3 fail at 755aae370: `stream.result is not a function`), then `result()` on the `lazyStream()` handle (`src/core/mid-convo-system.ts`, closure-scoped settle-once promise; F1 `ended` spin-guard untouched) → GREEN 3 pass; regression ring 6 pass → next P2
- **P2-exec** — 2026-12-29 16:2 — P2 executed: regression ring green (3 suites, 6 pass / 0 fail), `bun run check` exit 0 (1139 pass / 0 fail, 76 files, coverage-gate PASS, typecheck 208 files clean), PATCH fragment `.changesets/2026-12-29-fix-68e24020.md` written and prettier'd, prettier-check clean on the unit's code files → (this commit) — next coherence-review leg + receipt boundary

## Review

- **R1** — 2026-12-29 · R · coherence review (attempt 1 of max 3) · fresh
  context · HEAD `1c81b39e939e602ab21a92e701308f06bd5a9533` (branch
  `fix/40-midconvo-guard-result`; merge-base vs `main` = `30eccdb1b`) ·
  review-topology `standard` → mode `fused-inline` (the lane carried the
  fuse; `review-verify` re-ran every validator below for real at the
  reviewed head) · scope: the whole unit result against AC1–AC2 · axes
  code, security, verify, perf · design/a11y/brand/seo skipped (library,
  no UI surface) · checklist: (a) log/Progress entries ↔ the 8-commit
  branch delta — every entry names work the diff contains, no substantive
  change unrecorded (`git diff 30eccdb1b..HEAD --stat`: 9 files, +615/−0,
  no untracked substantive change; `docs/issues/` foreign and unstaged);
  (b) decisions ↔ plan ↔ ACs — the settle-once promise shape (relay log
  leg 1) implements the frozen plan verbatim, `residual-classify --inventory`
  n/a (one method on a hand-built handle, no exported-symbol change),
  non-goals respected (repair loop, wrappers, eager factory untouched);
  (c) Evidence rows re-run at this head — unit suite 9 pass / 0 fail (guard
  3 + ring 6 across the 4 unit files), `bun run check` exit 0 (1139 pass /
  0 fail, 76 files, coverage-gate PASS 85.97 % / 87.32 %, typecheck clean
  208 files), `prettier --check` clean on the fragment + the two unit code
  files, `release-changesets` 36 pass / 0 fail, `phase-lint` PASS (P1 6/6,
  P2 6/6), `unit-doc validate` ok · (d) AC hash — section-hash
  `88c899de722f86700ae20bee7f362a9ca286e0d297df4adaec5524525cb9c33f`,
  unchanged from triage, byte-consistent with the `ac-hash:` frontmatter ·
  negative scan: no `.skip`/`.only`/`.todo` in the new suite; F1
  `ended` spin-guard and OB1–OB4 verified in place · rejection-path check:
  an `error` push settles `result()` from the event payload before the
  buffered wrap, matching pi-ai's factory semantics · findings: **0
  blockers**, 0 corrections owed · Decision: **REVIEW-PASS** (attempt 1 of
  max 3).
- **G1** — 2026-12-29 · G · GATE-RAN | HEAD
  `1c81b39e939e602ab21a92e701308f06bd5a9533` | `bun run check` | exit 0 —
  1139 pass / 0 fail across 76 files; coverage-gate PASS (lines 85.97 % /
  funcs 87.32 %); typecheck clean over 208 files. Declared gate run
  directly at the reviewed head (handshake-gate degrade per unit 18
  precedent — no fabricated gate receipt).

## Next

The close-out ladder is complete: REVIEW-PASS posted as the SHA-bound
receipt at the PR head; PR open awaiting the human merge (the merge closes
#40). After merge: settle the ROADMAP row 40 to `done · <PR>` if the merge
commit does not.

## References

- Forge issue #40 (gtrabanco/pi-provider-core/issues/40) — the defect, repro
  and fix options (`Closes #40` on the PR).
- Pre-spec: docs/pre-spec/2026-12-29-40-midconvo-guard-result.md (`questions: none`).
- Parity oracle: pi-nan-provider src/mid-convo-system.ts (real factory stream).
- pi-ai lazy contract: node_modules/@earendil-works/pi-ai/dist/api/lazy.js:22-37.
- Memory: topic `pi-provider-core-issue-40-missing-result` (obs 3504, diagnosis session).
