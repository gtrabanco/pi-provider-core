# Nan-exclusive data list — unit 12's extraction review (AC10)

> carrier | format | review-artifact
> generated_by | agent | pi session (relay leg 13/14, unit 12-piroam-plugin-runtime-widget)
> source_tree | /home/agent/projects/pi-roam-nan-provider @ 9081c3c (clean)
> scope | what stayed in the harness when the non-nan machinery moved to `./pi-roam`

Unit 12's definition of done names one reviewable artifact: **the nan-exclusive
data list**. The issue's data-vs-machinery rule says the machinery is extracted
here in parametric form and the nan data stays in the harness; this list is what
the extraction left behind, file by file, so a second provider knows what it
must supply itself and the owner can check the split.

The unit's own code carries no nan data (`test/pi-roam-vendor-freedom.test.ts`
sweeps `src/pi-roam`, `test/core-vendor-marks.test.ts` sweeps `src/core`, and
`test/usage-provider-freedom.test.ts` pins the usage table out of the core).
This artifact is the other half of the pair: what the harness still owns.

## 1. Model catalog (chat models)

| artifact                                                                      | where (harness)                                        | what it is                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NAN_GENERATED_MODELS`                                                        | `src/nan-catalog.generated.ts` (990 lines, 25 entries) | the emitted chat-model snapshot: ids, names, reasoning, input modalities, context/output ceilings, thinking-level maps, prompt-cache tiers, per-model compat pins, provenance notes |
| `GENERATED_CATALOG_META`                                                      | `src/nan-catalog.generated.ts` (tail)                  | the snapshot's own provenance block (generated timestamp, source)                                                                                                                   |
| `NAN_MODELS` / `NAN_TYPED_MODELS`                                             | `src/nan-catalog.ts`                                   | the shipped chat model list cut into pi-ai `Model`s and the image models apart                                                                                                      |
| `NAN_COMPAT_API`, `NAN_PROVIDER_ID`, `NAN_BASE_URL`, `DEDICATED_MODEL_PREFIX` | `src/nan-catalog.ts`                                   | the provider id, its default API and where every model's requests go                                                                                                                |
| `MANUAL_OVERRIDES`                                                            | `src/nan-catalog-overrides.ts` (929 lines)             | the hand-maintained override table the snapshot is generated from (per-model provenance notes, effort ladders, thinking-level maps, twin bases)                                     |
| `MODEL_DETAIL_NOTES` / `DETAILED_MODELS`                                      | `src/nan-catalog-overrides.ts`                         | per-model detail paragraphs and the derived override views                                                                                                                          |
| `NON_CHAT_MODEL_IDS()` rows                                                   | `src/fetch-models.ts`                                  | the live ids the endpoint classifies as non-chat (image/video/embedding/rerank/stt/tts) with their reasons                                                                          |
| `MEASURED_PINS`                                                               | `src/fetch-models.ts`                                  | the gateway-measured ceilings that override what `/v1/models` advertises                                                                                                            |

Machine-side counterpart: the **catalog tooling** (generator + validator) is now
`src/pi-roam/catalog-tooling.ts` in this package — `applyOverrides`,
`deriveTwins`, `validateCatalog`, `generateCatalog`, `parseCatalogSource`. The
harness's hand-sync retires at its own adoption gate; the data above is what it
keeps.

## 2. Image models

| artifact                 | where                     | what it is                                                  |
| ------------------------ | ------------------------- | ----------------------------------------------------------- |
| `NAN_IMAGE_MODELS`       | `src/nan-images.ts` (61)  | the two image-model definitions with their provenance notes |
| `NAN_IMAGE_API`          | `src/nan-images.ts` (34)  | the custom image-api id (`nan-images`)                      |
| `NAN_IMAGE_SIZE_RULE`    | `src/nan-images.ts` (149) | the gateway's documented output-size envelope               |
| `NAN_ASPECT_RATIO_SIZES` | `src/nan-images.ts` (156) | the gateway's aspect-ratio → canvas table                   |

`src/core/images.ts` no longer carries a provider image-model list: a provider
installs its own at boot (`setImageModels`) and `src/pi-roam/images.ts` takes
the canvas envelope injected.

## 3. Usage

| artifact                                       | where                                                                | what it is                                                                                                              |
| ---------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `NAN_USAGE_PATH`, `USAGE_TIMEOUT_MS`           | `src/nan-usage.ts`                                                   | the endpoint path and timeout the nano usage read asks with                                                             |
| the quota table (per-model monthly quotas)     | `src/core/usage.ts` before unit 12, now the harness's injected input | the `MODEL_QUOTAS` rows the core used to carry; the core's `buildStaticUsageMessage(quotas)` renders the injected table |
| `Usage` thing value + `migrateUsageSnapshotV1` | `src/server/usage.ts`                                                | the provider's usage value shape and its v1→v2 migration                                                                |

`src/core/usage.ts` names no provider (`test/usage-provider-freedom.test.ts`),
and `src/pi-roam/usage.ts` takes the path, window and attribution injected.

## 4. Audio

| artifact                          | where                                              | what it is                                                              |
| --------------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------- |
| `VOICES`                          | `src/server/audio.ts` (20)                         | the Kokoro voice catalog by language (the static catalog, server 1.5.0) |
| `MAX_AUDIO_BYTES`                 | `src/server/audio.ts` (17)                         | the transcription upload cap                                            |
| the audio endpoint paths + limits | `src/server/audio.ts`, `src/worker/audio-tools.ts` | the gateway's transcription/speech paths and their limits               |

`src/pi-roam/audio.ts` takes the catalog, paths, byte cap and formats injected,
so a second provider reuses the engine with its own data.

## 5. Endpoints and identity

| artifact                                                   | where                                       | what it is                                                             |
| ---------------------------------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------- |
| `NAN_BASE_URL_ENV`, the base-url validation                | `src/base-url.ts`                           | the provider's base-url env name and its validation                    |
| `api.nan.builders/v1/chat/completions`, `.../v1/models`    | `src/nan-catalog.ts`, `src/fetch-models.ts` | the gateway base URL and per-endpoint paths                            |
| `NAN_TRUNCATION_MARKER`                                    | `src/reasoning-only-stream-guard.ts` (91)   | the reason-only truncation marker the gateway sends (`nan_truncation`) |
| `NAN_GENERIC_BAD_REQUEST`, `NAN_COLD_CACHE_CEILING_TOKENS` | `src/context-overflow-classifier.ts`        | the gateway's generic 400 text and the cold-cache ceiling it measured  |
| `DEDICATED_MODELS_TIMEOUT_MS`                              | `src/nan-dedicated/endpoints.ts`            | the dedicated-GPU endpoint timeout                                     |
| dedicated GPU endpoint model list                          | `src/nan-dedicated/`                        | the `dedicated/<endpoint_uuid>` route and its per-endpoint models      |

## 6. Brand, UI and plugin identity

| artifact                                        | where                         | what it is                                                                    |
| ----------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------- |
| `plugin.json`                                   | repo root                     | `gtrabanco.nan` plugin id, title "NaN provider", description, `requires` list |
| `NAN_TOOL_CARDS`                                | `src/web/tool-cards.tsx` (15) | the provider's tool-card copy                                                 |
| `USAGE_COMMAND` (`nan-usage`)                   | `src/web/usage.tsx` (52)      | the composer command name the provider declares                               |
| the usage widget's CSS module                   | `src/web/usage.module.css`    | the provider's own visual identity                                            |
| `DEFAULT_NAN_BASE_URL` + the base-url validator | `src/base-url.ts`             | the documented inference base and its env override                            |
| the web copy                                    | `src/web/*.tsx`               | the provider's own labels and strings                                         |

The theme slot and the drawings in this package are neutral: `DEFAULT_WIDGET_THEME`
names no provider, and the harness's palette stays in its own theme object.

## 7. What this package gained instead

| machinery                               | module in this package                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| provider-definition wire-up             | `src/pi-roam/plugin-kit.ts`                                                                                  |
| kind contract blueprint                 | `src/pi-roam/contract-{schemas,blueprint}.ts`                                                                |
| server facet                            | `src/pi-roam/server-facet.ts`                                                                                |
| worker facet + server-mode chain        | `src/pi-roam/worker-facet.ts` + `src/core/defense-chain.ts` (`sinkMode`)                                     |
| typed images + injected canvas envelope | `src/pi-roam/images.ts` + `src/core/images.ts` (`setAspectRatioSizes`, `setImageModels`)                     |
| usage as a service                      | `src/pi-roam/usage.ts`                                                                                       |
| audio engine                            | `src/pi-roam/audio.ts`, `src/pi-roam/audio-tools.ts`                                                         |
| catalog tooling                         | `src/pi-roam/catalog-tooling.ts`                                                                             |
| inline-files widget standard            | `src/pi-roam/{file-kinds,files-in,load,theme,prompt-section,answer-foot,gallery}.ts(x)` + the two lazy doors |

## 8. Known, deliberate exceptions

- `src/pi-roam/index.ts` mentions `pi-roam-nan-provider` in its header comment
  (the migration note); prose only, and the file is the namespace's own export
  seam.
- The harness keeps its own widget layout, its `AnswerFoot` override and its
  copy-over PR: those are the harness repo's lane (Non-goals), not this unit's.
- The compatibility floor named by the issue (the harness's `inline-media.test.ts`
  and `media.test.ts`) is the harness's own gate; the rules they carry are
  pinned here by `test/widget-file-kinds.test.ts` + `test/widget-files-in.test.ts`.

## Re-check

```bash
rg -n "nan|NaN|qdiv0|QDivZero" src/pi-roam src/core -g '*.ts' -g '*.tsx'
bun test test/pi-roam-vendor-freedom.test.ts test/core-vendor-marks.test.ts test/usage-provider-freedom.test.ts
```
