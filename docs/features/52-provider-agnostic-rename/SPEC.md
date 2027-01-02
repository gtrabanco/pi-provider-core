# 52 — provider-agnostic-rename

> The core's provider-marked public surface (the qdiv0-config schema family and the "Nan-compatible" OpenAI-compatible family) gains provider-agnostic canonical names; every old name stays exported as a `@deprecated` alias — one no-breaking patch.

type: fix
scope: small
ac-hash: 8b3f49c935d71af228a8ab5091749520e93fd8e40e98ee4f5aed1e66bfe5cafb

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261230.1
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261230.1
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
created_by: {"tool":"pi-coding-agent","model":{"name":"GLM 5.3 Flash","version":"unlimited:z.ai/glm-5.3-flash"},"reasoning_effort":"max"}
```

## Objective

Deliver the issue-#52 rename lot: the canonical public names of the shared core
surface stop carrying provider marks, and the old names survive untouched as
`@deprecated` aliases on both published barrels (root `./` and `./core`). The
file `src/core/qdiv0-config.ts` becomes `src/core/profile-config.ts`; the
vendor-freedom seams (`tools/doc-sweeps.ts`, `test/pi-roam-vendor-freedom.test.ts`
seam lists), the README API rows, `test/public-surface.snapshot.json` and one
`fix` changeset move in the same PR. Behaviour is held byte-identical; no logic
changes shape.

## Why

Forge issue #52 (owned 2026-12-31, Spanish): the shared pi provider plugins
(`pi-nan-provider`, `pi-qdiv0-unlimited`, `pi-roam-nan-provider`) live over this
core; the common part must read provider-agnostic and each gateway's
particularities stay in its own package. The 2026-12-31 audit (issue body, and
this tree's census INV-001..004) shows the residue is **names only**: env
families, sidecars, spill paths and gateway signals already resolve per
`activeProfile()`. Leaving the marks on the published surface keeps the common
package vendor-accented and re-couples every future provider onboarding to names
it does not own. The unblocking precondition is satisfied: #51's clean-install
peer repair (PR #53) merged into main on 2026-12-30 (commit 40b288a53), the
issue closed, so the public surface can move on a tree that loads on a clean
install.

## User outcome

A provider importing from `pi-provider-core` reads generic names for the
renamed surfaces (`ProfileConfig`, `loadProfileConfig`, `withProfilePlatformFeatures`,
`GatewayParanoidMode`, `registerProfileAutoRouter`, `createOpenAICompatibleProvider`,
`fetchOpenAICompatibleModels`, `OPENAI_COMPAT_API`, `OpenAIChatApi`,
`OpenAICompatibleProviderOptions`, `resolveProviderImageSize`,
`validateProviderImageSize`, `CreateProviderImagesApiOptions`, `parseCliVersion`,
`isGenericBadRequest`, plus a live `PROFILE_CONFIG_FILE` const) — while every
legacy consumer (pi-nan-provider's 8 suites, pi-qdiv0-unlimited's config seams,
pi-roam-nan-provider) keeps compiling unchanged through the same old names, now
marked deprecated with their replacement named. The README rows and the machine
snapshot twin stay in lockstep on the same commit, so a provider reading the
docs sees the real, shipped surface.

## Acceptance criteria

1. **AC1 — canonical names on the barrels.** Every new name of the issue's
   table resolves to a defined value on BOTH published barrels `./` and
   `./core` (`ProfileConfig` type-level; the runtime names are
   `loadProfileConfig`, `parseProfileConfig`, `PROFILE_CONFIG_FILE`,
   `withProfilePlatformFeatures`, `GatewayParanoidMode` type-level,
   `registerProfileAutoRouter`, `createOpenAICompatibleProvider`,
   `fetchOpenAICompatibleModels`, `OPENAI_COMPAT_API`, `OpenAIChatApi` type,
   `OpenAICompatibleProviderOptions` interface, `resolveProviderImageSize`,
   `validateProviderImageSize`, `CreateProviderImagesApiOptions` interface,
   `parseCliVersion`, `isGenericBadRequest`; the `Qdiv0Config` interface maps to
   `ProfileConfig`) — `bun test test/issue-52-provider-surface.test.ts` exits 0.
2. **AC2 — aliases preserved, deprecated, and identity-true.** Every old name
   still exports from both barrels with the SAME reference/value as its
   canonical replacement (`resolveNanApiKey === resolveProviderApiKey` and the
   same rule for every moved const/function; interfaces/types alias the same
   shape), each alias carries a `@deprecated` JSDoc naming its replacement —
   `bun test test/issue-52-provider-surface.test.ts test/public-surface.test.ts
test/readme-api-surface.test.ts` exit 0.
3. **AC3 — snapshot + README in the same commit, gates green.**
   `test/public-surface.snapshot.json` gains the 12 new runtime names on `./` and
   `./core` (the alias names keep their rows), `README.md` documents every new
   name with a `**Since: pending**` marker and restates every renamed alias row
   with `**Deprecated in x.y.z → pending**` + its replacement, and the module
   header section is renamed to `src/core/profile-config.ts` —
   `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts` refreshes the
   twin, `bun test test/readme-api-surface.test.ts` and
   `bun test test/public-surface.test.ts` exit 0 at the committed state.
4. **AC4 — behaviour held constant (regression ring).** The defense chain keeps
   every behaviour across the rename: `bun test test/fetch-models.test.ts
