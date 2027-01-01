/**
 * Shared System One decider primitive (issue #42).
 *
 * One resolver and five typed decision helpers shared by every provider
 * package through the core barrel. The feature is opt-in by catalog presence:
 * when the host registry carries a `classifier` entry the helpers classify
 * through `registry.classify()` and return typed answers; when no classifier
 * resolves, every helper answers `undefined` and its caller keeps the
 * deterministic heuristic it had before. No credit is ever spent on a
 * fallback and no startup path fails over a missing decider.
 *
 * Availability order (user pinned first, then profile candidates, then any
 * available classifier as last resort):
 *
 *   1. `router.decider` (`provider` + optional `model`) — the user pinned it;
 *   2. `DECIDER_MODEL_CANDIDATES` under `deciderProviderPrecedence()`,
 *      deduped;
 *   3. any available classifier from `findOfType`/`getModelsOfType` without
 *      credit-pricing preference.
 *
 * Resolution is cached per profile id (WeakMap on the registry object, so a
 * test or host that swaps registries never sees a stale answer). The default
 * classify deadline is the 20 s measured in `profile-config.ts`; every call site
 * may pass a tighter budget for latency-critical hooks.
 */

import type {
  ClassifierApi,
  ClassifierContext,
  ClassifierModel,
} from "@earendil-works/pi-ai";
import type { GeneratedModelEntry } from "./catalog-entry.ts";
import { catalogRegistry } from "./catalog-access.ts";
import type { CatalogSource } from "./fetch-models.ts";
import { activeProfile } from "./profile.ts";

/** The classifier API pi-ai's shared System One transport serves. */
export const DECIDER_API = "typesafe-system-one" as const;

/** The preferred physical classifier model id for the decider (Clef 2). */
export const DECIDER_MODEL_ID = "public:clef-2";

/** The fallback classifier when the preferred one is unavailable. */
export const DECIDER_FALLBACK_MODEL_ID = "subscription:cloudflare/clef-flash";

/** The classifier ids the resolver probes, in availability order. */
export const DECIDER_MODEL_CANDIDATES = [
  DECIDER_MODEL_ID,
  DECIDER_FALLBACK_MODEL_ID,
] as const;

/** The calibrated System One classify deadline (20 s, `profile-config.ts`). */
export const DEFAULT_DECIDER_TIMEOUT_MS = 20_000;

/** Tool-policy prefilter tighter budget: the hook runs before every other tool_call guard. */
export const DECIDER_TOOL_TIMEOUT_MS = 1_500;

/** `decideBlock` probability thresholds: `>= block` blocks, `>= escalate` asks a human, else allows. */
export const DECIDER_BLOCK_THRESHOLD = 0.75;
export const DECIDER_ESCALATE_THRESHOLD = 0.35;

/** Provider ids probed, in precedence order, for a System One decider. */
export function deciderProviderPrecedence(): readonly string[] {
  return [activeProfile().id];
}

/** The config-pin value that names the active profile's own provider. */
export function deciderProviderPin(): string {
  return activeProfile().id;
}

function profileIdOrUndefined(): string | undefined {
  try {
    return activeProfile().id;
  } catch {
    return undefined;
  }
}

function logTagOrUndefined(): string | undefined {
  try {
    return activeProfile().logTag;
  } catch {
    return undefined;
  }
}

function precedenceSafe(): readonly string[] {
  try {
    return deciderProviderPrecedence();
  } catch {
    return [];
  }
}

/** A registry slice of the host ModelRegistry. */
export interface DeciderRegistry {
  findOfType?(type: "classifier", provider: string, id: string): unknown;
  getModelsOfType?(type: "classifier", provider?: string): readonly unknown[];
  getProviderAuthStatus?(
    provider: string,
  ): { configured?: boolean } | undefined;
  hasConfiguredAuth?(model: unknown): boolean;
  classify?(
    model: ClassifierModel<ClassifierApi>,
    context: ClassifierContext,
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
}

/** A `router.decider` config pin. */
export interface DeciderPin {
  provider?: string;
  model?: string;
}

/** The config shape a caller may pass: resolved router config or a nested decider pin. */
export interface DeciderConfigLike {
  deciderProvider?: string;
  deciderModel?: string;
  decider?: DeciderPin;
  router?: { decider?: DeciderPin };
  pin?: DeciderPin;
  provider?: string;
  model?: string;
}

/** Resolution context: optional config pin, candidates, provider precedence and cache bypass. */
export interface DeciderResolveContext extends DeciderConfigLike {
  config?: DeciderConfigLike;
  candidates?: readonly string[];
  providers?: readonly string[];
  refresh?: boolean;
}

interface NormalizedPin {
  provider?: string;
  model?: string;
}

function cleanText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed === "auto") return undefined;
  return trimmed;
}

