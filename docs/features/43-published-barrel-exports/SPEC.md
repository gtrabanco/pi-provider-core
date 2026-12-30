# 43 — published-barrel-exports

> `pi-provider-core` root and `./core` export every `fetch-models` symbol the package announces: the 19 omitted names (five forgotten catalog-export names + the 14-name live-capabilities API) become consumable from the published barrel.

type: fix
scope: small

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261227.2
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261227.2
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Restore the published catalog surface of `fetch-models`: the core barrel (`pi-provider-core` root and `./core`) omits 19 of the 31 runtime exports declared by `src/core/fetch-models.ts` — the five curated names lost at the `catalog-export` → `index` hop (`buildGeneratedCatalogMap`, `generatedCatalogMap`, `mergeLiveWithGenerated`, `resetLiveCapabilities`, `setLiveCapabilities`) plus the 14 live-capabilities API names (`NAN_COMPAT_API`, `UNKNOWN_MODEL_LIMITS`, `DEDICATED_MODEL_PREFIX`, `NON_CHAT_MODEL_IDS`, `isCatalogCurrent`, `NON_CHAT_MODES`, `measuredPinFor`, `listLiveModels`, `listLiveModelIds`, `chatCompletionsToolsFor`, `catalogToolPolicyPins`, `catalogToolPolicyNeverOnChatPins`, `applyLiveCapabilities`, `fetchNanCompatibleModels`). After this unit a provider importing from `pi-provider-core` gets a real value for every symbol its published `.d.ts` announces.

## Why

Forge issue #43 (owned 2026-12-29, Spanish) measured the published `pi-provider-core@1.12.1` barrel against its own `dist/core/fetch-models.d.ts`: 31 runtime symbols are declared, 407 names are exported by the package, and only 12 of the 31 are present. The cause is visible in the type layer: `dist/core/catalog-export.d.ts` declares 14 names (including the five that fall out at `core/index.d.ts`), while the live-capabilities API is not in `catalog-export.d.ts` at all. `import("pi-provider-core/dist/core/fetch-models.js")` is not an alternative because the package `exports` table publishes only `.`, `./core`, `./pi` and `./pi-roam`.

