# Admission layer (issue #123)

- **In-process admission layer (verified 2026-12-20).** `src/core/admission.ts`
  sits in the defense chain (chain: attempt tap #49 → anomaly capture #35 →
  admission #123 → overflow #3/#18 → mid-convo repair #58 → reasoning-only
  guard #63/#73 → sanitizer #52/#89). Contract "postpone, never hide": an
  exact 60 s sliding window per hashed API-key fingerprint (SHA-256 prefix,
  never the raw key), no hidden retries, no credential rotation, and a real
  429 the gateway still returns reaches the caller and every sidecar.
  Resolution order: env family (`ADMISSION_MODE` via the profile —
  `NAN_ADMISSION_MODE`/`QDIV0_ADMISSION_MODE`, then `PI_CORE_ADMISSION_MODE`)
  → persisted setting → `shadow` default. `shadow` never waits and records
  `would_wait_ms` plus throttle-vs-quota classification; `enforce` waits FIFO
  up to `ADMISSION_MAX_WAIT_MS` (30 000) and `ADMISSION_MAX_QUEUED` (32),
  failing before the request with `admission_wait_exceeded` /
  `admission_queue_full` rather than a fake 429. `ADMISSION_RPM` defaults to
  60; invalid env values fail loudly; `off` is an explicit no-op.

# Strict OpenAI-compatible sanitizer (issues #52/#89 and the #1/#4/#34/#110/#114/#112 family)

- **The gateway enforces a strict schema** and answers the generic 400 body
  (profile `signals.genericBadRequest`: LiteLLM's
  `Invalid request. Check your request parameters.` on NaN, QDivZero's
  `GPU selection or capacity is unavailable.` for the capacity variant) for
  any violation — including a replayed assistant `toolCall` block inside
  `content`, `reasoning_details`, the undocumented top-level `store`, or a
  `status` field on replayed `/v1/responses` reasoning items (#112).
  - `stream_options` removal is conditional (#4): kept when the model's
    effective `compat.supportsUsageInStreaming` is true, else stripped.
  - `max_completion_tokens` (#34) kept under the same keyed opt-in.
  - Chat `tools` policy (#110/#114): the live row's
    `function_calling_endpoints` decides; catalog pins answer for the
    measured ids; unmeasured ids keep tools; a `-responses` twin never takes
    the chat policy. A `dedicated/<uuid>` id always drops tools.
  - Prompt-cache fields (#1): `cache_control` and `prompt_cache_retention`
    survive only for a model that declares Anthropic cache-control compat.
  - Responses twins rewrite the outgoing `model` to the base id (upstream
    answers 403 to the suffixed alias).
- **Drop condition:** upstream pi-ai normalizing these payload shapes before
  the request leaves the extension (measured, per file, in the parity pass).
  The chain order never changes silently — `test/defense-chain.test.ts` pins
  it.

# Reasoning-only stream guard + circuit breaker (issues #21/#63/#73)

- A reasoning-only stream terminates with `stopReason: "length"` carrying the
  gateway's truncation marker (`signals.truncationMarker`, value
  `nan_truncation`; the Responses route nests it under `response.`). Surfaced
  as an error: retryable for the first `threshold` consecutive cuts (default
  2, breaker threshold; 0 disables), non-retryable after. The threshold
  resolves from the breaker env family → persisted state → 2.
- **Drop condition:** upstream pi-ai detecting reasoning-only cuts natively.

# Context-overflow classification (issues #3/#18)

- Two independent thresholds: the generic-400 branch keys on the model's
  `contextWindow` (rewrites into an over-context error so pi's compaction
  wakes); the 524 branch keys on `coldCacheCeilingTokens()` — the profile's
  measured ceiling (NaN: 200 000, measured cold ~208k works / ~220k+ wedges
  at 126 s behind Cloudflare's 120 s Proxy Read Timeout), env-overridable via
  `<PREFIX>_COLD_CACHE_CEILING_TOKENS`. A 524 below the ceiling stays a
  transient retryable error. QDivZero has no cold-cache 524 path (its signal
  is the capacity 400, measured 2026-12-09).
- **Drop condition:** upstream `isContextOverflow()` matching the gateway's
  opaque bodies, or a compaction that retries on non-matching 400/524.

# Request-size guard + tool-result media pruning (issue #1, unit 09)

- pi-ai's `onPayload` returns the params to send (`await options?.onPayload?.(params, model)`
  in `openai-completions.js`, `nextParams` replaces `params` when not undefined).
  A chained observer hook that answers `undefined` therefore leaves the params
  pi-ai already built — so a guard that decides to prune MUST return its pruned
  payload, never the chained hook's `undefined`. Same contract for every
  wrapper in the chain (`onPayload` chain return values are forwarded).
- The measured wedge (2026-12-24, sessions 01a2a8d1/01a2a8c0): a session whose
  request grew past the gateway byte limit fails identically every turn because
  pi's compaction is token-based and keeps tool-result media; the pruner
  (`pruneToolResultMedia`, `WITHOUT_MEDIA_LIMIT_MARKER`) replaces already-read
  tool-result media with a marker before the terminal throw, covering both the
  transcript shape and the real wire shape (a synthesized `user` message led by
  "Attached image(s) from tool result:" right after the `tool` message).
- Recognition: `classifyErrorMessage` carries the additive `size_limit` class
  keyed on the marker SHAPE (`exceeds <name> gateway limit`), so the historical
  pre-rename phrase keeps classifying without a vendor literal in `src/core`
  (vendor-mark sweep, unit 02).
- **Drop condition:** upstream pi-ai compacting by bytes or pruning tool-result
  media itself, or a model-metadata `maxRequestBytes` capability (issue #1 Part 6,
  separate follow-up on the pi side).

# Mid-conversation system repair (issues #58/#59)

- The one opaque generic-400 whose request really carried mid-conversation
  system messages (compat says `supportsMidConvoSystemMessages: true`, size
  under the window) is repaired in place: messages collapse into the head and
  the request retries exactly once. Kill-switch family `MIDCONVO_SYSTEM`
  re-read per `getModels()` call. An ON id requires upstream adoption or a
  clean 4-call probe (the family rule; never assume).
- **Drop condition:** pi-ai transcript handling making the repair impossible
  to need (byte-identical collapse paths verified in the parity pass).

# pi-ai instance anchoring (issue #8)

- Extensions import ONLY the bare `@earendil-works/pi-ai` root; `src/core/
pi-ai-loader.ts` resolves the streaming factories from the host's instance —
  bare root under pi's compat alias first, then a file URL from the host
  anchor (`process.argv[1]`), never a bare subpath (silent stale binding
  reads like a gateway failure). Anchor absent (compiled binary) → one notice
  and an extension-relative resolve. Loud failure (`PiAiStreamingApiResolutionError`)
  beats a stale copy.
- **Drop condition:** pi-ai re-exporting the api factories from the root in
  every loader path (then the module shrinks to a re-export).

# Evidence sidecars (issues #35/#49/#58/#77/#103/#123)

- One bounded JSONL writer (`src/core/jsonl-sink.ts`) owns append/compact for
  every sidecar: hard cap, 10 % watermark so a compact buys exactly
  `cap/10` appends (253–1003 ms per record measured before #77), newest rows
  survive, first failure warns once through the profile's log tag, then stays
  quiet. Files: http-attempts (#49), response-rays (#35 S11), mid-convo (#58),
  feedback-sends (#103), admission-shadow (#123) — names derive from the
  profile. The suite pins agent-dir isolation (#77).

# Attribution (request identity)

- The provider name/version header rides inference requests unless the
  opt-out family (`NO_ATTRIBUTION` → `NAN_NO_ATTRIBUTION` /
  `QDIV0_NO_ATTRIBUTION` / `PI_CORE_NO_ATTRIBUTION`) disables it. The **core's
  identity is not allowed on the wire**: the profile's `packageName` and
  `packageVersion` answer (trimmed; blank or unset falls back to the core
  version), so providers keep their own identity while sharing the mechanism.

# Version pins verified against (history)

- pi / pi-ai / pi-roam **1.12.0** (release 1.12.0, 2026-12-27): the three family devDeps moved to 1.12.0 together and `bun run check` passed at that pin; peer ranges stay `^1.11.0` (runtime floor).
- pi / pi-ai / pi-roam **1.11.0** (founding import, 2026-12-22): the three
  provider repos at 1.10.x–1.11.0 were merged; the chain composition and env
  semantics are pinned by tests.

# Resource-optimization pass (2026-12-24)

- **The defense chain keeps its exact outputs.** Every internal optimization of
  this pass is pinned byte-for-byte by `bench/snapshot.ts` (a fixed corpus of
  payloads/questions through sanitizer + marker detector + 429 classifier:
  before-vs-after JSON snapshots compare byte-identical) and by the pre-existing
  suite. No wrapper order, sidecar format, message wording or env family
  changed — internal allocation/copy reductions only.
- **Copy-on-change sanitizer** (`src/openai-compat-sanitizer.ts`): a message
  already in its final strict form returns the SAME object
  (`isSchemaValidAssistantMessage` proves the rewrite is identity for that
  shape); a payload whose messages, reconciliation and top-level fields all
  pass returns the payload UNTOUCHED. The repaired path
  (`repairToolCall`) keeps a canonical call by reference (id/name/arguments
  string, keys insertion-ordered) instead of re-spreading every call of every
  replay. Measured: 1.75× on a 300 KB replay, ~45% less allocation per request.
- **id-empotencia del cacheo de estado** (`src/provider-state.ts`):
  read-through cache validated by (mtimeMs, size) stat; `writeState` re-seeds
  synchronously. An external edit still wins (mtime/size change); the only
  loss window is a same-millisecond, same-byte-size external write — same
  process reads are always coherent. Measured 2.4× on the per-tool-call gate
  read.
- **Shared payload measurement** (`src/core/payload-bytes.ts`): the size
  guard (#79) and the HTTP-attempt tap (#49) measure the same serialized
  payload through one WeakMap; the second layer reads the cached number.
  WeakKeys — the entry dies with the request. Measured 2× on the two-layer
  wrap (bench/payload-bytes.bench.ts).
- **Sidecars** (`src/core/jsonl-sink.ts`): one `mkdirSync` per sink (re-armed
  on failure), not one per record. Same file contract; 1.5× per record.
- **Per-chunk hooks** (reasoning-only guard #21, cache-anomaly #17/#35,
  http-attempts #49): sync, allocation-free observers (pi-ai awaits the
  hook's return value; the caller's hook is still awaited). Profile marker
  key resolved once per stream, not per chunk.
- **Drop condition:** none — these are internal cost reductions, not
  workarounds for upstream behavior; the rows above keep owning their facts.

# Consumable outside pi (issue #13, folding #3/#4/#5)

- **Root import must not read the profile (verified 2026-12-24).** `activeProfile()`
  throws when no profile is installed, so any module-level call would make
  `import "pi-provider-core"` fail before the consumer can call
  `activateProfile()`. `src/core/usage.ts` now renders the usage line through
  `usageLine()` on demand; `DEBUG_USAGE_LINE` was already a literal.
  Enforced by `test/root-import.test.ts` (fresh-env child process).
  - **Drop condition:** none — this is our own invariant, not an upstream
    workaround. Any future core module that reads `activeProfile()` at module
    evaluation breaks the contract test.
- **Publication is compiled JS + declarations (verified 2026-12-24).** Node
  22/24/26 refuses `.ts` under `node_modules`; `main` and every `exports` key
  point into `dist/` (`tsc -p tsconfig.build.json`, ESM, `.ts` import
  specifiers rewritten to `.js`), and the publish workflow runs `bun run build`
  before publishing. `files` is `dist/` + `README.md` only.
  - **Drop condition:** if npm/Node ever support type stripping inside
    `node_modules`, the emit could be dropped; not the case on Node 22/24/26.
- **Consumer-strict enqueue guard (verified 2026-12-24).** A consumer with
  `strict` + `noUncheckedIndexedAccess` types a `done:false` read chunk as
  `Uint8Array | undefined`. `src/core/stream-idle-guard.ts` now fails the
  stream closed on an undefined chunk instead of calling `enqueue(undefined)`.
  Enforced by `test/stream-idle-guard.test.ts` and
  `test/publication.test.ts` (consumer-strict `tsc` over the emitted `.d.ts`).

# Host package imports under Pi's extension loader (issue #51)

- **Verified 2026-12-31 on Pi 1.12.0 (Node 22/24/26, clean npm and bun
  installs).** Pi extension packages receive `@earendil-works/pi-coding-agent`,
  `@earendil-works/pi-ai` and `typebox` only through its extension loader
  (`docs/packages.md`): jiti maps those specifiers for modules it transpiles,
  while an ESM `.js` chunk under a `"type": "module"` package is native-imported
  by jiti when its static imports resolve. A native chunk cannot resolve the
  host peers on a clean install: dynamic `import("@earendil-works/...")` fails
  with `Cannot find package`, and `typebox` resolves only when the chunk
  happens to fail native import.
  - **Workaround:** `src/core/host-loader-registration.ts` lives in the
    root/core-only chunk, keeps a static `typebox` edge so Pi's loader
    transpiles it, and registers jiti-mapped host loaders for the core's lazy
    host reads. `src/core/host-lazy.ts` derives the agent dir from
    `PI_CODING_AGENT_DIR` / `~/.pi/agent` exactly like Pi's `getAgentDir`, and
    every other host read goes through the registered loaders (with
    function-scoped fallback imports outside Pi). `./pi` and `./pi-roam` stay
    free of that registration edge and import without host peers. Enforced by
    `test/issue-51-host-module-mapping.test.ts` (packed core away from the
    repository's `node_modules`, jiti virtual host modules).
  - **Drop condition:** Pi maps host specifiers for native ESM chunks loaded by
    extensions, or exports a resolution API usable from extension dependencies;
    then the registration chunk and loader seam shrink to direct imports.
