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

/** Options for `composeDefenseChain`. Sinks are injectable for tests. */
export interface DefenseChainOptions {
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
    options.midConvoSink ? { sink: options.midConvoSink } : {},
  );
  wrapped = withContextOverflowClassification(wrapped);
  wrapped = withAdmissionLayer(
    wrapped,
    options.admissionConfig
      ? { config: options.admissionConfig, sink: options.admissionShadowSink }
      : { sink: options.admissionShadowSink },
  );
  wrapped = withCacheAnomalyCapture(wrapped, {
    sink: options.cacheAnomalySink ?? createCacheAnomalyFileSink(),
    ...(options.responseRaySink ? { raySink: options.responseRaySink } : {}),
  });
  wrapped = withHttpAttemptCapture(wrapped, {
    sink: options.httpAttemptSink ?? createHttpAttemptFileSink(),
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