The consumer `pi-nan-provider` runs its retirement sweep (its issue #138) against this core; row r15 (retiring its `src/fetch-models.ts` engine toward `resolveCatalog` / `mergeLiveWithGenerated` / `buildOverlayMap`) is blocked while `mergeLiveWithGenerated` and the live-capabilities family (`setLiveCapabilities` / `resetLiveCapabilities` / `applyLiveCapabilities` / `listLiveModels` / `NON_CHAT_MODES` / …) cannot be consumed from the published package and ~15 suites use them.

The decision S3 asks for is explicit: the live-capabilities API is public. It is already consumed by the NaN provider suites and is the documented live-refresh half of the catalog contract, so it publishes through `catalog-export.ts` and the core barrel alongside the existing curated names.

### Frozen request (verbatim from issue #43)

- **S1** — "pi-provider-core@1.12.1: el barrel publicado omite 19 de los 31 exports declarados en fetch-models (mergeLiveWithGenerated, setLiveCapabilities, applyLiveCapabilities, …)"
- **S2** — "`dist/core/fetch-models.d.ts`: **31** símbolos declarados como `export declare function|const`. … Ausentes (**19**): `NAN_COMPAT_API`, `UNKNOWN_MODEL_LIMITS`, `DEDICATED_MODEL_PREFIX`, `NON_CHAT_MODEL_IDS`, `isCatalogCurrent`, `NON_CHAT_MODES`, `measuredPinFor`, `listLiveModels`, `listLiveModelIds`, `setLiveCapabilities`, `resetLiveCapabilities`, `chatCompletionsToolsFor`, `catalogToolPolicyPins`, `catalogToolPolicyNeverOnChatPins`, `applyLiveCapabilities`, `mergeLiveWithGenerated`, `fetchNanCompatibleModels`, `buildGeneratedCatalogMap`, `generatedCatalogMap`."
- **S3** — "Re-exportar desde el barrel los 14 nombres de `catalog-export.d.ts` (o al menos los cinco que hoy se caen) y decidir explícitamente si la API de live-capabilities forma parte de la superficie pública; si lo es, publicarla también en el barrel (y en `catalog-export.d.ts`)."
- **S4** — "`import("pi-provider-core/dist/core/fetch-models.js")` no es alternativa: la tabla `exports` del paquete solo publica `.`, `./core`, `./pi`, `./pi-roam`."
- **S5** — "`pi-nan-provider` ejecuta su sweep de retirada (issue #138) contra este core. La fila r15 (retirar el motor de su `src/fetch-models.ts` hacia `resolveCatalog` / `mergeLiveWithGenerated` / `buildOverlayMap`) queda bloqueada: `mergeLiveWithGenerated` y toda la familia de live-capabilities (`setLiveCapabilities` / `resetLiveCapabilities` / `applyLiveCapabilities` / `listLiveModels` / `NON_CHAT_MODES` / …) no son consumibles desde el paquete publicado, y ~15 suites los usan."

## User outcome

A provider built on `pi-provider-core` imports every `fetch-models` symbol its `.d.ts` announces from the package root or `./core` and gets a defined function/const instead of `undefined`: `mergeLiveWithGenerated`, the live-capabilities refresh family, the non-chat tables, the tool-policy pins and the generated-catalog lookups all work from the published package, unblocking `pi-nan-provider`'s retirement sweep without adding a new export path.

## Acceptance criteria

1. **AC1 (S1)** — every one of the 19 names the issue measured absent (`NAN_COMPAT_API`, `UNKNOWN_MODEL_LIMITS`, `DEDICATED_MODEL_PREFIX`, `NON_CHAT_MODEL_IDS`, `isCatalogCurrent`, `NON_CHAT_MODES`, `measuredPinFor`, `listLiveModels`, `listLiveModelIds`, `setLiveCapabilities`, `resetLiveCapabilities`, `chatCompletionsToolsFor`, `catalogToolPolicyPins`, `catalogToolPolicyNeverOnChatPins`, `applyLiveCapabilities`, `mergeLiveWithGenerated`, `fetchNanCompatibleModels`, `buildGeneratedCatalogMap`, `generatedCatalogMap`) resolves to a defined value (`typeof !== "undefined"`) on both `src/core/index.ts` and `src/index.ts` — `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0.
2. **AC2 (S2)** — all 31 runtime exports declared by `src/core/fetch-models.ts` are present on the core barrel, and the four name collisions (`generatedModels` from fetch-models explicitly; `isDedicatedModelId`, `responsesTwinBaseId`, `chatCompletionsToolPolicyFor` from `catalog-registry`) resolve to defined values without an ambiguous star export — `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0.
3. **AC3 (S3)** — `src/core/catalog-export.ts` re-exports the full fetch-models facade: 28 runtime value names (the 19 restored + the 9 already surfaced) and the public catalog types (`CatalogSource`, `FetchModelsOptions`, `LiveModelCapabilities`, `LiveModelListOptions`, `MergedCatalog`, `ResolvedCatalog`, `OverlayEntry`, `NanChatApi`, `GeneratedModelEntry`, `Model`), excluding only the three registry passthroughs that stay owned by `catalog-registry.ts` — `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0 and `bun check` reports no type errors.
4. **AC4 (S4)** — the package `exports` map is unchanged (still only `.`, `./core`, `./pi`, `./pi-roam`), the root and core namespaces stay equal, and the built `dist`/`dist-bun` entrypoints expose the restored names — `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0 and a built-dist probe imports the 19 names from the package entrypoint.
5. **AC5 (S5)** — the names blocking `pi-nan-provider`'s r15 (`mergeLiveWithGenerated`, `setLiveCapabilities`, `resetLiveCapabilities`, `applyLiveCapabilities`, `listLiveModels`, `NON_CHAT_MODES`, `buildOverlayMap`, `resolveCatalog`) are importable from the package root, README documents every new public name with its pending-release marker, and existing `fetch-models` behaviour is unchanged — `bun test test/fetch-models.test.ts test/issue-43-fetch-models-barrel.test.ts` exits 0.

## Impact

- **Files:** `src/core/catalog-export.ts` (facade gains the 14 missing live-capabilities/catalog names and the remaining public types), `src/core/index.ts` (explicit re-export list covers the full 28-name facade), `test/issue-43-fetch-models-barrel.test.ts` (new contract suite), `test/public-surface.snapshot.json` (refreshed +19 names × two namespaces), `README.md` (19 new rows in the `fetch-models` table, `**Since: pending**`), `.changesets/<one-fragment>` (fix, issue 43), and this unit doc.
- **Consumers:** `pi-nan-provider` (its #138 sweep row r15 unblocks; ~15 suites import the live-capabilities family), every provider package importing catalog helpers from the core root.
- **Consumes:** `src/core/fetch-models.ts` (unchanged behaviour), `src/core/catalog-registry.ts` (registry passthrough collisions kept), `src/core/catalog-access.ts` (`generatedModels` collision kept on the fetch-models explicit export), `test/public-surface.test.ts` / `test/readme-api-surface.test.ts` gates.
- **Stops being true:** the statement in `dist/core/index.d.ts` / `catalog-export.d.ts` that only 12 of the 31 fetch-models symbols are consumable; the README `fetch-models` table's incomplete export list.
- **Ask-before-touch:** none — the issue names the missing surface; no live external surface is touched (the vendor repo's sweep row is its own unit).

## Non-goals

- No behaviour change inside `src/core/fetch-models.ts`; only its public re-export surface moves.
- No new subpath in `package.json#exports`; the four published namespaces stay as they are.
- No version bump or `package.json` edit (release owns that; one changeset fragment only).
- No change to `pi-nan-provider` files: its retirement sweep is a separate vendor unit.
- No new aliases or auto-generated barrel from `export *` that could reintroduce ambiguous collisions; the curated facade stays explicit.

## Future

none

## Future cost

| Rule                                                                                                                                                                                                                                          | Binds                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A new runtime export added to `src/core/fetch-models.ts` must be added to `src/core/catalog-export.ts` and `src/core/index.ts` in the same change; `test/issue-43-fetch-models-barrel.test.ts` fails when the barrel and fetch-models diverge | future sessions touching `src/core/fetch-models.ts`, `src/core/catalog-export.ts` or `src/core/index.ts` |
| The 19 restored names are public API: do not silently remove or rename them; a behavior change needs a changeset and a parity notice per AGENTS.md stability contract                                                                         | future sessions touching the fetch-models public surface                                                 |
| `README.md` rows for added public names keep the `**Since: pending**` marker until `bun run release` stamps the version                                                                                                                       | future release PRs                                                                                       |

## Applicable tests

- `test/issue-43-fetch-models-barrel.test.ts` (new, RED-first — AC1–AC3, AC5)
- `test/fetch-models.test.ts` (regression ring — behavior unchanged)
- `test/public-surface.test.ts`, `test/readme-api-surface.test.ts` (surface + README gates)

## Known pre-existing issues

- `bun fmt --check` has pre-existing drift in hand-padded docs (`SPEC.md`, `README.md` table padding); does-not-affect this unit — changed files are kept formatted without reformatting unrelated files.
- The `publish` workflow's tarball diff is remote CI territory; the local build probe covers the same `dist`/`dist-bun` entrypoints without network.

## Tasks

- [x] P1 — RED-first contract suite `test/issue-43-fetch-models-barrel.test.ts` pinning the 19 missing names, all 31 fetch-models runtime exports, the 28-name catalog-export facade, the root↔core equality and the public types; fails before implementation (validator: `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0 after P2; expected exit 1 at cut)
      (Implements: S1, S2, S3)
  - Relevant files: test/issue-43-fetch-models-barrel.test.ts
- [x] P2 — Extend `src/core/catalog-export.ts` to the full 28-name fetch-models facade + public types, update the explicit `src/core/index.ts` export list, add README rows (`**Since: pending**`), refresh `test/public-surface.snapshot.json` and add one changeset fragment (validator: `bun test test/issue-43-fetch-models-barrel.test.ts test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0)
      (Implements: S1, S2, S3, S4, S5)
  - Relevant files: src/core/catalog-export.ts, src/core/index.ts, README.md, test/public-surface.snapshot.json, .changesets/2026-12-29-fix-dfa4a8b6.md, test/issue-43-fetch-models-barrel.test.ts
- [x] P3 — Settle: run the full gate, regression ring, build + dist entrypoint probe against the base commit copy (differential), flip obligations with foreground evidence (validator: `bun run check` exits 0 and `bun test test/fetch-models.test.ts` exits 0)
      (Implements: S4, S5)
  - Relevant files: test/issue-43-fetch-models-barrel.test.ts, test/fetch-models.test.ts

### Planning evidence

| id     | authority-kind | claim                                                                                                                                                                                                                                                                                                                          | source                                                                                                  | freshness          | affected-decision-or-obligation |
| ------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------- |
| PE-001 | measured       | `fetch-models.ts` declares 31 runtime exports while the core barrel exposes 12 of them, leaving exactly the 19 names the issue lists missing.                                                                                                                                                                                  | namespace-diff probe on this tree (2026-12-29, `Object.keys(fetchModels)` vs `Object.keys(coreIndex)`)  | fresh at unit open | O1, O2                          |
| PE-002 | repository     | `catalog-export.ts` curates 14 names but `src/core/index.ts` re-exports only 9, dropping `buildGeneratedCatalogMap`, `generatedCatalogMap`, `mergeLiveWithGenerated`, `resetLiveCapabilities`, `setLiveCapabilities`.                                                                                                          | `src/core/catalog-export.ts:6-19`; `src/core/index.ts:32-43`                                            | fresh at unit open | O1, O2                          |
| PE-003 | repository     | Four fetch-models runtime names collide elsewhere: `generatedModels` (catalog-access, overridden explicitly by the fetch-models export) and the three `catalog-registry` passthroughs `isDedicatedModelId`, `responsesTwinBaseId`, `chatCompletionsToolPolicyFor`; the barrel keeps the registry versions of the latter three. | namespace intersection probe + `src/core/catalog-registry.ts:79-91`; `src/core/catalog-access.ts:51-53` | fresh at unit open | O2, O3                          |
| PE-004 | repository     | The README gate requires every snapshot export name backticked in README; public-surface pins root == core and only the four package subpaths exist.                                                                                                                                                                           | `test/readme-api-surface.test.ts`; `test/public-surface.test.ts`; `package.json` `exports` block        | fresh at unit open | O4                              |
| PE-005 | repository     | The vendor `pi-nan-provider` r15 sweep imports `mergeLiveWithGenerated` and the live-capabilities family from the published core; the issue's S5 names them blocking.                                                                                                                                                          | forge issue #43 body (read 2026-12-29)                                                                  | fresh              | O5                              |
| PE-006 | tool-verdict   | The planned paths classify as tier `standard` (4 executable paths, no escalating signals).                                                                                                                                                                                                                                     | `runner ceremony tier classify --paths <planned set>` output pasted in `## Risk tier`                   | fresh at unit open | phase/tier decision             |

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                 | phase | task | implementation-owner | validator                                                                                                                                | required-evidence | status   |
| ------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- | ----- | ---- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | -------- |
| O1            | S1               | the 19 issue-listed names are defined on the core and root barrels                                             | P2    | P2   | implement phase      | `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0                                                                             | Evidence row AC1  | verified |
| O2            | S2               | all 31 fetch-models runtime exports are reachable from the barrel with collision semantics preserved           | P2    | P2   | implement phase      | `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0                                                                             | Evidence row AC2  | verified |
| O3            | S3               | the live-capabilities API is public through `catalog-export.ts` and the barrel (28 value names + public types) | P2    | P2   | implement phase      | `bun test test/issue-43-fetch-models-barrel.test.ts` exits 0 and `bun check` exits 0                                                     | Evidence row AC3  | verified |
| O4            | S4               | package exports unchanged, root==core, published dist exposes the restored names                               | P3    | P3   | implement phase      | `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` exits 0 and a built-dist import probe prints all 19 names defined | Evidence row AC4  | verified |
| O5            | S5               | the r15-blocking names import from the published root; existing fetch-models behavior unchanged                | P2–P3 | P3   | implement phase      | `bun test test/fetch-models.test.ts test/issue-43-fetch-models-barrel.test.ts` exits 0                                                   | Evidence row AC5  | verified |

## Risk tier

- **Tier** — `standard` (`runner ceremony tier classify --paths src/core/catalog-export.ts,src/core/index.ts,test/issue-43-fetch-models-barrel.test.ts,README.md,test/public-surface.snapshot.json,docs/features/43-published-barrel-exports/SPEC.md`: 4 executable paths, task size understood/contained/resumable, signals `[]`) · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Evidence

| AC   | What was run                                                                                                                                                                                                          | Exit / digest             | Output (≤2 lines)                                                                                                                                                                                                       | Verified-by        |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| AC1  | RED at c3e4a7f73 then GREEN after P2: `bun test test/issue-43-fetch-models-barrel.test.ts`                                                                                                                            | RED exit 1 · GREEN exit 0 | RED: 3 pass / 3 fail (19 names missing from core/root) → GREEN: 6 pass / 0 fail — all 19 issue-listed names defined on core and root                                                                                    | implement phase P2 |
| AC2  | same suite (31-name and collision group)                                                                                                                                                                              | exit 0                    | 6 pass / 0 fail — all 31 fetch-models runtime exports present; catalog-export has exactly the 28 names minus registry passthroughs                                                                                      | implement phase P2 |
| AC3  | same suite + `bun check --incremental --jsx react-jsx`                                                                                                                                                                | exit 0                    | 6 pass / 0 fail — public fetch-models types resolve from core and root; typecheck clean 213 files                                                                                                                       | implement phase P2 |
| AC4  | `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` + built-dist probe over `dist` and `dist-bun`                                                                                                  | exit 0                    | 9 pass / 0 fail — root==core pinned; missing 0 for the 19 names on all four dist entrypoints                                                                                                                            | implement phase P3 |
| AC5  | `bun test test/fetch-models.test.ts test/issue-43-fetch-models-barrel.test.ts`                                                                                                                                        | exit 0                    | 30 pass / 0 fail — existing fetch-models behavior unchanged; README carries the 19 new names with **Since: pending**                                                                                                    | implement phase P3 |
| GATE | `bun run check` at the implementation head                                                                                                                                                                            | exit 0                    | 1197 pass / 0 fail across 81 files; coverage-gate PASS 86.70% lines / 88.70% functions; typecheck clean 213 files                                                                                                       | implement phase P3 |
| DIFF | `git show origin/main:test/public-surface.snapshot.json > /tmp/aw-main-snapshot.json && bun run scripts/api-delta.ts --before /tmp/aw-main-snapshot.json --after test/public-surface.snapshot.json --fail-on-removal` | exit 0                    | api-delta: +19 names, -0 names, 0 declaration(s) added, 0 removed, 0 changed (declarations not compared: one side carries no set) — namespace ./ and ./core: +19 added each (the exact issue list), 0 removals anywhere | implement phase P3 |

## Progress log

- **L1** — 2026-12-29, the request, verbatim: `/aw-apply issue #43` — "Apply to this repository: issue #43"
- 2026-12-29 23:43 — unit opened: branch `fix/43-published-barrel-exports`, measured 19 missing fetch-models runtime names on this tree (PE-001), tier `standard` computed → 42ef81bf3 — next: P1 RED-first contract suite
- 2026-12-29 23:47 — P1 RED-first contract suite `test/issue-43-fetch-models-barrel.test.ts`: 3 pass / 3 fail, 19 names missing from core/root and catalog-export 14 of 28 → c3e4a7f73 — next: P2 barrel + catalog-export + README + snapshot + changeset
- 2026-12-29 23:50 — P2 barrel surface restored: `catalog-export.ts` now re-exports the 28 fetch-models runtime names + public types; `core/index.ts` explicitly re-exports them; 19 README rows (`**Since: pending**`), snapshot refreshed (+19 × two namespaces), one changeset fragment `.changesets/2026-12-29-fix-dfa4a8b6.md`; differential api-delta +19 added per namespace / 0 removals → c0c712cc7 — next: P3 full gate + dist probe
- 2026-12-29 23:49 — P3 settle at head c0c712cc7: `bun run check` exit 0 (1197 pass / 0 fail across 81 files; coverage-gate PASS 86.70% / 88.70%; typecheck clean 213 files), built-dist probes missing 0 on `dist`/`dist-bun` root+core, `bun fmt --check` on the three changed TS files clean → evidence rows + obligations O1–O5 verified — next: external verification handoff

## Review

- **R1** — 2026-12-30 · R · review-change cycle 1 · HEAD `dedf578895c75bb96ebb308a44bf348112e223d0` (branch `fix/43-published-barrel-exports`; merge-base vs `main` = `098d64470`) · review-topology `standard` → mode `fused-inline`, `isolated_axes: [review-verify]` · scope: branch diff `origin/main...HEAD` — 9 files (`src/core/catalog-export.ts`, `src/core/index.ts`, `test/issue-43-fetch-models-barrel.test.ts`, `test/public-surface.snapshot.json`, `README.md`, `.changesets/2026-12-29-fix-dfa4a8b6.md`, `docs/ROADMAP.md`, `docs/features/43-published-barrel-exports/SPEC.md`, `docs/features/43-published-barrel-exports/external-verify.md`) · axes code, security, perf (fused inline, sequential) + verify (isolated context-clean session); design/a11y/brand/seo skipped (library/SDK, no UI surface) · `resolve-passes@1` floor — every pass `spawn: inline`, source floor · Step-2 preconditions: workspace clean at the frozen head, fold ledger absent → Cycle: 1, zero folded rows · `self-supervising-diff --base origin/main` → 0 findings (21 surface errors from the pinned harness install, unit 04/18 precedent) · `ceremony review cite` inventory-unreadable (`docs/workflow/GATE_INVENTORY.md` absent) — recorded, never fabricated · `staged-verification verify` missing (`no plan frozen for this unit`) — recorded, never fabricated · Frozen acceptance verified: `## Acceptance criteria` recomputes `71acee019caedc001625871e090a40082d5e7701ce5eb24c3a015cadb1a3b7fd` and is byte-identical to the unit-open commit `42ef81bf3` · Coverage per criterion: AC1 → `test/issue-43-fetch-models-barrel.test.ts:64` (19 names on core+root; probe missingCore/missingRoot = 0) | AC2 → `:75` (31 runtime names) + collision identities (`generatedModels` = fetch-models; three passthroughs = catalog-registry) + root==core | AC3 → `src/core/catalog-export.ts` 28 value names + test `:84` (exact facade) | AC4 → `bun test test/public-surface.test.ts test/readme-api-surface.test.ts` 9/0 + test `:95` (exports map) + dist probe | AC5 → `bun test test/fetch-models.test.ts test/issue-43-fetch-models-barrel.test.ts` 30/0 + README rows `**Since: pending**` | none untouched · Findings after verification: 0 BLOCKER / 0 CRITICAL / 0 WARNING; 2 SUGGESTION report-only (not persisted): unused type import `RootTypes` at `test/issue-43-fetch-models-barrel.test.ts:27`; workflow receipts degraded by repo design (`gate-receipt verify` stale — no handshake gate; `staged-verification` missing) · Dependency advisory: 1 pre-existing report-only row (minimatch `GHSA-p9q2-3w37-w9wr`, neither added nor updated by this change) · Bench golden snapshot byte-identical (`bun run bench:check` exit 0) · Verify-pass probing: the new suite bites when both implementation lists are reverted in a `/tmp` copy (3 pass / 3 fail, exit 1); no `.skip`/`.only`/`.todo` markers in the diff · Decision: REVIEW-PASS (cycle 1)
- **G1** — 2026-12-30 · G · GATE-RAN | HEAD `dedf578895c75bb96ebb308a44bf348112e223d0` | `bun run check` | exit 0 — 1197 pass / 0 fail across 81 files; coverage-gate PASS (lines 86.70 % / funcs 88.70 %); typecheck clean over 213 files. Declared gate run directly at the reviewed head (handshake-gate degrade per unit 18 precedent — no fabricated gate receipt).

## Next

- Close-out ladder complete at the reviewed head `dedf57889`: REVIEW-PASS posted as the SHA-bound receipt on PR #46; PR open awaiting the human merge. The vendor repo's r15 sweep and the merge stay outside this unit.

## References

- Forge issue #43 — https://github.com/gtrabanco/pi-provider-core/issues/43 (`Closes #43` on the PR).
- Precedent unit: `docs/features/41-nan-contract-deviations/SPEC.md` (README marker + snapshot discipline).
- AGENTS.md § README discipline, § Version policy, § The stability contract.
- Related: #40, #41 (same sweep; distinct defect); `pi-nan-provider` issue #138 row r15.
