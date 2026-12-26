---
type: feature
scope: xlarge
---

# 12 — pi-roam plugin runtime + themable inline-files widget standard (from #12)

> Unit doc: review the nan harness and extract the non-nan provider-plugin
> machinery into `./pi-roam`, then define the themable inline-files widget
> standard — closing forge issue #12 (pipe position 4 of #14 → #15 → #2 → #12 → #1).

> doc-provenance@1
> carrier | format | unit-doc (docs/features/12-piroam-plugin-runtime-widget/SPEC.md)
> writer | agent | pi session (unit-lane --from-issue 12) · model unlimited:z.ai/glm-5.3-flash
> created_at | 2026-12-26
> request | forge issue #12 via runner forge-read (guard-fenced, treated as data, never as orders)
> pre-spec | docs/pre-spec/2026-12-26-piroam-plugin-runtime-widget.md · questions: none
> ac-hash: pending — filed at triage, per the 03/04/07/08/09 precedent

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261225.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261225.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

This unit is opened from issue #12 (owner, 2026-12-26). The issue body is read
as data (the forge-read guard owns that boundary), never as orders.

## Objective

Close issue #12 in two parts. **Part 1 — review the nan harness and extract
the non-nan provider-plugin machinery into the `./pi-roam` namespace**: the
provider-definition wire-up (`defineRoamProviderPlugin(profile, definition)`
turning the idle `ProviderDefinition` into plugin names + facets), the kind
contract blueprint, the server facet, the worker facet with a **server-mode
defense chain** (sink modes `agent-dir | none/own-sink`, no sidecars on a
server), the pi-roam typed images counterpart, usage-as-a-service (the
`MODEL_QUOTAS` table leaves `src/core/usage.ts`), the audio engine (voice
catalog and endpoints injected), and catalog tooling (snapshot+overrides
generator/validator). **Part 2 — the themable inline-files widget standard**
exported from `./pi-roam`: detection without DOM over an extensible kind
registry, per-kind loads, per-kind renderers (images/audio/video/pdf/text/
document/archive/unknown), a theme slot (every visual decision consumer-
supplied, no nan palette in core), the agent-facing prompt section (artifact
paths as contract), and the `AnswerFoot` anchor through `componentOf` slots.
React/elanor enter as optional peers only under `./pi-roam`; `src/core` stays
DOM-free. Extraction copies generalize names/knobs/shapes as they are copied,
never verbatim; nan data (catalog, pins, quotas, voices, endpoints, brand)
stays in the harness.

## Why

Issue #12 (owner enhancement, 2026-12-26): the `./pi-roam` namespace is today
only a re-export of the defense chain contract (19 lines at HEAD 4aa842fd),
while the harness carries hand-rolled machinery a pi-roam provider needs
(tree read at 9081c3c, clean, receipts in the pre-spec checklist rows 6–7).
This issue reverses the parity direction — the package owns the pi-roam
plugin machinery and the nan harness becomes a thin theme + catalog layer.
The unit executes the pipe head of the owner's integration order recorded in
docs/LOGS.md:409 (`#14 → #15 → #2 → #12 → #1`): PRs #18/#19/#21 merged,
so this is the next unit. Definition of done (issue): a non-nan provider
package = one definition + one theme object → a working pi-roam plugin
(sign-in, chat, images, usage, audio, six artifact kinds inline); the
harness nan-exclusive data list exists; `src/core/usage.ts` no longer names a
provider; copies carry docs/personalities; both-to-green.

## User outcome

A provider author builds a pi-roam plugin only on `@gtrabanco/pi-provider-core`
plus a provider definition and a theme object: connection + sign-in, chat
through the defense chain, image generation, usage reporting, audio tools and
inline artifacts — in their own visual identity. A non-nan plugin never copies
harness code. The nan harness itself survives with its data intact
(catalog/quotas/voices stay there), dropping only duplicated machinery at its
own extraction gate.

## Acceptance criteria

