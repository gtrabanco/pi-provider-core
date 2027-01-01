/**
 * The decision router's classifier ("decider") and routing policy.
 *
 * A virtual model `<id>/auto` routes every new session through ONE
 * System One decision: is the opening prompt complex or standard work? The
 * phase is router state, so the classification happens ONCE per session under
 * the `default` policy — the measured cheap pattern (~0.067 credits per
 * 150 ms decision on the plan's clef-flash; 225k decisions per month in the
 * Pro allowance). Since 2026-12-12 the preferred decider is `public:clef-2`
 * (pay-as-you-go, 220.8 credits/Mtok of input, measured 2026-12-12) with
 * the plan's clef-flash as the credit-free fallback — see
 * DECIDER_MODEL_CANDIDATES.
 *
 * Identity is the active profile's (see `profile.ts`): the provider id the
 * router probes, the config-pin default, the log tag and the config file name
 * all derive from `activeProfile()`, so a provider consuming this core
 * registers its own router with no code change.
 *
 * ## Decider conflict strategy
 *
 * Registering the same `provider/model` pair from two extensions would make
 * pi's model registry nondeterministic, so the resolution is
 * AVAILABILITY-BASED with an explicit precedence:
 *
 * 1. an explicit `router.decider` (`provider` + optional `model`) in the
 *    profile's config file always wins — the user pinned the decider;
 * 2. `provider: "auto"` (the default) probes, in order, the providers the
 *    HOST registry already has configured and that carry a System One
 *    classifier model (clef-2 preferred, clef-flash as the credit-free
 *    fallback) — a provider that already ships System One keeps serving it,
 *    and this package only contributes its own decider when nobody else
 *    has one. The concrete precedence list is supplied by the caller
 *    (wired in `src/index.ts` from `ctx.modelRegistry`) so this module
 *    stays registry-agnostic and testable;
 * 3. when nothing resolves, the router routes by the fallback rule and
 *    never spends a credit.
 *
 * The classifier model itself is a plain `ClassifierModel` (api
 * `typesafe-system-one`, Clef's `imageInput: "images"` form): pi-ai's shared
 * System One transport maps `bool`→`noul`, reads `answers` probabilities and
 * the `usage` token counts, and fails soft into `stopReason: "error"` — the
 * router's timeout/fallback handles the rest.
 */

import type { ClassifierModel, Model } from "@earendil-works/pi-ai";
import { activeProfile } from "./profile.ts";
import {
  configFileName,
  type ResolvedRouterConfig,
  type RouterPolicy,
} from "./profile-config.ts";
import {
  COMPLEXITY_QUESTION,
  DECIDER_API,
  DECIDER_FALLBACK_MODEL_ID,
  DECIDER_MODEL_CANDIDATES,
  DECIDER_MODEL_ID,
  deciderProviderPin,
  deciderProviderPrecedence,
  resolveDecider as resolveDeciderModel,
  type DeciderRegistry,
} from "./decider.ts";

export {
  COMPLEXITY_QUESTION,
  DECIDER_API,
  DECIDER_FALLBACK_MODEL_ID,
  DECIDER_MODEL_CANDIDATES,
  DECIDER_MODEL_ID,
  deciderProviderPin,
  deciderProviderPrecedence,
};
export type { DeciderRegistry };

/**
 * The provider ids probed for a decider, in precedence order (the active
 * profile's own provider id).
 *
 * A SPARSE frozen snapshot: the read happens on first access, never at module
 * evaluation, so importing this module without an active profile stays safe
 * (`./pi` and the root-import contract). A consumer that switches profiles at
 * run time calls `deciderProviderPrecedence()` (the live getter) instead of
 * reading this constant, whose first read freezes the snapshot.
 */
export const DECIDER_PROVIDER_PRECEDENCE: readonly string[] = new Proxy(
  [] as string[],
  {
    get: (_target, key) => (deciderProviderPrecedence() as never)[key],
  },
) as readonly string[];