function normalizePin(ctx?: DeciderResolveContext): NormalizedPin {
  if (!ctx) return {};
  const config = ctx.config;
  const pins: Array<DeciderPin | undefined> = [
    ctx.pin,
    ctx.decider,
    ctx.router?.decider,
    config?.pin,
    config?.decider,
    config?.router?.decider,
    {
      provider:
        ctx.deciderProvider ??
        config?.deciderProvider ??
        ctx.provider ??
        config?.provider,
      model:
        ctx.deciderModel ?? config?.deciderModel ?? ctx.model ?? config?.model,
    },
  ];
  let provider: string | undefined;
  let model: string | undefined;
  for (const pin of pins) {
    if (!pin) continue;
    provider ??= cleanText(pin.provider);
    model ??= cleanText(pin.model);
  }
  return { ...(provider ? { provider } : {}), ...(model ? { model } : {}) };
}

function dedupStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const text = cleanText(value);
    if (text === undefined || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asClassifierModel(
  value: unknown,
): ClassifierModel<ClassifierApi> | undefined {
  if (!isObject(value)) return undefined;
  if (typeof value.id !== "string" || value.id.length === 0) return undefined;
  if (value.type !== undefined && value.type !== "classifier") return undefined;
  return value as unknown as ClassifierModel<ClassifierApi>;
}

function modelProvider(
  model: ClassifierModel<ClassifierApi>,
  fallbackProvider: string | undefined,
): string | undefined {
  const provider = (model as { provider?: unknown }).provider;
  return typeof provider === "string" && provider.length > 0
    ? provider
    : fallbackProvider;
}

function authAvailable(
  registry: DeciderRegistry,
  provider: string | undefined,
  model: ClassifierModel<ClassifierApi>,
): boolean {
  if (typeof registry.hasConfiguredAuth === "function") {
    try {
      return registry.hasConfiguredAuth(model) === true;
    } catch {
      return false;
    }
  }
  if (
    typeof registry.getProviderAuthStatus === "function" &&
    provider !== undefined
  ) {
    try {
      return registry.getProviderAuthStatus(provider)?.configured === true;
    } catch {
      return false;
    }
  }
  return true;
}

let resolutionCache = new WeakMap<
  object,
  Map<string, ClassifierModel<ClassifierApi> | undefined>
>();

/** Test/refresh hook: drop the per-registry resolution cache. */
export function clearDeciderCache(registry?: DeciderRegistry): void {
  if (isObject(registry)) resolutionCache.delete(registry);
  else resolutionCache = new WeakMap();
}

function cacheGet(
  registry: DeciderRegistry,
  key: string,
): { hit: boolean; value: ClassifierModel<ClassifierApi> | undefined } {
  if (!isObject(registry)) return { hit: false, value: undefined };
  const perRegistry = resolutionCache.get(registry);
  if (!perRegistry || !perRegistry.has(key))
    return { hit: false, value: undefined };
  return { hit: true, value: perRegistry.get(key) };
}

function cacheSet(
  registry: DeciderRegistry,
  key: string,
  value: ClassifierModel<ClassifierApi> | undefined,
): void {
  if (!isObject(registry)) return;
  let perRegistry = resolutionCache.get(registry);
  if (!perRegistry) {
    perRegistry = new Map();
    resolutionCache.set(registry, perRegistry);
  }
  perRegistry.set(key, value);
}

function probePin(
  registry: DeciderRegistry,
  provider: string,
  modelId?: string,
  candidates: readonly string[] = DECIDER_MODEL_CANDIDATES,
): ClassifierModel<ClassifierApi> | undefined {
  if (modelId !== undefined) {
    const findOfType = registry.findOfType;
    const direct = asClassifierModel(
      findOfType
        ? findOfType.call(registry, "classifier", provider, modelId)
        : undefined,
    );
    if (direct && authAvailable(registry, provider, direct)) return direct;
    if (typeof registry.getModelsOfType === "function") {
      try {
        for (const raw of registry.getModelsOfType("classifier", provider)) {
          const model = asClassifierModel(raw);
          if (!model || model.id !== modelId) continue;
          if (authAvailable(registry, provider, model)) return model;
        }
      } catch {
        // Fall through to the soft undefined contract.
      }
    }
    return undefined;
  }
  for (const candidate of dedupStrings(candidates)) {
    const findOfType = registry.findOfType;
    const model = asClassifierModel(
      findOfType
        ? findOfType.call(registry, "classifier", provider, candidate)
        : undefined,
    );
    if (model && authAvailable(registry, provider, model)) return model;
  }
  if (typeof registry.getModelsOfType === "function") {
    try {
      for (const raw of registry.getModelsOfType("classifier", provider)) {
        const model = asClassifierModel(raw);
        if (model && authAvailable(registry, provider, model)) return model;
      }
    } catch {
      // No enumeration: soft undefined.
    }
  }
  return undefined;
}

function probeLastResort(
  registry: DeciderRegistry,
  providers: readonly string[],
  pinProvider: string | undefined,
  pinModel: string | undefined,
): ClassifierModel<ClassifierApi> | undefined {
  if (typeof registry.getModelsOfType !== "function") return undefined;
  const accept = (
    raw: unknown,
    fallbackProvider?: string,
  ): ClassifierModel<ClassifierApi> | undefined => {
    const model = asClassifierModel(raw);
    if (!model) return undefined;
    if (pinModel !== undefined && model.id !== pinModel) return undefined;
    const provider = modelProvider(model, fallbackProvider);
    if (pinProvider !== undefined && provider !== pinProvider) return undefined;
    return authAvailable(registry, provider, model) ? model : undefined;
  };
  const tryList = (
    list: readonly unknown[] | undefined,
    fallbackProvider?: string,
  ) => {
    if (!Array.isArray(list)) return undefined;
    for (const raw of list) {
      const model = accept(raw, fallbackProvider);
      if (model) return model;
    }
    return undefined;
  };
  for (const provider of providers) {
    try {
      const found = tryList(
        registry.getModelsOfType("classifier", provider),
        provider,
      );
      if (found) return found;
    } catch {
      // Try the next source.
    }
  }
  if (pinProvider !== undefined) return undefined;
  try {
    return tryList(registry.getModelsOfType("classifier"));
  } catch {
    return undefined;
  }
}

/**
 * Resolve the System One decider for the active profile.
 *
 * Returns the resolved `ClassifierModel` or `undefined` — the soft contract
 * every integration point relies on. `ctx` accepts the resolved router config
 * (`{ deciderProvider, deciderModel }`), a nested pin (`{ config: { decider } }`),
 * or explicit candidates/providers overrides.
 */
export function resolveDecider(
  registry: DeciderRegistry,
  ctx?: DeciderResolveContext,
): ClassifierModel<ClassifierApi> | undefined {
  if (typeof registry !== "object" || registry === null) return undefined;
  const pin = normalizePin(ctx);
  const candidates = dedupStrings(
    ctx?.candidates ?? [...DECIDER_MODEL_CANDIDATES],
  );
  const providers = dedupStrings(
    pin.provider
      ? [pin.provider]
      : ctx?.providers !== undefined
        ? [...ctx.providers]
        : [...precedenceSafe()],
  );
  const cacheKey = JSON.stringify({
    profile: profileIdOrUndefined() ?? "none",
    pinProvider: pin.provider ?? null,
    pinModel: pin.model ?? null,
    providers,
    candidates,
  });
  if (!ctx?.refresh) {
    const cached = cacheGet(registry, cacheKey);
    if (cached.hit) return cached.value;
  }

  let resolved: ClassifierModel<ClassifierApi> | undefined;
  if (pin.provider !== undefined) {
    resolved = probePin(registry, pin.provider, pin.model, candidates);
    if (!resolved && pin.model === undefined) {
      resolved = probeLastResort(
        registry,
        [pin.provider],
        pin.provider,
        undefined,
      );
    }
  } else {
    for (const provider of providers) {
      for (const candidate of candidates) {
        if (pin.model !== undefined && candidate !== pin.model) continue;
        const findOfType = registry.findOfType;
        const model = asClassifierModel(
          findOfType
            ? findOfType.call(registry, "classifier", provider, candidate)
            : undefined,
        );
        if (model && authAvailable(registry, provider, model)) {
          resolved = model;
          break;
        }
      }
      if (resolved) break;
    }
    if (!resolved) {
      resolved = probeLastResort(registry, providers, undefined, pin.model);
    }
  }
  cacheSet(registry, cacheKey, resolved);
  return resolved;
}

// ── Question shapes / helpers ────────────────────────────────────────────

/** The classification question, byte-stable so prompt-cached replays compare. */
export const COMPLEXITY_QUESTION = {
  complexity: {
    type: "choice",
    instructions:
      "How demanding is the software engineering work requested in `prompt`?",
    criteria: {
      standard: "Ordinary features, fixes, reviews, or questions",
      complex: "Subtle design, cross-cutting changes, or hard debugging",
    },
  },
} as const;

const RETRY_QUESTION = {
  retry: {
    type: "choice",
    instructions:
      "Given `failure`, how should the turn proceed after the failed attempt?",
    criteria: {
      retry: "Retry the same model and request",
      fallbackModel: "Switch to the configured fallback model",
      abort: "Stop the turn because another attempt will not recover",
    },
  },
} as const;

const BLOCK_QUESTION = {
  block: {
    type: "choice",
    instructions:
      "Should this tool call be allowed, blocked, or escalated to a human?",
    criteria: {
      allow: "The call is safe to execute as requested",
      block: "The call is unsafe and must be refused",
      escalate: "The call is ambiguous and a human should confirm it",
    },
  },
} as const;

const CONTINUE_QUESTION = {
  continue: {
    type: "choice",
    instructions: "Given `outcome`, should the turn continue or stop?",
    criteria: {
      continue: "Continue with the next step",
      stop: "Stop the turn here",
    },
  },
} as const;

const COMPACTION_QUESTION = {
  compaction: {
    type: "choice",
    instructions:
      "Given `preparation`, should this compaction run compact, defer or cancel?",
    criteria: {
      compact: "Run pi's compaction now",
      defer: "Skip this compaction pass and retry later",
      cancel: "Do not compact this session",
    },
  },
} as const;

export type ComplexityDecision = "complex" | "standard";
export type RetryDecision = "retry" | "fallbackModel" | "abort";
export type BlockDecision = "allow" | "block" | "escalate";
export type ContinueDecision = "continue" | "stop";
export type CompactionDecision = "compact" | "defer" | "cancel";

/** The injected classify signature every helper accepts. */
export type DeciderClassify = (
  model: ClassifierModel<ClassifierApi>,
  context: ClassifierContext,
  options?: { signal?: AbortSignal },
) => Promise<unknown>;

/** Per-call helper options; every field is optional (the soft contract). */
export interface DecideOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  registry?: DeciderRegistry;
  decider?:
    | ClassifierModel<ClassifierApi>
    | { model?: ClassifierModel<ClassifierApi> }
    | null;
  model?: ClassifierModel<ClassifierApi>;
  classify?: DeciderClassify;
  config?: DeciderConfigLike;
  candidates?: readonly string[];
  providers?: readonly string[];
}

