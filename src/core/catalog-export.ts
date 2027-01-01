/**
 * Curated re-export facade for fetch-models: keeps the core's index free of
 * the catalog-registry name collisions while providers still get everything.
 */

export {
  applyLiveCapabilities,
  applyOverlay,
  baselineModels,
  buildGeneratedCatalogMap,
  buildOverlayMap,
  catalogToolPolicyNeverOnChatPins,
  catalogToolPolicyPins,
  chatCompletionsToolsFor,
  DEDICATED_MODEL_PREFIX,
  DEFAULT_MODELS_TIMEOUT_MS,
  fetchNanCompatibleModels,
  fetchOpenAICompatibleModels,
  generatedCatalogMap,
  generatedCatalogMeta,
  generatedModels,
  isCatalogCurrent,
  listLiveModelIds,
  listLiveModels,
  measuredPinFor,
  mergeLiveWithGenerated,
  NAN_COMPAT_API,
  OPENAI_COMPAT_API,
  NON_CHAT_MODEL_IDS,
  NON_CHAT_MODES,
  overlayGeneratedCapabilities,
  resetLiveCapabilities,
  resolveCatalog,
  setLiveCapabilities,
  toModel,
  UNKNOWN_MODEL_LIMITS,
} from "./fetch-models.ts";
export type {
  CatalogSource,
  FetchModelsOptions,
  LiveModelCapabilities,
  LiveModelListOptions,
  MergedCatalog,
  Model,
  NanChatApi,
  OpenAIChatApi,
  OverlayEntry,
  ResolvedCatalog,
} from "./fetch-models.ts";
export type { GeneratedModelEntry } from "./catalog-entry.ts";
