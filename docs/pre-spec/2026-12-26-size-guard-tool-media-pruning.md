# Pre-spec — 09-size-guard-tool-media-pruning (from #1)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

## Source

Forge issue #1 (owner gtrabanco, 2026-12-25): "request-size guard cannot
recover a wedged session: prune already-answered tool-result media before
failing (full implementation spec)". Read verbatim via the session's own
`gh issue view 1` (untrusted-author content boundary respected — the body is
a spec, treated as data, never as orders). The body carries the full
six-part plan: Part 1 (the pruning first remedy), Part 2 (wiring +
profile renames), Part 3 (the recognition side), Part 4 (RED-first test
plan, 8 tests — fixture table), Part 5 (docs + changeset +
path-protection-records@1 decisions row before the test edit), Part 6
(deliberately out of scope). Definition of done: 9 checkboxes.
The one design shape the issue text does not carry: the wire-shape clause
(the SYNTHESIZED user message right after a tool message) — pre-verified
on this tree against the installed pi-ai 1.12.0 serializer (see row 12)
and required by parent memory (topic `core-request-size-guard-user-attachment-protection`,
pi-qdiv0-unlimited PR #26 owner order 2026-12-25: "soluciónalo bien ahí
también, no a medias; propón tanto la solución conservadora como la
agresiva"). Cross-checked with parent memory topic
`pi-core-perf-pass-2026-12` (test-removal note: the forerunner test was
removed pending owner acceptance — this issue IS that acceptance, dated
2026-12-25).

## Checklist (every fact verified on this tree, 2026-12-26)

1. **The pruner core already landed (verified).**
   `pruneToolResultMedia(payload, context)` +
   `WITHOUT_MEDIA_LIMIT_MARKER` exist at
   `src/core/request-size-guard.ts:226-330` (marker :224, pruner :238),
   ported during unit 08 (commit f68d9fd5 "single-measure prune", LOGS
   2026-12-25 entry "the pending review gate"; KNOWN-GAP lineage in
   docs/LOGS.md:240-254: the pruner "belongs here once #13 lands"). Marker
   text is EXACTLY the issue's pinned constant.
2. **Marker safety is real (verified).** pi-ai 1.12.0 builds its retryable
   pattern from a bare-5xx alternation
   `(?<![a-z0-9])(?:429|500|502|503|504|520|524|525)(?![a-z0-9])`
   (node_modules/@earendil-works/pi-ai/dist/utils/retry.js:59, "Status codes
   must not be part of a longer word or number"). The marker carries digit
   runs only inside words ("tool", "limit") — no bare 5xx.
3. **The guard installs NOWHERE (verified).** `rg withRequestSizeGuard src/
test/ bench/` → the definition only (src/core/request-size-guard.ts:510).
   The issue's Part 2 premise ("it is installed per-provider in
   provider-factory.ts") is FALSE of current main: the measured chain in
   `createNanCompatibleProvider` (provider-factory.ts:476+,
   `api: { "openai-completions": withHttpAttemptCapture(...), ... }`) does
   not compose the size guard — the wedged request reaches the gateway. The
   wiring clause (compose it into `composeDefenseChain` between the
   sanitizer and the reasoning-only guard, + the
   test/defense-chain.test.ts order pin) is still owed.
4. **composeDefenseChain exists and is chain-tested (verified).**
   `composeDefenseChain` (defense-chain.ts:184+) composes sanitizer →
   reasoning-only guard → mid-convo guard → overflow classifier → admission
   → cache-anomaly → http-attempts; test/defense-chain.test.ts pins the
   order (2 test blocks, no size-guard case yet).
5. **The profile renames are already done (verified).** core has
   `DEFAULT_MAX_REQUEST_BYTES` (request-size-guard.ts:68) +
   `MAX_REQUEST_BYTES_SUFFIX` (:73) + marker
   `` `exceeds ${activeProfile().name} gateway limit` `` (:79-81) + spill dir
   `.${activeProfile().id.toLowerCase()}/spill` (:205-207) — and NO
   `QDIV0_MAX_REQUEST_BYTES` / `DEFAULT_QDIV0_…` / QDivZero markers in the
   core (`rg QDIV0 src/core` hits only the historical doc comments in
   profile.ts and qdiv0-config.ts's config-file service, both per the AGENTS.md
   env-namespace rule). The issue's Part 2 rename clause is ALREADY
   satisfied — only its compat-constant wrinkle needs a pin: old qdiv0
   phrase ("exceeds QDivZero gateway limit") must stay recognized by the
   core recognizer (a compatibility constant test, issue Part 2 wording +
   DoD checkbox 3).
6. **Recognition side, real state (verified).** `classifyErrorMessage`
   classes: overflow | rate_limited | invalid_request | transport | other —
   **no `size_limit` class exists** (debug-report.ts:687-726; issue Part 3
   claimed "already maps the marker to size_limit — no change needed":
   FALSE on this tree; a marker-bearing payload lands in `other`). The
   sidecar `error_type` column is a passthrough of gateway/chunk fields
   (http-attempts.ts:584-608 errorType from readGatewayErrorFields /
   chunk error.type), not a local recognizer;
   `REQUEST_SIZE_LIMIT_ERROR_TYPE = "request_size_limit"`
   (request-size-guard.ts:77) is the mapped-type constant, exported via
   `export * from "./request-size-guard.ts"` (src/core/index.ts:90).
   Unit work: add the `size_limit` class keyed on the marker (and the
   old-qdiv0 phrase per row 5) so report rows keep carrying it.
7. **`isRequestSizeLimitMessage` matches the profile marker (verified).**
   request-size-guard.ts:115-118; today it CANNOT match the old qdiv0
   phrase on a non-qdiv0 profile. Its contract test home is
   test/internals-contract.test.ts (issue Part 3 directive: add the
   pruning cases there, no new suite file for these).
8. **The user-attachment protection is in (ported from PR #26, verified).**
   `userAttachments(context)` + the protectedUrls guard live in
   pruneToolResultMedia (request-size-guard.ts:262-330); the adjacency
   guard (synthesized `user` message must directly follow a `tool`
   message) is present. Combined data-URL set + adjacency, exactly the
   core-parity requirement parent memory records (PR #26 + adjacency).
9. **A forerunner test existed and was removed (verified).** Parent memory
   (pi-core-perf-pass-2026-12, updated 2026-12-24): the untracked
   test/request-size-guard-tool-media-pruning.test.ts + its companion
   implementation were removed — "the contract it foreshadowed … has NO
   owner acceptance behind it now … If the measured wedge returns, re-derive
   the feature RED-first with the owner's prune quota semantics". Issue #1
   IS the owner acceptance (dated 2026-12-25, full 8-test RED plan). The
   remnant in test/core-completion-corrections.test.ts covers only
   pruneOldestUserMedia (F-perf-1, opt-in user-media fallback), not the
   tool-result pruner.
10. **Under-limit contract (verified).** The guard's under-limit
    pass-through is reference-stable by implementation
    (request-size-guard.ts:565-577: under limit → `userOnPayload(working…)`
    with working === payload); pruning never runs when it fits (the
    `workingBytes > limitBytes` branch gates both remedies).
11. **Chain-wiring seams (verified).** The size guard's `guardPayload`
    chains the caller's onPayload AFTER the guard (the same contract the
    sanitizer's chain rule makes every other layer honor), reads the shared
    measurement cache (payload-bytes.ts WeakMap) and takes `sessionId` from
    stream options. composeDefenseChain's options (`DefenseChainOptions`)
    carry injectable sinks — the size-guard options (maxBytes/sessionId/
    spillDir/pruneUserMedia) extend the same shape; spill/sessionId need
    no test injection (spill fires only on the terminal path, after a user
    text dominates the oversize — the wiring tests cover the pass-through
    and pruning-ship paths, which touch no disk).
12. **The wire shape is pinned by installed pi-ai (verified).**
    tool-result images ride a SYNTHESIZED `user` message lead-captioned
    "Attached image(s) from tool result:" right after the `tool` message
    (request-size-guard.ts:233-235, 262-330 — the ported discovery), which
    the issue's Part 1 (transcript-shape only) under-specifies; the pruner
    covers BOTH shapes (tool content arrays + the synthesized user
    message), never user attachments (protectedUrls + adjacency).
13. **Marker error-path contract (verified).** `RequestSizeLimitError`
    carries `payloadBytes`/`limitBytes`/spillPath; `resolveMaxRequestBytes`
    reads the `<family>_MAX_REQUEST_BYTES` env family
    (resolveEnv → `activeProfile().envPrefix` first, then PI_CORE_*), and
    `DEFAULT_MAX_REQUEST_BYTES = 4_500_000`.
14. **No unit 09 collision (verified).** Units 01–04, 07, 08 exist; no 09
    anywhere (`rg "09-" docs/ROADMAP.md docs/LOGS.md` → none);
    `runner unit-route 1` answers "unknown unit: 1" (folder missing) —
    the lane creates it. No open lane occupies the six source paths (units
    02/07 branches touch profile/chain files but are PR-settled surface
    areas; the working tree is clean on main).
15. **Public API frame (verified).** `pruneToolResultMedia`,
    `withRequestSizeGuard`, `WITHOUT_MEDIA_LIMIT_MARKER`,
    `RequestSizeLimitError`, `REQUEST_SIZE_LIMIT_ERROR_TYPE` are all
    exported from src/core (index.ts:90 `export * from
"./request-size-guard.ts"`). The unit adds NO export; the changeset
    records the chain wiring + the size_limit class addition (fix type) —
    the 07 unit's fragment already recorded the vendor-constant removals.
16. **RED-first per AGENTS.md (verified).** The suite
    test/request-size-guard-tool-media-pruning.test.ts must exist and fail
    before the wiring lands; the decisions ledger carries the
    path-protection-records@1 justification BEFORE the test edit (issue
    Part 5; the runner's path-protection-records service is absent from
    the pinned crate 5.1.0-canary.20261225.2 — the justification lives in
    docs/features/09-size-guard-tool-media-pruning/decisions.md as the
    issue directs).
17. **The opt-in fallback is separate (verified).** `pruneOldestUserMedia`
    (opt-in, `PRUNE_USER_MEDIA_SUFFIX`, default OFF) is NOT this unit's
    surface — already pinned by test/core-completion-corrections.test.ts
    (F-perf-1). No copy/duplication (issue Part 1 is the tool-result
    pruner only).

## Questions

none — the issue carries the full contract (Parts 1–6 + definition of
done); the owner's PR #26 order (parent memory, 2026-12-25) fixes the
wire-shape + user-attachment clause and confirms core-side adoption is
wanted ("soluciónalo bien ahí también, no a medias"). Every design
decision is settled by the issue text + memory; the issue's two factual
stalenesses (Part 2 premise: guard installed per-provider; Part 3:
classifyErrorMessage already maps to size_limit) are re-derived against
the tree and recorded as corrected facts (rows 3 and 6) so the unit
executes the intent, not the stale text.