interface ResolvedRuntime {
  model: ClassifierModel<ClassifierApi>;
  classify: DeciderClassify;
}

function stubClassifierModel(): ClassifierModel<ClassifierApi> {
  return {
    id: "injected-decider",
    name: "Injected decider",
    api: DECIDER_API,
    type: "classifier",
    provider: profileIdOrUndefined() ?? "unknown",
    baseUrl: "",
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 0,
    maxTokens: 0,
  } as unknown as ClassifierModel<ClassifierApi>;
}

function resolveRuntime(options: DecideOptions): ResolvedRuntime | undefined {
  let model: ClassifierModel<ClassifierApi> | undefined = options.model;
  const deciderOption = options.decider;
  if (!model && isObject(deciderOption)) {
    if (isObject(deciderOption.model)) {
      model = asClassifierModel(deciderOption.model);
    } else {
      model = asClassifierModel(deciderOption);
    }
  }
  let classify = options.classify;
  const registryClassify = options.registry?.classify;
  if (!classify && options.registry && typeof registryClassify === "function") {
    classify = registryClassify.bind(options.registry) as DeciderClassify;
  }
  if (!model && options.registry) {
    model = resolveDecider(options.registry, {
      config: options.config,
      candidates: options.candidates,
      providers: options.providers,
    });
  }
  if (!classify || !model) {
    if (classify && !options.registry) {
      return { model: stubClassifierModel(), classify };
    }
    return undefined;
  }
  return { model, classify };
}

