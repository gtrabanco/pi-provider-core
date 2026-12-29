# Sources — 40-midconvo-guard-result

Fused research+design+plan pass (tier `standard`, block `activity-fusion@1`).
Design rows `INV-*`; plan delta rows `CLAIM-*`. Provenance kinds and certainty
ceilings per DESIGN.md § Provenance.

| id | claim | source | provenance | certainty |
|---|---|---|---|---|
| INV-001 | The guard's repair path returns a hand-built stream with `push`/`end`/`Symbol.asyncIterator` and no `result()` | `src/core/mid-convo-system.ts:234` (`lazyStream()`) | repository | confirmed |
| INV-002 | Wrapper layers resolve terminal messages via `stream.result()` unconditionally | `context-overflow-classifier.ts:372`, `reasoning-only-stream-guard.ts:553`, `cache-anomaly.ts:425`, `http-attempts.ts:651`, `cold-jump-retry.ts:126,131` | repository | confirmed |
| INV-003 | pi-ai's official lazy forward guards with `hasResult(source)` before awaiting; the core's helper copied buffering but omitted the method | `node_modules/@earendil-works/pi-ai/dist/api/lazy.js:22-37` | version-pinned doc (pi-ai 1.12.0 in node_modules) | confirmed |
| INV-004 | `AssistantMessageEventStream.result()` returns `finalResultPromise`, resolved by the terminal `done`/`error` event's extracted message or a non-`undefined` `end(result)` | `node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js:24-31,51-56,78-80` | version-pinned doc | confirmed |
| INV-005 | The family oracle (pi-nan-provider) implements the same guard on the real factory stream (`createAssistantMessageEventStream()`), so it never lacked `result()` | `/home/agent/.pi/agent/npm/node_modules/@gtrabanco/pi-nan-provider/src/mid-convo-system.ts:248` | repository (version-pinned install) | confirmed |
| INV-006 | The lazy import must stay lazy: issue #14 made pi-ai an optional peer for server-side consumers; `loadPiAi()` resolves on first repair use | `src/core/mid-convo-system.ts:222-227,265-281`; `test/mid-convo-lazy-import.test.ts` | repository | confirmed |
| INV-007 | The host-free failure path (F1) must survive: the iterator spin guard checks `ended` so the consumer is released, not spun | `src/core/mid-convo-system.ts:247-268`; `test/mid-convo-lazy-import.test.ts` (RED-first pin) | repository | confirmed |
| INV-008 | Reproduction: on a repair-candidate context, `typeof st.result === "undefined"` and calling it throws `TypeError: st.result is not a function` (measured by the issuer against published 1.12.1 dist) | forge issue #40 repro block | owner answer (issue) | confirmed |
| INV-009 | The fix shape adopted: expose `result()` from the buffered proxy — the Proxy-getter pattern the sibling `rewriteStream` already uses | `src/core/reasoning-only-stream-guard.ts:553-558` (pattern); issue #40 fix options | repository | confirmed |
| INV-010 | AC1 induced from the issuer scenario: `typeof st.result === "function"` and `await st.result()` resolves without throwing on the repair path | forge issue #40 (repro + suggestion) | owner answer (issue) | confirmed |
| INV-011 | AC2 induced from the wrapper scenario: a `result()`-only consumer observes the terminal message for repair-success and no-repair passthrough — the same contract the wrappers already require | the wrapper call sites (INV-002) + pi-nan-provider behavior (INV-005) | repository | confirmed |

## Plan delta claims

| id | claim | source | provenance | certainty |
|---|---|---|---|---|
| CLAIM-001 | A RED-first contract suite fits the repo's own test conventions (network-guarded, agent-dir isolated, `<5 s`, mock.module file-isolation like the existing lazy suites) | `AGENTS.md` § Tests; `test/mid-convo-lazy-success.test.ts` header | repository | confirmed |
| CLAIM-002 | The new suite must not import the real pi-ai stream factory through a path the `mid-convo-lazy-*` suites mock — Bun `mock.module` is file-isolated | `test/mid-convo-lazy-success.test.ts` header (mock.module file isolation note) | repository | confirmed |
| CLAIM-003 | No export changes: `lazyStream` is module-private; the README surface and snapshot move not | `src/core/mid-convo-system.ts:234` (not exported); `test/public-surface.snapshot.json` unchanged names | repository | confirmed |
| CLAIM-004 | Validator target paths exist: `test/mid-convo-lazy-success.test.ts`, `test/mid-convo-lazy-import.test.ts`, `test/defense-chain.test.ts` are present suites | `rg -l` on test/ | repository | confirmed |
