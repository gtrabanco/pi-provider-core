/**
 * The core namespace: host-agnostic machinery every provider package shares.
 */

// Identity & contract
export * from "./profile.ts";
export * from "./definition.ts";

// The defensive request chain
export * from "./defense-chain.ts";
export {
  wrapApiForStrictSanitization,
  modelToolDropOptions,
} from "./defense-chain.ts";
export * from "./openai-compat-sanitizer.ts";
export * from "./reasoning-only-stream-guard.ts";
export * from "./mid-convo-system.ts";
export * from "./context-overflow-classifier.ts";
export * from "./decider.ts";
export * from "./admission.ts";
export * from "./cache-anomaly.ts";
export * from "./http-attempts.ts";
export * from "./response-rays.ts";
export * from "./jsonl-sink.ts";

// Catalog seams & loader
export * from "./catalog-registry.ts";
export * from "./catalog-access.ts";
export type { GeneratedModelEntry } from "./catalog-entry.ts";
export * from "./catalog-meta.ts";
export * from "./pi-ai-loader.ts";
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
} from "./catalog-export.ts";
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
} from "./catalog-export.ts";

// Provider object construction
export * from "./provider-factory.ts";

// Identity surfaces
export * from "./base-url.ts";
export * from "./api-key.ts";
export * from "./attribution.ts";
export * from "./provider-state.ts";
export * from "./media-gate.ts";

// Evidence, diagnostics & util
export * from "./debug-report.ts";
export * from "./debug-command.ts";
export * from "./feedback-types.ts";
export * from "./text-cap.ts";
export * from "./zip.ts";
export * from "./value-utils.ts";
export * from "./payload-bytes.ts";

// GPU family (declare via capabilities; engine included, use is per provider)
export * from "./cli.ts";
export * from "./policy.ts";
export * from "./operations.ts";
export * from "./approvals.ts";
export * from "./tools.ts";
export * from "./gate.ts";
export * from "./command.ts";
export * from "./shell-guard.ts";
export * from "./dedicated.ts";

// Images (declared via capabilities; engine included)
export * from "./images.ts";

// Usage command
export * from "./usage.ts";

// Settings command (profile-parametrized platform/admission toggles)
export * from "./settings-command.ts";

// Parametric menu command framework (provider-declared option tables)
export * from "./menu-command.ts";

// Optional guards (proven on qdiv0, engine-ready for every provider)
export * from "./cold-jump-retry.ts";
export * from "./stream-idle-guard.ts";
export * from "./request-size-guard.ts";
export * from "./context-ceiling-guard.ts";
export * from "./idle-watchdog.ts";

// Platform features (gateway-side tools; declared via capabilities)
export * from "./platform-features.ts";

// Decision router virtual model (auto-router)
export {
  registerProfileAutoRouter,
  registerQdiv0AutoRouter,
} from "./auto-router.ts";

// Config file (shared schema)
export * from "./profile-config.ts";
export * from "./pi-web-host.ts";