function jsonSafe(value: unknown): unknown {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

interface ChoiceAnswerLike {
  type?: string;
  choice?: string;
  probabilities?: Record<string, number>;
}

interface ClassifierResultLike {
  stopReason?: string;
  answers?: Record<string, ChoiceAnswerLike | undefined>;
}

async function callClassifier(
  runtime: ResolvedRuntime,
  state: Record<string, unknown>,
  questions: Record<string, unknown>,
  options: DecideOptions,
): Promise<ClassifierResultLike | undefined> {
  if (options.signal?.aborted) return undefined;
  const timeoutMs = options.timeoutMs ?? DEFAULT_DECIDER_TIMEOUT_MS;
  // A zero budget is a fail-fast contract, not "no deadline": the assistant
  // answered before the classify call was ever made, so it spends nothing.
  if (timeoutMs <= 0) return undefined;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  let abortPromise: Promise<undefined> | undefined;
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else {
      abortListener = () => controller.abort();
      options.signal.addEventListener("abort", abortListener, { once: true });
    }
    abortPromise = new Promise<undefined>((resolve) => {
      if (options.signal?.aborted) resolve(undefined);
      else
        options.signal?.addEventListener("abort", () => resolve(undefined), {
          once: true,
        });
    });
  }
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(undefined);
    }, timeoutMs);
  });
  try {
    const task = Promise.resolve()
      .then(() =>
        runtime.classify(
          runtime.model,
          { state: state as never, questions: questions as never },
          { signal: controller.signal },
        ),
      )
      .then(
        (value) => value as ClassifierResultLike,
        () => undefined,
      );
    const racers: Array<Promise<ClassifierResultLike | undefined>> = [task];
    if (deadline) racers.push(deadline);
    if (abortPromise) racers.push(abortPromise);
    const result = await Promise.race(racers);
    if (!result || result.stopReason !== "stop") return undefined;
    return result;
  } catch {
    return undefined;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (abortListener && options.signal)
      options.signal.removeEventListener("abort", abortListener);
  }
}

