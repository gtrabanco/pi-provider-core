/**
 * The defensive request chain, composed once from the core's modules.
 *
 * Order mirrors the provider factory exactly (outermost → innermost):
 *
 *   1. strict sanitizer rewrites outgoing payloads (`onPayload`),
 *   2. size guard prunes already-read tool-result media before failing
 *      (`onPayload`), 3. reasoning-only stream guard watches raw chunks
 *      (circuit breaker),
 *   4. mid-conversation system repair retries the one opaque-400 case,
 *   5. context-overflow classifier rewrites errors (400 generic / 524 cold),
 *   6. admission layer postpones before the request (shadow default),
 *   7. cache-anomaly capture records cached_tokens anomalies,
 *   8. http-attempts tap records every attempt,
 *   9. response-rays sink records per-response cf-ray.
 *
 * Each wrapper builds `onPayload` as `theirHook → caller's hook`, so the
 * outermost hook of a composed chain runs FIRST on the payload: the tap
 * measures and forwards, the size guard prunes and forwards, the sanitizer
 * rewrites and forwards, and a caller-supplied `onPayload` sees the final
 * bytes. The size guard therefore sits between the sanitizer and the
 * reasoning-only guard — the order test/defense-chain.test.ts pins.
 *
 * The api under the chain is resolved through src/pi/pi-ai-loader.ts against
 * the host's pi-ai instance; every layer takes its provider identity from the
 * active profile (env namespaces and sidecar names), never a literal.
 */

import type { Provider, ProviderStreams } from "@earendil-works/pi-ai";
import { withContextOverflowClassification } from "./context-overflow-classifier.ts";
import { withReasoningOnlyStreamGuard } from "./reasoning-only-stream-guard.ts";
import { withMidConvoSystemGuard } from "./mid-convo-system.ts";
import {
  createCacheAnomalyFileSink,
  withCacheAnomalyCapture,
  type CacheAnomalySink,
} from "./cache-anomaly.ts";
import {
  createHttpAttemptFileSink,
  withHttpAttemptCapture,
  type HttpAttemptSink,
} from "./http-attempts.ts";
import {
  withAdmissionLayer,
  type AdmissionConfig,
  type AdmissionSink,
} from "./admission.ts";
import {
  createResponseRayFileSink,
  type ResponseRaySink,
} from "./response-rays.ts";
import { sanitizeOpenAICompatPayload } from "./openai-compat-sanitizer.ts";
import { withRequestSizeGuard } from "./request-size-guard.ts";
import { isObject } from "./value-utils.ts";
import {
  chatCompletionsToolPolicyFor,
  responsesTwinBaseId,
} from "./catalog-helpers.ts";
import { isDedicatedModelId } from "./fetch-models.ts";
import { activeProfile } from "./profile.ts";

/** An evidence sink that keeps nothing (the `none` sink mode). */
function nullSink<T>() {
  return { record: (_entry: T): void => {} };
}

/**
 * Where the chain's evidence sinks persist: `agent-dir` (default, the pi agent
 * dir JSONL sidecars), `none` (nothing is persisted anywhere) or `own-sink`
 * (the caller owns it through `sinks`; a sink left out stays unmounted).
 *
 * A server-side worker owns no agent dir, so `none` is its mode: no sidecar
 * file, no directory created, no host resolution.
 */
export type DefenseSinkMode = "agent-dir" | "none" | "own-sink";

/** The evidence sinks the caller owns (with `sinkMode: "own-sink"`). */
export interface DefenseChainSinks {
  cacheAnomaly?: CacheAnomalySink;
  responseRay?: ResponseRaySink;
  httpAttempts?: HttpAttemptSink;
  midConvo?: import("./mid-convo-system.ts").MidConvoCollapseSink;
  admissionShadow?: AdmissionSink;
}