test/defense-chain.test.ts test/platform-features.test.ts
test/router-identity.test.ts test/images-api.test.ts test/api-key.test.ts
test/gpu-cli.test.ts test/gateway-signals.test.ts
test/issue-43-fetch-models-barrel.test.ts test/issue-51-host-module-mapping.test.ts`
   exits 0.
5. **AC5 — vendor-freedom seams byte-consistent.** `tools/doc-sweeps.ts`
   tolerates the renamed seam surface (the SEAM_IDENTIFIERS list keeps the alias
   names and gains the canonical names; the file rename literal updates to
   `./profile-config.ts`), `test/pi-roam-vendor-freedom.test.ts` still passes
   unchanged (it scans `src/pi-roam/`, which this unit does not touch), and
   `bun run tools/doc-sweeps.ts` exits 0 at the committed state — with the
   three content-mark offenders the rename lot itself repairs (the `qdiv0-config.ts`
   mention literals in `decider.ts`/`decider` doc comments and the `attribution.ts`
   provider-header example line, both of which the issue's audit lists as the
   marks that survive after the name moves, now updated to the generic wording
   the surface carries).
6. **AC6 — release surface moves once (changeset + gates).** Exactly one
   changeset fragment under `.changesets/` names issue 52 with `type: fix`; the
   full gate `bun run check` exits 0; `bun test test/bench-check.test.ts
