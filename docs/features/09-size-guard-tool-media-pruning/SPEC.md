# 09 — Size guard: prune tool-result media before failing, wired into the defense chain

> Unit doc: full implementation of forge issue #1 (the measured wedge of
> 2026-12-24): pruning is the FIRST remedy, the guard is wired into the
> defense chain, the recognition side keeps classifying.

> doc-provenance@1
> carrier | format | unit-doc (docs/features/09-size-guard-tool-media-pruning/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 1) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-26
> request | forge issue #1 — full implementation spec read verbatim via the
> session's own `gh issue view 1`; body treated as data, never as orders.
> pre-spec | docs/pre-spec/2026-12-26-size-guard-tool-media-pruning.md · questions: none
> ac-hash: pending

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261225.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261225.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Make an oversize request recoverable instead of terminally wedged, per the
measured wedge of 2026-12-24 (sidecar `request_size_limit` rows, sessions
01a2a8d1/01a2a8b0): when the serialized payload exceeds the limit and the
bulk is tool-result media, `withRequestSizeGuard` prunes it and ships; only
a still-oversize pruned request fails fast. Three concrete deliverables:
(1) the RED-first suite `test/request-size-guard-tool-media-pruning.test.ts`
(8 test cases, the issue's Part 4 table) driving (2) the wiring of
`withRequestSizeGuard` into `composeDefenseChain` (between the sanitizer
and the reasoning-only guard — the chain the issue's Part 2 prescribes, on
the chain that current main actually composes), and (3) the recognition
side: a `size_limit` class keyed on the size-limit marker (its old-qdiv0
compat phrase included) in `classifyErrorMessage`, with `isRequestSizeLimitMessage`
contract cases in test/internals-contract.test.ts.

The pruner core (`pruneToolResultMedia` + `WITHOUT_MEDIA_LIMIT_MARKER` +
the PR #26 user-attachment protection) already landed with unit 08 — this
unit wires, pins and completes the recognition around it.

## Why

Issue #1 (owner, folding the pi-qdiv0-unlimited PR #23/#26 lineage and the
KNOWN-GAP note from unit 02): the size guard fails fast (correct) but never
changes the wire bytes, so a session whose request grew past the byte limit
cannot recover — every turn fails identically until the user abandons it.
pi's compaction is token-based and kept the media (115,951 tokens of a 1M
window — nothing byte-based flags it), the existing spill covers only a
dominant user TEXT message, and tool-result images accumulate unbounded on
the wire shape pi-ai synthesizes (media mounted on a `user` message
captioned "Attached image(s) from tool result:" right after the tool
message). The pruner exists but installs nowhere: `rg withRequestSizeGuard
src/ test/ bench/` hits only its definition — the wedge is still live on
main. `classifyErrorMessage` has no `size_limit` class (a marker-bearing
payload lands in `other`), so reports lose the wedge's signature. The
forerunner pruning test was removed 2026-12-24 pending owner acceptance
(memory topic pi-core-perf-pass-2026-12); issue #1 dated 2026-12-25 IS that
acceptance, with the full 8-test RED plan.

## User outcome

A provider built on the core recovers automatically: a video-QA loop that
accumulated 3–8 MB of tool-result frames ships the next turn with the
already-answered frames replaced by a short marker (history text, assistant
turns and user-attached images intact); only a genuinely unsalvageable
request (text-only oversize, or the ambiguous user-attachment-lookalike
case) fails fast with the honest pruned-byte count. Debug reports carry
`size_limit` rows so the wedge is measurable; sidecar evidence keeps
classifying `request_size_limit` without changes.

## Acceptance criteria

Numbered per the issue's definition of done + test table (Part 4); each is
command-verified. AC9 keeps the unit doc template's continuation ("AC
numbering continues; later sections stay open").