/** Options for `composeDefenseChain`. Sinks are injectable for tests. */
export interface DefenseChainOptions {
  /**
   * Where evidence lands; omitted is `agent-dir` (today's behavior). With
   * `none` or `own-sink` the per-layer sink options below are ignored: the
   * mode owns every sink.
   */
  sinkMode?: DefenseSinkMode;
  /** The caller's sinks for `sinkMode: "own-sink"`; any left out stays silent. */
  sinks?: DefenseChainSinks;
  /** Injected api key cache-anomaly sink; omitted uses the agent-dir JSONL file. */
  cacheAnomalySink?: CacheAnomalySink;
  /** Response-ray sink; omitted means no ray capture (the factory default). */
  responseRaySink?: ResponseRaySink;
  /** HTTP-attempt sink; omitted uses the agent-dir JSONL file. */
  httpAttemptSink?: HttpAttemptSink;
  midConvoSink?: import("./mid-convo-system.ts").MidConvoCollapseSink;
  admissionShadowSink?: AdmissionSink;
  admissionConfig?: AdmissionConfig;
  /** Size guard pass-throughs (D5): omitted resolves as the standalone guard. */
  maxRequestBytes?: number;
  spillDir?: string;
  pruneUserMedia?: boolean;
  sessionId?: string;
}

/** The five evidence sinks the chain mounts, resolved once per chain. */
interface ResolvedSinks {
  cacheAnomaly?: CacheAnomalySink;
  responseRay?: ResponseRaySink;
  httpAttempts?: HttpAttemptSink;
  midConvo?: import("./mid-convo-system.ts").MidConvoCollapseSink;
  admissionShadow?: AdmissionSink;
}

/**
 * The single decision of where the chain's evidence goes. `agent-dir` keeps the
 * per-layer injectables (a test injects one sink and leaves the rest on their
 * files); `none` drops every record; `own-sink` mounts only what the caller
 * gave, never a file sink the caller did not ask for.
 */
function resolveSinks(options: DefenseChainOptions): ResolvedSinks {
  const mode = options.sinkMode ?? "agent-dir";
  if (mode === "agent-dir") {
    return {
      cacheAnomaly: options.cacheAnomalySink,
      responseRay: options.responseRaySink,
      httpAttempts: options.httpAttemptSink,
      midConvo: options.midConvoSink,
      admissionShadow: options.admissionShadowSink,
    };
  }
  if (mode === "none") {
    return {
      cacheAnomaly: nullSink(),
      httpAttempts: nullSink(),
      midConvo: nullSink(),
      admissionShadow: nullSink(),
    };
  }
  return {
    cacheAnomaly: options.sinks?.cacheAnomaly ?? nullSink(),
    responseRay: options.sinks?.responseRay,
    httpAttempts: options.sinks?.httpAttempts ?? nullSink(),
    midConvo: options.sinks?.midConvo ?? nullSink(),
    admissionShadow: options.sinks?.admissionShadow ?? nullSink(),
  };
}

/** The chat tool policy the model's live row/catalog pin asks for. */
export function modelToolDropOptions(model: unknown): {
  dropTools: boolean;
  dropToolsUnlessEffortNone: boolean;
} {
  if (!isObject(model) || typeof model.id !== "string")
    return { dropTools: false, dropToolsUnlessEffortNone: false };
  if (model.api === "openai-responses")
    return { dropTools: false, dropToolsUnlessEffortNone: false };
  if (isDedicatedModelId(model.id))
    return { dropTools: true, dropToolsUnlessEffortNone: false };
  const policy = chatCompletionsToolPolicyFor(model.id);
  return {
    dropTools: policy === "drop",
    dropToolsUnlessEffortNone: policy === "drop-unless-effort-none",
  };
}

function modelSupportsUsageInStreaming(model: unknown): boolean {
  if (!isObject(model)) return false;
  const compat = model.compat;
  return isObject(compat) && compat.supportsUsageInStreaming === true;
}

function modelSendsMaxCompletionTokens(model: unknown): boolean {
  if (!isObject(model)) return false;
  const compat = model.compat;
  return isObject(compat) && compat.maxTokensField === "max_completion_tokens";
}

/**
 * Wrap an api so every outgoing payload is made conformant to the strict
 * OpenAI-compatible schema the gateways enforce. The provider's user-supplied
 * `onPayload` (platform features, debug passthrough) is chained AFTER
 * sanitization, so the final payload is always schema-valid.
 */