/**
 * The provider id the router's virtual model is listed under: the active
 * profile's own id (matches the physical catalog that provider registers).
 * Resolved per read so a second profile needs no code change.
 */
export function routerProviderId(): string {
  return activeProfile().id;
}

/** Log/text mark of the active profile (never a vendor literal). */
function logMark(): string {
  return activeProfile().logTag;
}

/**
 * The failure text when an explicit routing target is not in any catalog:
 * names the profile's log tag and the config file that could pin it.
 */
export function routingTargetErrorMessage(id: string): string {
  return (
    `${logMark()} router routing target "${id}" is not in any catalog; ` +
    `pin router.routing targets in ${configFileName()}`
  );
}

/**
 * The failure text when the default ladder resolves nothing: names the
 * profile's log tag, catalog and config file.
 */
export function defaultRoutingErrorMessage(): string {
  return (
    `${logMark()} router default routing found no available unlimited model — ` +
    `the ${activeProfile().id} catalog is empty for this key; ` +
    `check the API key/membership or pin explicit router.routing targets in ${configFileName()}`
  );
}

/**
 * The warning when the config pinned a decider provider that resolves to
 * nothing: names the pinned provider, the classifier id and the fallback.
 */
export function pinnedDeciderWarnMessage(
  pinnedProvider: string,
  modelId: string,
): string {
  return (
    `${logMark()} router.decider pinned to ${pinnedProvider} but ${modelId} ` +
    "is not registered/configured; routing to the complex model"
  );
}

/** Clef's image format in the shared transport (data URLs; per-model limit in inputLimits.images.maxPerRequest). */
export const DECIDER_IMAGE_INPUT = "images" as const;

/**
 * The measured per-model image cap for the decider, in requests.
 *
 * The limit is a per-model catalog measurement, never a shared constant: the
 * 2026-12-22 sweep (classifier-images probe, maintainer's key) measured 32
 * accepted / 33 rejected red-PNG data URLs on `public:clef-2` and 4 accepted /
 * 5 rejected on `subscription:cloudflare/clef-flash`, which the provider
 * catalog declares as `inputLimits.images.maxPerRequest`. The helper answers
 * that declared number (32 / 4 on those ids), undefined when the model carries
 * no declaration (the transport's own default applies).
 */
export function deciderImageMaxPerRequest(
  model: ClassifierModel<"typesafe-system-one"> | undefined,
): number | undefined {
  const limit = (
    model as
      { inputLimits?: { images?: { maxPerRequest?: unknown } } } | undefined
  )?.inputLimits?.images?.maxPerRequest;
  return typeof limit === "number" && Number.isFinite(limit) && limit > 0
    ? limit
    : undefined;
}

/** Router phases, stored on the session branch. */
export type RoutePhase = "complex" | "standard";

export interface RouterState {
  phase: RoutePhase;
  /** Physical model id chosen for the phase. */
  model: string;
}

/** A resolved decider: the classifier model plus the classify implementation. */
export interface ResolvedDecider {
  provider: string;
  model: ClassifierModel<"typesafe-system-one">;
  /**
   * The bound classify implementation (pi-ai's ProviderClassifier signature
   * for the System One api). The resolver leaves it unbound — the host
   * registry's `classify` IS the implementation, dispatching on `model.api`
   * to the provider — so the router calls `registry.classify(model, ...)`.
   */
  classify: never;
}

/**
 * Find the first classifier model from `DECIDER_MODEL_CANDIDATES` on one
 * provider from the host registry. Returns undefined when the provider is
 * unknown, unconfigured for classifiers, or lacks every candidate id.
 */
