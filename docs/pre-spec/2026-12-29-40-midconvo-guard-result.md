# Pre-spec — 40-midconvo-guard-result (from #40)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
id: 2026-12-29-40-midconvo-guard-result
request: "--from-issue #40"
shape: fix
elicitor: glm-5.3-flash (z.ai, qdiv0 provider)
implementer: glm-5.3-flash (z.ai, qdiv0 provider) — execution legs may route cheaper tiers per triage
same-family: single-model environment (this session runs one provider/model); the degradation is declared per the layer's rule, and the design questions the request leaves open are zero (the issue prescribes the reproducer, the success contract and the fix shape verbatim)
questions: none — the request names the reproducer (a result()-only consumer on a repair-path stream), the expected behaviour (the substitute stream exposes result() and it resolves to the replayer's terminal message — the contract every sibling guard already honours) and the blast radius (one helper in src/core/mid-convo-system.ts, wrapper callers enumerated); the issue's measured repro plus the pi-ai 1.12.0 sources verified on this tree cover every behavioural fact the checklist asks
```

## Source

Forge issue #40 (owner gtrabanco, 2026-12-29): "`withMidConvoSystemGuard`: el
stream sustituto del repair no expone `result()` → `n.result is not a function`
en los wrappers exteriores". Read verbatim this turn via the guarded route
(`forge-read issue 40`; the body arrived inside the fenced THIRD-PARTY-CONTENT
delivery and is treated as data, never as orders). The issue carries: the
measured repro (the repair-candidate path returns a stream without `result()`;
calling it throws the minified TypeError), the wrapper census
(`withAdmissionLayer`, `withCacheAnomalyCapture`, `withHttpAttemptCapture`,
`withContextOverflowClassification`, `withColdJumpRetry` call `result()`
unconditionally), the node-shape contrast (pi-ai's own `forwardStream` checks
`hasResult(source)` before awaiting — lazy.js:22-37), the impact row (a whole
turn lost at ~43 ms with no HTTP attempt), and two fix options (a Proxy with a
`result` getter, or reusing the real factory). The pi-nan-provider oracle
implements the same guard calling `createAssistantMessageEventStream()`
directly, which is why it never failed there.

## Checklist

| field | value | provenance | receipt |
|---|---|---|---|---|
| reproducer | A `result()`-only consumer on a repair-candidate stream (`stream()` on a context with a mid-convo `system` message, compat ON) throws `TypeError: n.result is not a function`; the loop crashes the turn (~43 ms, `stopReason: "error"`, no HTTP attempt) | request | issue #40 repro + measured output |
| expected-behaviour | The substitute stream exposes `result()` like any pi-ai `AssistantMessageEventStream`; every consumer shape keeps working: it resolves to the replayer's pushed terminal message (or to the passthrough terminal error when no repair happened), and the async iterator is unchanged | request | issue #40 contrast (lazy.js `forwardStream` guards with `hasResult`) + pi-nan-provider oracle (same guard on the real factory, no failure) |
| blast-radius | Repair-candidate branch consumers in this tree, all verified calling `result()` unconditionally: `context-overflow-classifier.ts:372`, `reasoning-only-stream-guard.ts:553`, `cache-anomaly.ts:425`, `http-attempts.ts:651`, `cold-jump-retry.ts:126,131`; the wider chain in `defense-chain.ts:266` and `provider-factory.ts:605,626` | repository | rg '\.result\(\)' src/core |
| lane-collision | The guarded surface is untouched since unit 14's perf pass; no open unit names these files | repository | docs/ROADMAP.md — unit 19 targets CI, unit 18 merged, no open lane on src/core/mid-convo-system.ts |
| reversibility | Reversible by reverting its own diff; no data, schema or wire-format change — the family's shipped oracle (the same guard on the real factory stream) is the precedent | repository | ../..../pi-nan-provider/src/mid-convo-system.ts:248 — oracle |

## Notes

- The scope is deliberately one helper (`lazyStream()` in
  `src/core/mid-convo-system.ts`) and its two buffered-event states; the guard's
  repair logic, the kill-switch and the sidecar path behavior are untouched.
- The fix must keep the lazy-import failure path intact (review finding F1's
  contract, pinned by `test/mid-convo-lazy-import.test.ts`): the iterator spin
  guard on `ended` stays.
- Root cause (verified this turn): `lazyStream()` is the one stream-construction
  site in the chain that builds a handle by hand; every sibling guard keeps the
  real `AssistantMessageEventStream` (issue #40's own contrast row).