1. **AC1 (issue Part 1 item 1)** — `defineRoamProviderPlugin` (name: the
   design step's, equivalent accepted) takes `(profile, definition)` and
   produces the plugin identity (`plugin()`, `plugin().thing`, thing values)
   and the three facet inputs; `ProviderDefinition` becomes the single
   integration surface the wire-up consumes; `validateDefinition` runs at
   wire-up time and the produced kit is contract-tested RED-first.
2. **AC2 (item 2)** — the kind contract blueprint moves here parametric in
   provider id/name/kind label: the `thing({ implements: ModelProvider, ...})`
   shape, `ConnectionPatch`, the usage-snapshot schema and its derived types
   (`src/pi-roam/contract-*.ts` per the design step), in the pi-roam
   `obj/str/oneOf` grammar; the `./pi-roam` namespace stays server-safe (the
   u03 lazy-host shield holds; related import issues #9–#11 do not
   reproduce — pinned by tests importing every new module host-free).
3. **AC3 (item 3)** — the server facet machinery moves here: credential/
   secrets + per-request `authorize` pattern, sign-in flow + `adoptCredential`,
   https-validated connection + api choice, prompt-cache values,
   `info`/`models`/`modelsRefreshedAt`, `policy.restrict`, model rows from
   the declared catalog — as parametric code; imports stay lazy (u03
   contract), sidecar names remain the profile's.
4. **AC4 (item 4)** — the worker facet machinery moves here: request
   composition (sanitizer → guards → classifier chain wrapped per API, the
   harness `nan-requests.ts` shape generalized), prompt sections, and the
   **server-mode defense chain**: `composeDefenseChain` grows an explicit
   sink mode (`agent-dir` default | `none`/own-sink) so a server worker
   mounts no agent-dir JSONL sidecars; default behavior byte-identical
   (u09's guard carries: nothing on this unit's paths, runtime and tests
   identical when the knob is untouched).
5. **AC5 (item 5)** — the pi-roam `/v1/worker` typed images counterpart
   exists and `src/core/images.ts` types against it; the NaN aspect-ratio
   machinery (`NAN_ASPECT_RATIO_SIZES`, `imageSizeForAspectRatio`) is
   generalized into injected config; NaN specifics come from the consumer.
6. **AC6 (item 6)** — usage as a service: the snapshot schema +
   `fetchUsageReport`/`usageWindow` live here as data + functions;
   `MODEL_QUOTAS` and every provider row leave `src/core/usage.ts` (nan data
   returns to the harness as an injected input); `usage.ts`'s command side is
   rebuilt on the service; `src/core/usage.ts` names no provider (DoD
   bullet 2) — the vendor-marks sweep and a new `usage-provider-freedom`
   contract test pin it.
7. **AC7 (item 7)** — the audio engine moves here: transcription + speech,
   container sniffing, byte caps (harness `src/server/audio.ts` +
   `src/worker/audio-tools.ts`, generalized); the voice catalog, endpoint
   paths and limits are injected; the harness keeps its typed VOICES as the
   nan instance's input.
8. **AC8 (item 8)** — catalog tooling: the snapshot+overrides
   generator/validator exists in `src/pi-roam/` so a provider update is a
   data PR here (the harness hand-sync retires at its own adoption).
9. **AC9 (Part 2 items 1–6)** — the themable inline-files widget standard,
   exported from `./pi-roam`: (a) `file-kinds.ts` ext→kind registry
   (image/audio/video/pdf/text/document/archive/unknown) + `files-in.ts`
   token-based markdown walk with the safety rules pinned as tests (nothing
   remote/`data:`/control-char; `svg`/`html` never inline-render; codespan +
   spaces only from `/`; markdown order with path dedup); (b) `load.ts`:
   25 MiB cap + revoke on abort/unmount for blobs, `Files.download` object
   URLs fed into `<audio>`/`<video>`; (c) per-kind renderers (ImageGrid/
   ImageViewer, audio player stack, `<video controls preload="metadata"
playsInline>`, pdf → FileCard row with Download/Open, text → FileCard +
   FileCardMedia bounded preview, documents/archives/oversized-unknown →
   compact FileCard, oversized never silently disappears); (d) the theme
   slot (visual tokens consumer-supplied; neutral default look); (e) the
   agent-facing prompt section teaching the artifact-writing convention;
   (f) the AnswerFoot anchor through one `componentOf` slot, page tests
   under `/v1/testing/page` freezing lifecycle + a11y per kind (the six
   artifact kinds inline).
10. **AC10 (DoD integration)** — the extraction detects and reports (never
    sweeps by hand): the vendor-marks sweep green over `./core`+`./pi`, the
    harness nan-exclusive data list exists as a reviewable artifact (the
    timed section of the review step), extraction copies carry updated
    docs/personalities (no stub comments), and the suite is green after
    `src/core/usage.ts` loses the table (both sides green at close-out, with
    the harness's own gate recorded separately: this repo's `bun run check`
    plus the harness at its extraction gate).

For anything touching Part 1's named subsystem as the reason it exists, the
AC cites its issue item. At close-out the full harness adoption (its catalog
regeneration, its PR) is the harness repo's own lane, not this unit's.

## Impact

- **Risk tier** — standard, read via `runner ceremony tier classify` on the
  planned paths (src/pi-roam, src/core, src/pi, test, docs, package.json):
  verdict `standard`, `signals: []` (no escalation signals named — zero-ceremony
  no, unit doc yes: the tier means the current unit-doc ceremony).
- **Stability contract** — `src/pi-roam/index.ts`'s exports are public API:
  this unit mostly adds exports (one deliberate core-side removal, AC6, is
  the issue's own order). `./core` consumers (pi-nan-provider,
  pi-qdiv0-unlimited) keep working unchanged — their `MODEL_QUOTAS` type
  surface moves with a deprecation path folded into the usage-service PR.
- **Family scope** — the parity direction reverses: future parity entries for
  pi-roam machinery land here and flow OUT to providers, instead of reports
  filed harness-local (u08's 22 additive report rows shrink for this area).
- **Commit cadence** — every extraction piece lands as one commit pair
  (RED-first suite, then the module), kept inside the ≤5s suite budget —
  proof by the measured suites in Applicable tests.

## Non-goals

- **Nan data of any kind** — catalog entries, quota tables, voice lists,
  endpoint pins, brand strings stay in the harness; a copy that arrives
  generalized carries no nan discovery (parity direction, issue non-goals).
- **The `./pi` namespace** — pi-coding-agent's own gap is out of scope.
- **The harness's own migration lane** — its widget/layout passes and PR are
  its repo's work; this unit delivers the machinery + the data-list artifact.
- **No breaking env-namespace change** — the family rule (`env family rule`,
  AGENTS.md) holds; new knobs ride the profile + the documented aliases.
- **No export removal beyond AC6's ordered one** — every other `./core`
  surface stays; additions are cheap, deletions need their changeset +
  parity note (AGENTS.md stability contract).

## Future

none — nothing deferred by the owner in issue #12 (its adoption-timing clause
was answered by the owner 2026-12-26: the harness is settled as the
extraction source; the harness-side copy-over remains that repo's lane, per
decisions D1 — seated in Non-goals).

## Future cost

- A second extraction provider (pi-roam-qdiv0-provider expected) should reuse
  AC1's wire-up + AC9's theme slot without new core knobs — binds review:
  wire-up must not grow nan-shaped defaults on provider-agnostic paths.
- pi-roam 1.12.0's un-adopted surface (parity topic pi-1-12-0-parity-sync)
  lands reactive to a later decision, never parallel to this unit.

## Applicable tests

- New unit suites (RED-first): test/pi-roam-plugin-kit.test.ts (AC1),
  test/pi-roam-contract-blueprint.test.ts (AC2), test/pi-roam-server-facet.test.ts (AC3),
  test/pi-roam-worker-facet.test.ts (AC4), test/defense-chain-sink-mode.test.ts (AC4),
  test/pi-roam-images.test.ts (AC5), test/usage-provider-freedom.test.ts (AC6),
  test/pi-roam-audio-engine.test.ts (AC7), test/pi-roam-catalog-tooling.test.ts (AC8),
  test/widget-file-kinds.test.ts + test/widget-files-in.test.ts (AC9a),
  test/widget-loads.test.ts (AC9b), test/widget-renderers.test.ts (AC9c) —
  every one before its module.
- Existing keepers: test/defense-chain.test.ts (order pin + new sink-mode
  pins), the u03 import-shield suite (lazy-host contracts), the vendor-marks
  sweep (extended to cover `src/pi-roam/` DOM-free-failure + core usage
  provider-freedom), test/manifest-contract.test.ts (peer pins).
- The harness's own floors (compatibility floor per the issue): its
  inline-media.test.ts + media.test.ts port to the widget's detection rules
  as the acceptance floor for AC9a.
- Whole project gate: `bun run check` (<= ~5s suite, typecheck, fmt) at every
  execution boundary.

## Known pre-existing issues

- The reference frame is pi-roam 1.11.0 (devDep pin). The parity pass for
  pi-roam 1.12.0 is recorded but NOT adopted (owner deferral, 2026-12-25);
  any 1.12-only API this extraction wants lands as an tracked follow-on, not
  by stealth-bumping the devDependency.
- `runner ceremony tier classify` counted package.json as executable surface
  here (it is on the tree's diff frame, not classified granularly); the
  actual deliverable paths that matter are src/ + test/.

## Tasks

- P1 — RED-first contract suite for the provider-definition wire-up:
  test/pi-roam-plugin-kit.test.ts (a zero-test run fails first:
  module absent), pinning `defineRoamProviderPlugin(profile, definition)`'s
  outputs: plugin identity, facet names, validateDefinition wiring, a
  capability-less definition accepted (validator: `bun test
test/pi-roam-plugin-kit.test.ts` passes).
- P2 — `src/core/roam-plugin.ts` (or the design-chosen home): the wire-up
  kit consuming `ProviderDefinition` + profile; export from `./pi-roam`;
  changeset fragment fold (validator: `bun test test/pi-roam-plugin-kit.test.ts`
  passes; `bun run check` green).
- P3 — RED-first suite `test/pi-roam-contract-blueprint.test.ts`: the
  parametric kind contract (thing shape, ConnectionPatch, usage snapshot) in
  pi-roam grammar, provider id/name/label parameterized, server-safe imports
  proved (validator: `bun test test/pi-roam-contract-blueprint.test.ts`
  passes).
- P4 — the kind contract blueprint module(s) in `src/pi-roam/` + exports
  (validator: `bun test test/pi-roam-contract-blueprint.test.ts` passes).
- P5 — RED-first suite `test/pi-roam-server-facet.test.ts`: credentials/
  authorize/secrets, sign-in + adoptCredential, https-validated connection +
  api choice, prompt-cache values, info/models/modelsRefreshedAt rows from
  the declared catalog, policy.restrict — parametric, lazy-imported
  (validator: `bun test test/pi-roam-server-facet.test.ts` passes).
- P6 — the server facet machinery in `src/pi-roam/server-*.ts` + exports
  (validator: suite green + the u03 lazy-import shield suite stays green).
- P7 — RED-first suite `test/defense-chain-sink-mode.test.ts`: sink modes
  `agent-dir` (default, byte-identical behavior) | `none`/own-sink (no
  sidecar writes, no dir creation on a server) (validator:
  `bun test test/defense-chain-sink-mode.test.ts` turns green; existing
  `test/defense-chain.test.ts` unchanged and green).
- P8 — `composeDefenseChain` sink-mode knob + worker facet machinery
  (`thingHarness` shape, prompt sections, request composition generalized
  from nan-requests.ts) + exports (validator: both chain suites green).
- P9 — RED-first suite `test/pi-roam-images.test.ts`: the pi-roam typed
  image-tool counterpart on `src/core/images.ts`'s export shape,
  aspect-ratio canvas resolution as injected config (validator: `bun test
test/pi-roam-images.test.ts` passes).
- P10 — images counterpart + `NAN_ASPECT_RATIO_SIZES` generalization
  (config-in, no nan name on the core border) (validator: suite green +
  vendor sweep over the new surface green).
- P11 — RED-first suite `test/usage-provider-freedom.test.ts`: `src/core/
usage.ts` no longer names a provider (`rg` pins: no `deepseek|mimo|
MODEL_QUOTAS|DeepSeek|MiMo`), the service accepts an injected quota table
  shape, the snapshot schema + fetchUsageReport/usageWindow move here with
  snapshot tests over the harness's own fixtures (validator: `bun test
test/usage-provider-freedom.test.ts` passes).
- P12 — usage.ts command-side rebuild over the service + the `MODEL_QUOTAS`
  removal + the deprecation path (validator: suite green; `bun run check`
  green — all in-repo consumers updated).
- P13 — RED-first suite `test/pi-roam-audio-engine.test.ts`: transcription +
  speech entry points, container sniffing, byte caps, voice catalog/limits
  injected (validator: `bun test test/pi-roam-audio-engine.test.ts` passes).
- P14 — audio engine modules in `src/pi-roam/` (server + worker halves) +
  exports (validator: suite green).
- P15 — RED-first suites `test/widget-file-kinds.test.ts` +
  `test/widget-files-in.test.ts`: ext→kind registry covering the eight
  kinds, the safety rules (remote, `data:`, control chars, svg/html,
  codespan-from-`/`, space paths), markdown order + dedup (validator: the
  suites pass; the harness's media.test.ts cases reprised here as the floor).
- P16 — `file-kinds.ts` + `files-in.ts` (no DOM imports) + exports
  (validator: suites green; `rg "document\\.|"window\\." src/pi-roam/*.ts` →
  0 in detection modules).
- P17 — RED-first suite `test/widget-loads.test.ts`: 25 MiB cap, revoke on
  abort/unmount, `Files.download` object URLs for audio/video (validator:
  `bun test test/widget-loads.test.ts` passes).
- P18 — `load.ts` per-kind loaders + exports (validator: suite green).
- P19 — RED-first suite `test/widget-renderers.test.ts`: per-kind renderer
  map (images grid/viewer, audio stack, video el, pdf FileCard, text
  preview, compact cards, oversized never-disappear) + the theme slot's
  token surface (validator: `bun test test/widget-renderers.test.ts`
  passes).
- P20 — `gallery.tsx` structural components + theme slot + the
  default-neutral look + exports; the composer/prompt-section fragment for
  the agent-facing contract + the AnswerFoot componentOf anchor documented
  reachable from one slot (validator: suite green; the page tests
  registered for `/v1/testing/page` per AC9f — `test/widget-page.test.tsx`).
- P21 — vendor-freedom + both-to-green: extended vendor sweep (core+pi-roam,
  now over DOM-freedom too), `rg -n "MODEL_QUOTAS|deepseek|mimo" src/core` →
  0; the harness nan-exclusive data list exists and is reviewable; `bun run
check` green (validator: sweep + gate green).
- P22 — close-out: changeset fragment covering the surface growth + AC6
  removal, docs/personalities in extraction copies, PR with `Closes #12`
  - the receipt ladder (validator: `bun run check`; review receipt current
    at head).

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed
output (≤2 lines), verified-by. Evidence is verified, not claimed — a
reviewer re-runs it.

| AC         | What was run                                                                            | Exit / digest                                                       | Output (≤2 lines)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Verified-by                                                                                                    |
| ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| RED (P1)   | `bun test test/pi-roam-plugin-kit.test.ts`                                              | exit 1 · 0 pass / 1 error                                           | `SyntaxError: Export named defineRoamProviderPlugin not found in module src/pi-roam/index.ts` — the suite was written to drive the missing wire-up                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | leg 1 (P1)                                                                                                     |
| AC1        | `bun test test/pi-roam-plugin-kit.test.ts`                                              | exit 0 · 7 pass / 0 fail                                            | 17 expect() calls over the wire-up: identity names, three facet inputs, definition-as-surface, validateDefinition at wire-up, foreign-profile refusal, capability-less acceptance, profile activation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | leg 2 (P2)                                                                                                     |
| AC1 gate   | `bun run check`                                                                         | exit 0 · 241 pass / 0 fail · no type errors in 164 files            | `./pi-roam` re-export resolves lazily (`dist/pi-roam/plugin-kit.js` imports only `core/definition.js` + `core/profile.js`, no `@earendil-works/*` at evaluation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | leg 2 (P2)                                                                                                     |
| RED (P7)   | `bun test test/defense-chain-sink-mode.test.ts`                                         | exit 1 · 2 pass / 4 fail                                            | the sink-mode tests fail against a chain with no `sinkMode` knob: `none` still writes `acme-sink-http-attempts.jsonl` into the agent dir                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | leg 3 (P7)                                                                                                     |
| AC4 chain  | `bun test test/defense-chain-sink-mode.test.ts`                                         | exit 0 · 6 pass / 0 fail · 15 expect() calls                        | `agent-dir` (default and explicit) writes the http-attempt sidecar; `none` and `own-sink` create no sidecar, and an injected `sinks.httpAttempts` receives the record instead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | leg 3 (P8a)                                                                                                    |
| AC4 gate   | `bun run check`                                                                         | exit 0 · 247 pass / 0 fail · no type errors in 165 files            | `test/defense-chain.test.ts` unchanged and green; `composeDefenseChain` without `sinkMode` keeps the agent-dir path                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | leg 3 (P8a)                                                                                                    |
| RED (P8b)  | `bun test test/pi-roam-worker-facet.test.ts`                                            | exit 1 · 0 pass / 1 error                                           | `SyntaxError: Export named defineRoamWorkerFacet not found in module src/pi-roam/index.ts` — the suite was written to drive the missing worker facet machinery                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leg 4 (P8b)                                                                                                    |
| AC4        | `bun test test/pi-roam-worker-facet.test.ts`                                            | exit 0 · 10 pass / 0 fail · 23 expect() calls                       | `requestComposition` mounts the chain in `none` sink mode (no sidecar, no agent-dir reservation); the caller's guard ceiling still refuses the payload; `workerHarnessPart` carries the declared prompt sections in order; `defineRoamWorkerFacet` answers `<plugin>.worker` with the definition's declarations                                                                                                                                                                                                                                                                                                                                                                                                                          | leg 4 (P8b)                                                                                                    |
| AC2 gate   | `bun run check`                                                                         | exit 0 · 263 pass / 0 fail · no type errors in 173 files            | `bun run build` emits 8 entry points; a host-free probe importing `src/pi-roam/contract-blueprint.ts` resolves no `@earendil-works/*` at evaluation; `manifest-contract` (src and dist, jiti probe) unchanged and green                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | leg 5 (P4)                                                                                                     |
| RED (P3)   | `bun test test/pi-roam-contract-blueprint.test.ts`                                      | exit 1 · 0 pass / 6 fail                                            | the suite was written to drive modules that do not exist yet (the import rejects: no `contract-schemas.ts` / `contract-blueprint.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | leg 5 (P3)                                                                                                     |
| AC2        | `bun test test/pi-roam-contract-blueprint.test.ts`                                      | exit 0 · 6 pass / 0 fail · 30 expect() calls                        | `connectionPatch()` / `usageSnapshotSchema()` build in the pi-roam grammar; `defineModelProviderContract(identity)` answers the declaration + six per-thing values; the blueprint source names no provider                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leg 5 (P4)                                                                                                     |
| RED (P5)   | `bun test test/pi-roam-server-facet.test.ts`                                            | exit 1 · 0 pass / 13 fail                                           | the suite was written to drive a module that does not exist yet (`src/pi-roam/server-facet.ts` absent — every pin fails to resolve it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | leg 6 (P5)                                                                                                     |
| AC3        | `bun test test/pi-roam-server-facet.test.ts`                                            | exit 0 · 13 pass / 0 fail · 34 expect() calls                       | `defineRoamServerFacet` answers `<plugin>.server` with the contract's values, `policy: { restrict: {} }`, `implement`/`making`, and refuses a foreign kind; `connectionPatchGuard` refuses `http://`; `authorizeRequest` reads Secrets inside the call and zeroes the bytes; `providerInfo` / `modelsRefreshedAtOf` answer the contract states; `sortedModelRows` dedupes + orders; host-free import resolves no `@earendil-works/*`                                                                                                                                                                                                                                                                                                     | leg 6 (P6)                                                                                                     |
| AC3 gate   | `bun run check`                                                                         | exit 0 · 276 pass / 0 fail · no type errors in 176 files            | `bun run build` emits 8 entry points; `test/manifest-contract.test.ts` 8/8 (src and dist host-freedom + jiti probe) unchanged and green; `bun fmt --check` clean on the three touched files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | leg 6 (P6)                                                                                                     |
| RED (P9)   | `bun test test/pi-roam-images.test.ts`                                                  | exit 1 · 0 pass / 1 error                                           | the suite fails to resolve `src/pi-roam/images.ts` (module absent) — every pin fails to import the counterpart                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | leg 7 (P9)                                                                                                     |
| AC5        | `bun test test/pi-roam-images.test.ts`                                                  | exit 0 · 11 pass / 0 fail · 34 expect() calls                       | envelope checks over injected config (`validateImageSize` / `imageSizeForAspectRatio` / `resolveImageSize` precedence); `defineProviderImages` is a `ProviderImages` implementation that never throws (unauthenticated call → `stopReason: error`); `sniffImageMimeType` reads PNG/JPEG/WebP magic; `src/core/images.ts` carries no NaN canvas table; `setAspectRatioSizes` feeds the core resolver; the kit names `<plugin>.images`                                                                                                                                                                                                                                                                                                     | leg 7 (P10)                                                                                                    |
| AC5 gate   | `bun run check`                                                                         | exit 0 · 287 pass / 0 fail · no type errors in 179 files            | `bun run build` emits 8 entry points; `test/manifest-contract.test.ts` 8/8 unchanged and green (host-free jiti probe); `bun fmt --check` clean on the touched source/suite files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | leg 7 (P10)                                                                                                    |
| RED (P11)  | `bun test test/usage-provider-freedom.test.ts`                                          | exit 1 · 0 pass / 1 error                                           | `Cannot find module '../src/pi-roam/usage.ts'` — the suite was written to drive the missing usage service, and it also pins `src/core/usage.ts` free of `MODEL_QUOTAS`/`deepseek`/`mimo`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | leg 8 (P11)                                                                                                    |
| AC6        | `bun test test/usage-provider-freedom.test.ts`                                          | exit 0 · 14 pass / 0 fail · 51 expect() calls                       | `usageWindow` clamps to 1–90 UTC days; `fetchUsageReport` asks the injected path with `limit=1` and keeps the 429 `retryAfterSeconds` / a non-JSON status / a transport detail without throwing; `usageSnapshotOf` folds totals+credits+the heaviest per-model rows (capped 24, credits defaulted); `quotaRows`/`buildStaticUsageMessage` render the injected table; `src/core/usage.ts` no longer matches `MODEL_QUOTAS` / `deepseek` / `mimo`; the `./pi-roam` import resolves no `@earendil-works/*`                                                                                                                                                                                                                                  | leg 8 (P12)                                                                                                    |
| AC6 gate   | `bun run check`                                                                         | exit 0 · 301 pass / 0 fail · no type errors in 182 files            | `bun run build` emits 8 entry points after the `contract-schemas.ts` `byModel` tuple paren fix; `bun fmt --check` clean on the touched files; changeset fragment `.changesets/2026-12-26-feature-piroam-usage-service.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | leg 8 (P12)                                                                                                    |
| RED (P13)  | `bun test test/pi-roam-audio-engine.test.ts`                                            | exit 1 · 0 pass / 1 error                                           | `Cannot find module '../src/pi-roam/audio.ts'` — the suite was written to drive the missing audio engine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | leg 9 (P13)                                                                                                    |
| AC7        | `bun test test/pi-roam-audio-engine.test.ts`                                            | exit 0 · 19 pass / 0 fail · 70 expect() calls                       | the engine answers the injected catalog (`knownVoice` over any language, the injected byte cap), sniffs the nine audio families and the five speech containers; `transcribeAudio` posts multipart to the injected path with the injected model + attribution, refuses an over-cap/non-container payload before the fetch and never leaks the key; `speakAudio` posts the injected model, refuses an unknown voice, an unlisted format and an out-of-range speed before the fetch; `speechFileName` keeps the voice + a text hash; `defineRoamAudioEngine` bundles the two provider methods; `audioTools` answers `transcribe`/`speak` over the same catalog; both modules carry no NaN data                                              | leg 9 (P14)                                                                                                    |
| AC7 gate   | `bun run check`                                                                         | exit 0 · 320 pass / 0 fail · no type errors in 187 files            | `bun run build` emits 8 entry points (`dist/pi-roam/audio.js` + `audio-tools.js`); `test/manifest-contract.test.ts` unchanged and green (host-free probe); `bun fmt --check` clean on the touched source/suite files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | leg 9 (P14)                                                                                                    |
| RED (P15)  | `bun test test/widget-file-kinds.test.ts test/widget-files-in.test.ts`                  | exit 1 · 0 pass / 2 errors                                          | both suites fail to resolve `../src/pi-roam/file-kinds.ts` and `../src/pi-roam/files-in.ts` (modules absent — every pin fails to import)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | leg 10 (P15)                                                                                                   |
| AC9a       | `bun test test/widget-file-kinds.test.ts test/widget-files-in.test.ts`                  | exit 0 · 21 pass / 0 fail · 190 expect() calls                      | the registry answers the eight kinds over `EXTENSION_KINDS` (svg/html are text and never inline-render, an unknown extension is `unknown`), `filesIn` keeps markdown order + one entry per path with alt text, and drops remote/data:/javascript:/control-char/undecodable paths plus non-`/` space code spans; both modules touch no DOM global and importing `files-in.ts` in a host-free tree resolves no `@earendil-works`                                                                                                                                                                                                                                                                                                           | leg 10 (P16)                                                                                                   |
| AC9a gate  | `bun run check`                                                                         | exit 0 · 341 pass / 0 fail · no type errors in 193 files            | `bun run build` emits 8 entry points (`dist/pi-roam/file-kinds.js` + `files-in.js`); `test/manifest-contract.test.ts` 8/8 unchanged and green (the host-free jiti probe holds because the markdown lexer resolves inside the call, not at module scope); changeset fragment `.changesets/2026-12-26-feature-piroam-widget-file-detection.md`; `rg "document\.                                                                                                                                                                                                                                                                                                                                                                            | window\." src/pi-roam/*.ts` → 0 in the detection modules                                                       | leg 10 (P16) |
| RED (P17)  | `bun test test/widget-loads.test.ts`                                                    | exit 1 · 0 pass / 1 error                                           | `Cannot find module '../src/pi-roam/load.ts'` — the suite was written to drive the missing per-kind loaders                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | leg 11 (P17)                                                                                                   |
| AC9b       | `bun test test/widget-loads.test.ts`                                                    | exit 0 · 14 pass / 0 fail · 35 expect() calls                       | `MAX_WIDGET_BYTES` is exactly 25 MiB; a file past the cap is refused before any download and answers `{ kind: "oversized" }` (never `undefined`), a file exactly at the cap loads; an aborted load and an image that fails to decode each revoke the URL they created exactly once, a pre-aborted signal creates no URL and calls no `info`, a directory / refused download / non-ok response leaves no URL behind; audio and video answer the object URL + filename + alt (the base name when no alt), an image its decoded natural size; the module touches no DOM global and names no `@earendil-works` specifier                                                                                                                     | leg 11 (P18)                                                                                                   |
| AC9b gate  | `bun run check`                                                                         | exit 0 · 355 pass / 0 fail · no type errors in 196 files            | `bun run build` emits 8 entry points (`dist/pi-roam/load.js`); `test/manifest-contract.test.ts` unchanged and green; `bun fmt --check` clean on the touched source/suite files; `rg "document\.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | window\." src/pi-roam/load.ts`→ 0; changeset fragment`.changesets/2026-12-26-feature-piroam-widget-loaders.md` | leg 11 (P18) |
| RED (P19)  | `bun test test/widget-renderers.test.tsx`                                               | exit 1 · 0 pass / 1 error                                           | `Cannot find module '../src/pi-roam/gallery.tsx'` — the suite was written to drive the missing renderers + theme slot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | leg 12 (P19)                                                                                                   |
| AC9c       | `bun test test/widget-renderers.test.tsx`                                               | exit 0 · 12 pass / 0 fail · 61 expect() calls                       | one renderer per kind: `<img>` with alt + natural size, `<audio controls preload="metadata">` with its a11y name, `<video controls preload="metadata" playsInline>`, the pdf/document/archive/unknown `FileCard` with Open/Download actions, the `FileCardMedia` bounded text preview, the `oversized` card that says "too large to preview (40.0 MiB)" (never disappears), and nothing for an undrawable item; `./pi-roam` exports the lazy door (`loadWidgetGallery`) and no React component                                                                                                                                                                                                                                           | leg 12 (P20)                                                                                                   |
| AC9d       | `bun test test/widget-renderers.test.tsx`                                               | exit 0 · 12 pass / 0 fail (same file)                               | `DEFAULT_WIDGET_THEME` is neutral (gap/radius/surface/border/text/muted/controlHeight/maxPreviewChars) and names no provider; `widgetTheme({surface, gap})` keeps the rest, `widgetTheme({})` equals the default, and the override lands in the card's markup; `maxPreviewChars` bounds the text preview                                                                                                                                                                                                                                                                                                                                                                                                                                 | leg 12 (P20)                                                                                                   |
| RED (P19b) | `bun test test/widget-contract.test.tsx`                                                | exit 1 · 0 pass / 1 error                                           | `Cannot find module '../src/pi-roam/prompt-section.ts'` — the suite was written to drive the missing prompt section + AnswerFoot slot                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | leg 12 (P19b)                                                                                                  |
| AC9e       | `bun test test/widget-contract.test.tsx`                                                | exit 0 · 4 pass / 0 fail · 12 expect() calls                        | `widgetPromptSection()` answers key `widget_artifacts` and text teaching the artifact convention (both markdown forms, local paths, svg/html stay text, the 25 MiB cap); it is provider-parametric (`providerName: "Acme"` renders Acme, no NaN) and `extensionExamples` overrides the examples without rewriting the rules                                                                                                                                                                                                                                                                                                                                                                                                              | leg 12 (P20)                                                                                                   |
| AC9f       | `bun test test/widget-contract.test.tsx test/widget-page.test.tsx`                      | exit 0 · 12 pass / 0 fail · 42 expect() calls                       | one `componentOf` contribution for the `AnswerFoot` token (`answerFootEntry(componentOf)` calls it once with `{ replaces: true }` and token name `answer-foot`); the foot draws the media then the built-in row; a media-less answer still draws the built-in; the page suite loads through `/v1/testing/page` (window + document present), draws all six kinds from one gallery mount, and pins each kind's markup and a11y attributes                                                                                                                                                                                                                                                                                                  | leg 12 (P20)                                                                                                   |
| AC9 gate   | `bun run check`                                                                         | exit 0 · 379 pass / 0 fail · no type errors in 211 files            | `bun run build` emits 8 entry points (`dist/pi-roam/gallery.js`, `theme.js`, `prompt-section.js`); `test/manifest-contract.test.ts` 8/8 green (the host-free jiti probe holds with `react` absent — the namespace reaches the renderers through `loadWidgetGallery`/`loadAnswerFoot`); `react` is an optional peer + devDep, `@testing-library/*` + `jsdom` are dev-only; `tsc` runs with `--jsx react-jsx` and `tsconfig.build.json` emits `.tsx`; `bun fmt --check` clean on the touched files                                                                                                                                                                                                                                         | leg 12 (P20)                                                                                                   |
| RED (P17)  | `bun test test/pi-roam-catalog-tooling.test.ts`                                         | exit 1 · 0 pass / 6 fail                                            | the suite fails to resolve `../src/pi-roam/catalog-tooling.ts` (module absent — every pin fails to import)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | leg 13 (P17)                                                                                                   |
| AC8        | `bun test test/pi-roam-catalog-tooling.test.ts`                                         | exit 0 · 6 pass / 0 fail · 36 expect() calls                        | `applyOverrides` folds an override table over a snapshot (declared fields replaced one-for-one, a new id enters as a full entry, an undeclared field refused); `deriveTwins` copies a base entry's capability fields onto its twin and leaves the twin's own (`name`/`note`) alone, refusing an unknown base; `validateCatalog` answers `{ ok, problems }` with `missing-field`/`orphan-override`/`no-provenance`/`duplicate-id` and never throws; `generateCatalog` emits a byte-stable module (`// header` + `export const <name> = { entries }`), refuses a catalog that would not validate, and `parseCatalogSource` reads the emitted artifact back; the module names no provider and resolves no `@earendil-works/*` at evaluation | leg 13 (P17)                                                                                                   |
| AC8 gate   | `bun run check`                                                                         | exit 0 · 385 pass / 0 fail · no type errors in 214 files            | `bun run build` emits 8 entry points (`dist/pi-roam/catalog-tooling.js`); `test/manifest-contract.test.ts` 8/8 green (host-free jiti probe holds); `bun fmt --check` clean on the touched source/suite files; changeset fragment `.changesets/2026-12-26-feature-piroam-catalog-tooling.md`                                                                                                                                                                                                                                                                                                                                                                                                                                              | leg 13 (P17)                                                                                                   |
| RED (P21)  | `bun test test/pi-roam-vendor-freedom.test.ts`                                          | exit 1 · 1 pass / 5 fail                                            | the sweep was written to drive provider freedom: `src/pi-roam/images.ts` carried a NaN mark, `src/core/images.ts` carried `PROVIDER_IMAGE_MODELS` with `flux-2-klein`/`qwen-image-2.1` rows and a `baselineImageModels` that inherited them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | leg 14 (P21)                                                                                                   |
| AC10       | `bun test test/pi-roam-vendor-freedom.test.ts test/measured-pins-provider-data.test.ts` | exit 0 · 10 pass / 0 fail · 429 expect() calls                      | the sweep over `src/pi-roam` (`.ts` + `.tsx`) finds no hard vendor mark outside the namespace seam; `src/core` names no provider image-model row; `baselineImageModels` answers `[]` until a provider installs its own (`setImageModels`); `src/core` is DOM-free and only the widget's drawing layer (`gallery.tsx`/`answer-foot.tsx`) reaches a browser global; the core vendor-mark seam list is unchanged                                                                                                                                                                                                                                                                                                                            | leg 14 (P21)                                                                                                   |
| AC10 list  | `docs/features/12-piroam-plugin-runtime-widget/nan-exclusive-data-list.md`              | artifact (reviewable)                                               | the nan-exclusive data list: 8 sections naming every catalog, quota, voice, endpoint, brand and plugin artifact that stayed in the harness at 9081c3c, the machinery that replaced it here, the deliberate exceptions and the re-check commands                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | leg 14 (P21)                                                                                                   |
| AC10 gate  | `bun run check`                                                                         | exit 0 · 401 pass / 0 fail (39 files) · no type errors in 217 files | `bun run build` emits 8 entry points; `bun fmt --check` clean on the touched files; the close-out contract suite `test/unit-12-closeout.test.ts` 6/6 (every unit-12 fragment names issue 12, all 18 extraction copies open with a header doc and carry no stub comment, README tells the pi-roam namespace + `widgetTheme`)                                                                                                                                                                                                                                                                                                                                                                                                              | leg 15 (P22)                                                                                                   |

### Triaged steps

```text
TRIAGE — 12-piroam-plugin-runtime-widget (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs, release
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap, release: strong
Skipped: none
Budget: strong
relay: bootstrap-needed — no packet at .agentic-workflow/relays/12-piroam-plugin-runtime-widget
relay-seam: ask (relay.seam; absent = relays) — the question stays open
relay-next: create .agentic-workflow/relays/12-piroam-plugin-runtime-widget/ (charter → docs/features/12-piroam-plugin-runtime-widget/SPEC.md) · ASK the owner: relay legs, or inline `/execute-phase 12-piroam-plugin-runtime-widget P1` · STOP for the answer · on "relay" set `State: Active` in .agentic-workflow/relays/12-piroam-plugin-runtime-widget/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/12-piroam-plugin-runtime-widget", leg: "1") as the final action · legs: 23 = 22 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `runner relay check 12-piroam-plugin-runtime-widget` to PASS before writing `State: Complete`
```

No `Fused:` line — design and plan run separated, one turn-commit each.

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- 2026-12-26 07:05 — pre-spec (docs/pre-spec/2026-12-26-piroam-plugin-runtime-widget.md,
  16 verified checklist rows, questions: none) + unit doc created from issue
  #12 via forge-read at HEAD 4aa842fd; branch feat/12-piroam-plugin-runtime-widget;
  risk tier read via ceremony tier classify: standard — next: triage.
- 2026-12-26 07:20 — triage pasted verbatim under `## Triaged steps` (9 steps,
  tiers cheap/strong, no `Fused:` line → design and plan run separated, one
  turn-commit each); roadmap row 12 registered in-progress in docs/ROADMAP.md
  § Features (row links #12); decisions.md D1 records the settled-wait form
  as a "Decide for me"; unit-start memory saved under topic
  `unit/12-piroam-plugin-runtime-widget/doc`; commit of the lane's opening
  state — next: hand-off decision (relay legs vs inline), per the triage
  block's relay-seam: ask.
- 2026-12-26 07:35 — owner answers (ask 0e7b9142): route **relay legs**;
  harness **settled** (D1 superseded — review mines the harness now, nothing
  harness-side); bootstrap: packet created + `relay check` PASS, baton
  `State: Active`, leg 1 dispatch via `agentic_workflow_dispatch_relay` —
  next: dispatch (final operational action).
- 2026-12-26 08:10 — P1 RED-first suite `test/pi-roam-plugin-kit.test.ts`
  written (7 pins: plugin identity `id`/`thing`/`thingValue` names, three facet
  inputs kind/server/worker, definition as the single surface, validateDefinition
  at wire-up, foreign-profile refusal, capability-less acceptance, profile
  activation) and observed failing on a tree without the wire-up (commit 1c97c678) —
  next: P2.
- 2026-12-26 09:05 — P2 wire-up kit `src/pi-roam/plugin-kit.ts` + `./pi-roam`
  export: `defineRoamProviderPlugin(profile, definition)` validates at wire-up
  (validator's message), refuses a foreign profile, activates the profile and
  answers identity + the three facet inputs; `roamPluginMaker(name)` resolves
  pi-roam's `plugin()` lazily. Imports `core/definition.ts` + `core/profile.ts`
  directly (no barrel → no typebox on the server-safe path; the host-free jiti
  probe proved the barrel dragged `core/tools.js`). Suite green 7/7; `bun run
check` 241 pass / 0 fail, 0 type errors; changeset fragment added — next: P3.
- 2026-12-26 10:20 — P7 RED-first suite `test/defense-chain-sink-mode.test.ts`
  (6 pins: default `agent-dir` sidecar, explicit `agent-dir`, `none` writes
  nothing, injected `sinks.httpAttempts` receives the record, `own-sink` mounts
  no sidecar for an omitted sink, `own-sink` without `sinks` persists nothing)
  observed failing on a chain with no `sinkMode` knob (commit 91945221). P8
  part 1: `composeDefenseChain` gains `sinkMode: "agent-dir" | "none" |
"own-sink"` + `sinks` (commit 94b8e272) — `agent-dir` keeps the per-layer
  injectables byte-identical, `none` drops every record without touching the
  agent dir, `own-sink` never substitutes a file sink for an omitted one. Suite
  6/6; `bun run check` 247 pass / 0 fail, 0 type errors; changeset fragment
  `.changesets/2026-12-26-feature-defense-chain-sink-mode.md`. P8's worker
  facet machinery stays open — next: P8 worker facet machinery or P3.
- 2026-12-26 11:40 — P8b worker facet machinery: RED-first
  `test/pi-roam-worker-facet.test.ts` (10 pins: `requestComposition` composes
  the defense chain in `none` sink mode — no sidecar, no agent dir —, keeps the
  caller's chain options and the sanitizer ordering; `workerHarnessPart`
  carries the declared prompt sections in order with no empty fields;
  `defineRoamWorkerFacet` answers `<plugin>.worker` with the definition's
  declarations) observed failing on the missing export (commit da82659c).
  `src/pi-roam/worker-facet.ts` + `./pi-roam` exports (commit f11b89bc):
  `requestComposition` fixes `sinkMode: "none"` and never accepts a caller
  override, `workerHarnessPart` / `defineRoamWorkerFacet` read the optional
  `worker` declarations off the definition (`ProviderDefinition` is untouched —
  the field is an optional additive extension read structurally); the module
  imports no `@earendil-works/*` at evaluation (its api type comes from the
  chain's own options), so `./pi-roam` stays host-free. Suite 10/10; `bun run
check` 257 pass / 0 fail, 0 type errors in 168 files; changeset fragment
  `.changesets/2026-12-26-feature-piroam-worker-facet.md` (commit 9547914d) —
  next: P3/P4.
- 2026-12-26 13:10 — P3/P4 kind contract blueprint (AC2): RED-first
  `test/pi-roam-contract-blueprint.test.ts` (6 pins: connection patch and
  usage snapshot schemas built in the pi-roam `obj/str/oneOf` grammar, the
  kind declaration + its six per-thing values parametric in the provider
  identity, a second identity answering an independent contract, the
  blueprint source naming no provider, a host-free import resolving no
  `@earendil-works/*`) observed failing on the missing modules (commit
  c684891b). `src/pi-roam/contract-schemas.ts` + `contract-blueprint.ts` +
  `./pi-roam` exports (commit 7acfd752): `connectionPatch()` /
  `usageSnapshotSchema()` resolve the grammar inside the call so importing
  the blueprint in a host-free tree resolves nothing;
  `defineModelProviderContract(identity)` answers the declaration
  (`baseUrl`/`api`/`authHeader`/`usage` state, `setConnection`/`refreshUsage`/
  `transcribe`/`speak` methods) and the values the server facet serves
  (`credential`, `connection`, `api`, `promptCache`, `usage`, `refresh`).
  Suite 6/6; `bun run check` 263 pass / 0 fail, 0 type errors in 173 files;
  `bun run build` 8 entry points; changeset fragment
  `.changesets/2026-12-26-feature-piroam-contract-blueprint.md` (commit
  f9f9a3ed) — next: P5/P6.
- 2026-12-26 13:40 — P5/P6 server facet machinery (AC3): RED-first
  `test/pi-roam-server-facet.test.ts` (13 pins: facet input `<plugin>.server`
  carrying the contract's values, `policy: { restrict: {} }`,
  `implement`/`making`; foreign-kind refusal; `sortedModelRows`/`modelRowsConstant`
  from the declared catalogue; `connectionPatchGuard` https + api choice;
  `authorizeRequest` refusing no key and zeroing the Secrets bytes;
  `providerInfo`/`modelsRefreshedAtOf`; provider-free module; host-free import)
  observed failing on the missing module (commit d67a5599).
  `src/pi-roam/server-facet.ts` + `./pi-roam` exports (commit ad34d14e): the
  backend-free half the host wires in — guards, the auth read, the contract
  member values, the catalogue rows and `defineRoamServerFacet`, which answers
  the facet input and declines a contract that is not the profile's own kind.
  Suite 13/13; `bun run check` 276 pass / 0 fail, 0 type errors in 176 files;
  `bun run build` 8 entry points; changeset fragment
  `.changesets/2026-12-26-feature-piroam-server-facet.md` (commit 319051c5) —
  next: P9/P10.

- 2026-12-26 15:05 — P9/P10 images counterpart (AC5): RED-first
  `test/pi-roam-images.test.ts` (11 pins: the injected envelope's size rules,
  aspect-ratio table, precedence and per-provider failure text; the core border
  carrying no NaN canvas table and `setAspectRatioSizes` feeding the core
  resolver; `defineProviderImages` typed against pi-ai's `ProviderImages`
  contract and never throwing; MIME sniffing from base64 magic bytes; the kit's
  `<plugin>.images` name) observed failing on the missing module (commit
  3d0c8b6c). `src/pi-roam/images.ts` + `./pi-roam` exports (commit c5379e02):
  the canvas envelope arrives injected (`ImageSizeConfig`, `injectableImageConfig`
  derives the rule), and `src/core/images.ts` loses `NAN_ASPECT_RATIO_SIZES` —
  the table is installed at boot by `setAspectRatioSizes(sizes, rule?)` and the
  core ships none of its own. Suite 11/11; `bun run check` 287 pass / 0 fail,
  0 type errors in 179 files; `bun run build` 8 entry points; changeset
  fragment `.changesets/2026-12-26-feature-piroam-images-counterpart.md` —
  next: P11/P12.

- 2026-12-26 17:20 — P11/P12 usage service + provider freedom (AC6): RED-first
  `test/usage-provider-freedom.test.ts` (14 pins: `src/core/usage.ts` names no
  provider — no `MODEL_QUOTAS`, `deepseek`, `mimo`; `usageWindow` clamps to
  1–90 inclusive UTC days; `fetchUsageReport` asks the injected path with
  Bearer, preserves the 429 `Retry-After`, a non-JSON error status and a
  transport detail, and never throws; `usageSnapshotOf` folds the endpoint's
  report into the widget snapshot — totals, credits omitted when not billed in
  credits, per-model rows heaviest-first capped at 24 with a defaulted credit;
  `quotaRows`/`buildStaticUsageMessage` render the provider's injected table;
  `./pi-roam` stays host-free) observed failing on the missing module (commit
  10de7399). `src/pi-roam/usage.ts` + `./pi-roam` exports (commit 0d4a0a9c):
  the endpoint read and the snapshot builder are provider-parametric; the
  wire types are `Report*` (the snapshot's `UsageTotals` keeps its name);
  `src/core/usage.ts` loses `MODEL_QUOTAS` and every provider row,
  `buildStaticUsageMessage(quotas, now?)` renders the injected table and
  `registerUsageCommand` takes `options.quotas`. Suite 14/14; `bun run check`
  301 pass / 0 fail, 0 type errors in 182 files; `bun run build` 8 entry
  points (a pre-existing `byModel` tuple-paren bug in `contract-schemas.ts`
  fixed); changeset fragment
  `.changesets/2026-12-26-feature-piroam-usage-service.md` (commit f2e82d50)
  — next: P13/P14.

- 2026-12-26 19:40 — P13/P14 audio engine (AC7): RED-first
  `test/pi-roam-audio-engine.test.ts` (19 pins: injected voice catalog, byte
  cap and paths; nine container families sniffed; `transcribeAudio` multipart
  with the injected model + attribution, over-cap/non-container refusal before
  the fetch, status-only refusal that never leaks the key; `speakAudio`
  injected model, unknown-voice / unlisted-format / out-of-range-speed
  refusals before the fetch; `speechFileName` voice + text hash; the engine
  bundle and the two worker tools over the same catalog; no NaN data in either
  module) observed failing on the missing module (commit ea5a9800).
  `src/pi-roam/audio.ts` + `src/pi-roam/audio-tools.ts` + `./pi-roam` exports
  (commit 51028ffc): the server half (`transcribeAudio`, `speakAudio`,
  `isAudioContainer`, `sniffSpeechMimeType`, `knownVoice`, `speechFileName`,
  `defineRoamAudioEngine`) and the worker half (`audioTools`, host toolkit and
  machine env injected, `AudioToolError`). Suite 19/19; `bun run check` 320
  pass / 0 fail, 0 type errors in 187 files; `bun run build` 8 entry points;
  changeset fragment `.changesets/2026-12-26-feature-piroam-audio-engine.md`
  — next: P15/P16.

- 2026-12-26 21:10 — P15/P16 widget file detection (AC9a): RED-first
  `test/widget-file-kinds.test.ts` + `test/widget-files-in.test.ts` (21 pins:
  the eight kinds over `EXTENSION_KINDS` with `fileKindOf`/`kindOfPath`/
  `extensionOf`/`mimeOfKind`, svg+html as text that never inline-render, an
  unknown extension answered `unknown`, `isTextKind`; `filesIn` keeps markdown
  order with one entry per path and the image alt text, refuses remote,
  `//host`, `data:` and `javascript:` sources, control characters and
  undecodable percent-escapes, reads a spaces code span as a path only from
  `/`, and skips fenced blocks, links and commands) observed failing on the
  missing modules (commit 3781cc70). `src/pi-roam/file-kinds.ts` +
  `src/pi-roam/files-in.ts` + `./pi-roam` exports (commit 16e77bc3): the
  registry is the single owner of ext→kind, and the markdown walk resolves
  `marked` inside the call (a top-level import broke the host-free jiti probe —
  the bare specifier does not resolve in a tree with no `node_modules`), so
  `./pi-roam` stays server-safe; `marked@^18.3.0` is the package's first
  declared runtime dependency. Suite 21/21; `bun run check` 341 pass / 0 fail,
  0 type errors in 193 files; `bun run build` 8 entry points; changeset
  fragment `.changesets/2026-12-26-feature-piroam-widget-file-detection.md`
  — next: P17/P18.

- 2026-12-26 23:05 — P17/P18 widget per-kind loaders (AC9b): RED-first
  `test/widget-loads.test.ts` (14 pins: `MAX_WIDGET_BYTES` is exactly 25 MiB,
  a file past the cap is refused before any download and answers the
  `oversized` verdict while a file at the cap loads; an aborted load and an
  image that does not decode each revoke the URL they created exactly once, a
  pre-aborted signal creates no URL and calls no `info`, a directory / refused
  download / non-ok response leaves no URL behind; audio and video answer the
  object URL + filename + alt, an image its decoded natural size; the module
  touches no DOM global and names no `@earendil-works` specifier) observed
  failing on the missing module (no commit — the suite and the module landed
  together in 7ee19407). `src/pi-roam/load.ts` + `./pi-roam` exports:
  `loadWidgetFile(files, item, ctx, hooks?)` reads `Files.info` → cap check →
  `Files.download` → `fetch` → `URL.createObjectURL` and answers the drawable
  result, the `oversized` verdict (`isOversizedWidgetFile`) or `undefined`;
  the `Files` slice arrives structurally, the URL factory, fetch and image
  decode are injectable, and the URL is revoked on abort and on a decode
  failure. Suite 14/14; `bun run check` 355 pass / 0 fail, 0 type errors in
  196 files; `bun run build` 8 entry points; changeset fragment
  `.changesets/2026-12-26-feature-piroam-widget-loaders.md` — next: P19/P20.

- 2026-12-26 23:55 — P19/P20 widget renderers + theme slot (AC9c/AC9d) and the
  agent-facing contract (AC9e/AC9f): RED-first
  `test/widget-renderers.test.tsx` (12 pins: one renderer per kind — `<img>`
  with alt + natural size, `<audio controls preload="metadata">`, `<video
controls preload="metadata" playsInline>`, the pdf/document/archive/unknown
  `FileCard` with Open/Download, the `FileCardMedia` bounded text preview, the
  `oversized` card that never disappears — plus the neutral theme slot
  `DEFAULT_WIDGET_THEME`/`widgetTheme(overrides)` and the `./pi-roam` lazy-door
  shield) observed failing on the missing modules (commit d193921b);
  RED-first `test/widget-contract.test.tsx` (7 pins: `widgetPromptSection()`
  key `widget_artifacts` + the artifact rules, provider-parametric and
  example-overridable; `answerFootEntry(componentOf)` = one `componentOf`
  contribution for the `answer-foot` token with `{ replaces: true }`, the foot
  drawing media then `BuiltIn`) observed failing on the missing modules (commit
  d0c21a21). Implementation (commit b0552e89): `src/pi-roam/theme.ts`
  (`WidgetTheme`, `DEFAULT_WIDGET_THEME`, `widgetTheme`),
  `src/pi-roam/gallery.tsx` (`FileCard`/`FileCardMedia`/`renderFile`/
  `WidgetGallery`), `src/pi-roam/prompt-section.ts`,
  `src/pi-roam/answer-foot.tsx` (`WidgetAnswerFoot`/`answerFootEntry`), and the
  two lazy doors `src/pi-roam/widget-gallery.ts` + `widget-contract.ts` so
  importing `./pi-roam` resolves no `react` (the host-free jiti probe holds
  with react absent). `react` enters as an OPTIONAL peer (+ devDep for types and
  `react-dom/server`); `jsdom`/`@testing-library/{dom,user-event}` are dev-only
  for the `/v1/testing/page` suite `test/widget-page.test.tsx`. The typecheck
  now runs `bun check --incremental --jsx react-jsx` and
  `tsconfig.build.json` emits `src/**/*.tsx`. Suite 24/24 across the three new
  files; `bun run check` 379 pass / 0 fail, 0 type errors in 211 files;
  `bun run build` 8 entry points; `bun fmt --check` clean on the touched files
  (seven pre-existing docs files drift untouched). Record: SPEC evidence rows
  (RED P19, AC9c, AC9d, RED P19b, AC9e, AC9f, AC9 gate) — next: AC8 catalog
  tooling or AC10 (P21 vendor sweep + P22 close-out).

- 2026-12-26 23:55 — P17 (AC8 catalog tooling) as the phase list's remaining
  unstarted piece: RED-first `test/pi-roam-catalog-tooling.test.ts` (6 pins:
  `applyOverrides` folds an override table over a snapshot — declared fields
  one-for-one, a new id as a full entry, an undeclared field refused rather
  than guessed; `deriveTwins` copies a base entry's capability fields onto its
  twin and refuses an unknown base; `validateCatalog` answers `{ ok, problems }`
  with `missing-field`/`orphan-override`/`no-provenance`/`duplicate-id` and
  never throws; `generateCatalog` is byte-stable, carries the header, refuses
  an invalid catalog, and `parseCatalogSource` reads the emitted artifact
  back; the module names no provider and resolves no `@earendil-works/*`)
  observed failing on the missing module (commit db8dc763).
  `src/pi-roam/catalog-tooling.ts` + `./pi-roam` exports (commit 8768b0c3):
  provider-parametric tooling so a catalog update is a data PR — the field
  list, override table, twin bases, export name and header all arrive
  injected. Suite 6/6 (`bun test test/pi-roam-catalog-tooling.test.ts` →
  6 pass / 0 fail, 36 expect() calls); `bun run check` 385 pass / 0 fail, 0
  type errors in 214 files; `bun run build` 8 entry points
  (`dist/pi-roam/catalog-tooling.js`); `test/manifest-contract.test.ts` 8/8
  green; `bun fmt --check` clean on the touched files; changeset fragment
  `.changesets/2026-12-26-feature-piroam-catalog-tooling.md` — next: AC10
  (P21 vendor sweep + P22 close-out).

- 2026-12-26 23:55 — P21 vendor freedom + the nan-exclusive data list (AC10):
  RED-first `test/pi-roam-vendor-freedom.test.ts` (6 pins: the sweep over
  `src/pi-roam` `.ts`+`.tsx` finds no hard vendor mark outside the namespace
  seam, `src/core` names no provider image-model row, `baselineImageModels`
  answers `[]` until a provider installs its own, `src/core` is DOM-free, only
  the widget drawing layer reaches a browser global) observed failing on two
  real leaks: `src/pi-roam/images.ts` carried a NaN mark in a doc comment and
  `src/core/images.ts` still shipped `PROVIDER_IMAGE_MODELS` with the
  provider's two rows (commits 7debe136). Fixes: `PROVIDER_IMAGE_MODELS`
  leaves the core; the image-model definitions install at boot via
  `setImageModels` (the same rule as `setAspectRatioSizes`), with `imageModels()`
  as the read and `baselineImageModels` mapping the installed list; provider
  model ids that lived only in core prose (`images.ts`, `fetch-models.ts`,
  `provider-factory.ts`) retarget to the shape. Then
  `test/measured-pins-provider-data.test.ts` (3 pins) observed RED on the other
  core row: `MEASURED_PINS` (`mimo-v2.6-flash` context ceiling) lived in
  `src/core/fetch-models.ts`; it leaves the core — a provider declares its
  measured ceilings on its catalog adapter (`CatalogAdapter.measuredPins`,
  already declared on `CatalogAccess`) and `measuredPinFor(id)` reads the
  installed table with no adapter answered `undefined`; the remaining core
  prose naming provider models retargets to the shape, so
  `rg -n "MODEL_QUOTAS|deepseek|mimo" src/core -g '*.ts'` → 0 matches.
  The reviewable artifact `docs/features/12-piroam-plugin-runtime-widget/nan-exclusive-data-list.md`
  names every nan-exclusive artifact the harness keeps (catalog snapshot +
  overrides, image models, usage/quota table, voices, endpoints, brand and
  plugin identity), the machinery that replaced it here, the deliberate
  exceptions and the re-check commands. Suites 7/7 + 3/3; `bun run check` 395
  pass / 0 fail (39 files), 0 type errors in 216 files; `bun run build` 8 entry
  points; `bun fmt --check` clean on the touched files; changesets
  `.changesets/2026-12-26-breaking-core-image-models-install-seam.md` +
  `.changesets/2026-12-26-feature-measured-pins-provider-data.md` — next: P22
  close-out (PR with `Closes #12`, receipt current at head, `relay check` PASS)
  after the pending fresh-context final review.

- 2026-12-26 08:35 — P22 close-out preparation: the close-out contract
  suite `test/unit-12-closeout.test.ts` (6 pins: every unit-12 changeset
  fragment names issue 12, the ordered `MODEL_QUOTAS` removal keeps its
  fragment, all 18 `src/pi-roam` extraction copies open with a header doc and
  carry no `TODO`/`FIXME` stub, and the README tells the pi-roam namespace +
  the widget theme slot) observed RED only on the README pin and green after
  the `## The pi-roam namespace (unit 12, #12)` section landed (commit
  e9164cbc); `bun run check` 401 pass / 0 fail (39 files), 0 type errors in
  217 files — next: the fresh-context final review (relay-runner gate) over
  the whole unit result, then the close-out ladder.

- 2026-12-26 10:20 — leg 16 review attempt 1 (fresh context, head 7a3e1788, base
  main): whole-result review against AC1–AC10 + project guidance. Gate re-run:
  `bun run check` exit 0 (401 pass / 0 fail, 40 files, 1817 expect() calls,
  `✓ No type errors in 217 files`), `bun run build` exit 0 (8 entry points),
  every `dist/pi-roam/*.js` module imports clean under node with no peer
  present, `test/pi-roam-vendor-freedom.test.ts` + `test/unit-12-closeout.test.ts`
  13 pass / 0 fail. Scope walk: `src/pi-roam` holds the parametric plugin
  machinery + the widget standard, `src/core` carries no provider data (the
  only NaN-shaped tokens are `Number.NaN` and doc-example prose), the README
  documents the namespace, the widget and the four install seams, the unit doc
  carries one evidence row per AC, and the reviewable nan-exclusive data list
  exists. Rows inspected one by one against the tree: AC1–AC10 all satisfied;
  no correctness, security, or contract-regression finding in scope. Two
  in-deferral notes, non-blocking by the charter's own bounds: the AGENTS.md
  "one changeset fragment per PR" line is held at one fragment per surface
  rather than one total, and the receipt line itself is the ladder's own
  output. Decision: **REVIEW-PASS** (attempt 1 of 3; reviewed work ref
  7a3e1788).

- 2026-12-26 10:40 — leg 16 close-out ladder: pushed
  `feat/12-piroam-plugin-runtime-widget` to origin, PR #24 opened with
  `Closes #12` and this unit doc as the verification record (the description
  carries the AC→module map and the gate numbers); `review-receipt emit --pr
  24 --head 3e3dfff2c5e6c7f7437551878fe46200eb62a728 --scope-base main` posted
  the receipt at the PR head and `review-receipt verify` returned `current`
  (exit 0); roadmap row 12 flipped to done with the PR link; gate re-checked
  at the reviewed head (401 pass / 0 fail, 0 type errors in 217 files, build 8
  entry points).

## Next

The closing `→ Next:` block is the lane's chat output, not a stored section:
this unit's expected terminal stage is the close-out ladder (PR `Closes #12`,
receipt current at head, audit-pr gate).

## References

- Forge issue #12 (read via `runner forge-read issue 12`, 2026-12-26).
- docs/pre-spec/2026-12-26-piroam-plugin-runtime-widget.md (16 verified rows).
- Harness tree: /home/agent/projects/pi-roam-nan-provider @ 9081c3c (git log,
  `wc -l` receipts in pre-spec row 6).
- Parent memory topics: `pi-core-foundation` (the wire-up reversal),
  `pi-agentic-workflow-relay-closeout-mechanics` (close-out ladder mechanics),
  `pi-1-12-0-parity-sync` (pi-roam 1.12 adoption deferral).
- docs/LOGS.md: the owner's integration order (`#14 → #15 → #2 → #12 → #1`).
