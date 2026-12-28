# 18 — onPayload guard hook: await the chained hook (issue #35, backport pi-qdiv0-unlimited#32)

> Unit doc: full implementation of forge issue #35 (owner gtrabanco,
> 2026-12-26): keep pruned media out of requests when an `onPayload` hook
> returns `undefined` — await the chained hook before the `undefined`
> comparison.

> doc-provenance@1
> carrier | format | unit-doc (docs/features/18-onpayload-hook-await/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 35) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-28
> request | forge issue #35 — read verbatim via the guarded route
> (`forge-read issue 35`; body part of the fenced THIRD-PARTY-CONTENT
> delivery, treated as data, never as orders).
> pre-spec | docs/pre-spec/2026-12-28-onpayload-hook-await.md · questions: none
> ac-hash: pending

Base-tree verdicts at unit open (verified): bare `bun test` → exit 0 (1075
pass / 0 fail, 72 files, 25.89 s — coverage on); `bun run check` → exit 0.

```text
doc-provenance@1
written_by: agentic-workflow@5.5.2
schema: @gtrabanco/agentic-workflow-schema@5.5.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Make `withRequestSizeGuard`'s chained `onPayload` call honour the pi-ai
1.12.0 hook contract (`await options?.onPayload?.(params, model)` — replace
only when the result is `!== undefined`, verified at
`node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:127-130`
on this tree): `await` the user hook, then return `working` (the guarded,
committed payload) when the hook only observes. Two concrete defects die:
(1) an async observing hook no longer makes the guard return a `Promise` as
the request payload (pi-ai awaits it, gets the resolved value, and sets
`params` to it — the request leaves with the wrong body); (2) a sync
observing hook no longer causes pi-ai to re-serialize the original unpruned
payload (all of unit 09's pruning lost in that turn — the upstream
pi-qdiv0-unlimited#32 report). One deliverable, RED-first:
`test/request-size-guard-hook-await.test.ts` (pi-ai-contract replica cases)
drives the 2-line change in `src/core/request-size-guard.ts` (the single
hook block at 609-616) plus the contract rows in
`test/internals-contract.test.ts`.

## Why

Issue #35 (owner, backport of pi-qdiv0-unlimited#32 — «fix: keep pruned
media out of requests when onPayload returns undefined», opened by Codex
2026-12-26 on the parent repo): pi-ai awaits every `onPayload` and
substitutes only when the result is `!== undefined`. The guard's chained
block calls without `await`:

- **Async observing hook** (the composed-chain case: any async user
  logger/debug hook under `withCacheAnomalyCapture`):
  `hooked === undefined` is false, so the guard returns the `Promise`
  itself. `withCacheAnomalyCapture` forwards it untouched
  (cache-anomaly.ts:297-305 — passthrough by design), pi-ai awaits it and
  sets `params` to the hook's _own_ return — if the hook observes by
  returning `undefined`, `nextParams` is `undefined` **and the original
  unpruned payload ships**; if the hook builds on the Promise value, pi-ai
  ships a serialized Promise garbage `{}`. Either way the request bytes are
  not the guard's decision, and the Promise path can break serialization
  outright.
- **Sync observing hook**: the guard returns `working` correctly, but the
  issue's upstream reading is that pi-ai keeps the hook's received params —
  the unpruned original — when every layer in between forwards
  `undefined` raw: the pruning of unit 09 is lost in exactly that turn
  (identical to the upstream report).

The context: this repo's own hooks (cache-anomaly, http-attempts) forward
returns raw and rely on pi-ai's final await; platform-features.ts:302-313
and defense-chain.ts:203-221 already await their user hooks (verified this
turn at those lines). The guard is the one block that compares against
`undefined` without awaiting — the defect is exactly one block wide, which
is why the fix is two lines and the unit is one deliverable.

## User outcome

A provider built on the core survives an observing hook: a session that
installed an async logging hook on `stream` keeps unit 09's pruning on the
wire (the pruned payload ships when the hook returns `undefined`, the
hook's replacement ships when it returns one), the request stays
`await`-safe for every downstream layer (no `Promise` ever left the guard),
and debug/HTTP-attempt taps keep receiving the payload the guard decided to
send — never a `Promise` object.

## Acceptance criteria

Numbered per the issue's test plan (5 cases): **AC1-AC5**; AC6-AC7 pin the
composed-chain and internals-contract surfaces the issue names in its
scope/chain sections.

1. **AC1** — RED-first: with the observing hook contract replica (pi-ai
   1.12.0 semantics: `const next = await hook(payload, model); send(next
=== undefined ? payload : next)`), an async observing hook that returns
   `undefined` ships the guard's pruned payload — the bytes pi-ai receives
   are `working` (the pruned object), never a Promise and never the
   original. Fails on the pre-fix tree (the Promise injection).
2. **AC2** — Sync observing hook returning `undefined` ships the pruned
   `working` (the upstream report's case: today the original unpruned
   payload reaches pi-ai through the forwarding layers).
3. **AC3** — Chained observing hooks, sync and async, that return payload
   replacements are respected verbatim (the replacement object, reference
   and key order preserved — the guard measures it, and pi-ai ships the
   replaced object; the guard's own `working` is returned only when the
   hook does not replace).
4. **AC4** — The composed chain (sanitizer → size guard → cache-anomaly,
   then pi-ai's await — the issue's case 4 wording, on the chain current
   main composes) delivers the pruned payload to pi-ai's replica-receiver
   with an async observing hook; no `Promise` ever reaches the receiver.
5. **AC5** — Under-limit pass-through is byte- and reference-identical
   with an observing hook installed: no pruning ran (AC of unit 09 it must
   not regress), the hook still observes, and the receiver gets the
   original reference.
6. **AC6** — `isRequestSizeLimitMessage` contract keeps its
   `isRequestSizeLimitMessage` rows green in
   `test/internals-contract.test.ts` (no recognition regression from the
   guard change; the issue's scope names it only as unchanged).
7. **AC7** — Test economy holds for the new suite (padded-part fixtures,
   no real images, no network via test/network-guard.ts, under the ~5 s
   budget; the new file adds ≤10% test LOC over the production LOC it
   pins, per test-budget ladder).

## Impact

Consumer-facing surfaces: `src/core/request-size-guard.ts`
(`withRequestSizeGuard`, the single hook block — the only behavioral
change: one `await` + the shape the issue prescribes), `src/core/index.ts`
(no change expected — the guard is already re-exported; listed in the
pre-edit classifier scope only), `test/request-size-guard-hook-await.test.ts`
(new, the RED driver), `test/internals-contract.test.ts` (the hook-return
contract rows issued by the issue's case list). What stops being true:
(a) an async observing hook makes the guard return a Promise; (b) a sync
observing hook loses unit 09's pruning in that turn; (c) the guard's
returned value with an observing hook may be a Promise at all.
Backwards-compatible: hooks that return replacements behave exactly as
before; the guard's `working` fallback already existed for the sync case;
no signature, no export, no chain-order change; `bun check` typecheck over
the touched files must stay clean (the wrapped-hook block's inferred return
type becomes `Promise<unknown>` through async — it already declared itself
`async`).

- **Tier** — `standard` · **Task Size** — understood · contained risk · resumable from diff
- **Named high-risk item** — none — not a high-tier unit

## Non-goals

- No change to `withCacheAnomalyCapture` / `withHttpAttemptCapture`
  (cache-anomaly.ts, http-attempts.ts): passthrough-by-design — they
  forward the return raw and pi-ai awaits the final value (verified 297-305
  / 490-507 + comments at :297, :502-503, :518-519); touching them adds a
  microtask to the hot path for no contract reason.
- No `pruneOldestUserMedia` change; no pruning-semantics change (unit 09's
  owner contract stands).
- No `onPayload` typing change in the public option types (the hook was
  always `(p: unknown, m: unknown) => unknown | Promise<unknown>`).
- No provider-package migrations in this repo; no pi-CORE (pi itself) work.
- No docs rewrite beyond the README hooks row if the hooks contract text
  names the old behavior (it does not — checked this turn), the LOGS
  session entry, and the PATCH changeset.
- Findings discovered during implementation never widen the unit's scope.

## Future

- 2026-12-26 · owner (issue #32 upstream, Option B lineage) · aggressive
  rescue path (Option B): lossless re-encode + progressive downscale with
  spilled originals — **open** (already recorded as unit 09's Future row;
  not repeated here as a task).
- 2026-12-27 · owner (pi-runner parity backlog) · the same `await`-before-`undefined`
  comparison exists in pi's own hooks at the pi-CORE side (pi repo issue
  lineage #49/#56) — **open** (out of this repo; recorded for parity
  passes).

## Future cost

- Any wrapper that chains a user `onPayload` and compares against
  `undefined` must `await` first — binds every future chain wrapper
  (cache-anomaly, http-attempts pass-throughs are exempt: they do not
  compare, they forward raw for pi-ai's await).
- The hook-await contract rows live in the new suite;
  test/internals-contract.test.ts carries the recognition rows only —
  binds future contract-test organization.

## Applicable tests

- test/request-size-guard-hook-await.test.ts (new, P1) — AC1-AC5 pins
  (pi-ai contract replica).
- test/internals-contract.test.ts (existing, P2) — AC6: recognition rows
  stay green (no regression from the guard change).
- Full suite: test/network-guard.ts clean, ~5 s budget hold (AC7).
- bench/hot-path.bench.ts — no change (one `await` on a hook the guard
  already called; the fast path with no hook installed is untouched).

## Known pre-existing issues

- Gate receipt degraded (no handshake gate; units 02-04/07-09 precedent):
  `gate-receipt run` verdicts degraded at close-out
  (`unrecognized-gate-output` — the pinned crate carries no
  `scripts/local-gate.ts` service). Does-not-affect: recorded, never
  fabricated.
- The pre-existing formatting drift in docs/features files (unit 07's E5
  note) — does-not-affect: this unit's own files stay fmt-clean.
- pi-ai 1.12.0's hook contract is external and its dist is not repinned
  here — the suite's replica (`await` + replace-only-if-not-undefined) is
  pinned to the issue's verified lines; if pi-ai changes the contract, the
  replica catches the drift by failing the suite.

## Tasks

- P1 — RED-first: write the hook-await contract suite — the pi-ai
  1.12.0 contract replica (await + replace-only-if-`!==`-undefined receiver)
  over `withRequestSizeGuard` with fixtures from unit 09's wedge recipe
  (padded base64 data URLs crossing a small test limit): async-observer
  ships pruned, sync-observer ships pruned, replacement hooks respected
  (sync + async), composed-chain deliver-to-pi-ai case, under-limit
  reference identity with an observer installed (validator:
  `bun test test/request-size-guard-hook-await.test.ts` exits non-zero →
  RED recorded) (Implements: AC1-AC5)
  - Relevant files: test/request-size-guard-hook-await.test.ts,
    docs/features/18-onpayload-hook-await/decisions.md
- P2 — GREEN the created suite: `withRequestSizeGuard`'s chained hook
  block awaits the user hook before the `undefined` comparison (the
  issue's prescribed shape; the guard's own `opts.onPayload` wrapper is
  already `async`), and the hook-return contract rows land in
  test/internals-contract.test.ts (validator:
  `bun test test/request-size-guard-hook-await.test.ts` exits 0 → pass)
  (Implements: AC1-AC6)
  - Relevant files: src/core/request-size-guard.ts,
    test/internals-contract.test.ts
- P3 — Regression settle: full suite + typecheck, formatting clean on the
  unit's files, changeset fragment, LOGS session entry
  (validator: `bun run check` exits 0 → pass) (Implements: AC7)
  - Relevant files: .changesets/, docs/LOGS.md

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                             | phase          | task              | implementation-owner | validator                                                                                            | required-evidence                      | status   |
| ------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------- | ----------------- | -------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------- | -------- |
| AC1           | AC1              | async observing hook: pi-ai replica receiver ships the guard's pruned payload (pre-fix: a Promise reaches the receiver)    | P2 (RED in P1) | hook-await suite  | execute-phase        | `bun test test/request-size-guard-hook-await.test.ts` — exit 0, ≤1 async-observer fail pre-fix (RED) | suite output (RED row, then GREEN row) | verified |
| AC2           | AC2              | sync observing hook: replica receiver ships the pruned payload (regression guard for chain-order changes)                  | P2 (RED in P1) | hook-await suite  | execute-phase        | `bun test test/request-size-guard-hook-await.test.ts` — exit 0                                       | suite output                           | verified |
| AC3           | AC3              | replacement hooks (sync + async) respected verbatim when returning a payload                                               | P2 (RED in P1) | hook-await suite  | execute-phase        | `bun test test/request-size-guard-hook-await.test.ts` — exit 0                                       | suite output                           | verified |
| AC4           | AC4              | composed chain (sanitizer → guard → cache-anomaly) delivers the pruned payload to the pi-ai replica; no Promise reaches it | P2 (RED in P1) | hook-await suite  | execute-phase        | `bun test test/request-size-guard-hook-await.test.ts` — exit 0                                       | suite output                           | verified |
| AC5           | AC5              | under-limit pass-through is byte- and reference-identical with an observing hook installed                                 | P2 (RED in P1) | hook-await suite  | execute-phase        | `bun test test/request-size-guard-hook-await.test.ts` — exit 0                                       | suite output                           | verified |
| AC6           | AC6              | hook-return contract rows in test/internals-contract.test.ts stay green — recognition class unchanged                      | P2             | contract rows     | execute-phase        | `bun test test/internals-contract.test.ts` — exit 0                                                  | suite output                           | verified |
| AC7           | AC7              | test economy: padded fixtures, no network, suite under the ~5 s budget, ≤ test-budget ladder ceiling                       | P3             | regression settle | execute-phase        | `bun run check` — exits 0                                                                            | gate output                            | verified |

## Triaged steps

```text
TRIAGE — 18-onpayload-hook-await (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
Fused: design + plan — one investigate→orient→ask→decide pass, carriers separated (activity-fusion@1)
relay: bootstrap-needed — no packet at .agentic-workflow/relays/18-onpayload-hook-await
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/18-onpayload-hook-await/ (charter → docs/features/18-onpayload-hook-await/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 18-onpayload-hook-await P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/18-onpayload-hook-await/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/18-onpayload-hook-await", leg: "1") as the final action · legs: 4 = 3 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 18-onpayload-hook-await` to PASS before writing `State: Complete`
```

Triage pasted verbatim (machine block, `unit-route --triage` stdout). Research
already ran at unit creation (the pre-spec's verified-facts checklist,
questions: none) and the fused design+plan pass ran in the same conductor
session (the block carries the `Fused:` line; decisions D1-D3 in
decisions.md, sources pre-spec + forge #35 the issue body + memory topic
`core-onpayload-missing-await-issue-35`).

## Evidence

One row per AC: what was run, exit/digest, output (≤2 lines), verified-by.

| AC                 | What was run                                                                                                                                                        | Exit / digest | Output (≤2 lines)                                                                                                                                                                                                                                                                                                                         | Verified-by                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| prep (unit open)   | `runner memory probe`                                                                                                                                               | 0 · degraded  | MEMORY PROBE — degraded · session-ambiguity failed (doctor-error: 2 ambiguous active sessions, 20 closed-space) · all other rows ok — recorded, work continues                                                                                                                                                                            | conductor (lane bootstrap) |
| prep (unit open)   | `bun test` (base tree e8c4473fc, bare)                                                                                                                              | 0             | 1075 pass / 0 fail across 72 files (25.89 s, coverage on) — base-tree verdict recorded before any edit                                                                                                                                                                                                                                    | conductor (lane bootstrap) |
| prep (unit open)   | `bun run check` (base tree)                                                                                                                                         | 0             | gate green at e8c4473fc — the lane's pre-edit gate (turn-contract box 2)                                                                                                                                                                                                                                                                  | conductor (lane bootstrap) |
| AC1–AC5 (P1 RED)   | `bun test test/request-size-guard-hook-await.test.ts`                                                                                                               | 1             | 3 pass / 4 fail, 97 ms — every failing row is the pre-fix Promise injection (`Received: Promise { <resolved> }`): AC1 async observer, AC2 sync observer, AC3 replacement pass-through, AC4 composed chain                                                                                                                                 | leg 1 (P1)                 |
| AC1–AC5 (P2 GREEN) | `bun test test/request-size-guard-hook-await.test.ts`                                                                                                               | 0             | 7 pass / 0 fail — the guard awaits the chained hook before the `undefined` comparison; the replica receiver gets a settled payload on every row                                                                                                                                                                                           | leg 2 (P2)                 |
| AC6 (P2)           | `bun test test/internals-contract.test.ts`                                                                                                                          | 0             | 19 pass / 0 fail — 3 new hook-return contract rows (async observer returns `working`, sync observer identity, replacement verbatim sync+async); recognition rows unchanged                                                                                                                                                                | leg 2 (P2)                 |
| AC1–AC7 (P2 gate)  | `bun run check`                                                                                                                                                     | 0             | 1085 pass / 0 fail across 73 files (33.14 s); coverage-gate PASS (lines 86.67% / funcs 87.63%); typecheck clean over 202 files                                                                                                                                                                                                            | leg 2 (P2)                 |
| fmt (P2)           | `prettier --check src/core/request-size-guard.ts test/internals-contract.test.ts test/request-size-guard-hook-await.test.ts`                                        | 0             | All matched files use Prettier code style (the repo-wide pre-existing 20 offenders unchanged, none of the unit's files)                                                                                                                                                                                                                   | leg 2 (P2)                 |
| AC7 (P3 gate)      | `bun run check` (branch `feat/18-onpayload-hook-await` @ 4e0dcb41b + the P3 changeset/docs commit)                                                                  | 0             | 1085 pass / 0 fail across 73 files (48.90 s); coverage-gate PASS (lines 86.67 % / funcs 87.63 %); typecheck clean over 202 files                                                                                                                                                                                                          | leg 3 (P3)                 |
| AC7 (P3 economy)   | `test-budget --base e8c4473fc` (the ladder sensor)                                                                                                                  | 0 · silent    | `verdict: silent` — 0 added production LOC counted (the 2-line await rewrite nets out), added test 375 lines, reason "no added production LOC in the unit's diff — the ladder does not apply"; suite budget: the new suite runs 7 tests in 283 ms (well under the ~5 s ceiling), padded fixtures only, no network (network-guard preload) | leg 3 (P3)                 |
| AC7 (P3 fmt)       | `prettier --check .changesets/2026-12-28-fix-54f839db.md src/core/request-size-guard.ts test/internals-contract.test.ts test/request-size-guard-hook-await.test.ts` | 0             | All matched files use Prettier code style (the fragment passed through `prettier --write` — the generator emits an unformatted front-matter block); the repo-wide pre-existing 20 offenders untouched                                                                                                                                     | leg 3 (P3)                 |

## Progress log

One entry per step: `YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- 2026-12-28 00:15 — unit opened from issue #35 (`--from-issue 35`): forge
  issue read via the guarded route (`forge-read issue 35`), pre-spec
  written (questions: none, 12 verified facts), unit doc + decisions D1-D3,
  risk tier standard read (`ceremony tier classify` — 4 executable paths,
  no signals), triage run — block pasted below; memory probe verdict
  recorded (degraded, session-ambiguity); branch
  `feat/18-onpayload-hook-await` created from a clean e8c4473fc main →
  (pending commit) — next: owner routing question (relay legs vs inline P1)
- 2026-12-28 02:10 — P1 (leg 1): wrote the RED-first hook-await contract
  suite `test/request-size-guard-hook-await.test.ts` — the pi-ai 1.12.0
  receiver replica (`raw = hook?.(payload, model); next = await raw;
sent = next === undefined ? payload : next`) over `withRequestSizeGuard`,
  the issue's five cases plus the AC5 under-limit identity row, unit 09's
  wedge fixture recipe (padded base64, `LIMIT = 30_000`). RED recorded:
  exit 1, 3 pass / 4 fail (97 ms), every failing row the Promise injection
  → `bun test test/request-size-guard-hook-await.test.ts` (Evidence row
  AC1–AC5 P1 RED) — next: P2 (await before the `undefined` comparison;
  hook-return contract rows in `test/internals-contract.test.ts`)
- 2026-12-28 06:45 — P3 (leg 3): regression settle — `bun run check` exit 0 at 4e0dcb41b (1085 pass / 0 fail, 73 files, 48.90 s; coverage-gate PASS 86.67 % lines / 87.63 % funcs; typecheck clean 202 files); one PATCH changeset fragment `.changesets/2026-12-28-fix-54f839db.md` (`fix`, issue 35, prettier-formatted), `docs/LOGS.md` session entry appended; AC7 economy: `test-budget --base e8c4473fc` → `silent` (0 added production LOC counted — the 2-line await rewrite nets out, added test 375 lines, ladder not applicable), new suite 7 tests in 283 ms, padded fixtures only, network-guard preload intact → `bun run check` (Evidence AC7 P3 gate/economy/fmt rows) — next: coherence-review leg (fresh context) + the receipt boundary (push, PR `Closes #35`, `/review-change` receipt at head, `Review:` line, relay check PASS, `State: Complete`)
- 2026-12-28 05:40 — P2 (leg 2): GREEN. `withRequestSizeGuard`'s chained hook
  block now `await`s the user hook before the `undefined` comparison
  (`const hooked = await (userOnPayload as …)(working, model)`), the issue's
  prescribed shape — a pre-fix async observer made the guard return a
  `Promise` that pi-ai sent as the payload. Corrected the P1 suite's replica
  assertions: the measurable contract is what the receiver _sends_ (`sent`),
  never the raw hook return, because the guard's wrapper is async and `raw`
  is a Promise by construction (the P1 draft asserted `raw` was not a
  Promise — a false-pin that could not go GREEN). Added 3 hook-return
  contract rows to `test/internals-contract.test.ts`. `bun run check` → exit
  0 (1085 pass / 0 fail, 73 files, 33.14 s), coverage-gate PASS, typecheck
  clean, unit files prettier-clean. Every AC evidence row landed →
  `bun run check` (Evidence AC1–AC7 P2 gate) — next: P3 (regression settle +
  PATCH changeset fragment + docs/LOGS.md session entry)

## Review

- **R1** — 2026-12-28 · R · review-change cycle 1 · HEAD 6ad7d97c53e811c73ab9bc14fc456cb29b29ceb9 (merge-base e8c4473fc) · axes code, security, verify, perf — four isolated context-clean finder passes, one fresh session per axis (`review-topology@1` mode `isolated` with degraded `assessment.input: risk-tier missing`; `resolve-passes@1` floor — every pass `spawn: inline` at the orchestrator model, source recorded); design/a11y/brand/seo skipped (library/SDK, no UI surface) · Step-2 preconditions: workspace clean at the frozen head, fold ledger absent → Cycle: 1, zero folded rows · `self-supervising-diff --base e8c4473fc` → 0 findings (21 surface errors from the pinned harness install, unit 04 precedent) · `ceremony review cite` inventory-unreadable (`docs/workflow/GATE_INVENTORY.md` absent) — recorded, never fabricated · Frozen acceptance verified: the `## Acceptance criteria` section recomputes `159dd78da20978742b553ab84cf38339ab7854f0eede087e226b2a0929256b09` and is byte-unchanged since unit open (73ac6ff72) · Coverage per criterion: AC1–AC5 → `test/request-size-guard-hook-await.test.ts` (RED 32a6da3b3 3 pass/4 fail exactly as recorded; GREEN 7/0; mutation check by the verify pass: reverting the `await` at request-size-guard.ts:611 fails the suite 5 pass/2 fail on a clean worktree), AC6 → `test/internals-contract.test.ts`, 3 hook-return rows, 19 pass/0 fail, recognition class unchanged, AC7 → `bun run check` exit 0 + `test-budget` silent verdict + fmt rows · All four passes returned FIND-tables; every candidate verified against the reviewed bytes before classification: 0 BLOCKER / 0 CRITICAL / 0 WARNING, 5 SUGGESTION (report-only, none persisted): the fixed `/tmp` spill paths are never created (pruning keeps the padded wedges under LIMIT, verified empty after runs), the receiver replicas are typed once per suite (D1-separated by design; drift risk noted for a future refactor), one in-test Promise assertion duplicates `assertPruned`'s pin, oversized hook-replacement forwarding is the pre-existing verified contract (the diff adds only the `await`), and a misbehaving hook's settle time is unbounded (future docs note) · Refuted during verification: an in-workspace gate failure observed mid-review traced to foreign parity-notice WIP in the shared checkout — the gate re-verified green twice on clean worktrees at the reviewed head, and foreign `scripts/parity-notice.ts` is byte-identical to base at that commit · Verify-pass receipts: all four validators re-run for real at the reviewed head (hook-await suite 7/0, internals-contract 19/0, prettier 4 files exit 0, full gate exit 0 with coverage-gate PASS 86.67 % / 87.63 % and typecheck clean 202 files); RED commit 32a6da3b3 reproduces its recorded 3 pass/4 fail; no skip/only/todo in the diff; network-guard held; non-goals respected · Review-leg housekeeping: a foreign parity-notice commit (9c9ff6c89) landed mid-review on this branch and was relocated to `feat/parity-notice-core-adoption` before the receipt boundary; the reviewed head is untouched · Decision: REVIEW-PASS
- **G1** — 2026-12-28 · G · GATE-RAN | HEAD 6ad7d97c53e811c73ab9bc14fc456cb29b29ceb9 | `bun run check` | exit 0 — 1085 pass / 0 fail across 73 files; coverage-gate PASS (lines 86.67 % / funcs 87.63 %); typecheck clean over 202 files; `prettier --check` clean on the unit's four files (both the orchestrator's run at the reviewed head and the verify pass's clean-worktree re-run agree). Declared gate run directly at the reviewed head (handshake gate degrade per the recorded pre-existing issues — no fabricated gate receipt).

## Next

Close-out ladder complete at the coherence-review leg: REVIEW-PASS posted as the
SHA-bound receipt at the PR head; PR open awaiting the human merge (see
`docs/LOGS.md`). After merge: settle the ROADMAP row 18 to `done · <PR>` if the
merge commit does not.

## References

- Issue #35: https://github.com/gtrabanco/pi-provider-core/issues/35
- upstream PR: gtrabanco/pi-qdiv0-unlimited#32 (same defect + fix shape)
- parent memory topic: `core-onpayload-missing-await-issue-35`
- docs/pre-spec/2026-12-28-onpayload-hook-await.md
- docs/features/18-onpayload-hook-await/decisions.md
- docs/features/09-size-guard-tool-media-pruning/SPEC.md (the pruning
  contract this fix protects; the wedge fixture recipe)
- src/core/request-size-guard.ts:609-616 (the defect block)
- node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:127-130
  (the verified hook contract)
