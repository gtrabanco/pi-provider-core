/**
 * Classifier catalog contract (issue #42, S5).
 *
 * Generated catalogs may carry `type: "classifier"` rows (preferred + fallback
 * ids per DECIDER_MODEL_CANDIDATES). The core converts them for provider
 * registration through `baselineClassifierModels`, excludes them from every
 * chat surface, and answers `[]` when a gateway has no System One model —
 * opt-in by catalog presence, silent no-op everywhere else.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createServedSetComposer } from "../src/core/provider-factory.ts";
import {
  TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT,
  TYPESAFE_SYSTEM_ONE_LAZY_ENTRY,
  resolveTypesafeSystemOneApi,
  typesafeSystemOneApiFrom,
} from "../src/core/pi-ai-loader.ts";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  clearCatalogAccess,
  setCatalogAccess,
} from "../src/core/catalog-access.ts";
import {
  clearDeciderCache,
  baselineClassifierModels,
  DECIDER_FALLBACK_MODEL_ID,
  DECIDER_MODEL_ID,
} from "../src/core/decider.ts";
import {
  baselineModels,
  mergeLiveWithGenerated,
  overlayGeneratedCapabilities,
  resolveCatalog,
  buildOverlayMap,
  type CatalogSource,
  type GeneratedModelEntry,
} from "../src/core/fetch-models.ts";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
} from "../src/core/catalog-registry.ts";

const PROFILE: CoreProfile = {
  id: "gateway",
  name: "Gateway",
  envPrefix: "GATEWAY",
  sidecarPrefix: "gateway",
  logTag: "[gateway]",
  settingsFile: "gateway-provider.json",
  defaultBaseUrl: "https://gateway.example/v1",
  packageName: "gateway-provider",
  signals: {},
};

const SOURCE: CatalogSource = {
  providerId: "gateway",
  baseUrl: "https://gateway.example/v1",
};

function chatEntry(id: string): GeneratedModelEntry {
  return {
    id,
    name: `Chat ${id}`,
    reasoning: false,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4_096,
  };
}

function classifierEntry(
  id: string,
  overrides: Partial<GeneratedModelEntry> = {},
): GeneratedModelEntry {
  return {
    ...chatEntry(id),
    name: `Classifier ${id}`,
    type: "classifier",
    input: ["text", "image"],
    inputLimits: { images: { maxPerRequest: 32 } },
    ...overrides,
  };
}

beforeEach(() => {
  activateProfile(PROFILE);
  clearDeciderCache();
  setCatalogAdapter({
    isDedicatedModelId: () => false,
    responsesTwinBaseId: () => undefined,
    chatCompletionsToolPolicyFor: () => "keep",
    nonChatModelIds: () => ({}),
  });
});

afterEach(() => {
  clearCatalogAccess();
  clearCatalogAdapter();
  clearDeciderCache();
  deactivateProfile();
});

describe("baselineClassifierModels", () => {
  test("converts only classifier rows, candidates first then catalog order", () => {
    const generated: GeneratedModelEntry[] = [
      classifierEntry("extra-decider"),
      chatEntry("chat-a"),
      classifierEntry(DECIDER_FALLBACK_MODEL_ID, {
        inputLimits: { images: { maxPerRequest: 4 } },
      }),
      classifierEntry(DECIDER_MODEL_ID, {
        inputLimits: { images: { maxPerRequest: 32 } },
      }),
    ];
    const models = baselineClassifierModels(SOURCE, generated);
    expect(models.map((model) => model.id)).toEqual([
      DECIDER_MODEL_ID,
      DECIDER_FALLBACK_MODEL_ID,
      "extra-decider",
    ]);
    const first = models[0] as unknown as Record<string, unknown>;
    expect(first.type).toBe("classifier");
    expect(first.api).toBe("typesafe-system-one");
    expect(first.provider).toBe("gateway");
    expect(first.baseUrl).toBe("https://gateway.example/v1");
    expect(first.inputLimits).toEqual({ images: { maxPerRequest: 32 } });
    expect(first.compat).toEqual({
      imageInput: "images",
      sendImageOptInHeader: false,
    });
  });

  test("returns [] when the catalog carries no classifier entry", () => {
    expect(baselineClassifierModels(SOURCE, [chatEntry("only-chat")])).toEqual(
      [],
    );
  });

  test("reads the installed catalog access when no entries are injected", () => {
    setCatalogAccess({
      generatedModels: [classifierEntry(DECIDER_MODEL_ID)],
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    expect(baselineClassifierModels(SOURCE).map((model) => model.id)).toEqual([
      DECIDER_MODEL_ID,
    ]);
  });

  test("no installed catalog access answers [] instead of throwing", () => {
    clearCatalogAccess();
    expect(baselineClassifierModels(SOURCE)).toEqual([]);
  });
});

describe("chat surfaces exclude classifier rows", () => {
  const generated: GeneratedModelEntry[] = [
    chatEntry("chat-a"),
    classifierEntry(DECIDER_MODEL_ID, {
      api: "openai-responses",
      twinBaseId: undefined,
    }),
  ];

  test("baselineModels and overlay map skip classifier rows", () => {
    setCatalogAccess({
      generatedModels: generated,
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    expect(baselineModels(SOURCE).map((model) => model.id)).toEqual(["chat-a"]);
    const overlay = buildOverlayMap(SOURCE, generated);
    expect([...overlay.keys()]).toEqual(["chat-a"]);
  });

  test("resolveCatalog fallback skips classifier rows when live fetch fails", async () => {
    setCatalogAccess({
      generatedModels: generated,
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    const resolved = await resolveCatalog(SOURCE, {
      fetchImpl: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
    });
    expect(resolved.models.map((model) => model.id)).toEqual(["chat-a"]);
    expect(resolved.liveIds).toBeUndefined();
  });

  test("mergeLiveWithGenerated reports a live classifier id as non-chat", () => {
    setCatalogAccess({
      generatedModels: generated,
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    const merged = mergeLiveWithGenerated(
      [DECIDER_MODEL_ID, "chat-a"],
      SOURCE,
      generated,
    );
    expect(merged.models.map((model) => model.id)).toEqual(["chat-a"]);
    expect(merged.nonChat).toContain(DECIDER_MODEL_ID);
  });

  test("overlayGeneratedCapabilities leaves a classifier model untouched", () => {
    const classifierModel = {
      id: DECIDER_MODEL_ID,
      api: "typesafe-system-one",
      type: "classifier",
      contextWindow: 65_536,
    } as never;
    expect(overlayGeneratedCapabilities(classifierModel, generated)).toBe(
      classifierModel,
    );
  });
});

describe("classifier catalog survives served-set composition", () => {
  test("a classifier entry is never dropped as a stale non-chat chat entry", () => {
    setCatalogAccess({
      generatedModels: [],
      nonChatModelIds: () => ({ [DECIDER_MODEL_ID]: "decision model" }),
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    const composer = createServedSetComposer(new Map(), {
      attributionEnabled: () => true,
      resolveMidConvoSetting: () => undefined,
      nonChatModelIds: { [DECIDER_MODEL_ID]: "decision model" },
    });
    const classifier = {
      id: DECIDER_MODEL_ID,
      api: "typesafe-system-one",
      type: "classifier",
    };
    const base = [classifier];
    expect(composer(base)).toBe(base);
  });
});

describe("the classifier factory loader", () => {
  test("extracts the factory from a namespace and resolves it through the lazy entry", async () => {
    const factory = () => ({ classify: async () => ({}) });
    expect(
      typesafeSystemOneApiFrom({
        [TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT]: factory,
      }),
    ).toBe(factory);
    expect(typesafeSystemOneApiFrom({})).toBeUndefined();
    expect(typesafeSystemOneApiFrom(null)).toBeUndefined();
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: { [TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT]: factory },
        importModule: async () => ({}),
      }),
    ).toBe(factory);

    const imported: string[] = [];
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai/index.js",
        importModule: async (url) => {
          imported.push(url);
          return url.includes(TYPESAFE_SYSTEM_ONE_LAZY_ENTRY)
            ? { [TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT]: factory }
            : {};
        },
      }),
    ).toBe(factory);
    expect(imported[0]).toContain(TYPESAFE_SYSTEM_ONE_LAZY_ENTRY);
  });

  test("a missing resolver, failed resolve or exhausted walk answers undefined softly", async () => {
    const factory = () => ({});
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        importModule: async () => ({}),
      }),
    ).toBeUndefined();
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        resolveSpecifier: () => {
          throw new Error("boom");
        },
        importModule: async () => ({
          [TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT]: factory,
        }),
      }),
    ).toBeUndefined();
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        resolveSpecifier: () => "",
        importModule: async () => ({}),
      }),
    ).toBeUndefined();
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai/index.js",
        importModule: async () => {
          throw new Error("cannot import");
        },
      }),
    ).toBeUndefined();
  });

  test("a candidate walk with no classifier factory answers undefined", async () => {
    expect(
      await resolveTypesafeSystemOneApi({
        namespace: {},
        resolveSpecifier: () =>
          "file:///host/node_modules/@earendil-works/pi-ai",
        importModule: async () => ({}),
      }),
    ).toBeUndefined();
  });
});