export function findDeciderModel(
  registry: DeciderRegistry,
  providerId: string,
): ClassifierModel<"typesafe-system-one"> | undefined {
  for (const candidate of DECIDER_MODEL_CANDIDATES) {
    const model = registry.findOfType?.("classifier", providerId, candidate) as
      { api?: string } | undefined;
    if (!model) continue;
    if (model.api === DECIDER_API)
      return model as ClassifierModel<"typesafe-system-one">;
  }
  return undefined;
}

/** Whether the host registry has configured auth for one provider id. */
export function providerConfigured(
  registry: DeciderRegistry,
  providerId: string,
): boolean {
  return registry.getProviderAuthStatus?.(providerId)?.configured === true;
}

/**
 * Router-private wrapper over the shared primitive: returns the resolved
 * decider plus the provider id it came from, or undefined when nothing
 * qualifies. Kept with its original three-argument signature for the router
 * tests and callers; the public `resolveDecider(registry, ctx?)` primitive
 * returns the bare `ClassifierModel`.
 */
export function resolveDecider(
  registry: DeciderRegistry,
  config: ResolvedRouterConfig,
  _availableProviders?: readonly string[],
): ResolvedDecider | undefined {
  const model = resolveDeciderModel(registry, { config });
  if (!model) return undefined;
  const provider =
    typeof (model as { provider?: unknown }).provider === "string"
      ? (model as { provider: string }).provider
      : config.deciderProvider !== "auto"
        ? config.deciderProvider
        : deciderProviderPin();
  return {
    provider,
    model: model as ClassifierModel<"typesafe-system-one">,
    classify: undefined as never,
  };
}

/** Extract the last user text of a transcript for the classifier state. */
export function lastUserText(
  messages: readonly { role: string; content: unknown }[],
): string {
  const lastUser = [...messages]
    .reverse()
    .find((message) => message.role === "user");
  if (!lastUser) return "";
  const content = lastUser.content;
  if (typeof content === "string") return content.slice(0, 16_000);
  if (Array.isArray(content)) {
    return content
      .flatMap((block) =>
        typeof block === "object" &&
        block !== null &&
        (block as { type?: string }).type === "text"
          ? [String((block as { text?: unknown }).text ?? "")]
          : [],
      )
      .join("\n")
      .slice(0, 16_000);
  }
  return "";
}

/**
 * Classify the opening prompt. `classify` is pi-ai's ProviderClassifier
 * signature; `timeoutMs` bounds the wait (AbortSignal.timeout). Returns the
 * phase, or undefined when anything goes wrong — the caller falls back
 * silently, the turn never blocks on the decider.
 */