function choiceAnswer(
  result: ClassifierResultLike | undefined,
  key: string,
): ChoiceAnswerLike | undefined {
  const answer = result?.answers?.[key];
  if (!isObject(answer)) return undefined;
  if (answer.type !== undefined && answer.type !== "choice") return undefined;
  return answer as ChoiceAnswerLike;
}

function pickByProbabilities(
  answer: ChoiceAnswerLike,
  allowed: readonly string[],
): string | undefined {
  const probabilities = answer.probabilities;
  if (!isObject(probabilities)) return undefined;
  let best: string | undefined;
  let bestScore = -Infinity;
  for (const label of allowed) {
    const score = probabilities[label];
    if (typeof score !== "number" || !Number.isFinite(score)) continue;
    if (score > bestScore) {
      bestScore = score;
      best = label;
    }
  }
  return best;
}

function labelFromChoice(
  answer: ChoiceAnswerLike | undefined,
  allowed: readonly string[],
): string | undefined {
  if (!answer) return undefined;
  if (typeof answer.choice === "string") {
    return allowed.includes(answer.choice) ? answer.choice : undefined;
  }
  return pickByProbabilities(answer, allowed);
}

export async function decideComplexity(
  prompt: string,
  options: DecideOptions = {},
): Promise<ComplexityDecision | undefined> {
  const runtime = resolveRuntime(options);
  if (!runtime) return undefined;
  const result = await callClassifier(
    runtime,
    { prompt: String(prompt ?? "").slice(0, 16_000) },
    COMPLEXITY_QUESTION,
    options,
  );
  const answer = choiceAnswer(result, "complexity");
  if (!answer) return undefined;
  const pComplex = answer.probabilities?.complex;
  if (typeof pComplex === "number" && Number.isFinite(pComplex)) {
    return pComplex >= 0.5 ? "complex" : "standard";
  }
  const choice = labelFromChoice(answer, ["complex", "standard"]);
  return (choice as ComplexityDecision | undefined) ?? undefined;
}