1. **AC1** — Oversize payload whose bulk is tool-result media ships after
   pruning: the shipped payload's every tool `content` part is
   `type:"text"`, the pruned parts carry `WITHOUT_MEDIA_LIMIT_MARKER`, and
   `bytesOf(shipped) <= limitBytes`.
2. **AC2** — History integrity after pruning: tool text ("Read image file …
   [image/png]") survives next to the marker; assistant turns unchanged;
   user-attached images survive untouched (the PR #26 protection: the
   protectedUrls set + adjacency guard).
3. **AC3** — Non-prunable oversize still fails fast: a text-only oversize →
   `RequestSizeLimitError` with `payloadBytes > limitBytes`,
   `isRetryableAssistantError(error) === false` (pi-ai 1.12.0's retryable
   pattern does not match the message), and never a context-overflow
   reading (the overflow classifier's patterns do not match the size-limit
   wording — the tests pin via the message's own phrasing contract).
4. **AC4** — Under-limit pass-through is byte-identical AND
   reference-stable: the shipped object is the SAME reference
   (`shipped === payload`); pruning never runs when the request fits.
5. **AC5** — The marker and the error text carry no bare-5xx digit run: the
   pi-ai 1.12.0 retryable-5xx regex `(?<![a-z0-9])(?:429|500|502|503|504|520|524|525)(?![a-z0-9])`
   matches neither the marker nor `String(error)`.
6. **AC6** — Repeated pruning across several tool messages: three tool
   messages each carrying images all lose their media in ONE request; the
   request ships.
7. **AC7** — Both media shapes prune: the pi-transcript block
   (`{type:"image", data, mimeType}`) on a `tool` message and the real wire
   shape (`image_url` data URL on the synthesized `user` message captioned
   "Attached image(s) from tool result:" directly after a tool message);
   the input payload object is NOT mutated (deep-copied messages).
8. **AC8** — The marker is exported and stable: `WITHOUT_MEDIA_LIMIT_MARKER`
   importable from src/core and pin-matched verbatim.
9. **AC9** — The guard ships inside the composed chain: a payload that
   prunes ships through `composeDefenseChain` (order-pinned: size guard
   between the sanitizer and the reasoning-only guard; the offending media
   replaced by the marker, user attachments intact); test/defense-chain.test.ts
   updated (one composed-chain pruning case) and green.
10. **AC10** — Non-prunable oversize measured on the PRUNED bytes: the
    terminal error's `payloadBytes` is the byte count of the pruned payload
    (the honest number that would be sent), never the pre-pruned one.
11. **AC11** — Recognition keeps classifying: `classifyErrorMessage` maps a
    marker-bearing message to the new `size_limit` class (old-qdiv0 phrase
    "exceeds QDivZero gateway limit" included via the compatibility
    constant), the other classes unchanged; `isRequestSizeLimitMessage`'s
    contract cases in test/internals-contract.test.ts (profile-marker + old
    qdiv0 phrase + non-match rows, no new suite file).
12. **AC12** — Under the active profile the guard stays provider-neutral:
    the spill dir is `.<profile-id>/spill`, the marker text
    `exceeds <profile-name> gateway limit` (already implemented in unit 08
    — pinned RED-first by this unit's suite so the contract can't regress),
    and the old qdiv0 phrase keeps recognizing inside `isRequestSizeLimitMessage`.
13. **AC13** — Test economy holds: the new suite renders the wedge fixture
    cheaply (padded parts, no real images), no network (test/network-guard.ts
    clean), and the whole suite stays under the ~5 s budget.

## Impact

Consumer-facing surfaces: `src/core/defense-chain.ts`
(composeDefenseChain gains the guard + new options fields),
`src/core/debug-report.ts` (new `size_limit` class in the exported
`DebugErrorClass` union + a row in ERROR_PATTERNS — additive, position
pinned by the class list's consumers' exhaustive row), `src/core/request-size-guard.ts`
(compat constant; possibly a tiny seam for the chain's default options).
`src/core/index.ts` re-exports everything (public API per the stability
contract; no export removed; one changeset fragment owed). Consumers
(pi-nan-provider, pi-qdiv0-unlimited adopters) get the guard active with no
flag and get the recognition class; a provider that prefers the old
fail-fast-without-pruning behavior keeps it via the env family
(`MAX_REQUEST_BYTES` env override of the limit) and never loses
user-attached images. What stops being true: (a) the guard installs nowhere;
(b) a marker-bearing payload classifies as `other`; (c) "the size guard is
installed per-provider" (the issue's stale Part 2 premise — no per-provider
install exists on main to remove).
Backwards-compatible: `composeDefenseChain(api)` keeps type-composing with
zero options; the pruning only engages over the limit; the marker never
touches user-attached images.

- **Tier** — `standard` · **Task Size** — understood · contained risk · resumable from diff
- **Named high-risk item** — none — not a high-tier unit

## Non-goals

- No `maxRequestBytes` model-metadata capability (issue Part 6, separate
  follow-up issue on the pi side, not this core unit).
- No change to `pruneOldestUserMedia` (opt-in user-media fallback, already
  pinned by test/core-completion-corrections.test.ts F-perf-1) beyond what
  the chain's default option value requires (it stays default OFF).
- No aggressive re-encode/downscale path (parent memory's PR #26 Option B —
  follow-up issue only if measured frequency demands).
- No provider-package migrations in this repo; no pi-CORE (pi itself) work.
- No docs rewrite beyond the README row + LOGS entry + changeset (issue
  Part 5); profile.ts's doc comments only if the wiring touches them.
- Findings discovered during implementation never widen the unit's scope.

## Future

- 2026-12-25 · owner (issue #1 Part 6) · model-metadata `maxRequestBytes`
  capability so pi-CORE can compact/recover from byte limits at compaction
  time, not only under the wire guard — **open** (separate follow-up issue
  on the pi side; this unit's pruning works regardless).
- 2026-12-25 · owner (PR #26 order, memory topic
  core-request-size-guard-user-attachment-protection) · aggressive rescue
  path (Option B): lossless re-encode + progressive downscale with spilled
  originals, never silent loss — **open** (follow-up issue only if measured
  frequency of user-manual-attachment oversize demands it).

## Future cost

- Any new pruning remedy must keep the visibility contract the issue pins
  (never prune user-attached images by default; never run on a fitting
  request; markers must carry no bare-5xx digit run) — binds review.
- `classifyErrorMessage`'s class union is additive-only in practice: a new
  class must be added to the union AND to ERROR_PATTERNS in the same change
  (the exhaustive consumers pinned by `bun check`) — binds future
  classifier work.
- The composed chain's order contract (test/defense-chain.test.ts) must
  list the size guard between the sanitizer and the reasoning-only guard —
  future chain additions re-pin it — binds the chain's future work.

## Applicable tests

- test/request-size-guard-tool-media-pruning.test.ts (new, P1) — AC1–AC8,
  AC10, AC12, AC13 pins.
- test/defense-chain.test.ts (existing, P2) — AC9: composed-chain pruning
  ships; order re-pinned with the size guard between sanitizer and
  reasoning-only guard.
- test/internals-contract.test.ts (existing, P2) — AC11: marker
  recognition contract cases (profile marker + old qdiv0 phrase +
  non-matches).
- test/debug-report? — no dedicated suite exists; the class mapping is
  pinned where the issue directs (internals-contract home; the class-list
  exhaustiveness is enforced by `bun check` over the union). Covered by
  the AC11 pins above.
- Full suite: test/network-guard.ts clean, ~5 s budget hold (AC13).
- bench/hot-path.bench.ts — no change (the under-limit path already pays
  one shared WeakMap read; the chain composition adds one
  reference-stable wrapper).

## Known pre-existing issues

- Gate receipt degraded (no handshake gate; units 02/03/04/07/08 precedent):
  `gate-receipt run` verdicts degraded at close-out (`unrecognized-gate-output`
  — the pinned crate carries no `scripts/local-gate.ts` service). Does-not-affect:
  recorded, never fabricated.
- The pre-existing formatting drift in four docs/features files (unit 07's
  E5 note) — does-not-affect: this unit's own files stay fmt-clean.
- pi-ai 1.12.0's retryable pattern list is external and can grow — AC5's
  regex pin is the issue's own (verbatim alternation), so a future pi-ai
  change is caught by the pinned pin, not silently absorbed.
  Does-not-affect this unit's delivery; binds future parity passes.

## Tasks

- P1 — RED-first: write the pruning contract suite — the 8-case pin table
  (prune-and-ship, history integrity, fail-fast terminal contract,
  under-limit reference identity, marker 5xx-safety, multi-tool pruning,
  both wire shapes, marker export) with the wedge-fixture recipe (padded
  base64 data URLs crossing a small test limit before pruning and staying
  under it after); the suite must fail against the current tree
  (validator: `bun test test/request-size-guard-tool-media-pruning.test.ts`
  exits non-zero → RED recorded) (Implements: AC1–AC8, AC10, AC12, AC13)
  - Relevant files: test/request-size-guard-tool-media-pruning.test.ts,
    docs/features/09-size-guard-tool-media-pruning/decisions.md
- P2 — GREEN the created suite: compose `withRequestSizeGuard` into
  `composeDefenseChain` between the sanitizer and the reasoning-only guard
  (chain options extended for pass-through; AC9's composed-chain case
  re-pins the order), and complete the recognition side — the `size_limit`
  report class keyed on the marker plus the old-qdiv0 compatibility phrase,
  with the marker-recognition contract rows in the internals contract
  suite; terminal errors measure the pruned bytes (AC10)
  (validator: `bun test test/request-size-guard-tool-media-pruning.test.ts`
  exits 0 → pass) (Implements: AC9–AC12)
  - Relevant files: src/core/defense-chain.ts, src/core/debug-report.ts,
    src/core/request-size-guard.ts, src/core/index.ts,
    test/internals-contract.test.ts, test/defense-chain.test.ts
- P3 — Regression settle: full suite + typecheck, formatting clean on the
  unit's files (validator: `bun run check` exits 0 → pass)
  (Implements: AC13)

## Evidence

One row per AC: what was run, exit/digest, output (≤2 lines), verified-by.

| AC                  | What was run                                                  | Exit / digest                                          | Output (≤2 lines)                                                                                                                                                           | Verified-by    |
| ------------------- | ------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| RED (P1)            | `bun test test/request-size-guard-tool-media-pruning.test.ts` | exit 1 · 11 pass / 2 fail                              | `(fail) AC9 — the composed defense chain ships a pruned payload …` + `(fail) AC12 — the old qdiv0 phrase still recognizes` — the two P2 gaps the suite was written to drive | leg 1 (P1)     |
| AC1–AC8, AC10, AC12 | `bun test test/request-size-guard-tool-media-pruning.test.ts` | exit 0 · 13 pass / 0 fail                              | the 8-case pin table + composed-chain case + pruned-bytes measurement + profile-neutrality pins all green                                                                   | leg 2 (P2)     |
| AC9                 | `bun test test/defense-chain.test.ts`                         | exit 0 · 4 pass / 0 fail                               | `composeDefenseChain` prunes and ships (pruned marker present, no image bytes survive); the both-sanitized-and-pruned order pin holds                                       | leg 2 (P2)     |
| AC11                | `bun test test/internals-contract.test.ts`                    | exit 0 · 16 pass / 0 fail                              | `size_limit` class maps the profile marker AND the pre-rename phrase; other classes unchanged; `isRequestSizeLimitMessage` contract rows green                              | leg 2 (P2)     |
| D8 correction (R1)  | `bun test test/request-size-guard-tool-media-pruning.test.ts` | RED exit 1 · 13 pass / 1 fail → GREEN 14 pass / 0 fail | new pin RED on ac616a5e (caption-shaped wire attachment PRUNED), GREEN after `userAttachments()` collects `image_url` urls too                                              | correction leg |
| AC13                | `bun run check`                                               | exit 0 · 233 pass / 0 fail, typecheck clean            | the whole 22-file suite under the ~5 s budget; `bun fmt --check` clean on the unit's 7 files                                                                                | leg 2 (P2)     |

> Evidence is verified, not claimed — a reviewer re-runs it.

### Triaged steps

```text
TRIAGE — 09-size-guard-tool-media-pruning (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong,
  evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
Fused: design + plan — one investigate→orient→ask→decide pass, carriers separated
  (activity-fusion@1)
relay: bootstrap-needed — no packet at .agentic-workflow/relays/09-size-guard-tool-media-pruning
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/09-size-guard-tool-media-pruning/
  (charter → docs/features/09-size-guard-tool-media-pruning/SPEC.md) · ASK the owner:
  relay legs, or inline `/execute-phase 09-size-guard-tool-media-pruning P1` · STOP for the
  answer · on "relay" set `State: Active` in
  .agentic-workflow/relays/09-size-guard-tool-media-pruning/status.md then
  agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/09-size-guard-tool-media-pruning",
  leg: "1") as the final action · legs: 4 = 3 phases + 1 coherence review · final duty
  (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc
  as verification record, post the `/review-change` receipt at the PR head, record
  `Review: receipt current at <40-hex>[ · pr <url>]`, and run
  `runner relay check 09-size-guard-tool-media-pruning` to PASS before writing
  `State: Complete`
```

Triage pasted verbatim (machine block). Research already ran at unit creation
(the pre-spec fact checklist, questions: none) and the fused design+plan pass
ran in the same conductor session (the block carries the `Fused:` line;
decisions D1–D5 in decisions.md, sources pre-spec + forge #1 the issue
body + parent memory).

## Progress log

One entry per step: `YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- 2026-12-26 04:55 — unit opened from issue #1 (`--from-issue 1`): pre-spec
  (questions: none, 17 verified facts), unit doc + decisions D1–D5, risk tier
  standard read, triage run and pasted verbatim; memory probe degraded
  (session-ambiguity — recorded, work continues) → pending commit — next:
  owner routing question (relay legs vs inline P1)
- 2026-12-26 — leg 1 (P1, RED-first): `test/request-size-guard-tool-media-pruning.test.ts`
  written — 8-case pin table (AC1–AC8, AC10, AC12) + the composed-chain case
  (AC9) with the wedge fixture (padded base64 data URLs, `LIMIT = 30_000`);
  run RED: `bun test test/request-size-guard-tool-media-pruning.test.ts`
  exit 1, 11 pass / 2 fail (AC9 composed-chain pruning + AC12 old-qdiv0
  compat phrase) — the two P2 gaps the suite drives; `bun x tsc --noEmit`
  clean on the new file, `bun fmt --check` clean → commit 4a0cf6bb — next: P2
  GREEN (chain wiring, `size_limit` class, compat constant, order pin)
- 2026-12-26 — leg 2 (P2, GREEN): `withRequestSizeGuard` composed into
  `composeDefenseChain` between the sanitizer and the reasoning-only guard
  (`DefenseChainOptions` gains `maxRequestBytes`/`spillDir`/`pruneUserMedia`/
  `sessionId` pass-throughs); `classifyErrorMessage` gains the additive
  `size_limit` class keyed on the marker shape; `isRequestSizeLimitMessage`
  recognizes the pre-rename phrase via a shape match (no vendor literal — the
  vendor-mark sweep forbids one in `src/core`, so the compat constant became
  `SIZE_LIMIT_MARKER_SHAPE`); `withCacheAnomalyCapture` forwards its wrapped
  hook's return value (it dropped the guard's pruned payload, the real reason
  the composed chain shipped unpruned bytes); the guard returns its pruned
  `working` when a chained observer hook answers `undefined`. Tests:
  `test/defense-chain.test.ts` gets the composed-chain pruning case + the
  both-sanitized-and-pruned order pin; `test/internals-contract.test.ts` gets
  the AC11 recognition rows. `bun run check` exit 0 (233 pass / 0 fail,
  typecheck clean); `bun fmt --check` clean on the unit's 7 files → commit
  5d4b65af — next: P3 settle + changeset + README/LOGS
- 2026-12-26 — leg 2 (P3 settle carried): `bun run check` exit 0 (233 pass /
  0 fail, typecheck clean over 161 files); `bun fmt --check` clean on the
  unit's 7 files (the 4 remaining are the pre-existing docs drift recorded in
  Known pre-existing issues); `agentic-workflow unit-doc 09-… validate` ok and
  `phase-lint` PASS (P1/P2/P3 6/6). Issue #1 Part 5 carried: README capability
  row "tool-result media pruning" (never touches user-attached images, never
  runs when the request fits), `.changesets/2026-12-26-fix-01228ec0.md`
  (PATCH, issue 1), the docs/LOGS.md session entry, and the api-facts ledger
  entry for the guard + pruning contract. → commit (pending) — next: coherence
  review + close-out ladder (push, PR `Closes #1`, receipt at head, relay check)
- 2026-12-26 — leg 3 (coherence review, attempt 1 of max 3): whole-relay result
  read at ac616a5e (branch `feat/09-size-guard-tool-media-pruning`, base
  `main` @ 729da299), axes code/security/verify/perf, design/a11y/brand/seo
  skipped (library/SDK) → 1 CRITICAL finding **REVIEW-FAIL**: AC2's
  user-attachment protection is inert for the wire shape it exists to protect
  (`userAttachments()` builds its protected set from transcript `image` parts
  while the wire prune compares `image_url` urls; the guard's context carries
  the attachment as `image` parts or not at all) — D8, marks R1/V1/G1 recorded
  in `## Review`. The gate is green at the reviewed head (`bun run check` 233
  pass / 0 fail, typecheck clean, phase-lint PASS) while the AC2 claim is
  refuted by the walks. → commit (pending) → next: correction leg (D8 fix +
  the missing AC2 pin), then review attempt 2 of max 3 + close-out ladder
- 2026-12-26 — correction leg (D8 fix + the missing AC2 pin, before review
  attempt 2): `userAttachments()` now builds the protected set from the same
  part shapes the wire prune compares — transcript `image` data (canonicalized
  to the data-URL form) AND context `image_url` urls (D8) — so the caption-led
  protection holds for both context shapes; the no-context boundary stays
  prunable (an ambiguous caption shape without evidence is indistinguishable
  from synthesized tool media). New AC2 pin RED-first: caption-shaped user
  attachment in wire shape survives the first remedy with context evidence in
  either shape (RED 13/1 on ac616a5e → GREEN 14/0); `bun run check` exit 0
  (234 pass / 0 fail, typecheck clean over 161 files); `bun fmt --check` clean
  on the two touched files → commit (pending) — next: review attempt 2 of max
  3 in a fresh context, then the close-out ladder (push, PR `Closes #1`,
  receipt at head, relay check)
- 2026-12-26 — review attempt 2 (fresh context, whole result incl. the D8
  correction, prior decisions carried): D8 re-verified independently at the
  bytes (reproducer: wire-shaped context → SURVIVES, transcript-shaped
  evidence → SURVIVES, no-context boundary → PRUNED as pinned) and the gates
  re-run at b59362c5 (`bun run check` exit 0 · 234 pass / 0 fail, typecheck
  clean over 161 files, fmt clean, unit-doc validate ok, phase-lint PASS,
  14/0 on the unit's suite) — 0 findings, Decision REVIEW-PASS at 2 of 3 →
  commit (pending) — next: close-out ladder (push, PR `Closes #1` with the
  unit doc as verification record, `/review-change` pass receipt at the PR
  head, `relay check` PASS, `State: Complete`)

## Review

**R1** — 2026-12-26 · R · review-change cycle 1 (attempt 1 of max 3) · HEAD
ac616a5e5c39d64858f273234bce2e0e7a19a1be (branch
`feat/09-size-guard-tool-media-pruning`; base `main` @ 729da299) · axes
code, security, verify, perf · design/a11y/brand/seo skipped (library/SDK,
no UI surface) · worktree clean at pass time · acceptance artifact: the
unit doc's `## Acceptance criteria` (AC1–AC13) · Findings: 1 CRITICAL routed
fix-now, confirmed against the bytes and dispositioned in decisions.md D8 ·
Decision: **REVIEW-FAIL**.

- **G2** — 2026-12-26 · G · GATE-RAN | correction leg (post-D8-fix working
  tree) | `bun run check` | exit 0 — 234 pass / 0 fail across 22 files (657
  expect() calls, incl. the new D8 pin); `✓ No type errors in 161 files`;
  `bun fmt --check` clean on `src/core/request-size-guard.ts` and
  `test/request-size-guard-tool-media-pruning.test.ts` (the 3 pre-existing
  docs-drift files untouched). Re-run of the AC2 finding reproducer now:
  `pruneToolResultMedia(<lookalike wire payload>, <wire-shaped context>)` →
  image SURVIVES (D8's pruned case no longer reproduces); transcript-shaped
  context evidence also protects; `{}` context still prunes (boundary pinned).
- **V1** — 2026-12-26 · V · FINDING-VERIFY at ac616a5e · candidate → confirmed
  1, refuted 0: **AC2's user-attachment protection is inert for the shape it
  exists to protect.** `userAttachments(context)`
  (`src/core/request-size-guard.ts:293`) builds its protected set from
  `image` parts ONLY (`part.type === "image" && typeof part.data === "string"`
  → `data:${mimeType};base64,${data}`), while the wire-shape branch prunes on
  `image_url` parts (`protectedUrls.has(p.image_url.url)`,
  `request-size-guard.ts:364-370`). The payload the guard prunes is the
  SERIALIZED message list, where media are `image_url` parts; the context the
  guard receives carries the same attachment as an `image` part (or nothing at
  all: `shipThroughGuard` passes `context = {}`, and `streamSimple(model,
{ messages }, …)` in the AC9/case passes a context whose media are `image`
  parts while the payload's are `image_url`). Reproducer:
  `pruneToolResultMedia(<lookalike wire payload>, {})` → image PRUNED (not
  protected); `pruneToolResultMedia(<lookalike wire payload>, <same messages
in wire shape>)` → image PRUNED; protection engages ONLY when the context
  happens to carry the media as transcript `image` parts AND the payload
  carries the matching `image_url` url — the one combination the guard never
  receives in production. The AC2 pin does not cover it: the suite's AC2
  fixture attaches its image as a transcript `image` part on a plain `user`
  message WITHOUT the caption lead, so it is never a pruning candidate and
  the protection is never exercised there. Net: a genuine user attachment in
  the ambiguous caption shape is pruned by the first remedy, contradicting
  AC2's "user-attached images survive untouched (the PR #26 protection: the
  protectedUrls set + adjacency guard)". Reachability is the composed chain:
  `withRequestSizeGuard` is the only caller (`pruneToolResultMedia(working,
context)` at `request-size-guard.ts:566`) and the context it knows about is
  the transcript the caller passed to `streamSimple`.
- **G1** — 2026-12-26 · G · GATE-RAN | HEAD ac616a5e | `bun run check` | exit 0
  — 233 pass / 0 fail across 22 files (653 expect() calls); `✓ No type errors
in 161 files`; `bun fmt --check` flags only the 3 pre-existing docs files
  (unit 08 decisions/SPEC, docs/pre-spec/2026-12-25-core-completion.md);
  `unit-doc 09-size-guard-tool-media-pruning validate` → `{"ok": true}`;
  `phase-lint` → PASS, P1/P2/P3 6/6. The gate is green at the reviewed head —
  which is not a claim of the ACs: the suite is green while AC2's protection
  claim is refuted by the walks above (same pattern as unit 08's R1/V1).
- **R2** — 2026-12-26 · R · review-change cycle 2 (attempt 2 of max 3, fresh
  context) · HEAD b59362c5 (branch `feat/09-size-guard-tool-media-pruning`;
  base `main` @ 729da299) · axes code, security, verify, perf ·
  design/a11y/brand/seo skipped (library/SDK, no UI surface) · acceptance
  artifact: the unit doc's `## Acceptance criteria` (AC1–AC13) · focus: the
  whole relay result incl. the D8 correction; prior decisions D1–D7 carried
  forward, D8 verified as applied (disposition "applied" at the bytes) ·
  independent verification: the D8 reproducer re-run (wire-shaped context →
  image SURVIVES; transcript-shaped evidence → SURVIVES; no-context boundary
  → PRUNED, exactly the pinned boundary); the fix matches the finding both
  ways — `userAttachments()` now collects transcript `image` data
  (canonicalized to the data-URL form) AND context `image_url` urls, the
  exact shapes the wire prune compares, and the guard's context is the
  caller's transcript so both evidence shapes occur; the AC2 pin covers the
  wire shape R1 showed unprotected and is RED-first (correction row) · gate
  re-run at the reviewed head (G3) · scope walk over the branch delta
  (check typecheck 161 files clean, additive `size_limit` union + row pair,
  chained-hook return fix pinned by AC9, no vendor literal, under-limit
  reference identity pinned) — 0 in-scope findings · Decision:
  **REVIEW-PASS**.
- **G3** — 2026-12-26 · G · GATE-RAN | HEAD b59362c5 | `bun run check` | exit
  0 — 234 pass / 0 fail across 22 files (657 expect() calls, incl. the D8
  pin); `✓ No type errors in 161 files`; `bun fmt --check` clean on the
  unit's touched files; `unit-doc 09-… validate` → `{"ok": true}`;
  `phase-lint` → PASS (P1/P2/P3 6/6); `bun
test test/request-size-guard-tool-media-pruning.test.ts` exit 0 (14 pass ·
  0 fail).

## Next

Close-out ladder (R2 REVIEW-PASS at b59362c5): commit this review record, push
the branch, open the PR with `Closes #1` and the unit doc as verification
record, post the `/review-change` pass receipt at the PR head, record
`Review: receipt current at <40-hex> · pr <url>` in the relay baton, run
`agentic-workflow relay check 09-size-guard-tool-media-pruning` to PASS, then
`State: Complete`.

## References

- Issue #1: https://github.com/gtrabanco/pi-provider-core/issues/1
- parent-memory topics: `core-request-size-guard-user-attachment-protection`
  (PR #26 port order + option B deferral), `pi-core-perf-pass-2026-12`
  (test-removal note + re-derivation contract), `unit/07-senales-opcionales/doc`,
  `unit/08-core-completion/doc`.
- docs/pre-spec/2026-12-26-size-guard-tool-media-pruning.md
- docs/features/09-size-guard-tool-media-pruning/decisions.md
- docs/LOGS.md:236-254 (KNOWN-GAP lineage: the pruner port deferred to
  after #13; landed in unit 08)
- docs/features/08-core-completion/SPEC.md (the pruner's landing unit)
- docs/features/07-senales-opcionales/SPEC.md (unit-doc shape precedent)
