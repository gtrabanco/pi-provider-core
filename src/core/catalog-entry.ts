import type { ThinkingLevelMap } from "@earendil-works/pi-ai";
import type { OpenAICompletionsCompat } from "@earendil-works/pi-ai";

/**
 * One generated catalog entry — the provider-owned shape the generator emits
 * (scripts/models.generated.ts in each provider package). The core reads it
 * structurally through the catalog access; the interface lives here so both
 * the generator output and the core's overlay share one definition.
 */

export interface GeneratedModelEntry {
  id: string;
  name: string;
  /**
   * Catalog model type. Omitted (or `"chat"`) is an ordinary chat model;
   * `"classifier"` is a System One decision model excluded from every chat
   * surface and converted by `baselineClassifierModels`.
   */
  type?: "chat" | "classifier";
  /** Provider input limits forwarded verbatim to pi-ai models. */
  inputLimits?: {
    images?: {
      maxPerRequest?: number;
      resize?: { maxBytes?: number };
    };
  };
  reasoning: boolean;
  input: ("text" | "image")[];
  cost: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
  contextWindow: number;
  maxTokens: number;
  /**
   * Reasoning effort values as declared by the provider docs.
   * An empty array means the parameter is accepted but depth is not
   * adjustable by the user — the model manages its own reasoning depth.
   * An undefined array means the field was not set (legacy / uncatalogued).
   */
  reasoningEffortValues?: string[];
  /**
   * Mapping from pi-ai's user-facing thinking levels to model-specific effort
   * strings. When `reasoning: "off"` maps to undefined in pi-ai,
   * thinkingLevelMap.off supplies the effort value that the gateway understands
   * (e.g. "none" for a model that turns reasoning off, "minimal" for one that
   * cannot).
   * Without this, no reasoning_effort is sent and the gateway does NOT disable
   * reasoning, causing runaway reasoning (issue #16).
   */
  thinkingLevelMap?: ThinkingLevelMap;
  /** Compat applied to every provider-compatible model (LiteLLM-confirmed, see scripts/generate-models.ts). */
  compat?: OpenAICompletionsCompat;
  /**
   * pi-ai streaming API this model's requests ride. Default (undefined) is
   * the classic `openai-completions` route; `"openai-responses"` (issue #110)
   * streams through pi-ai's Responses API so the closed GPT trio and
   * `glm5.4` can carry tools with reasoning on. Only these two values are
   * emitted; anything else fails generation.
   */
  api?: "openai-completions" | "openai-responses";
  /**
   * The model's chat function tools are accepted on `/v1/chat/completions`
   * ONLY when the request's effective `reasoning_effort` is `none`
   * (`gpt-6.1-terra`, issue #110). The provider then reads the outgoing
   * payload's own field instead of dropping `tools` unconditionally.
   */
  toolsRequireEffortNone?: boolean;
  /** Chat function tools are rejected on `/v1/chat/completions` for every effort (issue #110 pin). */
  toolsNeverOnChat?: boolean;
  /** Base chat id of a `-responses` twin; the outgoing payload's `model` is rewritten to it (issue #114). */
  twinBaseId?: string;
  /**
   * Prompt-cache lifetimes per retention tier in seconds (pi-ai `ModelPromptCache`).
   * The provider cache-warmer (pi-coding-agent `core/cache-warmer.js`) reads this
   * to schedule refreshes: without a lifetime, `getPromptCacheTtlMs` returns
   * undefined and the warmer reports "cache lifetime unavailable". Recorded only
   * where the gateway's caching behavior was measured (the Claude 5.5 trio, whose
   * rows document `cache_control` caching on /chat/completions; auto-cache
   * replays also measured 2026-12-22 on two other models — the timer tiers are
   * only documented for the Anthropic-native family, so the rest stay unset).
   */
  promptCache?: { short: number; long?: number };
  /** Notes citing the source for values overriding models.dev or needing manual confirmation. */
  notes?: string[];
  /**
   * Raw models.dev model object (the provider's own row) preserved verbatim so every
   * documented property survives generation — quotas, tiers, release dates,
   * reasoning options, attachment flags, etc. Informational only.
   */
  extras?: Record<string, unknown>;
}