test/dual-target-bundle.test.ts` exits 0 (the golden snapshot stays
   byte-identical — the corpus never references a renamed name); and the
   documented `bun run changeset --type fix` path records `issue: 52` in the
   fragment's frontmatter (`bun test test/release-changesets.test.ts` exits 0
   over the fragment).

## Impact

- Consumers: every provider package importing the renamed surfaces through the
  root or `./core` barrels — pi-nan-provider (its own vendor wrapper
  `createNanCompatibleProvider` keeps its own name; its core-facing imports
  `NanCompatibleProviderOptions`, `createNanCompatibleProvider`,
  `fetchNanCompatibleModels`, `NAN_COMPAT_API`, `NanChatApi`,
  `resolveNanImageSize`, `validateNanImageSize`, `CreateNanImagesApiOptions`,
  `isGenericNanBadRequest` keep resolving via the aliases),
  pi-qdiv0-unlimited (its config-schema re-exports — `Qdiv0Config`,
  `loadQdiv0Config`, `parseQdiv0Config`, `QDIV0_CONFIG_FILE` — and its
  `withQdiv0PlatformFeatures` import keep resolving; its own vendor-side
  `registerQdiv0AutoRouter` is untouched), pi-roam-nan-provider (imports only
  generic names).
- Consumed: the module renames stay inside `src/core/`; `src/core/index.ts`
  star-exports keep covering the moved file; `tools/doc-sweeps.ts`'s
  `SEAM_IDENTIFIERS` + `./qdiv0-config.ts` literal update; the four snapshots
  the public-surface/bench/dual-target tests read stay byte-identical
  (`bench/snapshot.json` corpus uses generic names only — CLAIM-006).
- Stops being true: the module route `./qdiv0-config.ts` (no module import in
  `src/` references the file path except `tools/doc-sweeps.ts`'s seam literal
  after this unit updates it and `src/core/index.ts`'s star-export line), the
  README section header `src/core/qdiv0-config.ts`, and the `Qdiv0Config` type
  internal reads in `settings-command.ts`/`auto-router.ts`/`platform-features.ts`
  (renamed to the generic names, same shapes).
- Ask-before-touch: none — the rename table is owner-prescribed in issue #52,
  the alias policy is the patch route the issue chose, no live external service
  is touched (the consumer repos' own surfaces are their own fixes; the aliases
  keep every their import resolving through the same core).

## Surfaces

- src/core/profile-config.ts (renamed from src/core/qdiv0-config.ts)
- src/core/platform-features.ts
- src/core/auto-router.ts
- src/core/settings-command.ts
- src/core/api-key.ts
- src/core/images.ts
- src/core/cli.ts
- src/core/context-overflow-classifier.ts
- src/core/profile.ts
- src/core/provider-factory.ts
- src/core/fetch-models.ts
- src/core/catalog-export.ts
- src/core/attribution.ts
- src/core/index.ts
- test/issue-52-provider-surface.test.ts (new, RED-first)
- test/public-surface.snapshot.json
- test/pi-roam-vendor-freedom.test.ts (only its seam lists if the scanner
  needs them; the suite itself is pinned unchanged this unit)
- tools/doc-sweeps.ts
- README.md
- .changesets/<one fragment>

## Integration surfaces

| Surface or consumer                        | Wiring this unit delivers                                                                                                                                                 | Status                                                                                                         |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `pi-nan-provider` (its own future unit)    | the vendor layer CAN migrate to the canonical names at its own pace; the deprecation JSDoc names the replacement each rename, so a `lint` sweep catches its stale imports | `n/a` — no vendor-repo edit here; the alias surface keeps its builds green                                     |
| `pi-qdiv0-unlimited` (its own future unit) | same: its config re-exports keep the old names alive and deprecated, so its code compiles today and can adopt the canonical names later                                   | `n/a` — no vendor-repo edit here                                                                               |
| `pi-provider-core` published `.d.ts`       | the built `dist/*.d.ts` publishes the new canonical names AND the aliases (same declaration sites), so TypeScript consumers see both names on the same module             | covered by AC2 (`bun check` runs the tree's typecheck gate; the d.ts emit is covered by the build test in AC6) |

## Non-functional requirements

| Requirement         | Applies to  | Status                                                                                                    |
| ------------------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| security-by-default | the rename  | `n/a` — no payload, env or I/O change; the alias JSDoc carries a deprecation lint, not a behaviour change |
| error states        | the barrels | covered by AC1/AC2 — a name resolves to a defined value on both barrels, no undefined leakage             |
| performance         | the rename  | covered — pure name moves; the bundle size does not change (the module body stays)                        |
| a11y, i18n-and-copy | this unit   | `n/a` — library code, no UI or copy                                                                       |

## Retirements

No surface is retired on this patch: the 15 old names stay exported (deprecated,
not removed), no subpath in `package.json#exports` changes, and the module file
route moves with its star-export (`export * from "./profile-config.ts"`). The
strictly-additive surface inventory is computed by
`runner residual-classify --inventory --base <rev>` at implementation: the 12
new runtime names + 4 renamed types are the added surface, recorded against
their consuming roles (the alias rows). The anti-divergence receipt lives in the
unit doc's Evidence rows (AC1/AC2) once the plan pins them.

## Non-goals

- No behaviour change anywhere in `src/`: the rename moves names, never logic.
  Every profile-resolved read (`envFamilyName`, `sidecarFile`, `settingsFile`
  stems, `configFileName()`) stays exactly where it is.
- No removal of the old names: every alias survives (deprecated, replacement
  named). Removal is breaking and belongs to a future owner decision.
- No vendor-repo edit: pi-nan-provider's own same-name vendor wrapper
  (`src/provider-factory.ts` creando `createNanCompatibleProvider`) and
  pi-qdiv0-unlimited's vendor-side `registerQdiv0AutoRouter` keep their names;
  the core rename never touches a consumer repo's surfaces.
- No version bump, no `package.json` edit (the release step owns it; one
  changeset fragment only).
- No new `NAN_*` env family or renamed env name: env families are out of scope
  (the issue did not list them; the `NAN_*` history is the provider-family
  contract kept by AGENTS.md's env-namespace law).
- No change to `nanGpuShellBlocked` (the vendor's persisted settings key —
  issue #41's deviation 5 contract, a data key rather than a public mark).
- No `src/pi-roam/` edits (the vendor-freedom suite for that namespace sweeps a
  surface this unit does not touch).

## Risk tier

- **Tier** — `standard` (`runner ceremony tier classify`: 16 executable paths
  — 13 src modules + the new contract suite + the vendor-freedom seam +
  doc-sweeps; task_size understood/contained/resumable; signals `[]`)
  · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Future

none

## Future cost

| Rule                                                                                                                                                                                                                                                                                                               | Binds                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The deprecated alias rows travel with the canonical rows: a future removal PR moves each old name into a README `**Removed in x.y.z**` row with a migration note, reads from `package.json` after `bun run release` stamps it — never silently deleted from the snapshot                                           | future sessions touching `src/core/profile-config.ts`, `platform-features.ts`, `api-key.ts`, `images.ts`, `cli.ts`, `provider-factory.ts`, `fetch-models.ts`, `context-overflow-classifier.ts`, `auto-router.ts` |
| New exported names added inside the renamed modules must be documented in README (README discipline) and land on the snapshot twin in the same commit; the relay `PROFILE_CONFIG_FILE` const is a live alias of `configFileName()` — a change to `configFileName()` must keep the alias referencing the same value | future sessions touching the renamed modules' export surfaces                                                                                                                                                    |
| `tools/doc-sweeps.ts`'s `SEAM_IDENTIFIERS` is the parse-content carrier for exactly the released alias surface; adding an alias to it without the same name existing at a released export is a seam inflation defect, and removing one before its removal release breaks the alias contract                        | future sessions touching `tools/doc-sweeps.ts`                                                                                                                                                                   |
| `test/issue-52-provider-surface.test.ts` is the contract of the 18-name alias pair + 12 canonical names: the barrels may not drop either half silently — an AC regression in the future must re-derive the pair before it ships                                                                                    | future sessions touching `src/core/index.ts`, `test/public-surface.test.ts`                                                                                                                                      |

## Applicable tests

- `test/issue-52-provider-surface.test.ts` (new, RED-first — AC1, AC2)
- `test/public-surface.test.ts`, `test/readme-api-surface.test.ts` (snapshot + README gates — AC3)
- `test/publication.test.ts`, `test/api-delta.test.ts`, `test/dual-target-bundle.test.ts`, `test/bench-check.test.ts`, `test/release-changesets.test.ts` (release/settle ring — AC6)
- `test/fetch-models.test.ts`, `test/defense-chain.test.ts`, `test/platform-features.test.ts`, `test/router-identity.test.ts`, `test/images-api.test.ts`, `test/api-key.test.ts`, `test/gpu-cli.test.ts`, `test/gateway-signals.test.ts`, `test/issue-43-fetch-models-barrel.test.ts`, `test/issue-51-host-module-mapping.test.ts` (regression ring — AC4)
- `bun run tools/doc-sweeps.ts` (documentary gate — AC5)

## Known pre-existing issues

- The merged-PR roadmap row writer (`roadmap rowUpsert`) refuses this repo's
  `\| # \| Unit \| Status \| Notes` Features-header (agentic-workflow#1163, tracked
  upstream; precedent ce5275aa6 hand-settled rows 19/40/41 under owner
  authorisation) — does-not-affect the unit's own gates; the lane will record the
  hand-settle in the release step, never silently.
- The gate-receipt producer needs the `scripts/local-gate.ts` handshake this repo
  does not carry (its gate is `bun run check` per AGENTS.md; precedent
  docs/LOGS.md:210/2064) — the receipt stays degraded/absent and records the
  declared absence instead of a fabricated shim; does-not-affect.
- pi installed crate 5.1.0-canary.20261230.1 stamps `doc-provenance@1` with a
  canary version its own strict-semver reader refused at unit 40/41 (`stamp-invalid`)
  — workflow-tooling defect observed one release earlier; the installed build
  accepted the stamp this time (`written_by` recorded); does-not-affect.
- Engram probe verdict `degraded` (session-ambiguity findings) at unit open —
  mirror pending; recorded in Evidence. does-not-affect.
- `roadmap read --nn 52` answers `row: null` until the release step registers the
  row under `## Features` — the lane's own release task owns it.

## Tasks

- P1 — RED-first contract suite `test/issue-52-provider-surface.test.ts` pinning
  AC1 (the 12 canonical + 4 type names resolve on `./` and `./core`) and AC2
  (the 15 old names resolve with identity/deprecation and type-aliases the same
  shapes) — observed failing before the rename, then green after (validator:
  `bun test test/issue-52-provider-surface.test.ts` exits 0 after P2; expected
  exit 1 at the RED cut)
  (Implements: S1, S2)
  - Relevant files: test/issue-52-provider-surface.test.ts
- P2 — The rename itself: `src/core/qdiv0-config.ts` → `src/core/profile-config.ts`
  (canonical generic names in the file body: `ProfileConfig`,
  `loadProfileConfig`, `parseProfileConfig`, `PROFILE_CONFIG_FILE`,
  `withProfilePlatformFeatures`, `GatewayParanoidMode`,
  `registerProfileAutoRouter`, `createOpenAICompatibleProvider`,
  `fetchOpenAICompatibleModels`, `OPENAI_COMPAT_API`, `OpenAIChatApi`,
  `OpenAICompatibleProviderOptions`, `resolveProviderImageSize`,
  `validateProviderImageSize`, `CreateProviderImagesApiOptions`,
  `parseCliVersion`, `isGenericBadRequest`), the old names re-exported at each
  module as `@deprecated` aliases with their replacement named, call sites and
  internal types updated (settings-command, auto-router, platform-features,
  qdiv0->profile module import paths), `src/core/index.ts` star-export path
  updated, `tools/doc-sweeps.ts` seam IDs + path literal refreshed, the three
  content-mark offenders reworded to the generic wording (validator:
  `bun test test/issue-52-provider-surface.test.ts` exits 0; ring
  `bun test test/fetch-models.test.ts test/defense-chain.test.ts
test/platform-features.test.ts test/router-identity.test.ts
test/images-api.test.ts test/api-key.test.ts test/gpu-cli.test.ts
test/gateway-signals.test.ts` exits 0)
  (Implements: S1, S2)
  - Relevant files: src/core/profile-config.ts, src/core/platform-features.ts,
    src/core/auto-router.ts, src/core/settings-command.ts, src/core/api-key.ts,
    src/core/images.ts, src/core/cli.ts,
    src/core/context-overflow-classifier.ts, src/core/profile.ts,
    src/core/provider-factory.ts, src/core/fetch-models.ts,
    src/core/catalog-export.ts, src/core/attribution.ts, src/core/index.ts,
    tools/doc-sweeps.ts, src/core/decider.ts
- P3 — README + snapshot + changeset: the README API rows carry the canonical
  names with `**Since: pending**` and the renamed aliases with
  `**Deprecated in: pending**` + replacement, the module header section header
  moves to `src/core/profile-config.ts`; `PI_CORE_UPDATE_SNAPSHOT=1 bun test
test/public-surface.test.ts` refreshes the twin; one changeset fragment via
  `bun run changeset --type fix --issue 52` (validator: `bun test
test/readme-api-surface.test.ts test/public-surface.test.ts
test/release-changesets.test.ts` exits 0)
  (Implements: S3, S4)
  - Relevant files: README.md, test/public-surface.snapshot.json,
    test/public-surface.test.ts, test/readme-api-surface.test.ts,
    .changesets/, scripts/add-changeset.ts
- P4 — Full-gate settle: `bun run check` exits 0 (tests + coverage-gate +
  typecheck); `bun run tools/doc-sweeps.ts` exits 0 (AC5); `bun run bench:check`
  exits 0 (golden snapshot byte-identical — CLAIM-006); `bun test
test/dual-target-bundle.test.ts test/publication.test.ts test/api-delta.test.ts`
  exits 0 (the built d.ts surface publishes both name families; the
  `package.json#exports` table is untouched) (validator: `bun run check` exits 0
  and `bun run bench:check` exits 0; `bun test test/dual-target-bundle.test.ts
test/publication.test.ts` exits 0)
  (Implements: S4, S5)
  - Relevant files: package.json, src/core/profile-config.ts, test/,
    bench/snapshot.json

### Planning evidence

| id   | claim                                                                                                                                                                                                                                                                                                                                      | authority                                                                                                                                                  | receipt        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| PE1  | `resolveProviderApiKey` is already the canónic name; `resolveNanApiKey` is its const alias                                                                                                                                                                                                                                                 | src/core/api-key.ts:64,72                                                                                                                                  | read this turn |
| PE2  | The profile-config module owns `configFileName()` as the live resolver; `PROFILE_CONFIG_FILE` will alias the same function value QDIV0_CONFIG_FILE does today                                                                                                                                                                              | src/core/qdiv0-config.ts:72-76                                                                                                                             | read this turn |
| PE3  | `NAN_COMPAT_API`/`NanChatApi` describe the pi-ai openai-completions surface, not a vendor value (the const carries "openai-completions")                                                                                                                                                                                                   | src/core/fetch-models.ts:66-75                                                                                                                             | read this turn |
| PE4  | `isGenericNanBadRequest` keys on `genericBadRequest()` — the profile's measured 400 body, not a vendor literal                                                                                                                                                                                                                             | src/core/context-overflow-classifier.ts:101,226                                                                                                            | read this turn |
| PE5  | `parseCliVersion` (the generic name) does not yet exist; `parseNanCliVersion` is the only extractor                                                                                                                                                                                                                                        | rg -n "parseCliVersion" src test                                                                                                                           | rg this turn   |
| PE6  | `CreateProviderImagesApiOptions` and the other four type/interface names are erased-at-runtime shapes (the snapshot's value list is unaffected; the README type rows update)                                                                                                                                                               | src/core/images.ts:307 (interface), src/core/provider-factory.ts:121 (interface), src/core/fetch-models.ts:180 (type), src/core/qdiv0-config.ts:105 (type) | read this turn |
| PE7  | `registerProfileAutoRouter` is NEW on the core barrel (the auto-router module is not star-exported today); the alias `registerQdiv0AutoRouter` will therefore be NEW too (it also isn't exported today) — the issue's row applies to the vendor-side wrapper pi-qdiv0-unlimited defines; the core-side canonical name lands with the alias | src/core/index.ts export census + git log --all --diff-filter=D (the module was never barrel-exported)                                                     | read this turn |
| PE8  | The changeset generator writes type + issue + text with the fragment name hashed from text; the release-contract suite refuses malformed fragments                                                                                                                                                                                         | scripts/add-changeset.ts:10-19 + test/release-changesets.test.ts                                                                                           | read this turn |
| PE9  | The lane's dist cluster: `dist/` and `dist-bun/` are git-ignored; the dual-target suite builds them itself in beforeAll (60 s allow), so the rebuilt dts table after the rename is the suite's own verification, not a committed artifact                                                                                                  | .gitignore (dist, dist-bun) + test/dual-target-bundle.test.ts:42-54                                                                                        | read this turn |
| PE10 | Byte-identical golden snapshot: the bench corpus imports the profile+sidecar seams through generic names; the renamed exports only appear in the value surface, so `bench/snapshot.json` stays byte-identical                                                                                                                              | bench/snapshot-corpus.ts:34-45 (SnapshotApi name list)                                                                                                     | read this turn |
| PE11 | The snapshot twin pins `./` and `./core` to equal lists (the twin's own equality gate) so the 12 new names land on both namespaces in the same snapshot edit                                                                                                                                                                               | test/public-surface.test.ts describe "every published namespace exports names" + the twin's `./`↔`./core` identity shape                                   | read this turn |
| PE12 | The canonical `OpenAICompatibleProviderOptions`/`OpenAIChatApi`/profile-config type names gain their type-level alias rows in README (never snapshot rows — the twin lists runtime values only); `GatewayParanoidMode` stays an internal-interface name, not a runtime export                                                              | AGENTS.md README-discipline type-row rule + test/notebook/runtime-name rule                                                                                | read this turn |

### Obligations

| obligation-id | authority-source                                                                             | affected-use-case-or-invariant                                                                                               | phase | task  | implementation-owner | validator                                                                                                            | required-evidence                   | status  |
| ------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----- | ----- | -------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ------- |
| OB1           | AC1 (issue #52 change table)                                                                 | the canonical names resolve on both barrels                                                                                  | P1→P2 | P1,P2 | execute-phase        | `bun test test/issue-52-provider-surface.test.ts` exits 0                                                            | Evidence row AC1                    | planned |
| OB2           | AC2 (the issue's alias policy: "los antiguos quedan re-exportados como alias `@deprecated`") | the old names keep exporting with the same reference/value and their replacement named in the deprecation JSDoc              | P1→P2 | P1,P2 | execute-phase        | `bun test test/issue-52-provider-surface.test.ts` exits 0 (identity assertions)                                      | Evidence row AC2                    | planned |
| OB3           | AC3 (README discipline marker rule)                                                          | the snapshot twin + README move in the same commit with pending markers                                                      | P3    | P3    | execute-phase        | `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0                                       | Evidence row AC3                    | planned |
| OB4           | AC4 (held-constant contract)                                                                 | the composed chain and the eight behavioural suites read the same profile \|\| semantics after the rename                    | P4    | P4    | execute-phase        | the AC4 ring command exits 0                                                                                         | Evidence row AC4                    | planned |
| OB5           | AC5 (vendor-freedom seams)                                                                   | doc-sweeps tolerates the alias seam list; pi-roam vendor-freedom stays green unchanged                                       | P2/P4 | P2,P4 | execute-phase        | `bun run tools/doc-sweeps.ts` exits 0 + the pi-roam suite inside AC4 ring                                            | Evidence row AC5                    | planned |
| OB6           | AC6 (changeset policy: exactly one fragment) + AGENTS.md version policy                      | one `type: fix` fragment naming issue 52; no package.json bump; the full gate green; dual-target build green                 | P3/P4 | P3,P4 | execute-phase        | `bun run check` exits 0; `bun run bench:check` exits 0; `bun test test/release-changesets.test.ts` exits 0           | Evidence row AC6                    | planned |
| OB7           | AGENTS.md stability contract + issue #52's no-breaking patch                                 | no exported name is REMOVED (only deprecated aliases + additions); the module route rename is covered inside the same commit | P4    | P4    | execute-phase        | `runner residual-classify --inventory --base main` at implementation names the added surface and no orphan deletions | Evidence row (retirement inventory) | planned |

## Triaged steps

```text
TRIAGE — 52-provider-agnostic-rename (feature)
Steps: research, design, plan, implement, tests, evidence, review, docs
Tiers: research: cheap, design: strong, plan: cheap, implement: cheap, tests: strong, evidence: strong, review: strong, docs: cheap
Skipped: release: small scope
Budget: strong
Fused: design + plan — one investigate→orient→ask→decide pass, carriers separated (activity-fusion@1)
relay: bootstrap-needed — no packet at .agentic-workflow/relays/52-provider-agnostic-rename
relay-seam: relays (relay.seam; absent = relays) — dispatches every leg without a question
relay-next: create .agentic-workflow/relays/52-provider-agnostic-rename/ (charter → docs/features/52-provider-agnostic-rename/SPEC.md) · set `State: Active` in .agentic-workflow/relays/52-provider-agnostic-rename/status.md then agentic_workflow_dispatch_relay(packet: ".agentic-workflow/relays/52-provider-agnostic-rename", leg: "1") as the final action · legs: 5 = 4 phases + 1 coherence review · final duty (coherence-review leg): push the branch, open the PR with `Closes #<issue>` and the unit doc as verification record, post the `/review-change` receipt at the PR head, record `Review: receipt current at <40-hex>[ · pr <url>]`, and run `bunx -y @gtrabanco/agentic-workflow@$(awk -F'"' '/"version"/{print $4; exit}' "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/npm/node_modules/@gtrabanco/pi-agentic-workflow/package.json") relay check 52-provider-agnostic-rename` to PASS before writing `State: Complete`
```

Pasted from `runner unit-route --triage 52-provider-agnostic-rename`
(2027-01-01, after the unit doc was filled; the block is authoritative — the
lane executes only what it lists). The packet was created under the owner's
dec seam (`relays`, global config 2026-12-31) with the invocation's own relay
legs answer recorded as D1; the coherence-review leg's final duty is honored
verbatim at the packet level (owner of the wording:
`skills/unit-lane/references/RELAY.md` §Bootstrap).

## Evidence

One row per acceptance criterion: what was run, exit status/digest, observed output (≤2 lines), verified-by.

> Evidence is verified, not claimed — a reviewer re-runs it.

| AC                                               | What was run                                                                                                                                                                                                                                                                                                   | Exit / digest                    | Output (≤2 lines)                                                                                                                                                                                                                    | Verified-by                                             |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| AC1 (P1 RED cut)                                 | `bun test test/issue-52-provider-surface.test.ts`                                                                                                                                                                                                                                                              | exit 1 (expected at the RED cut) | `4 pass / 52 fail`; every canonical runtime name absent from both barrels; 5 type names unresolved                                                                                                                                   | leg 1, commit 535a23a1d                                 |
| AC2 (P1 RED cut)                                 | same suite, alias + deprecation blocks                                                                                                                                                                                                                                                                         | exit 1 (expected)                | identity assertions fail (canonical twin missing) and every `@deprecated` JSDoc missing                                                                                                                                              | leg 1, commit 535a23a1d                                 |
| AC1 (P2 GREEN)                                   | `bun test test/issue-52-provider-surface.test.ts`                                                                                                                                                                                                                                                              | exit 0                           | `56 pass / 0 fail` (56 tests across 1 file); the 12 canonical runtime names + 5 type names resolve on `./` and `./core`; `./profile-config.ts` module route pinned                                                                   | leg 2, commit 2a7d8d5e1                                 |
| AC2 (P2 GREEN)                                   | `bun test test/issue-52-provider-surface.test.ts test/readme-api-surface.test.ts`                                                                                                                                                                                                                              | exit 0                           | 13 runtime aliases `===` their canonical twin on both barrels; 5 legacy types alias the canonical shapes; `@deprecated` JSDoc naming the replacement at all 18 declaration sites                                                     | leg 2, commit 2a7d8d5e1                                 |
| AC3 (P2 partial — README + snapshot same commit) | `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts` · `bun test test/readme-api-surface.test.ts`                                                                                                                                                                                                  | exit 0                           | snapshot +13 runtime names on `./` and `./core` (26 lines); README carries the canonical rows (`**Since: pending**`), the alias rows (`**Deprecated in: pending**` + replacement) and the `src/core/profile-config.ts` module header | leg 2, commit 2a7d8d5e1 (changeset fragment remains P3) |
| AC4 (P2 ring)                                    | `bun test test/fetch-models.test.ts test/defense-chain.test.ts test/platform-features.test.ts test/router-identity.test.ts test/images-api.test.ts test/api-key.test.ts test/gpu-cli.test.ts test/gateway-signals.test.ts test/issue-43-fetch-models-barrel.test.ts test/issue-51-host-module-mapping.test.ts` | exit 0                           | `142 pass / 0 fail` — behaviour held constant across the rename                                                                                                                                                                      | leg 2, commit 2a7d8d5e1                                 |
| AC5 (P2 seam)                                    | `bun run tools/doc-sweeps.ts` · `bun test test/pi-roam-vendor-freedom.test.ts`                                                                                                                                                                                                                                 | exit 0                           | `doc-sweeps: PASS` (20 rows); `SEAM_IDENTIFIERS` keeps the alias names + gains the canonical names, `./profile-config.ts` literal, `provider-state.ts` documented seam; pi-roam vendor-freedom `7 pass / 0 fail` unchanged           | leg 2, commit 2a7d8d5e1                                 |
| AC6 (P2 partial — gate)                          | `bun run check` · `bun run bench:check`                                                                                                                                                                                                                                                                        | exit 0                           | `1320 pass / 0 fail` in 87 files, coverage-gate PASS 86.55%/88.22%, typecheck clean in 222 files; bench snapshot byte-identical                                                                                                      | leg 2, commit 2a7d8d5e1 (changeset fragment lands P3)   |
| AC3 (P3 GREEN — README + snapshot + changeset)   | `bun test test/readme-api-surface.test.ts test/public-surface.test.ts test/release-changesets.test.ts`                                                                                                                                                                                                         | exit 0                           | `101 pass / 0 fail` across the four suites (with the contract suite); README rows carry the pending markers, the twin equals the exported surface, one fragment `.changesets/2027-01-01-fix-eac37a08.md` (`type: fix`, `issue: 52`)  | leg 3, commit d12e5ec2f                                 |
| AC4 (P4 ring)                                    | `bun test test/fetch-models.test.ts test/defense-chain.test.ts test/platform-features.test.ts test/router-identity.test.ts test/images-api.test.ts test/api-key.test.ts test/gpu-cli.test.ts test/gateway-signals.test.ts test/issue-43-fetch-models-barrel.test.ts test/issue-51-host-module-mapping.test.ts` | exit 0                           | `142 pass / 0 fail` on the committed tree                                                                                                                                                                                            | leg 3, commit d12e5ec2f                                 |
| AC5 (P4 seam)                                    | `bun run tools/doc-sweeps.ts` · `bun test test/pi-roam-vendor-freedom.test.ts`                                                                                                                                                                                                                                 | exit 0                           | `doc-sweeps: PASS` (20 rows, `ok core-vendor-marks: no hard vendor mark outside the documented seams`); `SEAM_IDENTIFIERS` now carries all 12 canonical runtime names + 5 canonical type names with the alias names kept             | leg 3, commit d12e5ec2f                                 |
| AC6 (P4 GREEN — full gate)                       | `bun run check` · `bun run bench:check` · `bun test test/dual-target-bundle.test.ts test/publication.test.ts test/api-delta.test.ts`                                                                                                                                                                           | exit 0                           | `1320 pass / 0 fail` in 87 files, coverage-gate PASS 86.55%/88.22%, typecheck clean 222 files; `snapshot: identical (2770610 bytes)`; ring `40 pass / 0 fail`                                                                        | leg 3, commit d12e5ec2f                                 |
| Retirement inventory (OB7)                       | `bunx -y @gtrabanco/agentic-workflow@<pinned> residual-classify --inventory --base main`                                                                                                                                                                                                                       | exit 0                           | every added symbol `declared: used` — 35 rows, no orphan deletion; the sole non-symbol row is the new contract suite file (`half-built`/`unmet-task` while P4 evidence was unwritten), covered by the AC1/AC2 rows above             | leg 3, commit d12e5ec2f                                 |

## Review

The coherence review's own record (cycle 1, this relay's leg 4): the marks below are one `docs(52):` commit — the R/G rows the `review-mark@1` vocabulary owns, the V row the `finding-mark@1` vocabulary owns, plus the three report-notes the review's SUGGESTION severities carry here as their durable destination (nothing was foldable: no BLOCKER/CRITICAL/WARNING candidate survived verification). Degradation receipts kept, never fabricated: `ceremony review cite` → `inventory-unreadable` (docs/workflow/GATE_INVENTORY.md absent in this repo — the gate-citation class set therefore fell back to the direct-run verification the G1 mark carries); `gate-receipt run` absent (no scripts/local-gate.ts handshake — unit 02's record); `staged-verification verify` would answer `missing` (no plan frozen for this unit).

- **R1** — 2027-01-01 · R · review-change cycle 1 · HEAD f5375fb341aafaf3f01d9256992f05f11595de3c · axes code, security, perf (fused context-clean session — `review-topology@1` mode `fused-session`, tier `standard`, `isolated_axes: review-verify`) + verify (isolated context-clean session) + classifier + debt transform, all pass rows `spawn: "inline"` at the orchestrator model per the `resolve-passes@1` floor · design/a11y/brand/seo skipped (library/SDK, no UI surface) · adversarial recommendation checklist OFF (small scope change, tier standard — no box ticks) · Workflow precondition met: worktree clean at the frozen HEAD, no open PR at review time · Workflow acceptance artifact: unit doc is the sole acceptance carrier (no ACCEPTANCE.md; the `Acceptance criteria` section hash, re-derived through `unit-doc 52-provider-agnostic-rename section-hash`, is 8b3f49c935d71af228a8ab5091749520e93fd8e40e98ee4f5aed1e66bfe5cafb — byte-equal to the frontmatter `ac-hash`) · self-supervising-diff over merge-base 40b288a53..HEAD: 0 findings, 21 surface errors (review-pack paths under the pinned harness install, not this repo's tree) — reported, no diff surface touches repo review machinery · Findings after verification, classification and debt transform: 0 BLOCKER / 0 CRITICAL / 0 WARNING; 3 candidates all SUGGESTION/report-only (destinations below; none was foldable, no fold ledger row was ever earned) · Decision: REVIEW-PASS
- **V1** — 2027-01-01 · V · FINDING-VERIFY at HEAD f5375fb34 · reviewer review-change · candidates → confirmed: 0 as fix rows, refuted: 0 · the three SUGGESTION candidates verified by direct read/walk and all grounded in checked bytes: (n1) durable — carried to the close-out ladder below; (n2) `docs/features/52-provider-agnostic-rename/SPEC.md:118` "vendor wrapper1634" token collapse — re-read confirmed at the reviewed head, reworded in this review's own docs commit alongside the mark record (trivial docs-only, below materiality); (n3) relay packet `log.md` prose — vacuous-by-construction: the fold suffix has no `swept:` lines because nothing was ever folded (S10's legitimately-carried form; the review's own ## Review rows and the packet's status.md carry the parseable side) · verify pass's own execution receipts: contract suite 56/0 · AC4 ring 142/0 · README/snapshot/changeset ring 45/0 · `bun run check` 0 (coverage PASS 86.55%/88.22%, typecheck clean 222 files) · doc-sweeps PASS · bench snapshot identical (2770610 bytes) · dual-target/publication/api-delta 40/0 · mutation check exit 1 (QDIV0_CONFIG_FILE retargeted in a /tmp copy → suite 2 fail — the contract pins identity, not names) · non-goal walk: `src/pi-roam/` 0 files, `package.json` diff empty · confirmed
- **G1** — 2027-01-01 · G · GATE-RAN | HEAD f5375fb341aafaf3f01d9256992f05f11595de3c | bun run check | exit 0 — 1320 pass / 0 fail across 87 files; coverage-gate PASS (86.55% lines / 88.22% funcs, threshold 85); `✓ No type errors in 222 files` — the declared gate run for real at the reviewed head (handshake gate absent, unit 02's record — absence recorded, never fabricated; no manifest slot). The verify pass side-receipts at the same head: contract suite exit 0 (56 pass / 0 fail); AC4 ring exit 0 (142 pass / 0 fail); README/snapshot/changeset ring exit 0 (45 pass); `bun run tools/doc-sweeps.ts` exit 0 (`doc-sweeps: PASS`); `bun run bench:check` exit 0 (`snapshot: identical (2770610 bytes)`); `bun test test/dual-target-bundle.test.ts test/publication.test.ts test/api-delta.test.ts` exit 0 (40 pass)
- **C1** — 2027-01-01 · C · REVIEW-PASS receipt posted at PR #54 head 77a062c128ddd7bae74b6be437086ac66f677b72 (`review-receipt emit --pr 54 --head <sha> --scope-base main`: post-comment re-read confirms the newest marker names the head, emitter exit 0, `current: true` — the fix/286 scope manifest derived from the branch delta, so any later foreign-only commit no longer voids the receipt, but any affecting-path delta still does). PR #54: `Closes #52`, https://github.com/gtrabanco/pi-provider-core/pull/54

- (n1) · docs/ROADMAP.md:23 — row 52 still reads `planned` while the unit is delivered; the lane's release step owns the settle (the ROADMAP row-writer refuses this table's header — the row 19/40/41 precedent was hand-settled under owner authorisation, so this review routes the dwell there, never settles the row itself). SUGGESTION · impact docs-only · destination: noted in `## Log` at close-out
- (n2) · docs/features/52-provider-agnostic-rename/SPEC.md:118 — stray token `"vendor wrapper1634"` (artifact-sourced from the pre-spec's row-prep at unit 383, then root-corpus glued); re-read confirmed at the reviewed head; reworded in this review's docs commit (trivial, below materiality). SUGGESTION · impact report-only · destination: this `## Review` record
- (n3) · relay packet `log.md` prose — the fold suffix has no `swept:` lines because nothing was ever folded: vacuous-by-construction (S10's legitimately-carried form). SUGGESTION · impact report-only · destination: this `## Review` record

## Progress log

One entry per step taken. Format exactly:
`YYYY-MM-DD HH:MM — <what was done> → <commit sha or evidence> — next: <what is next>`

- **L1** — 2026-12-31, the request, verbatim:
  ```
  --from-issue #52 use relay legs to complete the issue feature/fix
  ```
- 2027-01-01 — P1 executed: `test/issue-52-provider-surface.test.ts` written (AC1: 12 canonical runtime names + 5 type names on `./` and `./core`; AC2: 13 runtime aliases `===` their canonical twin, 5 legacy types aliasing the canonical shapes, `@deprecated` marker naming the replacement at all 18 declaration sites; plus the `./profile-config.ts` module-route pin and the snapshot/README surface rows); RED observed → commit 535a23a1d, exit 1 (`4 pass / 52 fail`) — next: P2 (the rename) starts from the GREEN contract
- 2027-01-01 — P3+P4 executed in one slice: the P2 commit had already landed the README rows, the module header rename and the snapshot twin (AGENTS.md same-commit README discipline), so P3 reduced to the one changeset fragment — written through `bun run changeset --type fix --issue 52 --text "…"` (`.changesets/2027-01-01-fix-eac37a08.md`, `type: fix`, `issue: 52`, version untouched) — plus a P4 gap found by re-inspection: `tools/doc-sweeps.ts`'s `SEAM_IDENTIFIERS` carried the 5 canonical profile-config names but not the other 7 canonical runtime names (`createOpenAICompatibleProvider`, `OpenAICompatibleProviderOptions`, `fetchOpenAICompatibleModels`, `OPENAI_COMPAT_API`, `OpenAIChatApi`, `resolveProviderImageSize`, `validateProviderImageSize`, `CreateProviderImagesApiOptions`, `parseCliVersion`, `isGenericBadRequest`, `resolveProviderApiKey`), which the AC5 wording requires it to gain; added them (alias names kept). Checks: `bun run check` exit 0 (`1320 pass / 0 fail`, coverage PASS, typecheck clean 222 files); `bun run tools/doc-sweeps.ts` exit 0; `bun run bench:check` exit 0 (byte-identical); `bun test test/dual-target-bundle.test.ts test/publication.test.ts test/api-delta.test.ts` exit 0 (`40 pass`); 4-suite README/snapshot/changeset/contract ring `101 pass`; `residual-classify --inventory --base main` every added symbol `used`, no orphan → commit d12e5ec2f — next: the coherence-review leg (fresh context) owns the receipt boundary
- 2027-01-01 — P2 executed: `src/core/qdiv0-config.ts` → `src/core/profile-config.ts`; the 12 canonical runtime names + 5 type names landed at their declaration sites; every old name kept as an identity-true `@deprecated` alias naming its replacement (13 runtime aliases + 5 legacy types); call sites/internal types/imports updated (`settings-command`, `auto-router`, `platform-features`, `decision-router`, `mid-convo-system`, `catalog-export`, `index`); the barrel gained `registerProfileAutoRouter`/`registerQdiv0AutoRouter`; README canonical + deprecated rows + module header rename; snapshot twin refreshed (+13 names ×2 namespaces); `tools/doc-sweeps.ts` seam names/literal refreshed and `provider-state.ts` added to the documented seams; the content-mark offenders reworded (`decider.ts` ×2, `attribution.ts`, `profile.ts` doc); `test/issue-43-fetch-models-barrel.test.ts` count 31→33 (two new runtime fetch-models aliases) and the two moved-module import paths updated. Checks: `bun test test/issue-52-provider-surface.test.ts` exit 0 (`56 pass / 0 fail`); ring `142 pass / 0 fail`; `bun run check` exit 0; `bun run tools/doc-sweeps.ts` exit 0; `bun run bench:check` exit 0 → commit 2a7d8d5e1 — next: P3 (one `fix` changeset fragment via `bun run changeset --type fix --issue 52`, then the release-surface gates)

- 2027-01-01 — leg 4 coherence-review cycle 1 executed at the frozen head f5375fb34 (fused code/security/perf + isolated verify, both context-clean, REVIEW-PASS 0 fix rows, 3 report-notes disposed: roadmap row 52 `planned` → the lane's release step, SPEC:118 wrapper1634 token fixed in commit c4a6ff0a0, relay log sweep-suffix vacuous) — next: the receipt boundary (push, PR, C1 relay close-out)

## Next

The lane's hand-off: the triage block is pasted and the packet is seeded; dispatch
leg 1 per the owner's seam answer (relay legs).

## References

- Forge issue #52 (gtrabanco/pi-provider-core/issues/52) — the audit, the rename
  table, the alias policy, the changeset + README treatment (`Closes #52` on the PR).
- Blocker: forge issue #51 (closed by PR #53, merged 2026-12-30, commit 40b288a53).
- Pre-spec: docs/pre-spec/2026-12-31-provider-agnostic-rename.md (`questions: none`).
- Relay packet: `.agentic-workflow/relays/52-provider-agnostic-rename/`.