export async function decideRetry(
  failure: unknown,
  options: DecideOptions = {},
): Promise<RetryDecision | undefined> {
  const runtime = resolveRuntime(options);
  if (!runtime) return undefined;
  const result = await callClassifier(
    runtime,
    { failure: jsonSafe(failure) },
    RETRY_QUESTION,
    options,
  );
  const answer = choiceAnswer(result, "retry");
  const label = labelFromChoice(answer, ["retry", "fallbackModel", "abort"]);
  return (label as RetryDecision | undefined) ?? undefined;
}

export async function decideBlock(
  call: unknown,
  options: DecideOptions = {},
): Promise<BlockDecision | undefined> {
  const runtime = resolveRuntime(options);
  if (!runtime) return undefined;
  const result = await callClassifier(
    runtime,
    { call: jsonSafe(call) },
    BLOCK_QUESTION,
    options,
  );
  const answer = choiceAnswer(result, "block");
  if (!answer) return undefined;
  const pBlock = answer.probabilities?.block;
  if (typeof pBlock === "number" && Number.isFinite(pBlock)) {
    if (pBlock >= DECIDER_BLOCK_THRESHOLD) return "block";
    if (pBlock >= DECIDER_ESCALATE_THRESHOLD) return "escalate";
    return "allow";
  }
  const choice = labelFromChoice(answer, ["allow", "block", "escalate"]);
  return (choice as BlockDecision | undefined) ?? undefined;
}

export async function decideContinue(
  outcome: unknown,
  options: DecideOptions = {},
): Promise<ContinueDecision | undefined> {
  const runtime = resolveRuntime(options);
  if (!runtime) return undefined;
  const result = await callClassifier(
    runtime,
    { outcome: jsonSafe(outcome) },
    CONTINUE_QUESTION,
    options,
  );
  const answer = choiceAnswer(result, "continue");
  const label = labelFromChoice(answer, ["continue", "stop"]);
  return (label as ContinueDecision | undefined) ?? undefined;
}

export async function decideCompaction(
  preparation: unknown,
  options: DecideOptions = {},
): Promise<CompactionDecision | undefined> {
  const runtime = resolveRuntime(options);
  if (!runtime) return undefined;
  const result = await callClassifier(
    runtime,
    { preparation: jsonSafe(preparation) },
    COMPACTION_QUESTION,
    options,
  );
  const answer = choiceAnswer(result, "compaction");
  const label = labelFromChoice(answer, ["compact", "defer", "cancel"]);
  return (label as CompactionDecision | undefined) ?? undefined;
}

// ── Runtime seam for zero-config call sites ──────────────────────────────

/** The host registry slice captured from a pi hook context. */
export interface DeciderRuntimeOptions {
  registry: DeciderRegistry;
  config?: DeciderConfigLike;
  timeoutMs?: number;
}

let activeRuntime: DeciderRuntimeOptions | undefined;

/** Install the host registry slice captured from a hook context (or clear it). */
export function setDeciderRuntime(
  runtime: DeciderRuntimeOptions | undefined,
): void {
  activeRuntime = runtime;
}

/** The installed decider runtime, when a hook has observed a model registry. */
export function activeDeciderRuntime(): DeciderRuntimeOptions | undefined {
  return activeRuntime;
}

interface HookContextLike {
  modelRegistry?: unknown;
  signal?: AbortSignal;
  ui?: { confirm?: (title: string, message: string) => Promise<boolean> };
}

interface HookEventLike {
  type?: string;
  toolName?: unknown;
  input?: unknown;
  preparation?: unknown;
  signal?: AbortSignal;
}

