/**
 * The pi-roam namespace: adapters for `@earendil-works/pi-roam` plugin
 * surfaces (server facets, worker request composition). The plumbing the
 * roam provider recycles today (sanitizer + guards + classifier chain) is
 * already exported from "./core"; this namespace adds the roam-specific
 * composition as pi-roam-nan-provider migrates.
 *
 * This surface is server-safe: importing it resolves no `@earendil-works/*`
 * specifier at module evaluation, so a host-free worker — jiti without a
 * mounted pi host, issue #11 — can import it. Composition lives in "./core",
 * which owns the defense chain; the namespace re-exports only the catalog
 * contract types.
 */

export type {
  CatalogAdapter,
  ChatCompletionsToolPolicy,
} from "../core/catalog-registry.ts";
export type { DefenseChainOptions } from "../core/defense-chain.ts";
export {
  defineRoamProviderPlugin,
  roamPluginMaker,
  type RoamFacetInput,
  type RoamPluginIdentity,
  type RoamPluginMaker,
  type RoamProviderPluginKit,
} from "./plugin-kit.ts";
export {
  defineModelProviderContract,
  MODEL_PROVIDER_METHODS,
  MODEL_PROVIDER_VALUES,
  type RoamModelProviderContract,
  type RoamModelProviderDeclaration,
  type RoamModelProviderIdentity,
  type RoamProviderValueSpec,
} from "./contract-blueprint.ts";
export {
  connectionPatch,
  usageSnapshotSchema,
  type ConnectionPatch,
  type RoamProviderApi,
  type UsageCredits,
  type UsageDay,
  type UsageModelLimit,
  type UsageSnapshot,
  type UsageSnapshotStatus,
  type UsageTotals,
} from "./contract-schemas.ts";
export {
  defineRoamWorkerFacet,
  requestComposition,
  workerHarnessPart,
  type RoamWorkerDeclarations,
  type WorkerHarnessDeclarations,
  type WorkerHarnessPart,
  type WorkerPromptSection,
} from "./worker-facet.ts";
export {
  authorizeRequest,
  connectionPatchGuard,
  defineRoamServerFacet,
  hasCredentialKey,
  modelsRefreshedAtOf,
  modelRowsConstant,
  providerInfo,
  sortedModelRows,
  type RoamConnectionPatch,
  type RoamCredentialRow,
  type RoamModelRow,
  type RoamSecretsHandle,
} from "./server-facet.ts";
export {
  defineProviderImages,
  imageSizeForAspectRatio,
  imageSizeRule,
  injectableImageConfig,
  resolveImageSize,
  sniffImageMimeType,
  validateImageSize,
  type DefineProviderImagesOptions,
  type ImageRatioLimits,
  type ImageSideLimits,
  type ImageSizeConfig,
  type InjectedImageConfig,
  type WorkerAssistantImages,
  type WorkerImageModel,
  type WorkerImagesContext,
  type WorkerImagesOptions,
  type WorkerProviderImages,
} from "./images.ts";
