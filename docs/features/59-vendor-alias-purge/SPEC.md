# 59 — vendor-alias-purge

> One-line: what this unit doc is. Copy to docs/features/NN-<slug>/.

```text
doc-provenance@1
written_by: agentic-workflow@5.1.0-canary.20261230.1
schema: @gtrabanco/agentic-workflow-schema@5.1.0-canary.20261230.1
format: unit-doc@1
grammars: {"obligations":1,"unit-doc":1}
```

## Objective

Purge the 19 deprecated vendor-marked names from the published surface (`./`, `./core`, plus their module declarations and re-exports), keep the canonical provider-agnostic names, and add the additive `CoreProfile.imagesApiId?: string` seam so a provider declares its image API id instead of the core exporting `NAN_IMAGE_API`. Deliver the breaking removal with one `breaking` changeset fragment, a new README Removed table, a deliberate snapshot refresh (−28 entries: 14 runtime names × 2 namespaces), and the updated `tools/doc-sweeps.ts` seam list.

## Why

Forge issue #59 (gtrabanco/pi-provider-core/issues/59, 2027-01-02, Spanish) formalises the dated purge of the alias surface introduced by #52 and decides the `NAN_IMAGE_API` vehicle: the image API id is provider data, so the core keeps `imageApiId()` and lets the profile declare it. The migration is voluntary for downstream repos: fixing an exact pin keeps current consumers compiling while adoption happens per repo. The removal is breaking for the published surface and must land with one `breaking` fragment that waits for the pi-align cadence.

### Frozen request (verbatim from issue #59)

**S1 — Purge decision (aliases removed; migration is voluntary).**

> ## Contexto
>
> En 1.12.3, #52 (PR #54) añadió los nombres canónicos provider-agnostic a la superficie compartida y dejó cada nombre marcado de proveedor como alias `@deprecated` identity-true, "retirable en cuanto un símbolo consumido lo requiera". El dueño decidió el 2027-01-02 que **los alias no quedan para siempre: se purgan** — un release los elimina todos, y la migración downstream es **voluntaria**: quien no migre sigue compilando y funcionando con la versión actual (fijar pin exacto), y adopta los canónicos cuando cada repo decida. Este issue formaliza la purga y contesta los tres asks de #58 (plan fechado = este release; productor de nuevos alias = no; los 12 canónicos del ask 3 = estables, superficie congelada).

**S2 — Published alias inventory (19 names and exit points).**