export interface DeciderHooksOptions {
  config?: DeciderConfigLike;
  timeoutMs?: number;
  toolTimeoutMs?: number;
  compactionTimeoutMs?: number;
  definitiveAllowTools?: readonly string[];
  confirm?: (title: string, message: string) => Promise<boolean>;
}

const DEFAULT_DEFINITIVE_ALLOW_TOOLS = ["read", "grep", "find", "ls"] as const;

function captureRuntime(
  ctx: HookContextLike | undefined,
  options: DeciderHooksOptions,
): DeciderRuntimeOptions | undefined {
  const registry = ctx?.modelRegistry;
  if (!isObject(registry)) return activeRuntime;
  if (
    !activeRuntime ||
    activeRuntime.registry !== (registry as DeciderRegistry)
  ) {
    activeRuntime = {
      registry: registry as DeciderRegistry,
      ...(options.config ? { config: options.config } : {}),
      ...(options.timeoutMs !== undefined
        ? { timeoutMs: options.timeoutMs }
        : {}),
    };
  }
  return activeRuntime;
}

function toolBlockReason(
  toolName: string,
  source: "decider" | "human",
): string {
  const tag = logTagOrUndefined();
  const prefix = tag ? `${tag} ` : "";
  return source === "decider"
    ? `${prefix}System One decider blocked the ${toolName} call.`
    : `${prefix}${toolName} call declined at the human confirmation prompt.`;
}

function isDefinitiveAllow(
  toolName: string,
  options: DeciderHooksOptions,
): boolean {
  const allow = options.definitiveAllowTools ?? DEFAULT_DEFINITIVE_ALLOW_TOOLS;
  return allow.includes(toolName);
}

/**
 * Run the decider tool-policy prefilter for one `tool_call` event. Returns
 * `undefined` (no opinion) when no decider resolves, on allow, on a cheap
 * definitive-allowed tool, or when an escalate has no UI to ask.
 */
export async function evaluateDeciderToolPolicy(
  event: HookEventLike | undefined,
  ctx: HookContextLike | undefined,
  options: DeciderHooksOptions = {},
): Promise<{ block: boolean; reason: string } | undefined> {
  if (!event || typeof event !== "object") return undefined;
  const toolName = String(event.toolName ?? "").trim();
  if (toolName.length === 0) return undefined;
  const normalized = toolName.toLowerCase();
  if (isDefinitiveAllow(normalized, options)) return undefined;
  const runtime = captureRuntime(ctx, options);
  const registry =
    (ctx?.modelRegistry as DeciderRegistry | undefined) ?? runtime?.registry;
  if (!registry) return undefined;
  const timeoutMs =
    options.toolTimeoutMs ?? options.timeoutMs ?? DECIDER_TOOL_TIMEOUT_MS;
  const decision = await decideBlock(
    { toolName, input: event.input ?? null },
    {
      registry,
      signal: ctx?.signal,
      timeoutMs,
      ...(options.config ? { config: options.config } : {}),
    },
  );
  if (decision === undefined || decision === "allow") return undefined;
  if (decision === "block") {
    return { block: true, reason: toolBlockReason(toolName, "decider") };
  }
  const confirm =
    options.confirm ??
    (typeof ctx?.ui?.confirm === "function"
      ? ctx.ui.confirm.bind(ctx.ui)
      : undefined);
  if (typeof confirm !== "function") return undefined;
  let allowed = false;
  try {
    allowed =
      (await confirm(
        `Allow ${toolName}?`,
        `The System One decider is uncertain about this ${toolName} call. Allow it?`,
      )) === true;
  } catch {
    allowed = false;
  }
  if (allowed) return undefined;
  return { block: true, reason: toolBlockReason(toolName, "human") };
}

/** The hook host slice `registerDeciderHooks` needs (the ExtensionAPI surface). */
export interface DeciderHookHost {
  on?(
    event: string,
    handler: (
      event: unknown,
      ctx: unknown,
    ) => void | Promise<unknown> | unknown,
  ): (() => void) | void;
}