export async function classifyComplexity(
  classify: (
    model: ClassifierModel<"typesafe-system-one">,
    context: {
      state: Record<string, unknown>;
      questions: typeof COMPLEXITY_QUESTION;
    },
    options?: { signal?: AbortSignal },
  ) => Promise<{
    stopReason: string;
    answers?: Record<
      string,
      { type: string; choice?: string; probabilities?: Record<string, number> }
    >;
  }>,
  model: ClassifierModel<"typesafe-system-one">,
  prompt: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<RoutePhase | undefined> {
  try {
    // The deadline wins over the caller's signal: an aborted turn reports
    // aborted through either path (anySignal keeps whichever fires first).
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = externalSignal
      ? AbortSignal.any([deadline, externalSignal])
      : deadline;
    const result = await classify(
      model,
      {
        state: { prompt: prompt.slice(0, 16_000) },
        questions: COMPLEXITY_QUESTION,
      },
      { signal },
    );
    if (result.stopReason !== "stop") return undefined;
    const answer = result.answers?.complexity;
    if (!answer || answer.type !== "choice") return undefined;
    const pComplex = answer.probabilities?.complex ?? 0;
    return pComplex >= 0.5 ? "complex" : "standard";
  } catch {
    return undefined;
  }
}

/**
 * The physical chat models the router switches between, resolved against the
 * active profile's provider. `complex` defaults to
 * `unlimited:z.ai/glm-5.3-flash` and `standard` to
 * `subscription:openai/gpt-6-luna` (the config layer accepts the short ids).
 */
/**
 * The credit-free default ladders, strongest first (owner order 2026-12-10:
 * the router never spends AI Credits by default; a credit-priced target is
 * opt-in through explicit config). Every id is an `unlimited:*` chat model —
 * 0 credits under fair use on both plan tiers:
 * - `complex` takes the strongest model the key can actually use: GLM 5.3
 *   Flash on Pro (the live /models row only exists for Pro members), the
 *   strongest Qwen on Basic.
 * - `standard` prefers Qwen4 35B-A3B (the owner's named workhorse) and
 *   degrades through the remaining unlimited Qwen models.
 */
export const COMPLEX_DEFAULT_LADDER: readonly string[] = [
  "unlimited:z.ai/glm-5.3-flash",
  "unlimited:qwen/qwen4-35b",
  "unlimited:qwen/qwen3.6-35b",
  "unlimited:qwen/qwen-3.8-27b",
  "unlimited:fusion",
];

export const STANDARD_DEFAULT_LADDER: readonly string[] = [
  "unlimited:qwen/qwen4-35b",
  "unlimited:qwen/qwen3.6-35b",
  "unlimited:qwen/qwen-3.8-27b",
  "unlimited:fusion",
];

/** A default phase model: undefined means "resolve the unlimited ladder". */
export type PhaseModelSetting = string | undefined;

export function resolvePhaseModels(
  config: ResolvedRouterConfig,
  find: (
    providerId: string,
    id: string,
  ) => Model<"openai-completions"> | undefined,
): {
  complex: Model<"openai-completions">;
  standard: Model<"openai-completions">;
} {
  // A routing target must be a PHYSICAL model: pi's ModelRuntime.getPhysicalModel
  // rejects `pi-virtual` entries ("routed to ..., which is not a physical model",
  // measured live 2026-12-10). The short-id/alias layer is retired (2026-12-15),
  // so every catalog id is physical and find() can return nothing else.
  const resolvePhysical = (
    found: Model<"openai-completions"> | undefined,
  ): Model<"openai-completions"> | undefined => found;
  const resolveById = (id: string): Model<"openai-completions"> | undefined => {
    // Full provider/id form first, then the plain id on the active provider.
    const slash = id.includes("/");
    if (slash) {
      const [providerId, ...rest] = id.split("/");
      const model = resolvePhysical(find(providerId!, rest.join("/")));
      if (model) return model;
    }
    return resolvePhysical(find(routerProviderId(), id));
  };
  const resolveExplicit = (id: string): Model<"openai-completions"> => {
    const model = resolveById(id);
    if (!model) throw new Error(routingTargetErrorMessage(id));
    return model;
  };
  // The default ladder walks the credit-free unlimited ids in strength order
  // and takes the first one the registry serves — the live /models filter has
  // already removed what the key cannot use, so this is tier-aware without
  // the router knowing tiers. Missing ids continue down the ladder; only an
  // empty ladder result throws.
  const resolveDefault = (
    ladder: readonly string[],
  ): Model<"openai-completions"> => {
    for (const id of ladder) {
      const model = resolveById(id);
      if (model) return model;
    }
    throw new Error(defaultRoutingErrorMessage());
  };
  return {
    complex: config.complexModel
      ? resolveExplicit(config.complexModel)
      : resolveDefault(COMPLEX_DEFAULT_LADDER),
    standard: config.standardModel
      ? resolveExplicit(config.standardModel)
      : resolveDefault(STANDARD_DEFAULT_LADDER),
  };
}

/**
 * Whether this routed request should classify. `default` classifies only
 * when there is no router state yet (once per session branch); `always`
 * classifies every routed request; `never` never does.
 */
export function shouldClassify(
  policy: RouterPolicy,
  hasState: boolean,
): boolean {
  if (policy === "never") return false;
  if (policy === "always") return true;
  return !hasState;
}
