/**
 * fetch-models behavioral micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/fetch-models.ts — the /models catalog layer
 * the provider factory reads on every `getModels()`):
 *   - `listLiveModels` / `listLiveModelIds`: a real HTTP answer through an
 *     injected fetch (a successful list, a non-OK status, a malformed body, a
 *     deduplicated row set, a timeout abort, an empty list → undefined);
 *   - `parseLiveRow` through the live list: the mode/capability tri-state
 *     (a `capabilities` array classifies, `tools`/`vision` only decorate),
 *     the measured counts (`max_input_tokens` beats `context_window`),
 *     the effort ladder and the `supports_*` tri-state flags;
 *   - `setLiveCapabilities` / `resetLiveCapabilities` and the overlay:
 *     `applyLiveCapabilities` overwrites the wire's present values over the
 *     catalog (limits, reasoning, vision input, mid-convo compat, the effort
 *     map) and leaves an absent cell alone; the `-responses` twin resolves
 *     through its base id; a non-chat live mode is refused; a measured pin
 *     wins over the wire;
 *   - `chatCompletionsToolsFor` / `chatCompletionsToolPolicyFor`: the endpoint
 *     list decides keep/drop, the catalog pins answer when the row is absent;
 *   - `mergeLiveWithGenerated`: matched/unknown/nonChat/dedicated buckets, the
 *     `-responses` twin surfacing only while its base is live, the dedicated
 *     placeholder envelope;
 *   - `resolveCatalog` / `fetchOpenAICompatibleModels`: the live path, the
 *     degraded shared fetch keeping the dedicated merge, the dedicated reader
 *     degradation;
 *   - `overlayGeneratedCapabilities` / `buildOverlayMap` / `applyOverlay`:
 *     the catalog entry replaces a stored model, an image model passes
 *     through, the current-catalog fast path keeps identity.
 *
 * Error taxonomy declared:
 *   4xx — a non-OK `/models` status (401/400) degrades to the generated
 *         fallback with `liveIds: undefined`;
 *   5xx — a 5xx status takes the same degraded path (the fetch answer is
 *         read as a plain non-OK, never retried here);
 *   timeout — the aborted fetch (an injected fetch that rejects on the
 *         abort signal) returns `undefined` and the generated fallback
 *         answers;
 *   partial stream — not raised: this layer reads one JSON body, never a
 *         stream; a malformed or empty body is the degraded path.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { setCatalogMeta } from "../src/core/catalog-meta.ts";
import {
  clearCatalogAccess,
  setCatalogAccess,
} from "../src/core/catalog-access.ts";
import { clearCatalogAdapter } from "../src/core/catalog-registry.ts";
import {
  OPENAI_COMPAT_API,
  UNKNOWN_MODEL_LIMITS,
  applyLiveCapabilities,
  applyOverlay,
  baselineModels,
  buildGeneratedCatalogMap,
  buildOverlayMap,
  chatCompletionsToolPolicyFor,
  chatCompletionsToolsFor,
  fetchOpenAICompatibleModels,
  generatedCatalogMap,
  generatedCatalogMeta,
  generatedModels,
  isCatalogCurrent,
  isDedicatedModelId,
  listLiveModelIds,
  listLiveModels,
  measuredPinFor,
  mergeLiveWithGenerated,
  overlayGeneratedCapabilities,
  resetLiveCapabilities,
  resolveCatalog,
  responsesTwinBaseId,
  setLiveCapabilities,
  toModel,
  type CatalogSource,
  type GeneratedModelEntry,
  type LiveModelCapabilities,
} from "../src/core/fetch-models.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const SOURCE: CatalogSource = {
  providerId: "micro",
  baseUrl: "https://gateway.example/v1",
};

function entry(
  overrides: Partial<GeneratedModelEntry> = {},
): GeneratedModelEntry {
  return {
    id: "micro-chat-1",
    name: "Micro Chat 1",
    reasoning: true,
    input: ["text"],
    cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 8_192,
    ...overrides,
  };
}

function installCatalog(entries: readonly GeneratedModelEntry[]): void {
  setCatalogAccess({
    isDedicatedModelId,
    responsesTwinBaseId,
    chatCompletionsToolPolicyFor,
    measuredPins: new Map(),
    generatedModels: entries,
  });
}

function sseResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchReturning(payload: unknown, status = 200): typeof fetch {
  return (async () => sseResponse(payload, status)) as unknown as typeof fetch;
}

beforeEach(() => {
  activateProfile(PROFILE);
  installCatalog([entry()]);
  setCatalogMeta({ source: "test", fetchedAt: null, modelCount: 1 });
  resetLiveCapabilities();
});

afterEach(() => {
  resetLiveCapabilities();
  clearCatalogAdapter();
  clearCatalogAccess();
  deactivateProfile();
});

describe("listLiveModels / listLiveModelIds — the /models read", () => {
  test("a successful answer keeps every measured field", async () => {
    const models = await listLiveModels({
      baseUrl: "https://gateway.example/v1/",
      apiKey: "k",
      fetchImpl: fetchReturning({
        data: [
          {
            id: "micro-chat-1",
            display_name: "Micro Chat 1",
            context_window: 128_000,
            max_input_tokens: 64_000,
            max_output_tokens: 8_192,
            max_tokens_semantics: "total",
            reasoning_effort_levels: ["low", "high"],
            function_calling_endpoints: ["/v1/chat/completions"],
            supports_vision: true,
            supports_reasoning: true,
            supports_none_reasoning_effort: false,
            supports_mid_conversation_system: true,
            supports_tool_choice: true,
            supports_function_calling: true,
            supports_parallel_function_calling: false,
            supports_response_schema: true,
            supports_json_object: true,
            supports_audio_input: false,
          },
        ],
      }),
    });
    expect(models).toEqual([
      {
        id: "micro-chat-1",
        displayName: "Micro Chat 1",
        contextWindow: 64_000,
        maxTokens: 8_192,
        maxTokensSemantics: "total",
        reasoningEffortLevels: ["low", "high"],
        functionCallingEndpoints: ["/v1/chat/completions"],
        supportsVision: true,
        supportsReasoning: true,
        supportsNoneReasoningEffort: false,
        supportsMidConversationSystem: true,
        supportsToolChoice: true,
        supportsFunctionCalling: true,
        supportsParallelFunctionCalling: false,
        supportsResponseSchema: true,
        supportsJsonObject: true,
        supportsAudioInput: false,
      },
    ]);
  });

  test("a capabilities array classifies and the modifiers alone keep chat", async () => {
    const models = await listLiveModels({
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning({
        data: [
          { id: "chat-1", capabilities: ["completion", "tools"] },
          { id: "embed-1", capabilities: ["embedding"] },
          { id: "decor-1", capabilities: ["tools", "vision"] },
          { id: "plain-1" },
        ],
      }),
    });
    expect(models?.map((m) => [m.id, m.mode])).toEqual([
      ["chat-1", "chat"],
      ["embed-1", "embedding"],
      ["decor-1", "chat"],
      ["plain-1", undefined],
    ]);
  });

  test("rows are de-duplicated by id and keep server order", async () => {
    const models = await listLiveModels({
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning({
        data: [
          { id: "b-1", context_window: 10 },
          { id: "a-1", context_window: 20 },
          { id: "b-1", context_window: 30 },
        ],
      }),
    });
    expect(models?.map((m) => m.id)).toEqual(["b-1", "a-1"]);
    expect(models?.[0]?.contextWindow).toBe(10);
  });

  test("a non-OK status, a malformed body and an empty list degrade to undefined", async () => {
    expect(
      await listLiveModels({
        baseUrl: "https://gateway.example/v1",
        fetchImpl: fetchReturning({ data: [] }, 401),
      }),
    ).toBeUndefined();
    expect(
      await listLiveModels({
        baseUrl: "https://gateway.example/v1",
        fetchImpl: fetchReturning({ nope: true }),
      }),
    ).toBeUndefined();
    expect(
      await listLiveModels({
        baseUrl: "https://gateway.example/v1",
        fetchImpl: fetchReturning({ data: [] }),
      }),
    ).toBeUndefined();
    expect(
      await listLiveModels({
        baseUrl: "https://gateway.example/v1",
        fetchImpl: fetchReturning({ data: [{ nope: 1 }] }),
      }),
    ).toBeUndefined();
  });

  test("a timed-out fetch rejects through the abort signal and degrades", async () => {
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      })) as unknown as typeof fetch;
    expect(
      await listLiveModels({
        baseUrl: "https://gateway.example/v1",
        timeoutMs: 5,
        fetchImpl: hanging,
      }),
    ).toBeUndefined();
  });

  test("listLiveModelIds projects the ids", async () => {
    const ids = await listLiveModelIds({
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning({
        data: [{ id: "chat-1" }, { id: "chat-2" }],
      }),
    });
    expect(ids).toEqual(["chat-1", "chat-2"]);
    expect(
      await listLiveModelIds({
        baseUrl: "https://gateway.example/v1",
        fetchImpl: fetchReturning({}, 500),
      }),
    ).toBeUndefined();
  });
});

describe("live capability overlay", () => {
  const caps: LiveModelCapabilities = {
    id: "micro-chat-1",
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    supportsReasoning: false,
    supportsVision: true,
    supportsMidConversationSystem: true,
    reasoningEffortLevels: ["low", "high", "xhigh"],
    supportsNoneReasoningEffort: true,
    functionCallingEndpoints: ["/v1/responses"],
  };

  test("the wire's present values win over the catalog", () => {
    setLiveCapabilities([caps]);
    const model = applyLiveCapabilities(toModel(entry(), SOURCE));
    expect(model.contextWindow).toBe(1_000_000);
    expect(model.maxTokens).toBe(65_536);
    expect(model.reasoning).toBe(false);
    expect(model.input).toEqual(["text", "image"]);
    expect(model.compat).toMatchObject({
      supportsMidConvoSystemMessages: true,
    });
    expect(model.thinkingLevelMap).toMatchObject({
      off: "none",
      xhigh: "xhigh",
    });
  });

  test("an absent cell leaves the catalog value alone and the object identity holds", () => {
    setLiveCapabilities([{ id: "micro-chat-1" }]);
    const model = toModel(entry(), SOURCE);
    expect(applyLiveCapabilities(model)).toBe(model);
  });

  test("a non-chat live mode refuses the overlay and an unknown api passes through", () => {
    setLiveCapabilities([{ id: "micro-chat-1", mode: "embedding" }]);
    const model = toModel(entry(), SOURCE);
    expect(applyLiveCapabilities(model)).toBe(model);
    setLiveCapabilities([caps]);
    const foreign = { id: "micro-chat-1", api: "anthropic-messages" };
    expect(applyLiveCapabilities(foreign)).toBe(foreign);
  });

  test("the -responses twin resolves its live row through the base id", () => {
    installCatalog([
      entry({
        id: "micro-chat-1-responses",
        api: "openai-responses",
        twinBaseId: "micro-chat-1",
      }),
      entry(),
    ]);
    setLiveCapabilities([caps]);
    expect(responsesTwinBaseId("micro-chat-1-responses")).toBe("micro-chat-1");
    expect(responsesTwinBaseId("micro-chat-1")).toBeUndefined();
    const twin = toModel(
      entry({
        id: "micro-chat-1-responses",
        api: "openai-responses",
        twinBaseId: "micro-chat-1",
      }),
      SOURCE,
    );
    expect(applyLiveCapabilities(twin).contextWindow).toBe(1_000_000);
  });

  test("a measured pin wins over the wire", () => {
    setCatalogAccess({
      isDedicatedModelId,
      responsesTwinBaseId,
      chatCompletionsToolPolicyFor,
      measuredPins: new Map([["micro-chat-1", { contextWindow: 2_000_000 }]]),
      generatedModels: [entry()],
    });
    setLiveCapabilities([caps]);
    expect(measuredPinFor("micro-chat-1")).toEqual({
      contextWindow: 2_000_000,
    });
    expect(applyLiveCapabilities(toModel(entry(), SOURCE)).contextWindow).toBe(
      2_000_000,
    );
  });

  test("resetLiveCapabilities drops the overlay", () => {
    setLiveCapabilities([caps]);
    resetLiveCapabilities();
    expect(applyLiveCapabilities(toModel(entry(), SOURCE)).contextWindow).toBe(
      128_000,
    );
  });
});

describe("chat tool policy", () => {
  test("the endpoint list decides keep/drop and the catalog pins answer without a row", () => {
    installCatalog([
      entry({ id: "micro-chat-1" }),
      entry({ id: "micro-tools-none", toolsRequireEffortNone: true }),
      entry({ id: "micro-never", toolsNeverOnChat: true }),
    ]);
    expect(chatCompletionsToolsFor("micro-chat-1")).toBeUndefined();
    expect(chatCompletionsToolPolicyFor("micro-chat-1")).toBe("keep");
    expect(chatCompletionsToolPolicyFor("micro-tools-none")).toBe(
      "drop-unless-effort-none",
    );
    expect(chatCompletionsToolPolicyFor("micro-never")).toBe("drop");

    setLiveCapabilities([
      {
        id: "micro-chat-1",
        functionCallingEndpoints: ["/v1/chat/completions"],
      },
      {
        id: "micro-tools-none",
        functionCallingEndpoints: ["/v1/responses"],
      },
      { id: "micro-never", functionCallingEndpoints: ["/v1/responses"] },
    ]);
    expect(chatCompletionsToolsFor("micro-chat-1")).toBe(true);
    expect(chatCompletionsToolPolicyFor("micro-chat-1")).toBe("keep");
    expect(chatCompletionsToolPolicyFor("micro-tools-none")).toBe(
      "drop-unless-effort-none",
    );
    expect(chatCompletionsToolPolicyFor("micro-never")).toBe("drop");
  });
});

describe("mergeLiveWithGenerated — the buckets", () => {
  test("matched, unknown, nonChat and dedicated rows land in their own bucket", () => {
    const merged = mergeLiveWithGenerated(
      ["micro-chat-1", "new-model-id", "dedicated-embed"],
      SOURCE,
      [entry(), entry({ id: "dedicated-embed" })],
      [
        { id: "micro-chat-1" },
        { id: "new-model-id", supportsReasoning: true },
        { id: "dedicated-embed", mode: "embedding" },
      ],
      [{ id: "dedicated/gpu-1", base_model: "owner/hf-repo" }],
    );
    expect(merged.matched).toContain("micro-chat-1");
    // An uncatalogued live id is kept with placeholder limits and lands in
    // `unknown`; only catalogued ids count as `matched`.
    expect(merged.unknown).toEqual(["new-model-id"]);
    expect(merged.matched).not.toContain("new-model-id");
    expect(merged.nonChat).toEqual(["dedicated-embed"]);
    expect(merged.dedicated).toEqual(["dedicated/gpu-1"]);
    const placeholder = merged.models.find((m) => m.id === "new-model-id");
    // The placeholder envelope is the documented conservative default
    // (UNKNOWN_MODEL_LIMITS), never an invented capability number.
    expect(placeholder).toMatchObject({
      reasoning: true,
      input: ["text"],
      contextWindow: UNKNOWN_MODEL_LIMITS.contextWindow,
      maxTokens: UNKNOWN_MODEL_LIMITS.maxTokens,
      api: OPENAI_COMPAT_API,
    });
    const gpu = merged.models.find((m) => m.id === "dedicated/gpu-1");
    expect(gpu).toMatchObject({ name: "owner/hf-repo" });
  });

  test("a -responses twin surfaces only while its base model is live", () => {
    const catalog = [
      entry(),
      entry({
        id: "micro-chat-1-responses",
        api: "openai-responses",
        twinBaseId: "micro-chat-1",
      }),
    ];
    const withBase = mergeLiveWithGenerated(["micro-chat-1"], SOURCE, catalog);
    expect(withBase.models.map((m) => m.id)).toContain(
      "micro-chat-1-responses",
    );
    const withoutBase = mergeLiveWithGenerated(["other"], SOURCE, catalog);
    expect(withoutBase.models.map((m) => m.id)).not.toContain(
      "micro-chat-1-responses",
    );
  });

  test("a dedicated row keeps its first occurrence and never re-pushes a surfaced id", () => {
    const merged = mergeLiveWithGenerated(
      [],
      SOURCE,
      [entry()],
      [],
      [
        { id: "dedicated/gpu-1", base_model: "a/b" },
        { id: "dedicated/gpu-1", base_model: "c/d" },
        { id: "not-dedicated" },
      ],
    );
    expect(merged.dedicated).toEqual(["dedicated/gpu-1"]);
    expect(
      merged.models.filter((m) => m.id === "dedicated/gpu-1"),
    ).toHaveLength(1);
  });
});

describe("resolveCatalog / fetchOpenAICompatibleModels — the resolution", () => {
  test("the live path returns the merged catalog and the live id set", async () => {
    const resolved = await resolveCatalog(SOURCE, {
      apiKey: "key-1",
      fetchImpl: fetchReturning({
        data: [
          { id: "micro-chat-1", context_window: 64_000 },
          { id: "fresh-id" },
        ],
      }),
      dedicatedReader: (async () => ({ ok: true, endpoints: [] })) as never,
    });
    expect(resolved.liveIds).toEqual(new Set(["micro-chat-1", "fresh-id"]));
    expect(resolved.unknownIds).toEqual(["fresh-id"]);
  });

  test("a degraded shared fetch keeps the dedicated merge over the baseline", async () => {
    const resolved = await resolveCatalog(SOURCE, {
      apiKey: "key-1",
      fetchImpl: fetchReturning({}, 500),
      dedicatedReader: (async () => ({
        ok: true,
        endpoints: [{ id: "dedicated/gpu-1", base_model: "a/b" }],
      })) as never,
    });
    expect(resolved.liveIds).toBeUndefined();
    expect(resolved.dedicatedIds).toEqual(["dedicated/gpu-1"]);
    expect(resolved.models.map((m) => m.id)).toContain("dedicated/gpu-1");
  });

  test("a throwing dedicated reader degrades silently to the baseline", async () => {
    const resolved = await resolveCatalog(SOURCE, {
      apiKey: "key-1",
      fetchImpl: fetchReturning({}, 500),
      dedicatedReader: (async () => {
        throw new Error("boom");
      }) as never,
    });
    expect(resolved).toEqual({
      models: baselineModels(SOURCE),
      liveIds: undefined,
      unknownIds: [],
      nonChatIds: [],
      dedicatedIds: [],
    });
  });

  test("fetchOpenAICompatibleModels returns the resolved models", async () => {
    const models = await fetchOpenAICompatibleModels(SOURCE, {
      apiKey: "key-1",
      fetchImpl: fetchReturning({ data: [{ id: "micro-chat-1" }] }),
      dedicatedReader: (async () => ({ ok: true, endpoints: [] })) as never,
    });
    expect(models.map((m) => m.id)).toEqual(["micro-chat-1"]);
  });
});

describe("catalog overlays", () => {
  test("overlayGeneratedCapabilities replaces a stored chat model with its catalog entry", () => {
    const stored = {
      id: "micro-chat-1",
      name: "stale",
      api: OPENAI_COMPAT_API,
      provider: "micro",
      baseUrl: "https://gateway.example/v1",
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 1,
      maxTokens: 1,
    };
    const overlaid = overlayGeneratedCapabilities(
      stored as never,
    ) as unknown as Record<string, unknown>;
    expect(overlaid.contextWindow).toBe(128_000);
    expect(overlaid.name).toBe("Micro Chat 1");
    // An image model (no reasoning/contextWindow) passes through untouched.
    const image = { id: "img-1", api: "openai-images" } as never;
    expect(overlayGeneratedCapabilities(image)).toBe(image);
    // An id outside the catalog passes through untouched too.
    expect(
      overlayGeneratedCapabilities({ ...stored, id: "ghost" } as never),
    ).toMatchObject({ id: "ghost" });
  });

  test("buildOverlayMap and applyOverlay cover chat and image entries", () => {
    const image = { id: "img-1", type: "image" } as never;
    const overlay = buildOverlayMap(SOURCE, generatedModels(), [image]);
    expect(overlay.get("micro-chat-1")?.chat).toBeDefined();
    expect(overlay.get("img-1")?.image).toBe(image);
    const chat = {
      id: "micro-chat-1",
      api: OPENAI_COMPAT_API,
      provider: "micro",
      baseUrl: "https://gateway.example/v1",
    } as never;
    expect(
      (applyOverlay(chat, overlay) as Record<string, unknown>).contextWindow,
    ).toBe(128_000);
    const imageModel = {
      id: "img-1",
      api: "openai-images",
      type: "image",
    } as never;
    expect(applyOverlay(imageModel, overlay)).toBe(image);
    const unknown = { id: "ghost", api: OPENAI_COMPAT_API } as never;
    expect(applyOverlay(unknown, overlay)).toBe(unknown);
  });

  test("a catalog-built model is current until the live caps generation moves", () => {
    const built = toModel(entry(), SOURCE);
    expect(isCatalogCurrent(built)).toBe(true);
    setLiveCapabilities([]);
    expect(isCatalogCurrent(built)).toBe(false);
  });

  test("generatedCatalogMap and generatedCatalogMeta read the installed access", () => {
    expect(generatedCatalogMap().get("micro-chat-1")?.name).toBe(
      "Micro Chat 1",
    );
    expect(buildGeneratedCatalogMap([entry({ id: "x" })]).has("x")).toBe(true);
    expect(generatedCatalogMeta().source).toBe("test");
  });
});
