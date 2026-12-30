# 41 — nan-contract-deviations

> Eight measured contract deviations the NaN vendor layer repairs (issue #41 — sanitizer dedicated pass, attribution seam, sync sidecars, served-set composer): the core re-adopts the published contracts so the vendor repairs can delete themselves.

type: fix
scope: small
ac-hash: 7f1081437c2bd3059e624e1a71f2f16755bf6eac17dd6aef92506403727b3a36

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261227.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261227.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
created_by: {"tool":"pi-coding-agent","model":{"name":"GLM 5.3 Flash","version":"unlimited:z.ai/glm-5.3-flash"},"reasoning_effort":"max"}
```

## Objective

The eight #41 deviations land their published-contract behaviour in the core so
`pi-nan-provider`'s vendor repair modules (`src/nan-sanitizer.ts`,
`src/nan-attribution.ts`, `src/nan-sidecar.ts`, `src/served-set.ts`) become
verbatim re-exports and delete themselves, per their own self-delete clauses
(D-138-01/03/05):

1. **Dedicated-pass composition** — `sanitizeOpenAICompatPayload({dedicated:true})`
   runs its dedicated deletions even when a top-level strict patch fired, and
   the dedicated pass itself drops function `tools` + `tool_choice` together
   with reasoning controls / remote image URLs / incompatible `response_format`.
2. **Attribution env family** — `providerAttributionOptedOut` resolves the full
   profile family (`<PREFIX>_NO_ATTRIBUTION` → aliases → `PI_CORE_NO_ATTRIBUTION`),
   not the bare suffix.
3. **Attribution value** — `providerAttributionHeaderValue()` returns
   `<identity>@<version>` where identity is the profile's package name with any
   leading `@` scope glyph removed (`gtrabanco/pi-nan-provider@1.12.2`).
4. **Sync evidence sinks** — `createHttpAttemptFileSink().record()`,
   `createResponseRayFileSink().record()`, `createCacheAnomalyFileSink().record()`
   and `createAdmissionShadowFileSink().record()` leave the row on disk when
   they return (issue #77(row-on-disk) contract), via a sync agent-dir
   resolver in `host-lazy.ts` that the shipped sinks use by default.
5. **GPU block settings key** — the persisted GPU shell block key resolves
   through the profile: historical `<sidecarPrefix-bySettingsFile>GpuShellBlocked`
   identity for installed profiles, `gpuShellBlocked` otherwise — precisely: the
   key is `<settingsFile-minus-`-provider.json`>GpuShellBlocked` when that
   historical identity is declared, else `gpuShellBlocked` (the nan profile's
   file `nan-provider.json` ⇒ `nanGpuShellBlocked`, matching the vendor's
   written state and pi's own settings rows).
6. **Composer purity** — `createServedSetComposer(overlayMap, deps?)` composes
   without a catalog install (no `catalogRegistry()` call in the compose path);
   the #65 C2 fast paths stay (healthy set → the provider's own array;
   #32 non-chat drop and overlay rebuild remain exactly as the #65 suite pins).

## Why

Forge issue #41 (owned 2026-12-29, Spanish): eight measured deviations of the
installed `pi-provider-core@1.12.1` from the contract the NaN vendor layer
repairs; every reproducer re-measured on this tree this turn (probes in
sources.md, eight of eight still live). The consumer's published contracts are
not opinions: the vendor's repair modules carry self-delete clauses
("deletes itself when the core ships the fix; both predicates then answer the
same thing the vendor layer already returns" — D-138-01/03/05), so the core
change is the consumer's own requested end state. Attribution (2–3) is a
privacy contract (`NAN_NO_ATTRIBUTION` documented in the vendor README since
before the core adoption), the sidecars (4) are the issue-#77 evidence contract
(a debug report during a broken session must see the rows), the settings key
(5) preserves a pre-sweep user's persisted block from silently re-enabling, and
the composer (6–7) is a behavioural contract (pure compose, own-array identity)
plus the registry coupling defect D-138-05 measured.

## User outcome

A provider built on this core (any profile) gets the shipped contracts back:
the dedicated GPU route receives schema-conformant payloads on every request
shape; `NAN_NO_ATTRIBUTION=1` (or the profile's own prefix) stops the identity
header; attribution identifies without the npm scope glyph; a turn that ends in
a broken session leaves its evidence rows on disk; a pre-sweep GPU shell block
stays blocked; a provider without a catalog install can still compose served
sets; and the NaN vendor layer deletes its four repair files, ending the
dual-maintenance window D-138 opened.

## Acceptance criteria

1. Dedicated-pass composition: with `dedicated: true`, every request whose
   top-level strict patch fired still receives the dedicated deletions —
   a payload carrying `store`, `stream_options`, `max_completion_tokens` or an
   empty `tools` array plus `reasoning_effort`/remote images/incompatible
   `response_format` comes out with ALL of: tools + `tool_choice` dropped when
   the dedicated route demands it (the drop-tools contract of D-138-01),
   reasoning controls deleted, remote image parts dropped, `response_format`
   outside `text`/`json_object` removed. `dedicated:true, dropTools:true`
   drops tools on every payload shape measured in the issue.
2. `providerAttributionOptedOut({ NAN_NO_ATTRIBUTION: "1" })` is true with a
   nan-family profile active (any truthy token), and still true for
   `{ NO_ATTRIBUTION: "1" }` as a core-generic read (the suffix stays a
   documented alias through the family read); `PI_CORE_NO_ATTRIBUTION` resolves
   when no prefixed name is set. `resolveProviderAttributionEnabled` keeps
   honouring the legacy `enableInstallTelemetry: false` after the opt-out.
3. `providerAttributionHeaderValue()` with the nan profile answers
   `gtrabanco/pi-nan-provider@<version>` — the profile's `packageName` without
   the leading `@` glyph; the published README row's exact format.
4. Each of the four file sinks' `record()` (http-attempts, response-rays,
   cache-anomaly, admission-shadow) leaves its JSONL row on disk before
   returning when the agent dir resolves a default path and when an explicit
   `filePath` is passed (the #77 agent-dir-isolation contract); the bounded
   sinks keep the core's `sidecarCompactionPlan` arithmetic and the async
   fallback for a caller that still passes an async resolver.
5. `writeGpuShellBlocked(true)` persists the profile's historical key
   (`nanGpuShellBlocked` under the nan profile, `gpuShellBlocked` under a
   generic profile), `readGpuShellBlocked()` answers it, and a file written by
   the vendor's raw key (`nanGpuShellBlocked`) is read by the core reader under
   the nan profile.
6. `createServedSetComposer(overlayMap, deps)` composes with
   `clearCatalogAccess()` installed-state (no access): no throw, output
   unchanged — every #65 suite contract (C1 value-equality, C2 same-array
   healthy-set identity, `not.toBe(base)` for sets needing work, non-chat drop,
   kill-switch, attribution strip) holds identically with and without a catalog
   install; a mode that would need catalog data acts on the composer's own
   injected inputs only.

## Impact

- Consumers: `pi-nan-provider` (the vendor layer deletes its four repair
  modules and re-points 11+ suites), every provider built on the core;
  `debug-report.ts` reads the same four sidecars through the same now-sync
  paths; `defense-chain.ts` and `provider-factory.ts` install the sinks.
- Consumed: the profile seam (`activateProfile`, `sidecarFile`, `envCandidates`,
  `envFamilyName`), `getAgentDir` lazy resolution (#14 contract — sync
  derivation plus a pre-seed hook, never an eager host import at module
  evaluation), `catalog-access.ts` (read-side only; `NON_CHAT_MODEL_IDS` keeps
  its accessor for factory/existing consumers — the composer stops depending
  on it), the vendor's raw `writeState` patch-path (5 must tolerate it).
- Stops being true: `createServedSetComposer` requires a catalog install
  (issue: measured pure compose throws) — its docstring/README row change;
  `providerAttributionOptedOut` reads one bare env name (its README row text —
  "reads `<PREFIX>_NO_ATTRIBUTION`" — matches the family read now);
  `default*Path()` are async (README rows + snapshot change to sync strings);
  the GPU key is fixed `gpuShellBlocked` (README row + vendor contract row).
- Ask-before-touch: none — every behavioural fact is the consumer's own
  published contract or this tree's measured state; no live surface outside the
  repos involved (the vendor file changes belong to `pi-nan-provider`, its own
  future unit).

## Surfaces

- `src/core/openai-compat-sanitizer.ts`
- `src/core/attribution.ts`
- `src/core/host-lazy.ts`
- `src/core/http-attempts.ts`
- `src/core/response-rays.ts`
- `src/core/cache-anomaly.ts`
- `src/core/admission.ts`
- `src/core/jsonl-sink.ts`
- `src/core/provider-state.ts`
- `src/core/profile.ts`
- `src/core/catalog-access.ts`
- `src/core/provider-factory.ts`

## Integration surfaces

| Surface or consumer                           | Wiring this unit delivers                                                                                                                                                       | Status                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `pi-nan-provider` vendor layer (its own unit) | every repair module's self-delete clause becomes actionable: nan-attribution (2+3), nan-sanitizer (1), nan-sidecar sync sinks (4) + settings key (5), served-set composer (6–7) | `n/a` — those files live in the consumer repo; the delete-self flips are its own sweep rows |
| `debug-report.ts`                             | reads the four sidecars via the same paths; sync default paths make its `await default*Path()` calls unchanged-in-value                                                         | `n/a` — pure consumer of the sidecar path helpers; behavior identical                       |
| `defense-chain.ts` / `provider-factory.ts`    | sink construction unchanged at call sites; `record()` now leaves rows on disk synchronously                                                                                     | covered by AC4                                                                              |

## Non-functional requirements

| Requirement         | Applies to                                                                            | Status                                                                                                                                                                                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| security-by-default | attribution family read                                                               | covered by AC2 — the privacy switch works under the documented name; `PI_CORE_NO_ATTRIBUTION` stays as the generic knob (AGENTS.md env-namespace law: precedence historical → aliases → `PI_CORE_*`); the header value keeps its `readFileSync` best-effort plus cache |
| error states        | sink path resolution                                                                  | covered by AC4 — best-effort never throws; sync derivation failure falls back to async resolution (lazy import) and warns once through the same channel                                                                                                                |
| performance         | sanitizer (dedicated pass), composer (no registry call), sinks (sync path no promise) | covered — the dedicated pass reuses the strict pass's copy; compose drops one registry indirection; record() drops one promise hop on the default path                                                                                                                 |
| a11y, i18n-and-copy | `n/a` — library code, no UI or copy                                                   | `n/a` — this unit touches no UI                                                                                                                                                                                                                                        |

## Retirements

Strictly behavioural; no exported symbol is removed. The composer's registry
dependency is retired (a constraint, not a symbol): `catalog-access.ts` keeps
its exports, `NON_CHAT_MODEL_IDS()` keeps its callers (factory, images,
fetch-models). Surface inventory: `runner residual-classify --inventory --base
main` at implementation time; no new exported surface is planned (AC-seam
helpers stay module-internal unless the profile key seam needs one export).

## Non-goals

- The #40 lazyStream(`result()`) defect is NOT this unit (its own issue, unit
  40, PR #44 open).
- No change to the strict sanitizer shapes already shipped (#52/#89/#110/#101/
  #112/#114 contracts) — the dedicated pass only gains its promised deletions.
- No vendor-repo edit here: `pi-nan-provider`'s repair-file deletion is its own
  sweep row in its own unit.
- No new env family, no renamed exported symbol, no package.json version move
  in this unit's commits (the release step/changeset owns that).
- No change to the #14 lazy-import contract: the host specifier still resolves
  inside function calls; the sync derivation never falls back to bundling a
  host path guess beyond the documented `PI_CODING_AGENT_DIR`/`~/.pi/agent`
  contract pi itself defines (dist/config.js `getHomeAgentDir`).

## Risk tier

- **Tier** — `standard` (`runner ceremony tier classify`: 15 executable paths
  — 11 src + 4 new suites; task_size understood/contained/resumable;
  signals `[]`) · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Future

none

## Future cost

| Rule                                                                                                                                                              | Binds                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Attribution identity + opt-out reads must stay profile-family reads (`envCandidates`/`envFamilyName`), never bare `process.env` (AGENTS.md env-namespace law)     | future sessions touching `src/core/attribution.ts`                                                           |
| Sink default paths stay sync; an async host re-introduction must keep `record()` synchronous by falling back to the last-resolved dir (the cache is the contract) | future sessions touching `src/core/http-attempts.ts`, `response-rays.ts`, `cache-anomaly.ts`, `admission.ts` |
| Compose stays registry-free: a new composer stage must take its data through `deps` or its own map, never `catalogRegistry()`                                     | future sessions touching `src/core/provider-factory.ts`                                                      |

## Applicable tests

- `test/issue-41-dedicated-composition.test.ts` (new, RED-first — AC1)
- `test/issue-41-attribution-contract.test.ts` (new, RED-first — AC2+AC3)
- `test/issue-41-sync-sidecars.test.ts` (new, RED-first — AC4+AC5)
- `test/issue-41-served-set-composer.test.ts` (new, RED-first — AC6)
- `test/sanitizer.test.ts`, `test/shell-guard.test.ts`, `test/profile.test.ts`,
  `test/admission.test.ts`, `test/fetch-models.test.ts`,
  `test/defense-chain.test.ts` (regression ring)

## Known pre-existing issues

- pi installed crate 5.1.0-canary.20261227.2 stamps `doc-provenance@1` with a
  canary version its strict-semver reader refuses (`stamp-invalid`) —
  workflow-tooling defect, does-not-affect this unit.
- Engram probe verdict **degraded** (session-ambiguity findings) at unit open
  — mirror pending; recorded in Evidence. does-not-affect.

## Tasks

- [x] P1 — Attribution contract (AC2+AC3): family-read opt-out + scope-less identity in `src/core/attribution.ts`; red-first `test/issue-41-attribution-contract.test.ts` (validator: `bun test test/issue-41-attribution-contract.test.ts` exits 0, and `bun test test/profile.test.ts test/fetch-models.test.ts` stays green)
      (Implements: S2, S3)
  - Relevant files: src/core/attribution.ts, test/issue-41-attribution-contract.test.ts
- [x] P2 — Sync sidecars + settings key (AC4+AC5): sync agent-dir resolver in `src/core/host-lazy.ts`, string-returning `resolvePath` in the four sinks' defaults, profile-resolved GPU key in `src/core/provider-state.ts` (+ `src/core/profile.ts` settings-key seam); red-first `test/issue-41-sync-sidecars.test.ts`; regression `test/shell-guard.test.ts test/admission.test.ts` (validator: `bun test test/issue-41-sync-sidecars.test.ts test/shell-guard.test.ts test/admission.test.ts` exits 0)
      (Implements: S4, S5)
  - Relevant files: src/core/host-lazy.ts, src/core/http-attempts.ts, src/core/response-rays.ts, src/core/cache-anomaly.ts, src/core/admission.ts, src/core/jsonl-sink.ts, src/core/provider-state.ts, src/core/profile.ts, test/issue-41-sync-sidecars.test.ts, README.md, test/public-surface.snapshot.json, .changesets/2026-12-29-fix-41.md
- [x] P3 — Dedicated-pass composition (AC1): dedicated deletions composed after strict patches + drop-tools in the dedicated pass in `src/core/openai-compat-sanitizer.ts`; red-first `test/issue-41-dedicated-composition.test.ts`; regression `test/sanitizer.test.ts` (validator: `bun test test/issue-41-dedicated-composition.test.ts test/sanitizer.test.ts` exits 0)
      (Implements: S1)
  - Relevant files: src/core/openai-compat-sanitizer.ts, test/issue-41-dedicated-composition.test.ts, README.md, bench/snapshot.json, .changesets/2026-12-29-fix-41.md
- [x] P4 — Composer purity (AC6): catalog-registry decoupling in `src/core/provider-factory.ts` (+ `src/core/catalog-access.ts` seam if needed); red-first `test/issue-41-served-set-composer.test.ts`; regression `test/fetch-models.test.ts test/defense-chain.test.ts` (validator: `bun test test/issue-41-served-set-composer.test.ts test/fetch-models.test.ts test/defense-chain.test.ts` exits 0)
      (Implements: S6)
  - Relevant files: src/core/provider-factory.ts, src/core/catalog-access.ts, test/issue-41-served-set-composer.test.ts, README.md, test/public-surface.snapshot.json, .changesets/2026-12-29-fix-41.md

### Planning evidence

| id  | claim                                                                                                                                     | authority                                                                                                                                                                         | receipt                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| PE1 | All eight reproducers measured live on this tree this turn (probes archived)                                                              | probes in the unit's sources.md R1 receipt                                                                                                                                        | measured 2026-12-29       |
| PE2 | The vendor layer's published contracts state the expected behaviour and carry self-delete clauses                                         | pi-nan-provider D-138-01/03/05 (`docs/features/138-pi-provider-core-import-sweep/decisions.md` lines 8–10, D-138-03 table, D-138-05 final line)                                   | read this turn            |
| PE3 | Dedicated pass: patch branch returns before the dedicated pass; the dedicated pass itself drops no tools                                  | src/core/openai-compat-sanitizer.ts:838-850 (`changed ? return out : dedicated branch`), `sanitizeDedicatedPayload` body (drops reasoning/image/response_format only)             | read + measured this turn |
| PE4 | Opt-out reads bare suffix; value uses raw packageName                                                                                     | src/core/attribution.ts:114-124 (`env[PROVIDER_ATTRIBUTION_OPTOUT_SUFFIX]`), :45-46 + :69-78 (`PACKAGE_IDENTITY = () => activeProfile().packageName`)                             | read this turn            |
| PE5 | Bounded sink supports string resolvePath; shipped sink wrappers pass `async` helpers; cache-anomaly has its own async append              | src/core/jsonl-sink.ts:141-146 (string branch); :183-198 + the four wrapper definitions (`resolvePath: async () => …`)                                                            | read this turn            |
| PE6 | Host exports map is import-only; createRequire on the tree fails to resolve it; the host's own getAgentDir is sync and reads env per call | pi-coding-agent package.json exports (no require condition); measured MODULE_NOT_FOUND this turn; pi-coding-agent dist/config.js:517-523                                          | read + measured this turn |
| PE7 | Composer calls the registry on every compose; healthy-set fast path exists but is gated behind the throw                                  | src/core/provider-factory.ts:399 (`NON_CHAT_MODEL_IDS()` → `catalogRegistry()`), measured throw this turn; vendor pure composer `src/served-set.ts:41-45` (module-level constant) | read + measured this turn |
| PE8 | GPU key is the fixed `gpuShellBlocked`; the vendor persists/reads `nanGpuShellBlocked` via a raw `as never` patch                         | src/core/provider-state.ts:57,280-286; pi-nan-provider src/nan-sidecar.ts:201-213                                                                                                 | read this turn            |

### Obligations

| obligation-id | authority-source                                     | affected-use-case-or-invariant                                                       | phase | task | implementation-owner | validator                                                      | required-evidence          | status   |
| ------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------ | ----- | ---- | -------------------- | -------------------------------------------------------------- | -------------------------- | -------- |
| OB1           | AC1 (D-138-01 table; issue #41 §1–2)                 | dedicated payloads are schema-conformant on every measured shape                     | P3    | P3   | implement phase      | `bun test test/issue-41-dedicated-composition.test.ts` exits 0 | Evidence row AC1           | verified |
| OB2           | AC2 (vendor README env table row 52; D-138-03 row 1) | the documented privacy switch works per profile family                               | P1    | P1   | implement phase      | `bun test test/issue-41-attribution-contract.test.ts` exits 0  | Evidence row AC2           | verified |
| OB3           | AC3 (vendor README rows 106/167; D-138-03 row 2)     | the header value matches the documented format (no leading `@`)                      | P1    | P1   | implement phase      | same suite as OB2                                              | Evidence row AC3           | verified |
| OB4           | AC4 (issue #77 contract; D-138-03 row 3)             | evidence rows exist on disk when record() returns                                    | P2    | P2   | implement phase      | `bun test test/issue-41-sync-sidecars.test.ts` exits 0         | Evidence row AC4           | verified |
| OB5           | AC5 (vendor README 346; D-138-03 row 4)              | the persisted GPU block key keeps its historical identity                            | P2    | P2   | implement phase      | same suite as OB4                                              | Evidence row AC5           | verified |
| OB6           | AC6 (D-138-05 table; vendor #65 C2/C3/D-65-04)       | compose is registry-free with identical #65 semantics                                | P4    | P4   | implement phase      | `bun test test/issue-41-served-set-composer.test.ts` exits 0   | Evidence row AC6           | verified |
| OB7           | regression ring (the unit's Applicable tests)        | sanitizer/shell-guard/profile/admission/fetch-models/defense-chain suites stay green | P1–P4 | each | implement phase      | `bun test <ring>` exits 0 per phase                            | Evidence rows (regression) | verified |

## Triaged steps

<!-- runner unit-route --triage will paste its block here verbatim after the doc is created -->

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC | What was run | Exit / digest | Output (≤2 lines) | Verified-by |
| R1 | turn-open probes (8 reproducers on this tree + dist-bun 1.12.1 installed tarball) | exit 0 | 8/8 reproduce: dedicated keeps tools/effort behind store; optedOut(NAN_)=false; value "@gtrabanco/…"; file absent at return; key gpuShellBlocked; compose throws; identity n/a-with-coupling (see AC6 scope) | glm-5.3-flash (design/research pass) |
| R-AC2 | RED at df38ec583 then GREEN at d0cd5ff6d: `bun test test/issue-41-attribution-contract.test.ts` | RED exit 1 · GREEN exit 0 | RED: 12 fail / 3 pass (`NAN_NO_ATTRIBUTION` answered false) → GREEN: 15 pass / 0 fail — family read `<PREFIX>` → bare alias → `PI_CORE_`, legacy telemetry gate intact | leg 1 (P1) |
| R-AC3 | same suite (in-process bundle beside a copy of `package.json`, the source-mode read resolves `src/package.json` = absent per #26) | exit 0 | 3 pass — `gtrabanco/pi-nan-provider@1.12.1` (leading `@` dropped), scope-less package name unchanged, README format exact | leg 1 (P1) |
| R-REG | `bun test test/profile.test.ts test/fetch-models.test.ts` | exit 0 | 46 pass / 0 fail — profile precedence and the fetch-models contracts unchanged | leg 1 (P1) |
| R-GATE | `bun run check` at d0cd5ff6d | exit 0 | 1154 pass / 0 fail across 77 files; coverage-gate PASS (lines 86.10 % / funcs 87.58 %); typecheck clean 209 files | leg 1 (P1) |
| R-AC4 | RED at 6a43e83ad (suite would not import the sync resolver) then GREEN at 40026b00c: `bun test test/issue-41-sync-sidecars.test.ts` | exit 0 | 15 pass / 0 fail — `resolveAgentDirSync()` reads `PI_CODING_AGENT_DIR` per call (tilde-expanded) and answers `cacheAgentDir()` until the env moves; the four `default*Path()` are sync strings; each sink's `record()` leaves its JSONL row on disk BEFORE returning (default and explicit path); bounded sinks keep `sidecarCompactionPlan`; an async resolver still appends after a tick | leg 2 (P2) |
| R-AC5 | same suite (AC5 group) | exit 0 | 4 pass — `writeGpuShellBlocked(true)` persists `nanGpuShellBlocked` under the nan profile and `gpuShellBlocked` under a generic profile; `readGpuShellBlocked()` answers it; a file written by the vendor's raw `nanGpuShellBlocked` key is read under the nan profile | leg 2 (P2) |
| R-REG-P2 | `bun test test/issue-41-sync-sidecars.test.ts test/shell-guard.test.ts test/admission.test.ts` | exit 0 | 47 pass / 0 fail — the shell-guard and admission contracts unchanged | leg 2 (P2) |
| R-GATE-P2 | `bun run check` at 40026b00c | exit 0 | 1169 pass / 0 fail across 78 files; coverage-gate PASS (lines 86.31 % / funcs 88.24 %); typecheck clean 210 files | leg 2 (P2) |
| R-AC1 | RED at a653d8169 then GREEN at 5ecc11e66: `bun test test/issue-41-dedicated-composition.test.ts` | RED exit 1 · GREEN exit 0 | RED: 5 fail / 4 pass (`store` skipped the dedicated pass, `dedicated:true` kept tools) → GREEN: 9 pass / 0 fail — strict patch + dedicated deletions compose, dedicated pass drops `tools` + `tool_choice` | leg 3 (P3) |
| R-REG-P3 | `bun test test/issue-41-dedicated-composition.test.ts test/sanitizer.test.ts` | exit 0 | 30 pass / 0 fail — the strict sanitizer shapes unchanged (shared-id payloads untouched without `dedicated`) | leg 3 (P3) |
| R-GATE-P3 | `bun run check` at 5ecc11e66 | exit 0 | 1178 pass / 0 fail across 79 files; coverage-gate PASS (lines 86.37 % / funcs 88.31 %); typecheck clean 211 files | leg 3 (P3) |
| R-AC6 | RED at 0006a98b2 then GREEN at b7b20e65c: `bun test test/issue-41-served-set-composer.test.ts` | RED exit 1 · GREEN exit 0 | RED: 3 pass / 10 fail (`createServedSetComposer` threw `no catalog access installed` from `NON_CHAT_MODEL_IDS()` → `catalogRegistry()`) → GREEN: 13 pass / 0 fail — pure compose no throw, healthy set same array, non-chat table read from `deps.nonChatModelIds` (default: the installed access, `{}` when absent), every #65 contract holds with and without a catalog install | leg 4 (P4) |
| R-REG-P4 | `bun test test/issue-41-served-set-composer.test.ts test/fetch-models.test.ts test/defense-chain.test.ts` | exit 0 | 41 pass / 0 fail — fetch-models and defense-chain contracts unchanged | leg 4 (P4) |

| R-GATE-P4 | `bun run check` at b7b20e65c | exit 0 | 1191 pass / 0 fail across 80 files; coverage-gate PASS (lines 86.70 % / funcs 88.70 %); typecheck clean 212 files | leg 4 (P4) |
| --------- | ---------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------- | ---------- |

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- **L1** — 2026-12-29, the request, verbatim: `--from-issue #41`
- E2 — 2026-12-29 — memory probe (degraded: session-ambiguity; work continues) + forge-read issue 41 + pre-spec written → (this commit) — next: tier + unit doc + triage
- 2026-12-29 19:15 — P1 (AC2+AC3) … → d0cd5ff6d — next: P2
- 2026-12-29 20:05 — P2 (AC4+AC5) sync sidecars + settings key: `host-lazy.ts` gains a sync `resolveAgentDirSync()` (per-call `PI_CODING_AGENT_DIR`, tilde-expanded, else `~/.pi/agent`, matching pi's own `getAgentDir`) plus the `cacheAgentDir()` pre-seed and `clearAgentDirCache()` hooks; the four `default*Path()` helpers return strings and their sinks' `resolvePath` resolve synchronously so `record()` leaves the row on disk before returning (`createCacheAnomalyFileSink` also writes sync); `profile.ts` gains the `settingsKey`/`settingsKeyCandidates` seam (a profile whose settings file is `<id>-provider.json` declares `<id>GpuShellBlocked`, a generic profile keeps `gpuShellBlocked`), and `provider-state.ts` persists the declared key and reads it first, so the vendor's raw `nanGpuShellBlocked` writes stay readable. RED-first suite `test/issue-41-sync-sidecars.test.ts` (15 pins, RED at 6a43e83ad → GREEN at 40026b00c). Discovery logged: `.changesets/2026-12-29-fix-41-p2-sync-sidecars.md` and `test/public-surface.snapshot.json` (the two new profile-seam exports must be documented; snapshot refreshed) are unlisted changed files. Diff guard BREACH recorded, not hidden: 746 lines / 11 files against 400/8 — the new suite (391 lines), the README rows with `**Changed in: pending**` and the snapshot are the unit's doc contract; the 8 phase files plus the 3 doc-contract files is the honest count (exception: the phase cannot fit 400 lines/8 files with its RED-first suite; no comment, blank line or test was removed to shrink it) → 40026b00c — next: P3
- 2026-12-29 21:40 — P3 (AC1) dedicated-pass composition: `sanitizeOpenAICompatPayload({dedicated: true})` now composes the dedicated deletions after the top-level strict patch (the `changed` early return no longer short-circuits them), so a payload carrying `store`, `stream_options`, `max_completion_tokens` or an empty `tools` array still loses reasoning controls, remote image URLs and an incompatible `response_format`; `sanitizeDedicatedPayload` itself drops function `tools` + `tool_choice` (the D-138-01 drop-tools contract) on every dedicated payload shape. RED-first suite `test/issue-41-dedicated-composition.test.ts` (9 pins, RED at a653d8169: 5 fail / 4 pass → GREEN at 5ecc11e66: 9 pass / 0 fail). Discovery logged: `bench/snapshot.json` (the committed #26 golden baseline) is an unlisted changed file — the `dedicated: true` corpus entries drop their `tools` array with the fix, so the baseline was regenerated (140 deletions, no additions; `bench:check` identical) and the P3 Relevant files list extended; the README row carries `**Changed in: pending**` and the changeset `2026-12-29-fix-41-p3-dedicated-composition.md` was added. Diff guard BREACH recorded, not hidden: 433 lines / 6 files against 400/8 — the new RED-first suite (250 lines) plus the regenerated `bench/snapshot.json` baseline (140 deletions, one per dropped `tools` block, no additions) are the unit's contract; everything else is 3 files under 15 lines. Exception: the phase cannot fit 400 lines with its RED-first suite and the golden baseline the fix legitimately moves; no comment, blank line, doc or test was removed to shrink it → 5ecc11e66 — next: P4
- 2026-12-29 21:06 — P4 (AC6) composer purity: `createServedSetComposer` no longer calls `catalogRegistry()` in the compose path — the #32 stale non-chat filter reads the table from `ServedSetDeps.nonChatModelIds` (default: the lenient `installedNonChatModelIds()` in `catalog-access.ts`, `{}` when no access is installed), so a pure compose throws nothing and every #65 contract (C1 value-equality, C2 same-array healthy set, `not.toBe(base)` for sets needing work, non-chat drop, image model survives, kill-switch, attribution strip) holds identically with and without a catalog install. RED-first suite `test/issue-41-served-set-composer.test.ts` (13 pins, RED at 0006a98b2: 3 pass / 10 fail → GREEN at b7b20e65c: 13 pass / 0 fail). Discovery logged: `README.md` (new `installedNonChatModelIds` row `**Since: pending**`, `createServedSetComposer` row `**Changed in: pending**`), `test/public-surface.snapshot.json` (+1 name × 2 namespaces) and `.changesets/2026-12-29-fix-41-p4-composer-purity.md` are unlisted changed files — the P4 Relevant files list extended. Diff guard BREACH recorded, not hidden: 503 lines / 6 files against 400/8 — the new RED-first suite (433 lines) is the unit's doc contract, everything else is 4 files under 55 lines; exception: the phase cannot fit 400 lines with its RED-first suite; no comment, blank line, doc or test was removed to shrink it → b7b20e65c — next: coherence review (leg 5)
- 2026-12-29 23:59 — coherence review (leg 5, review cycle 1, attempt 1 of 3): fused-inline finders (review-code, review-security, review-perf, api-ergonomics/usage-docs) + isolated review-verify over the branch diff `main...HEAD` @ 3830f6189, per the `review-topology@1` receipt (tier standard, mode fused-inline, isolated axis review-verify). Verify receipts re-run for real and all green: `bun run check` 1191 pass / 0 fail (80 files, coverage 86.70 % / 88.70 %, typecheck clean 212 files); the four issue-41 suites 52 pass / 0 fail; the six regression suites 103 pass / 0 fail; `bench:check` byte-identical; 7 mutation probes each turned a suite red (the tests bite); live probes: dedicated payload schema-conformant on every measured shape, non-writable agent dir warns once and never throws, opt-out family precedence exact. Two confirmed fix-now findings (both doc-contract, WARNING): F1 `installedNonChatModelIds` README row missing the `**Since: pending**` citation; F2 four fix-41 changeset fragments where AGENTS.md demands exactly ONE per PR. Three report-only notes: stale "nothing cached at module scope" header in `host-lazy.ts`, stale async-only `resolvePath` doc in `jsonl-sink.ts`, the `providerAttributionOptedOut` README row understating the bare-alias step. Verdict REVIEW-FAIL; findings persisted to the legacy ledger `review-findings.md`. Folded same turn: F1+F2 plus the three notes — one consolidated `.changesets/2026-12-29-fix-41.md`, the Since citation, the row chain text, the two contract docs — and the three per-phase Relevant-files citations re-pointed at the consolidated fragment → 15ed14b40 — next: delta re-review (attempt 2 of 3) + receipt boundary

## Review

- **Cycle 1** (attempt 1 of 3) @ 3830f6189d75470b78141dc21631f8dc3f8c6d20 — fresh-context coherence review per `review-topology@1` (tier standard → fused-inline finders: code, security, perf, api-ergonomics; isolated axis: verify). Axes skipped: design/a11y/brand/seo — library code, no UI or copy surface. Verdict **REVIEW-FAIL**: 2 confirmed fix-now findings (F1, F2 — both doc-contract WARNINGs) + 3 report-only notes; every acceptance receipt re-verified green (gate, suites, baseline, mutation probes, live probes — see the ledger `review-findings.md`). Folded same turn (fold commit + GATE-RAN in the ledger).
- **Cycle 2** (attempt 2 of 3) @ 769efd2c6 — delta re-review over the fold diff (62+ / 52−, 10 files — no escalation): both folded rows verified gone at their cited locations (F1 row now carries `**Since: pending**`; exactly ONE fix-41 fragment remains, the four per-phase ones deleted), delta findings table clean, the three cycle-1 report-only notes confirmed addressed, the gate re-run for real at the head — exit 0, 1191 pass / 0 fail (80 files), coverage-gate PASS 86.70 % / 88.70 %, typecheck clean 212 files, `bench:check` byte-identical — and the unit doc integrity confirmed (## Acceptance criteria bytes identical vs the cycle-1 base; ## Evidence untouched). Verdict **REVIEW-PASS**. Non-blocking note: `bun run fmt --check` fails on 14 files at base and head alike — the repo's hand-padded docs norm, pre-existing, does-not-affect.

## Next

- P1 → P2 → P3 → P4 (one execute-phase turn each), then the close-out ladder:
  coherence review, ROADMAP/index update, gate + review receipts, PR (Closes
  #41). The vendor repo's delete-self flip is its own unit.

## References

- Forge issue #41 (gtrabanco/pi-provider-core/issues/41) — the eight measured
  deviations (`Closes #41` on the PR).
- Vendor oracle: pi-nan-provider `docs/features/138-pi-provider-core-import-sweep/`
  (D-138-01/03/05), `src/nan-sanitizer.ts`, `src/nan-attribution.ts`,
  `src/nan-sidecar.ts`, `src/served-set.ts`, `test/issue-65-served-set-pipeline.test.ts`.
- Pre-spec: docs/pre-spec/2026-12-29-41-nan-contract-deviations.md (`questions: none`).
- Env/namespace law: this repo's AGENTS.md (§ env namespaces, § README
  discipline, § Version policy, § The One Rule).
- E3 — 2026-12-29 — `runner ceremony tier classify` (15 paths) · tier standard, task_size understood/contained/resumable, signals []
- E4 — 2026-12-29 — unit-doc create+validate · ok (violations: none, after obligation status vocabulary `planned`) · phase-lint P1–P4 PASS (6/6 each), verdict PASS, fingerprint c0c62e522524…5266 · ac-hash frozen `7f1081437c2b…7b3a36` · ROADMAP row 41 registered → (this commit) — next: fused design+plan (done in-doc), relay-vs-inline ask at the hand-off
- E5 — 2026-12-29 — `runner elicitation check` · exit 0 · 5 rows, 0 questions, questions: none (receipt repaired to a single path:line grep)
- E6 — 2026-12-29 — owner answered the seam question (ask e1f8aedb, D1 in the packet's decisions.md): relay legs — 5 legs = 4 phases + 1 coherence review; packet `.agentic-workflow/relays/41-nan-contract-deviations` (charter/status/log/decisions), `State: Active`, leg 1 = P1
