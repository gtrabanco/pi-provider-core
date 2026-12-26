/**
 * The pi-roam namespace: adapters for `@earendil-works/pi-roam` plugin
 * surfaces (server facets, worker request composition). The plumbing the
 * roam provider recycles today (sanitizer + guards + classifier chain) is
 * already exported from "./core"; this namespace adds the roam-specific
 * composition as pi-roam-nan-provider migrates.
 *
 * This surface is server-safe: importing it resolves no `@earendil-works/*`
 * and no optional peer (react included) at module evaluation, so a host-free
 * worker — jiti without a mounted pi host, issue #11 — can import it. The
 * widget's React components live behind a lazy import of `./gallery.tsx`, so
 * a consumer that never draws a file never resolves React either.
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
export {
  BY_MODEL_MAX,
  DEFAULT_USAGE_DAYS,
  fetchUsageReport,
  MAX_USAGE_WINDOW_DAYS,
  quotaRows,
  USAGE_PATH,
  USAGE_TIMEOUT_MS,
  usageSnapshotFailure,
  usageSnapshotOf,
  usageWindow,
  type FetchUsageOptions,
  type FetchUsageResult,
  type QuotaRow,
  type ReportModelTotals,
  type ReportTotals,
  type UsageAllTime,
  type UsageCreditsReport,
  type UsageFetchError,
  type UsageReport,
  type UsageWindow,
} from "./usage.ts";
export {
  AUDIO_TIMEOUT_MS,
  defineRoamAudioEngine,
  isAudioContainer,
  knownVoice,
  MAX_AUDIO_BYTES,
  sniffSpeechMimeType,
  speakAudio,
  SPEECH_SPEED_MAX,
  SPEECH_SPEED_MIN,
  speechFileName,
  transcribeAudio,
  type AudioCallOptions,
  type AudioEngineConfig,
  type RoamAudioEngine,
  type SpeakOptions,
  type SpeechFormat,
  type TranscribeOptions,
} from "./audio.ts";
export {
  audioTools,
  AudioToolError,
  type AudioThing,
  type AudioToolHost,
  type AudioToolSource,
  type SpokenAudio,
} from "./audio-tools.ts";
export {
  EXTENSION_KINDS,
  extensionOf,
  FILE_KINDS,
  fileKindOf,
  isInlineRenderable,
  isTextKind,
  kindOfPath,
  mimeOfKind,
  type FileKind,
} from "./file-kinds.ts";
export { filesIn, type FoundFile } from "./files-in.ts";
export {
  isOversizedWidgetFile,
  loadWidgetFile,
  MAX_WIDGET_BYTES,
  widgetFileName,
  type LoadedWidgetFile,
  type OversizedWidgetFile,
  type WidgetFilesAccess,
  type WidgetImageSize,
  type WidgetLoadAnswer,
  type WidgetLoadContext,
  type WidgetLoadHooks,
  type WidgetLoadItem,
  type WidgetUrlFactory,
} from "./load.ts";
export {
  DEFAULT_WIDGET_THEME,
  widgetTheme,
  type WidgetTheme,
} from "./theme.ts";
export {
  loadWidgetGallery,
  type FileCardMediaProps,
  type FileCardProps,
  type WidgetGalleryItem,
  type WidgetRenderProps,
} from "./widget-gallery.ts";
export {
  loadAnswerFoot,
  type AnswerFootEntry,
  type AnswerFootModule,
  type AnswerFootProps,
  type AnswerFootToken,
  type ComponentOf,
} from "./widget-contract.ts";
export {
  widgetPromptSection,
  type WidgetPromptOptions,
  type WidgetPromptSection,
} from "./prompt-section.ts";
export {
  applyOverrides,
  deriveTwins,
  generateCatalog,
  parseCatalogSource,
  validateCatalog,
  type CatalogOverride,
  type CatalogProblem,
  type CatalogSnapshotEntry,
  type CatalogValidation,
  type CatalogValidationOptions,
  type GenerateCatalogInput,
} from "./catalog-tooling.ts";
