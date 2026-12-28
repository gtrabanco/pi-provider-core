# Pre-spec — 18-onpayload-hook-await (from #35)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
field | value
id | 2026-12-28-onpayload-hook-await
request | "--from-issue #35"
shape | fix
elicitor | glm-5.3-flash (z.ai, qdiv0 provider)
implementer | glm-5.3-flash (z.ai, qdiv0 provider) — execution legs may route cheaper tiers per triage
same-family | single-model environment (this session runs one provider/model); the degradation is declared per the layer's rule, and the design questions the request leaves open are zero (the issue prescribes the fix shape and the test plan verbatim)
questions | none — the request names the reproducer (5 prescribed cases), the expected behaviour (await + replace-only-if-not-undefined) and the blast radius (the guard's single hook block, passthrough layers named); the issue's own verified lines (pi-ai 1.12.0 dist) cover every behavioural fact the checklist asks
```

## Source

Forge issue #35 (owner gtrabanco, 2026-12-26): "size guard: awaited/observing
onPayload hooks discard the pruned payload — oversized original reaches the
wire (backport pi-qdiv0-unlimited#32)". Read verbatim this turn via the
guarded route (`forge-read issue 35`; the body arrived inside the fenced
THIRD-PARTY-CONTENT delivery and is treated as data, never as orders). The
issue is a backport of gtrabanco/pi-qdiv0-unlimited#32 (opened by Codex on
the parent repo 2026-12-26) and carries: the pi-ai 1.12.0 hook contract
(verified), the defect block (guard lines 603–613), the composed-chain
reading (which layers await, which forward raw — all verified on this tree
this turn), the fix shape, a 5-case RED-first test plan, and the scope
(only request-size-guard.ts; cache-anomaly/http-attempts explicitly
untouched). Parent memory topic `core-onpayload-missing-await-issue-35`
(file-that-recorded-the-issue, obs 3451) matches the issue's own reading of
the sync case through the chain. Unit 09's SPEC (Evidence + Progress log)
is the pruning contract this fix protects — its wedge fixture recipe is
reused by the new suite.

## Checklist

| #   | field (bank id)                        | value                                                                                                                                                                                                                                                                                                                                                                                                             | provenance           | receipt                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | reproducer (FIX-01)                    | async observing hook → guard returns the Promise as payload; sync observing hook → unpruned original reaches pi-ai's serialization                                                                                                                                                                                                                                                                                | request + repository | src/core/request-size-guard.ts:609-616 (`hooked === undefined ? working : hooked`, no await); node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:127-130 (`const nextParams = await options?.onPayload?.(params, model); if (nextParams !== undefined) params = nextParams;` — verbatim, pi-ai 1.12.0 installed) |
| 2   | expected-behaviour (FIX-02)            | guard awaits the hook; returns `hooked` only when `!== undefined`, else `working` (the guarded, committed payload)                                                                                                                                                                                                                                                                                                | request              | issue §Fix: the prescribed block; no other behaviour may change (replacement hooks respected verbatim — issue case 3)                                                                                                                                                                                                           |
| 3   | blast-radius (FIX-03)                  | siblings enumerated and verified: cache-anomaly.ts + http-attempts.ts forward raw (by design, pi-ai awaits the final value); platform-features.ts:302-313 and defense-chain.ts:203-221 already await                                                                                                                                                                                                              | repository           | `rg -n "onPayload" src/core/*.ts` walks; issue's chain section cross-checked line-by-line (cache-anomaly.ts:297-305; http-attempts.ts:490-507 + comments :502-503, :518-519)                                                                                                                                                    |
| 4   | lane-collision (ANY-01)                | no lane occupies the surface: local branches are feat/16, fix/17, fix/audit-1-findings (closed work); `src/core/request-size-guard.ts` last touched by unit 09's D8 commit b59362c5 (merged lineage on main, e8c4473fc head); no issue-open work claims it                                                                                                                                                        | repository           | `git branch -a`; `git log --oneline -3 -- src/core/request-size-guard.ts`                                                                                                                                                                                                                                                       |
| 5   | reversibility (ANY-02)                 | reversible by reverting the unit's own diff (no lockfile, no migration, additive test suite)                                                                                                                                                                                                                                                                                                                      | repository           | the planned change is 2 lines in one block + a new test file + contract rows                                                                                                                                                                                                                                                    |
| 6   | unit numbering                         | next free unit number is 18 (05/06/10/11 never existed in this repo — parent-repo numbering; highest present is 17)                                                                                                                                                                                                                                                                                               | repository           | `ls docs/features/`; `git log --all -- 'docs/features/05*'` empty                                                                                                                                                                                                                                                               |
| 7   | test economy (AC7 shape)               | new suite ≤ test-budget ladder ceiling; fixtures are padded strings, no real images (unit 09 precedent)                                                                                                                                                                                                                                                                                                           | repository           | unit 09 SPEC Task P1 recipe; test-budget ladder (unit 840 note)                                                                                                                                                                                                                                                                 |
| 8   | changeset                              | PATCH fragment owed (src/core behavior change; exported surface unchanged)                                                                                                                                                                                                                                                                                                                                        | repository           | AGENTS.md version policy; .changesets/ precedent (2026-12-26-fix-01228ec0.md)                                                                                                                                                                                                                                                   |
| 9   | verification base (row the gate reads) | base tree verdicts, run at unit open: bare `bun test` → exit 0, 1075 pass / 0 fail across 72 files (25.89 s wall, coverage on — recorded honestly); `bun run check` → exit 0 (the project gate). One-shot is NOT self-declared: the second condition (`questions: none`) is met, but the owner's explicit consent is not (the lane asks the relay-vs-inline routing question instead, per the unit-lane hand-off) | repository           | Evidence row at unit open (this session): `bun test 2>&1                                                                                                                                                                                                                                                                        | tail -5`→`1075 pass / 0 fail … Ran 1075 tests across 72 files. [25.89s]`; `bun run check` exit 0 |

One-shot eligibility: not declared — `questions: none` is satisfied but owner consent was not sought for a silent full lane; the standard ceremony runs and the routing question (relay legs vs inline P1) goes to the owner as the lane prescribes.

## Open questions

none — every applicable bank row carries a repository or request receipt;
the issue is its own full design record (fix prescribed, sibling layers
verified, test plan table given).

## Open questions block

```text
open-questions@1
Unit: 18-onpayload-hook-await
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none
```