> ## Inventario (medido sobre src/ el 2027-01-02, exacto)
>
> 19 nombres vendor-marcados en el barrel publicado: 13 valores runtime + 5 tipos + 1 re-export sin marcar.
>
> | alias a borrar                                                     | canónico (queda)                                              | módulo                                    |
> | ------------------------------------------------------------------ | ------------------------------------------------------------- | ----------------------------------------- |
> | `resolveNanApiKey`                                                 | `resolveProviderApiKey`                                       | `src/core/api-key.ts`                     |
> | `isGenericNanBadRequest`                                           | `isGenericBadRequest`                                         | `src/core/context-overflow-classifier.ts` |
> | `parseNanCliVersion`                                               | `parseCliVersion`                                             | `src/core/cli.ts`                         |
> | `NAN_COMPAT_API`                                                   | `OPENAI_COMPAT_API`                                           | `src/core/fetch-models.ts`                |
> | `NanChatApi`                                                       | `OpenAIChatApi`                                               | `src/core/fetch-models.ts`                |
> | `fetchNanCompatibleModels`                                         | `fetchOpenAICompatibleModels`                                 | `src/core/fetch-models.ts`                |
> | `validateNanImageSize`                                             | `validateProviderImageSize`                                   | `src/core/images.ts`                      |
> | `resolveNanImageSize`                                              | `resolveProviderImageSize`                                    | `src/core/images.ts`                      |
> | `CreateNanImagesApiOptions`                                        | `CreateProviderImagesApiOptions`                              | `src/core/images.ts`                      |
> | `Qdiv0ParanoidMode`                                                | `GatewayParanoidMode`                                         | `src/core/platform-features.ts`           |
> | `withQdiv0PlatformFeatures`                                        | `withProfilePlatformFeatures`                                 | `src/core/platform-features.ts`           |
> | `Qdiv0Config`                                                      | `ProfileConfig`                                               | `src/core/profile-config.ts`              |
> | `QDIV0_CONFIG_FILE`                                                | `PROFILE_CONFIG_FILE`                                         | `src/core/profile-config.ts`              |
> | `parseQdiv0Config`                                                 | `parseProfileConfig`                                          | `src/core/profile-config.ts`              |
> | `loadQdiv0Config`                                                  | `loadProfileConfig`                                           | `src/core/profile-config.ts`              |
> | `NanCompatibleProviderOptions`                                     | `OpenAICompatibleProviderOptions`                             | `src/core/provider-factory.ts`            |
> | `createNanCompatibleProvider`                                      | `createOpenAICompatibleProvider`                              | `src/core/provider-factory.ts`            |
> | `registerQdiv0AutoRouter`                                          | `registerProfileAutoRouter`                                   | `src/core/auto-router.ts`                 |
> | `NAN_IMAGE_API` _(sin `@deprecated`, fuera del inventario de #52)_ | `imageApiId()` ya es el vehículo canónico derivado del perfil | `src/core/images.ts`                      |
>
> Puntos de salida: `src/core/index.ts` (bloque nominal + `export *`), `src/core/catalog-export.ts` (la familia fetch-models de nan) y `src/index.ts` raíz (vía `export * from "./core/index.ts"`). El snapshot (`test/public-surface.snapshot.json`) lista los 19 × 2 namespaces (`./` y `./core`) — 38 entradas a retirar.
>
> **No entra en la purga** la settings key persistida `nanGpuShellBlocked` (`provider-state.ts`): es llave de datos, no superficie pública, y el dueño la mantiene hasta que el vendor migre (desviación 5 de #41, sigue vigente).

**S3 — NAN_IMAGE_API removal and declarative image-api-id vehicle.**

> ## Decisión de función: NAN_IMAGE_API y el vehículo (dueño, 2027-01-02)
>
> `NAN_IMAGE_API` no debe existir como export del core: el id de API de imagen es **dato del proveedor**. Los modelos de imagen (creación y visión) los tienen todos los providers a día de hoy, así que la superficie queda genérica:
>
> 1. El core conserva el vehículo derivado del perfil: `imageApiId()` → `<id>-images`.
> 2. El core añade la inyección declarable (vehículo formal): el perfil poder declarar su id propio (campo de `CoreProfile`, nombre exacto en triage, p.ej. `imagesApiId?: string`), con `imageApiId()` resolviendo `declarado > <id>-images`.
> 3. **pi-nan-provider y pi-roam-nan-provider incorporan su dato literal (`"nan-images"`) por el vehículo** en sus propias repos (su `fetchImpl`/registro de imágenes pasa a alimentar el id por la seam en vez de la constante local — hoy funciona por coincidencia perfil-derivada; el vehículo lo hace contractual). Métrica: adoptar o no es voluntario por repo (sus versiones locales actuales no tocan el core).

**S4 — Release/migration mechanics (breaking changeset, no manual stamp).**

> ## Mecánica de versión / migración voluntaria (medido 2027-01-02)
>
> | repo                   | pin de `pi-provider-core` | refs de alias del core en su `src/`                                                                                                                                                         | estado                           |
> | ---------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
> | `pi-nan-provider`      | exact `1.12.3`            | 0 del core (migrado por su PR #150; los `*Nan*` que quedan en su `src/` son definiciones locales propias, permitidas)                                                                       | limpio                           |
> | `pi-roam-nan-provider` | exact `1.12.2`            | 0 del core (imports ya canónicos; los `NAN_*` locales son datos suyos)                                                                                                                      | limpio                           |
> | `pi-qdiv0-unlimited`   | `^1.12.3`                 | 35 del core: `loadQdiv0Config` 9, `withQdiv0PlatformFeatures` 6, `createNanCompatibleProvider` 6, `QDIV0_CONFIG_FILE` 5, `Qdiv0Config` 3, `parseQdiv0Config` 3, `registerQdiv0AutoRouter` 3 | migración pendiente (voluntaria) |
>
> Riesgo: `^1.12.3` resuelve minors/majors siguientes; un release 1.13.x le rompería la build. Dos vías medidas, ambas válidas y voluntarias:
>
> - (recomendada) migrar los 35 refs **antes** de que la purga aterrice: acción separada al implementar: sustituciones 1:1 por tabla del inventario (PR mecánico pequeño en `pi-qdiv0-unlimited`).
> - fijar pin exacto `1.12.3` provisional (cero trabajo, sin adopción).
>
> Los fragmentos `breaking` esperan el pi-align conforme a AGENTS.md; nunca un stamping manual del dueño de la purga.

**S5 — PR purge mechanics (RED test, removal, seams, README, snapshot, vehicle, changeset).**

> ## Cambios del PR de purga
>
> 1. **RED-first**: `test/alias-removed.test.ts` fija que los **19 nombres NO existen** en los cuatro namespaces (`./`, `./core`, `./pi`, `./pi-roam`); la suite nace roja y solo responde verde cuando la remoción aterrice.
> 2. **Remoción**: borrar las 19 declaraciones de sus módulos y sus re-exports de los 3 barrels; actualizar las suites que pinaban el contrato anterior (`test/issue-52-provider-surface.test.ts` mitad alias, `test/issue-43-fetch-models-barrel.test.ts`, `test/fetch-models.test.ts`, `test/issue-51-host-module-mapping.test.ts`) por el cambio de contrato (nunca para pasar silencioso); los nombres vendor locales de cada repositorio proveedor NO se tocan.
> 3. **Seam caducado**: `tools/doc-sweeps.ts` pierde de `SEAM_IDENTIFIERS` los 7 alias qdiv0 (la familia nan no estaba en la lista); el barrido pasa.
> 4. **README**: primera tabla Removed del paquete — 13 filas de valor + `NAN_IMAGE_API` pierden su fila viva y aterrizan en Removed con `**Removed in x.y.z**` migrando el nombre canónico; los 5 tipos solo viven en firmas de filas (actualizar firmas de las filas Removed citando el canónico). Las filas **Deprecated in: pending** existentes se transforman en las nuevas filas Removed.
> 5. **Snapshot**: refresh deliberado con `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts` — `−19 nombres × 2 namespaces = −38 entradas`, diff revisado a mano (una remoción es breaking, nunca un snapshot update silencioso).
> 6. **Vehículo image-api id** (aditivo pequeño, mismo PR): `CoreProfile.imagesApiId?: string` opcional con `imageApiId()` resolviendo `declarado > <id>-images`, fila README `**Since: pending**` y su suite.
> 7. **Changeset**: **un único fragmento** `type: breaking`; sin tocar `package.json#version`; `bun run check` + `bun fmt` antes de commit.

**S6 — Out of scope (provider repos, alias producer, persisted key).**

> ## Fuera de alcance
>
> - Las repos proveedoras: cambios en su código = voluntarios por repo (los issues de adopción, si se abren, viven en cada repo proveedora, no aquí).
> - Nada de productor de nuevos alias (`profileToLegacyAlias` del ask 2 de #58 queda sin objeto con la purga).
> - `nanGpuShellBlocked` y su lector core (datos persistidos); el buzón vendor vendor-repair (post-#41 ya se borraron los repair modules).
> - La surface canónica de 12 nombres consumida por pi-nan-provider se confirma estable y sin renombrar (ask 3 de #58).

**S7 — Acceptance checklist.**

> ## Criterios de aceptación
>
> - [ ] `test/alias-removed.test.ts` existe RED-first y, tras la remoción, responde verde: 0 de los 19 nombres resuelven en ninguno de los 4 namespaces.
> - [ ] El `src/` no menciona `NanChatApi`, `NAN_COMPAT_API`, `createNanCompatibleProvider`, `fetchNanCompatibleModels`, `Qdiv0Config`, `loadQdiv0Config`, `parseQdiv0Config`, `QDIV0_CONFIG_FILE`, `withQdiv0PlatformFeatures`, `Qdiv0ParanoidMode`, `registerQdiv0AutoRouter`, `NanCompatibleProviderOptions`, `resolveNanApiKey`, `resolveNanImageSize`, `validateNanImageSize`, `CreateNanImagesApiOptions`, `parseNanCliVersion`, `isGenericNanBadRequest`, `NAN_IMAGE_API` (rg = 0 en `src/`, permitido solo en las historias de su changeset y la tabla Removed del README).
> - [ ] README con tabla Removed nueva (19 entradas, migración canónica citada) y snapshot refrescado deliberadamente (−38 entradas) en el mismo commit.
> - [ ] El vehículo image-api-id documentado con fila `**Since: pending**`, suite propia, sin marca de proveedor en el core.
> - [ ] `tools/doc-sweeps.ts` actualizado (SEAM_IDENTIFIERS pierde los 7 alias) y barrido PASS.
> - [ ] Un único fragmento `.changesets/` `breaking`; `bun run check` exit 0 (`bun test` + typecheck + coverage gate); `bun fmt` limpio.
> - [ ] #58 contestado con esta decisión y cerrado al abrir este issue (la referencia constante para downstream).
>
> Generado automáticamente usando una IA

### Measured correction (2027-01-02)

The snapshot is the runtime value surface (`Object.keys` per namespace): the 5 type-only names are erased at runtime and were never listed there, so the measured snapshot delta is the 14 runtime names × 2 namespaces = 28 entries (469 → 455), not the 38 the issue estimated. The implementation and AC2 follow the measured artifact while still removing all 19 names from `src/` and documenting all 19 in the README Removed table.

## User outcome

A provider importing `pi-provider-core` sees only the provider-agnostic public surface: none of the 19 purged vendor-marked names resolves from `./`, `./core`, `./pi` or `./pi-roam`, while every canonical name stays intact. A provider declares its own image API id with `CoreProfile.imagesApiId` (e.g. `"acme-images"`) and `imageApiId()` returns it; without a declaration the historical `<id>-images` derivation still answers. The README carries a Removed table with the canonical migration for every purged name, the snapshot twin reflects the deliberate −28 runtime entries (469 → 455 per namespace; the 5 type-only names never had runtime keys), and the `breaking` fragment records the removal for the next pi-align release.

## Acceptance criteria

1. **AC1 (S1)** — none of the 19 purged names is exported from any of the four published namespaces (`./`, `./core`, `./pi`, `./pi-roam`), and `src/` contains zero occurrences of those names — `bun test test/alias-removed.test.ts` exits 0 and a source scan over `src/` reports zero matches.
2. **AC2 (S2, measured correction)** — the removed set is exactly the issue's inventory: the snapshot is the runtime value surface, so the 5 type-only names were never in it; the 14 runtime names lose 14 entries on `./` and 14 on `./core` (469 → 455 each), with no other published name added or removed — `bun test test/public-surface.test.ts` exits 0.
3. **AC3 (S3)** — `CoreProfile.imagesApiId?: string` is optional and `imageApiId()` resolves declared (trimmed, non-blank) over `<id>-images`; the README profile row carries `**Since: pending**` and the dedicated suite proves both paths — `bun test test/issue-59-image-api-id.test.ts` exits 0.
4. **AC4 (S4)** — exactly one pending `.changesets/` fragment names issue 59 with `type: breaking`; `package.json#version` is untouched (1.12.3) and the fragment waits for release — `bun test test/issue-59-changeset.test.ts test/release-changesets.test.ts` exits 0.
5. **AC5 (S5)** — the 19 declarations and barrel re-exports are removed, the contract/regression suites read the canonical names, `tools/doc-sweeps.ts` drops the 7 qdiv0 aliases from `SEAM_IDENTIFIERS`, the README Removed table has 19 entries with canonical migrations, and the snapshot refresh is deliberate — `bun test test/alias-removed.test.ts test/readme-api-surface.test.ts` exits 0 and `bun run tools/doc-sweeps.ts` exits 0.
6. **AC6 (S6)** — out-of-scope surfaces stay untouched: no provider-repo edits, `nanGpuShellBlocked` remains in `src/core/provider-state.ts`, and no alias producer is introduced — `bun test test/platform-features.test.ts test/gateway-signals.test.ts` exits 0 and `rg -n "nanGpuShellBlocked" src/core/provider-state.ts` matches at least 1 line.
7. **AC7 (S7)** — the whole gate is green and the acceptance checklist is satisfied, including issue #58 remaining closed in the forge — `bun run check` exits 0, `bun fmt --check` exits 0, `bun run bench:check` exits 0, and `gh issue view 58 --json state -q .state` prints `CLOSED`.

## Impact

- **Files:** `src/core/api-key.ts`, `src/core/context-overflow-classifier.ts`, `src/core/cli.ts`, `src/core/fetch-models.ts`, `src/core/images.ts`, `src/core/platform-features.ts`, `src/core/profile-config.ts`, `src/core/provider-factory.ts`, `src/core/auto-router.ts`, `src/core/profile.ts`, `src/core/index.ts`, `src/core/catalog-export.ts`, `tools/doc-sweeps.ts`, `README.md`, `test/public-surface.snapshot.json`, `test/alias-removed.test.ts`, `test/issue-59-image-api-id.test.ts`, `test/issue-59-changeset.test.ts`, the contract/regression suites updated to canonical names, one `.changesets/*-breaking-*.md` fragment, and this unit doc.
- **Consumers:** provider packages importing the canonical names stay source-compatible; a provider that still imports an old alias must pin `1.12.3` or migrate to the canonical name (both voluntary per issue #59). `pi-qdiv0-unlimited`'s 35 old alias references are outside this repository; no consumer repo is edited here.
- **Consumes:** `src/core/profile.ts` (`CoreProfile`), `src/core/images.ts` (`imageApiId`), `tools/doc-sweeps.ts`, the README/public-surface contract and `scripts/release-changesets.ts`.
- **Stops being true:** the 18 `@deprecated` alias declarations and the `NAN_IMAGE_API` re-export; the README `**Deprecated in: pending**` rows for those names; the statement that no export has been removed; the 469-name root/core API counts; `SEAM_IDENTIFIERS` carrying the 7 qdiv0 aliases.
- **Ask-before-touch:** none — issue #59 names the exact removal set, the vehicle decision and the changeset/README treatment; no live external service or provider repo is touched.

## Non-goals

- No change to the canonical provider-agnostic names (confirmed stable by issue #58 ask 3).
- No new alias producer (`profileToLegacyAlias` remains uncreated).
- No provider-repo edits (`pi-nan-provider`, `pi-roam-nan-provider`, `pi-qdiv0-unlimited` are governed by their own repos; adoption is voluntary).
- No removal of the persisted settings key `nanGpuShellBlocked` or its core reader in `provider-state.ts`.
- No manual version stamp: `package.json#version` stays untouched; one `breaking` fragment waits for the pi-align release.
- No hand edit of `docs/ROADMAP.md` rows: any index write goes through the ceremony roadmap writer or is reported to the owner.

## Future

none

## Future cost

| Rule                                                                                                                                                                                                                 | Binds                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| The 19 purged names never return to the published surface as aliases; a later provider that needs one keeps it local to its own repo.                                                                                | future sessions touching `src/core/` or README API tables |
| `imageApiId()` resolves declared `CoreProfile.imagesApiId` (trimmed non-blank) before the historical `<id>-images` derivation; providers declare their literal through the profile seam instead of a core re-export. | future provider packages and core profile edits           |
| A removal of published names is breaking: it carries exactly one `breaking` changeset fragment naming the issue and a README Removed row with the canonical migration, never a silent snapshot refresh.              | future release PRs touching the public surface            |

## Applicable tests

- `test/alias-removed.test.ts` (new, RED-first — AC1, AC2, AC5: 19 names absent from the four namespaces, type-level absence, `src/` scan zero, README Removed table, doc-sweeps seam list, snapshot absence)
- `test/issue-59-image-api-id.test.ts` (new, RED-first — AC3: declared vs derived `imageApiId`)
- `test/issue-59-changeset.test.ts` (new, RED-first — AC4: one breaking fragment issue 59, version untouched)
- updated contract/regression suites: `test/issue-52-provider-surface.test.ts`, `test/issue-43-fetch-models-barrel.test.ts`, `test/fetch-models.test.ts`, `test/issue-51-host-module-mapping.test.ts`, `test/api-key.test.ts`, `test/cli.test` equivalent (`test/gpu-cli.test.ts`), `test/gateway-signals.test.ts`, `test/platform-features.test.ts`, `test/images-api.test.ts`, `test/router-identity.test.ts`
- gates: `test/public-surface.test.ts`, `test/readme-api-surface.test.ts`, `test/release-changesets.test.ts`, `bun run tools/doc-sweeps.ts`, `bun run check`, `bun fmt --check`, `bun run bench:check`

## Known pre-existing issues

- `bun fmt --check` may report pre-existing markdown table padding drift in `README.md` / older docs; does-not-affect this unit — changed files are kept formatted and unrelated tables are not reformatted.
- `docs/workflow/GATE_INVENTORY.md` and the local gate handshake are absent in this repo (prior unit record); does-not-affect this unit — the deterministic project gate is run directly.

## Tasks

- [x] P1 — Write the RED-first contract suites `test/alias-removed.test.ts` (all 19 names absent from `./`, `./core`, `./pi`, `./pi-roam`; type-level absence via `@ts-expect-error`; `src/` scan zero; README Removed table; doc-sweeps seam list; snapshot absence), `test/issue-59-image-api-id.test.ts` (declared vs derived `imageApiId`) and `test/issue-59-changeset.test.ts` (one breaking fragment issue 59, version untouched); at the cut the new suites fail before implementation (validator: `bun test test/alias-removed.test.ts test/issue-59-image-api-id.test.ts test/issue-59-changeset.test.ts` exits 1 at cut, exits 0 after P2/P3/P4)
      (Implements: S1, S2, S3, S4, S5, S7)
  - Relevant files: test/alias-removed.test.ts, test/issue-59-image-api-id.test.ts, test/issue-59-changeset.test.ts
- [x] P2 — Remove the 19 declarations/re-exports from `src/core/*` and the barrels (`index.ts`, `catalog-export.ts`), update the contract/regression suites to canonical names, and drop the 7 qdiv0 aliases from `tools/doc-sweeps.ts` `SEAM_IDENTIFIERS` (validator: `bun test test/alias-removed.test.ts test/api-key.test.ts test/gpu-cli.test.ts test/gateway-signals.test.ts test/platform-features.test.ts test/router-identity.test.ts test/images-api.test.ts test/fetch-models.test.ts test/issue-43-fetch-models-barrel.test.ts test/issue-51-host-module-mapping.test.ts test/issue-52-provider-surface.test.ts` exits 0 and `bun run tools/doc-sweeps.ts` exits 0)
      (Implements: S1, S2, S5)
  - Relevant files: src/core/api-key.ts, src/core/context-overflow-classifier.ts, src/core/cli.ts, src/core/fetch-models.ts, src/core/images.ts, src/core/platform-features.ts, src/core/profile-config.ts, src/core/provider-factory.ts, src/core/auto-router.ts, src/core/index.ts, src/core/catalog-export.ts, tools/doc-sweeps.ts
- [x] P3 — Add `CoreProfile.imagesApiId?: string` in `src/core/profile.ts` and make `imageApiId()` resolve declared (trimmed non-blank) over the `<id>-images` derivation in `src/core/images.ts`, with the dedicated suite green (validator: `bun test test/issue-59-image-api-id.test.ts` exits 0)
      (Implements: S3, S5)
  - Relevant files: src/core/profile.ts, src/core/images.ts, test/issue-59-image-api-id.test.ts
- [x] P4 — README Removed table (19 entries with canonical migration), remove the live alias/re-export rows, add the `imagesApiId` profile row (`**Since: pending**`) and `imageApiId` **Changed in: pending** row, refresh the snapshot deliberately (`−28` runtime entries: 14 names × 2 namespaces; 469 → 455), add exactly one `breaking` changeset fragment for issue 59 without touching `package.json#version` (validator: `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts` exits 0 and `bun test test/readme-api-surface.test.ts test/issue-59-changeset.test.ts test/release-changesets.test.ts` exits 0)
      (Implements: S1, S4, S5, S7)
  - Relevant files: README.md, test/public-surface.snapshot.json, .changesets/<one-breaking-fragment>.md
- [x] P5 — Settle: run the full gate, formatting, doc-sweeps, bench and a differential copy of the base commit; verify out-of-scope invariants and close every obligation row with foreground evidence (validator: `bun run check` exits 0, `bun fmt --check` exits 0, `bun run tools/doc-sweeps.ts` exits 0, `bun run bench:check` exits 0)
      (Implements: S4, S5, S6, S7)
  - Relevant files: test/alias-removed.test.ts, test/issue-59-image-api-id.test.ts, test/issue-59-changeset.test.ts, docs/features/59-vendor-alias-purge/SPEC.md

### Planning evidence

| id     | authority-kind | claim                                                                                                                                                                                                                                                                                                                  | source                                                                                                      | freshness          | affected-decision-or-obligation |
| ------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------- |
| PE-001 | measured       | The current tree carries all 19 inventory names in `src/core` (13 deprecated aliases + 5 type aliases + `NAN_IMAGE_API` re-export); the published runtime snapshot has 469 names on `./` and `./core` each, of which exactly 14 removable runtime names (28 entries) appear because the 5 types are erased at runtime. | `rg -n` inventory scan over `src/` + `bun -e` snapshot length probe (2027-01-02); forge issue #59 inventory | fresh at unit open | O1, O2, O6                      |
| PE-002 | repository     | `test/public-surface.snapshot.json` pins the sorted export names per namespace and `test/public-surface.test.ts` derives them live while enforcing root == core and the four published entrypoints.                                                                                                                    | `test/public-surface.test.ts:20-94`; `test/public-surface.snapshot.json`                                    | fresh at unit open | O2, O7                          |
| PE-003 | repository     | `test/readme-api-surface.test.ts` requires every snapshot name backticked in README and the marker legend names Since/Deprecated/Removed/Changed; README currently says no Removed table exists.                                                                                                                       | `test/readme-api-surface.test.ts:26-51`; `README.md:471-495`                                                | fresh at unit open | O6, O7                          |
| PE-004 | repository     | `tools/doc-sweeps.ts` `SEAM_IDENTIFIERS` currently carries the 7 qdiv0 alias names (`loadQdiv0Config`, `parseQdiv0Config`, `Qdiv0Config`, `Qdiv0ParanoidMode`, `withQdiv0PlatformFeatures`, `registerQdiv0AutoRouter`, `QDIV0_CONFIG_FILE`); the nan alias family is absent.                                           | `tools/doc-sweeps.ts:101-135`                                                                               | fresh at unit open | O5                              |
| PE-005 | repository     | The contract/regression suites importing or naming the aliases are ten files: api-key, gpu-cli, gateway-signals, platform-features, router-identity, images-api, fetch-models, issue-43-barrel, issue-51-host-mapping, issue-52-provider-surface.                                                                      | `rg -l` over `test/*.ts` (2027-01-02)                                                                       | fresh at unit open | O1, O6                          |
| PE-006 | repository     | `CoreProfile` has no `imagesApiId` field and `imageApiId()` returns `` `${activeProfile().id.toLowerCase()}-images` ``; `provider-factory.ts` keys its images map with `imageApiId()`.                                                                                                                                 | `src/core/profile.ts:34-73`; `src/core/images.ts:39-42`; `src/core/provider-factory.ts:563`                 | fresh at unit open | O3                              |
| PE-007 | repository     | `scripts/add-changeset.ts` writes `type`/`issue` frontmatter fragments and never touches `package.json`; `CHANGESET_TYPES` includes `breaking`; pending fragments live directly under `.changesets/` beside README.md.                                                                                                 | `scripts/add-changeset.ts:1-100`; `scripts/release-changesets.ts`; `.changesets/README.md`                  | fresh at unit open | O4, O7                          |
| PE-008 | tool-verdict   | The planned paths classify as tier `standard` (executable-content reason, 15 escalating paths, no escalating signal, task size understood + contained + resumable).                                                                                                                                                    | `ceremony tier classify --paths <planned set>` pasted in `## Risk tier`                                     | fresh at unit open | phase/tier decision             |

### Obligations

| obligation-id | authority-source | affected-use-case-or-invariant                                                                                                                                                | phase | task | implementation-owner | validator                                                                                                                                            | required-evidence     | status   |
| ------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | -------- |
| O1            | S1               | None of the 19 purged names resolves from any of the four published namespaces, and `src/` mentions none of them.                                                             | P2    | P2   | implement phase      | `bun test test/alias-removed.test.ts` exits 0                                                                                                        | Evidence row AC1      | verified |
| O2            | S2               | The removed runtime set is 14 of the 19 inventory names: snapshot loses 14 names per root/core namespace (469 → 455; types are not runtime keys) with no other surface drift. | P4    | P4   | implement phase      | `bun test test/public-surface.test.ts` exits 0                                                                                                       | Evidence row AC2      | verified |
| O3            | S3               | `CoreProfile.imagesApiId?: string` is optional and `imageApiId()` resolves declared (trimmed non-blank) over `<id>-images`.                                                   | P3    | P3   | implement phase      | `bun test test/issue-59-image-api-id.test.ts` exits 0                                                                                                | Evidence row AC3      | verified |
| O4            | S4               | Exactly one pending `.changesets/` fragment is `type: breaking`, names issue 59, and `package.json#version` stays untouched.                                                  | P4    | P4   | implement phase      | `bun test test/issue-59-changeset.test.ts test/release-changesets.test.ts` exits 0                                                                   | Evidence row AC4      | verified |
| O5            | S5               | `tools/doc-sweeps.ts` `SEAM_IDENTIFIERS` drops the 7 qdiv0 aliases and the documentary sweep passes.                                                                          | P2    | P2   | implement phase      | `bun run tools/doc-sweeps.ts` exits 0                                                                                                                | Evidence row AC5      | verified |
| O6            | S5               | README carries the Removed table with 19 entries and canonical migrations, purged live rows are gone, `imagesApiId` row is **Since: pending**.                                | P4    | P4   | implement phase      | `bun test test/alias-removed.test.ts test/readme-api-surface.test.ts` exits 0                                                                        | Evidence row AC5      | verified |
| O7            | S5               | The full gate, formatting, doc-sweeps and bench snapshot are green at the implemented head.                                                                                   | P5    | P5   | implement phase      | `bun run check` exits 0 and `bun fmt --check` exits 0 and `bun run bench:check` exits 0                                                              | Evidence row GATE     | verified |
| O8            | S6               | Out-of-scope surfaces stay untouched: no provider-repo edit, `nanGpuShellBlocked` remains in `src/core/provider-state.ts`, no alias producer appears.                         | P5    | P5   | implement phase      | `bun test test/platform-features.test.ts test/gateway-signals.test.ts` exits 0 and `rg -n "nanGpuShellBlocked" src/core/provider-state.ts` matches 1 | Evidence row AC6      | verified |
| O9            | S7               | The issue acceptance checklist is satisfied end to end, including issue #58 remaining closed in the forge.                                                                    | P5    | P5   | implement phase      | `bun run check` exits 0                                                                                                                              | Evidence rows AC1–AC7 | verified |

## Risk tier

- **Tier** — `standard` (`ceremony tier classify --paths src/core/api-key.ts,src/core/context-overflow-classifier.ts,src/core/cli.ts,src/core/fetch-models.ts,src/core/images.ts,src/core/platform-features.ts,src/core/profile-config.ts,src/core/provider-factory.ts,src/core/auto-router.ts,src/core/profile.ts,src/core/index.ts,src/core/catalog-export.ts,tools/doc-sweeps.ts,README.md,test/public-surface.snapshot.json,test/alias-removed.test.ts,docs/features/59-vendor-alias-purge/SPEC.md`: `reason_kind: executable-content`, 15 escalating paths, `signals: []`, task size understood/contained/resumable) · **Task Size** — understood + contained risk + resumable-from-diff
- **Named high-risk item** — none — not a high-tier unit

## Evidence

| AC    | What was run                                                                                                                                                   | Exit / digest                       | Output (≤2 lines)                                                                                                                                                                                                                                                                                                                                                                                                                  | Verified-by                                |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| AC1   | RED cut `bun test test/alias-removed.test.ts test/issue-59-image-api-id.test.ts test/issue-59-changeset.test.ts` → GREEN `bun test test/alias-removed.test.ts` | RED exit 1 · GREEN exit 0           | RED: 31 pass / 35 fail across 3 files → GREEN: 60 pass / 0 fail in `alias-removed.test.ts`; 14 runtime names absent from all 4 namespaces, 10 type-level `@ts-expect-error` pins declared, `src/` scan zero                                                                                                                                                                                                                        | implement phase P2                         |
| AC2   | `bun test test/public-surface.test.ts` · `bun run scripts/api-delta.ts --before <HEAD snapshot> --after test/public-surface.snapshot.json`                     | exit 0 · exit 0                     | 4 pass / 0 fail; snapshot `./` 455 and `./core` 455 (469 → 455 each = −28 runtime entries; the 5 type-only names were never runtime keys); api-delta: `+0 names, -14 names, 0 declarations added/removed/changed`, removals identical on `./` and `./core`                                                                                                                                                                         | implement phase P4                         |
| AC3   | `bun test test/issue-59-image-api-id.test.ts`                                                                                                                  | exit 0                              | 4 pass / 0 fail — declared `imagesApiId` wins and trims, absent/empty/blank fall back to `<id>-images`, baseline image model carries the declared id; README profile row `imagesApiId` carries `**Since: pending**`                                                                                                                                                                                                                | implement phase P3                         |
| AC4   | `bun test test/issue-59-changeset.test.ts test/release-changesets.test.ts`                                                                                     | exit 0                              | 41 pass / 0 fail — exactly one pending fragment `.changesets/2027-01-02-breaking-3d386b45.md` (`type: breaking`, `issue: 59`), `package.json#version` still `1.12.3`                                                                                                                                                                                                                                                               | implement phase P4                         |
| AC5   | `bun run tools/doc-sweeps.ts` · `bun test test/readme-api-surface.test.ts test/public-surface.test.ts` · `bun test test/alias-removed.test.ts`                 | exit 0 · exit 0 · exit 0            | `doc-sweeps: PASS` 20 rows (SEAM_IDENTIFIERS carries 0 of the 7 qdiv0 aliases); 9 pass / 0 fail across the README/surface gates; README Removed table has 19 rows each with `**Removed in: pending**` and its canonical migration                                                                                                                                                                                                  | implement phase P4                         |
| AC6   | `bun test test/platform-features.test.ts test/gateway-signals.test.ts` · `rg -n "nanGpuShellBlocked" src/core/provider-state.ts`                               | exit 0 · 2 matches                  | 45 pass / 0 fail — no provider-repo edits, no alias producer; `src/core/provider-state.ts:60` and `:64` still carry the persisted `nanGpuShellBlocked` key/field                                                                                                                                                                                                                                                                   | implement phase P5                         |
| AC7   | `bun run check` · `bun fmt --check` · `bun run bench:check` · `gh issue view 58 --json state -q .state`                                                        | exit 0 · exit 0 · exit 0 · `CLOSED` | 1379 pass / 0 fail across 90 files; coverage-gate PASS 86.56% lines / 88.23% functions; `✓ No type errors in 225 files`; all 334 files formatted; bench snapshot identical (2770610 bytes); forge state `CLOSED`                                                                                                                                                                                                                   | implement phase P5                         |
| DIFF  | Base commit copy vs change: `bun run scripts/api-delta.ts --before <base snapshot> --after <changed snapshot>`                                                 | exit 0                              | exactly the 14 runtime names removed on `./` and `./core` (`NAN_COMPAT_API`, `NAN_IMAGE_API`, `QDIV0_CONFIG_FILE`, `createNanCompatibleProvider`, `fetchNanCompatibleModels`, `isGenericNanBadRequest`, `loadQdiv0Config`, `parseNanCliVersion`, `parseQdiv0Config`, `registerQdiv0AutoRouter`, `resolveNanApiKey`, `resolveNanImageSize`, `validateNanImageSize`, `withQdiv0PlatformFeatures`); 0 additions, 0 unintended changes | differential check                         |
| VERT1 | `bun fmt --check`                                                                                                                                              | exit 0                              | All 335 files are formatted — O7/AC7 reproduces at the corrected head (blocker B1 fixed)                                                                                                                                                                                                                                                                                                                                           | correction cycle 1 (blockers-only recheck) |

## Progress log

- **L1** — 2027-01-02, the request, verbatim:
  ```
  Apply to this repository: issue #59
  ```
- 2027-01-02 03:04 — unit opened on branch `feat/59-vendor-alias-purge`: serialized issue #59 to S1–S7, measured the 19-name inventory and 469-name snapshot (14 runtime names present; 5 type-only names absent from runtime snapshot, recorded as the measured correction), computed tier `standard` with `ceremony tier classify --paths ...` → unit doc cut and `unit-doc validate` ok → next: P1 RED-first contract suites
- 2027-01-02 03:10 — P1 RED-first suites written (`test/alias-removed.test.ts`, `test/issue-59-image-api-id.test.ts`, `test/issue-59-changeset.test.ts`); `bun test` on the three files → 31 pass / 35 fail, exit 1 (RED) — next: P2 removal + suite migration
- 2027-01-02 03:22 — P2/P3 executed: 19 declarations/re-exports removed from 9 modules + 3 barrels; `tools/doc-sweeps.ts` `SEAM_IDENTIFIERS` dropped the 7 qdiv0 aliases; contract/regression suites updated to canonical names; `CoreProfile.imagesApiId` + `imageApiId()` declared > derived landed; `bun test` ring green and `doc-sweeps: PASS` → evidence: contract suite 60 pass, ring 215 pass / 0 fail, doc-sweeps PASS — next: P4 README/snapshot/changeset
- 2027-01-02 03:28 — P4 executed: README Removed table (19 entries, canonical migrations), `imagesApiId` **Since: pending** row, `imageApiId` **Changed in: pending** row, live alias rows removed; snapshot refreshed deliberately (`−28` runtime entries, `469 → 455` on `./` and `./core`); one `breaking` fragment `.changesets/2027-01-02-breaking-3d386b45.md`, `package.json#version` untouched → evidence: api-delta +0 / -14 names per root/core namespace; release/README/surface suites 50 pass / 0 fail — next: P5 settle
- 2027-01-02 03:36 — P5 settle: `bun run check` exit 0 (1379 pass / 0 fail, coverage PASS 86.56% / 88.23%, typecheck clean 225 files), `bun fmt --check` all 334 files formatted, `bun run tools/doc-sweeps.ts` PASS 20 rows, `bun run bench:check` byte-identical (2770610 bytes); roadmap row-upsert attempted with fresh CAS and refused `invalid-document` (header `| # |`, expected `| NN |`) → routed to owner, never hand-edited; obligations O1–O9 verified → next: external verifier handoff

2027-01-02 03:41 — external verify cycle 1 correction: the blockers-only batch ran — `bun fmt docs/LOGS.md` repaired the close-out entry separators (B1), `bun fmt --check` green at the corrected head; advisory A1 (52-SPEC stale alias narration) routed to the owner, never edited; delta aw-review owed to a fresh session (anti-self-verify) → corrected docs/LOGS.md — next: push + re-run /aw-local-review at the new head

2027-01-02 03:55 — owner decision (ask 776b7084): the purge keeps its `type: breaking` fragment — the release is defined as PATCH at dispatch time via `mode=manual-patch` (documented orthogonal mode: always a PATCH regardless of the pi line, npm floor permitting 1.12.4 > floor 1.12.2), NOT a type reclassification; AGENTS.md removal-is-breaking stays intact → owner ask A, fragment .changesets/2027-01-02-breaking-3d386b45.md byte-identical — next: owner dispatches the release with mode=manual-patch; nothing else changes in this turn

## Next

P4/P5 close-out: finish the README/snapshot/changeset settle, then run the foreground gates and hand the diff and obligations ledger to the external verifier.

## References

- Forge issue #59 — https://github.com/gtrabanco/pi-provider-core/issues/59 (`Closes #59` on the PR).
- Decision reference: forge issue #58 (asked and closed 2027-01-02; three asks answered by #59).
- Precedent unit: `docs/features/52-provider-agnostic-rename/SPEC.md` (alias origin), `docs/features/43-published-barrel-exports/SPEC.md` (README/snapshot discipline).
- AGENTS.md § README discipline, § Version policy, § The stability contract.