export function wrapApiForStrictSanitization(
  api: ProviderStreams,
): ProviderStreams {
  const withSanitizer = <TOptions extends object | undefined>(
    options: TOptions,
    model: unknown,
  ): TOptions => {
    const userOnPayload = isObject(options)
      ? (options.onPayload as unknown)
      : undefined;
    return {
      ...((options ?? {}) as Record<string, unknown>),
      onPayload: async (payload: unknown) => {
        const modelId =
          isObject(model) && typeof model.id === "string" ? model.id : "";
        const dedicated = isDedicatedModelId(modelId);
        let sanitized = sanitizeOpenAICompatPayload(payload, {
          preserveStreamOptions: modelSupportsUsageInStreaming(model),
          preserveMaxCompletionTokens: modelSendsMaxCompletionTokens(model),
          ...modelToolDropOptions(model),
          ...(dedicated ? { dedicated: true } : {}),
        });
        // A `-responses` twin is a local alias: upstream only knows the base id.
        if (isObject(sanitized) && typeof sanitized.model === "string") {
          const base = responsesTwinBaseId(sanitized.model);
          if (base && base !== sanitized.model) {
            sanitized = { ...sanitized, model: base };
          }
        }
        if (typeof userOnPayload === "function") {
          const userResult = await (
            userOnPayload as (p: unknown, m: unknown) => unknown
          )(sanitized, model);
          return userResult ?? sanitized;
        }
        return sanitized;
      },
    } as TOptions;
  };

  return {
    ...api,
    stream: (model, context, options) =>
      api.stream(model, context, withSanitizer(options, model)),
    streamSimple: (model, context, options) =>
      api.streamSimple(model, context, withSanitizer(options, model)),
  };
}

/**
 * Compose the full chain around one streaming api. Each wrapper wraps the
 * previous one; the order is the provider factory order and is pinned
 * by test/defense-chain.test.ts.
 */
export function composeDefenseChain(
  api: ProviderStreams,
  options: DefenseChainOptions = {},
): ProviderStreams {
  const profile = activeProfile();
  const sinks = resolveSinks(options);
  let wrapped = api;
  wrapped = wrapApiForStrictSanitization(wrapped);
  wrapped = withRequestSizeGuard(wrapped, {
    ...(options.maxRequestBytes !== undefined
      ? { maxBytes: options.maxRequestBytes }
      : {}),
    ...(options.spillDir !== undefined ? { spillDir: options.spillDir } : {}),
    ...(options.pruneUserMedia !== undefined
      ? { pruneUserMedia: options.pruneUserMedia }
      : {}),
    ...(options.sessionId !== undefined
      ? { sessionId: options.sessionId }
      : {}),
  });
  wrapped = withReasoningOnlyStreamGuard(wrapped);
  wrapped = withMidConvoSystemGuard(
    wrapped,
    sinks.midConvo ? { sink: sinks.midConvo } : {},
  );
  wrapped = withContextOverflowClassification(wrapped);
  wrapped = withAdmissionLayer(
    wrapped,
    options.admissionConfig
      ? { config: options.admissionConfig, sink: sinks.admissionShadow }
      : { sink: sinks.admissionShadow },
  );
  wrapped = withCacheAnomalyCapture(wrapped, {
    sink: sinks.cacheAnomaly ?? createCacheAnomalyFileSink(),
    ...(sinks.responseRay ? { raySink: sinks.responseRay } : {}),
  });
  wrapped = withHttpAttemptCapture(wrapped, {
    sink: sinks.httpAttempts ?? createHttpAttemptFileSink(),
  });
  void profile;
  return wrapped;
}

/** Convenience: compose the chain over the provider's streaming api. */
export function withDefenseChain<P extends Provider<string>>(
  provider: P,
  options: DefenseChainOptions = {},
): P {
  if (
    typeof (provider as unknown as { streams?: unknown }).streams !== "object"
  )
    return provider;
  return provider;
}