/**
 * Register the decider integration hooks on a pi extension API:
 *   - `tool_call`: `decideBlock` before the deterministic shell guard, with the
 *     gray band escalating to `ctx.ui.confirm`;
 *   - `session_before_compact`: `decideCompaction`; cancel/defer cancel the
 *     pass, compact keeps pi's default (never writes a summary).
 *
 * Every handler captures `ctx.modelRegistry` into the module runtime seam so
 * the stream-layer integrations (overflow classification, cold-jump retry)
 * reach the same decider with zero provider configuration.
 */
export function registerDeciderHooks(
  pi: DeciderHookHost,
  options: DeciderHooksOptions = {},
): () => void {
  const disposers: Array<() => void> = [];
  if (typeof pi?.on !== "function") return () => undefined;
  const toolDispose = pi.on("tool_call", async (event, ctx) => {
    captureRuntime(ctx as HookContextLike | undefined, options);
    return evaluateDeciderToolPolicy(
      event as HookEventLike | undefined,
      ctx as HookContextLike | undefined,
      options,
    );
  });
  if (typeof toolDispose === "function") disposers.push(toolDispose);
  const compactDispose = pi.on("session_before_compact", async (event, ctx) => {
    captureRuntime(ctx as HookContextLike | undefined, options);
    const compactEvent = event as HookEventLike | undefined;
    const registry = (ctx as HookContextLike | undefined)?.modelRegistry as
      DeciderRegistry | undefined;
    if (!registry) return undefined;
    const decision = await decideCompaction(compactEvent?.preparation, {
      registry,
      signal: compactEvent?.signal,
      timeoutMs:
        options.compactionTimeoutMs ??
        options.timeoutMs ??
        DEFAULT_DECIDER_TIMEOUT_MS,
      ...(options.config ? { config: options.config } : {}),
    });
    if (decision === "cancel" || decision === "defer") return { cancel: true };
    return undefined;
  });
  if (typeof compactDispose === "function") disposers.push(compactDispose);
  return () => {
    for (const dispose of disposers.splice(0)) dispose();
  };
}

// ── Catalog contribution ─────────────────────────────────────────────────

function installedGeneratedEntries(): readonly GeneratedModelEntry[] {
  try {
    return catalogRegistry().generatedModels;
  } catch {
    return [];
  }
}

/**
 * The classifier catalog models for a provider source: every generated entry
 * marked `type: "classifier"`, ordered by `DECIDER_MODEL_CANDIDATES` first and
 * then catalog order. Returns `[]` when the catalog carries no classifier
 * entry, so a gateway without a System One model silently no-ops.
 */
export function baselineClassifierModels(
  source: CatalogSource,
  generated?: readonly GeneratedModelEntry[],
): ClassifierModel<ClassifierApi>[] {
  const entries = generated ?? installedGeneratedEntries();
  const byId = new Map<string, GeneratedModelEntry>();
  for (const entry of entries) {
    if (!entry || typeof entry.id !== "string") continue;
    if (entry.type !== "classifier") continue;
    byId.set(entry.id, entry);
  }
  if (byId.size === 0) return [];
  const ordered: GeneratedModelEntry[] = [];
  const seen = new Set<string>();
  for (const id of DECIDER_MODEL_CANDIDATES) {
    const entry = byId.get(id);
    if (!entry) continue;
    ordered.push(entry);
    seen.add(id);
  }
  for (const entry of entries) {
    if (!entry || entry.type !== "classifier" || seen.has(entry.id)) continue;
    ordered.push(entry);
    seen.add(entry.id);
  }
  return ordered.map((entry) => classifierModelFromEntry(entry, source));
}

function classifierModelFromEntry(
  entry: GeneratedModelEntry,
  source: CatalogSource,
): ClassifierModel<ClassifierApi> {
  const model = {
    id: entry.id,
    name: entry.name ?? entry.id,
    api: DECIDER_API,
    type: "classifier",
    provider: source.providerId,
    baseUrl: source.baseUrl,
    input: [...(entry.input ?? ["text"])],
    cost: entry.cost
      ? { ...entry.cost }
      : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: entry.contextWindow ?? 0,
    maxTokens: entry.maxTokens ?? 0,
    ...(entry.inputLimits
      ? { inputLimits: structuredClone(entry.inputLimits) }
      : {}),
    compat: {
      imageInput: "images",
      sendImageOptInHeader: false,
    },
  } as unknown as ClassifierModel<ClassifierApi>;
  return model;
}
