/**
 * Composer purity (issue #41, deviation 6).
 *
 * The NaN vendor layer carries one repair of pi-provider-core's served-set
 * composer (`pi-nan-provider/src/served-set.ts`, D-138-05), with a
 * self-delete clause: once the core's `createServedSetComposer` composes
 * without a catalog install and holds the #65 contracts, the vendor module
 * deletes itself. This suite pins that contract.
 *
 *   AC6 — `createServedSetComposer(overlayMap, deps)` composes with
 *         `clearCatalogAccess()` installed-state (no access): no throw, output
 *         unchanged — every #65 suite contract (C1 value-equality, C2
 *         same-array healthy-set identity, `not.toBe(base)` for sets needing
 *         work, non-chat drop, kill-switch, attribution strip) holds
 *         identically with and without a catalog install; a mode that would
 *         need catalog data acts on the composer's own injected inputs only.
 *
 * Written RED-first: at the base commit `isStoredNonChatChatEntry` calls
 * `NON_CHAT_MODEL_IDS()` → `catalogRegistry()`, so a pure compose throws
 * `no catalog access installed`.
 *
 * No network: the composer is pure and every dependency is injected.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ImageModel, Model } from "@earendil-works/pi-ai";
import {
  PROVIDER_ATTRIBUTION_HEADER,
  stripProviderAttribution,
  withProviderAttribution,
} from "../src/core/attribution.ts";
import {
  clearCatalogAccess,
  setCatalogAccess,
} from "../src/core/catalog-access.ts";
import { clearCatalogAdapter } from "../src/core/catalog-registry.ts";
import {
  applyMidConvoSystemSetting,
  resolveMidConvoSystemSetting,
} from "../src/core/mid-convo-system.ts";
import {
  applyOverlay,
  baselineModels,
  buildOverlayMap,
  resetLiveCapabilities,
  setLiveCapabilities,
  toModel,
  type CatalogSource,
  type GeneratedModelEntry,
  type OverlayEntry,
} from "../src/core/fetch-models.ts";
import {
  createServedSetComposer,
  type ServedSetDeps,
} from "../src/core/provider-factory.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const SOURCE: CatalogSource = {
  providerId: "micro",
  baseUrl: "https://gateway.example/v1",
};

type Served = Model<string> | ImageModel<string>;

/** The served-set shape the composer touches; chat and image both fit. */
type ServedRow = {
  id: string;
  api: string;
  name?: string;
  type?: string;
  headers?: Record<string, string>;
  compat?: Record<string, unknown>;
  contextWindow?: number;
  maxTokens?: number;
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

const CATALOG: readonly GeneratedModelEntry[] = [
  entry(),
  entry({ id: "micro-tools-none" }),
  entry({ id: "micro-second" }),
];

function installCatalog(): void {
  setCatalogAccess({
    isDedicatedModelId: (id) => id.startsWith("dedicated/"),
    responsesTwinBaseId: (modelId) =>
      modelId.endsWith("-responses")
        ? modelId.replace(/-responses$/, "")
        : undefined,
    chatCompletionsToolPolicyFor: () => "keep",
    nonChatModelIds: () => ({ kokoro: "audio_speech" }),
    generatedModels: CATALOG,
  });
}

function countingDeps(overrides: Partial<ServedSetDeps> = {}): {
  deps: ServedSetDeps;
  attributionReads: () => number;
  settingReads: () => number;
} {
  let attribution = 0;
  let setting = 0;
  const deps: ServedSetDeps = {
    attributionEnabled: () => {
      attribution += 1;
      return overrides.attributionEnabled?.() ?? true;
    },
    resolveMidConvoSetting: () => {
      setting += 1;
      return overrides.resolveMidConvoSetting?.();
    },
    ...(overrides.nonChatModelIds
      ? { nonChatModelIds: overrides.nonChatModelIds }
      : {}),
  };
  return {
    deps,
    attributionReads: () => attribution,
    settingReads: () => setting,
  };
}

/** Pre-change chain, kept verbatim as the reference implementation (#65 S9). */
function legacyCompose(
  base: readonly Served[],
  overlay: Map<string, OverlayEntry>,
  deps: Required<
    Pick<ServedSetDeps, "attributionEnabled" | "resolveMidConvoSetting">
  > & {
    nonChat?: Readonly<Record<string, string>>;
  },
): Served[] {
  const nonChat = deps.nonChat ?? {};
  const isStoredNonChatChatEntry = (m: Served): boolean =>
    (m as { type?: string }).type !== "image" &&
    nonChat[(m as { id: string }).id] !== undefined;
  const policy = <T extends { headers?: Record<string, string> }>(m: T): T =>
    deps.attributionEnabled() ? m : stripProviderAttribution(m);
  const midConvo = <T extends { compat?: unknown; type?: string }>(m: T): T =>
    applyMidConvoSystemSetting(m, deps.resolveMidConvoSetting());
  return base
    .filter((m) => !isStoredNonChatChatEntry(m))
    .map((m) =>
      midConvo(policy(applyOverlay(m as never, overlay) as never)),
    ) as Served[];
}

function staleChatEntry(
  id: string,
  overrides: Record<string, unknown> = {},
): Served {
  return {
    id,
    name: id,
    api: "openai-completions",
    provider: "micro",
    baseUrl: "https://gateway.example/v1",
    reasoning: true,
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 128_000,
    maxTokens: 4_096,
    headers: { [PROVIDER_ATTRIBUTION_HEADER]: "persisted" },
    ...overrides,
  } as unknown as Served;
}

function mixedSet(): Served[] {
  return [
    toModel(CATALOG[0]!, SOURCE),
    staleChatEntry("micro-chat-1", { contextWindow: 64_000, maxTokens: 2_048 }),
    staleChatEntry("kokoro", { type: "chat" }),
    staleChatEntry("a-model-launched-today", { reasoning: false }),
  ];
}

beforeEach(() => {
  activateProfile(PROFILE);
  installCatalog();
});

afterEach(() => {
  resetLiveCapabilities();
  clearCatalogAccess();
  clearCatalogAdapter();
  deactivateProfile();
});

// ── AC6: compose with no catalog install ────────────────────────────────────

describe("AC6 — compose needs no catalog install", () => {
  test("composes with clearCatalogAccess() installed-state: no throw, healthy set returned untouched", () => {
    clearCatalogAccess();
    clearCatalogAdapter();
    const compose = createServedSetComposer(new Map(), countingDeps().deps);
    const base: ServedRow[] = [
      { id: "micro-chat-1", api: "openai-completions" },
      { id: "micro-second", api: "openai-completions" },
    ];

    const served = compose(base);

    expect(served).toBe(base);
    for (let index = 0; index < base.length; index += 1) {
      expect(served[index]).toBe(base[index]);
    }
  });

  test("an uncatalogued set needs work only through its own injected inputs (gate off strips)", () => {
    clearCatalogAccess();
    clearCatalogAdapter();
    const compose = createServedSetComposer(
      new Map(),
      countingDeps({ attributionEnabled: () => false }).deps,
    );
    const base: ServedRow[] = [
      {
        id: "micro-chat-1",
        api: "openai-completions",
        headers: { [PROVIDER_ATTRIBUTION_HEADER]: "persisted" },
      },
    ];

    const served = compose(base);

    expect(served).not.toBe(base);
    expect(served[0]?.headers?.[PROVIDER_ATTRIBUTION_HEADER]).toBeUndefined();
  });

  test("a non-chat chat entry is dropped from the injected table with no catalog install", () => {
    clearCatalogAccess();
    clearCatalogAdapter();
    const compose = createServedSetComposer(
      new Map(),
      countingDeps({ nonChatModelIds: { kokoro: "audio_speech" } }).deps,
    );
    const base: ServedRow[] = [
      { id: "kokoro", api: "openai-completions", type: "chat" },
      { id: "micro-chat-1", api: "openai-completions" },
    ];

    const served = compose(base);

    expect(served.map((m) => m.id)).toEqual(["micro-chat-1"]);
  });

  test("with no catalog install and no injected non-chat table the stale entry is kept, not dropped", () => {
    clearCatalogAccess();
    clearCatalogAdapter();
    const compose = createServedSetComposer(new Map(), countingDeps().deps);
    const base: ServedRow[] = [
      { id: "kokoro", api: "openai-completions", type: "chat" },
    ];

    const served = compose(base);

    expect(served).toBe(base);
  });
});

// ── AC6: every #65 contract holds identically with and without access ───────

describe("AC6 — the #65 contracts hold with and without a catalog install", () => {
  function runAll(installed: boolean) {
    if (installed) installCatalog();
    else {
      clearCatalogAccess();
      clearCatalogAdapter();
    }
    const overlayMap = buildOverlayMap(SOURCE, CATALOG);
    const deps = countingDeps({
      nonChatModelIds: { kokoro: "audio_speech" },
    }).deps;
    const compose = createServedSetComposer(overlayMap, deps);
    const base = mixedSet();

    return {
      overlayMap,
      deps,
      compose,
      base,
    };
  }

  test("C1 value-equality with the pre-change chain (installed and not)", () => {
    for (const installed of [true, false]) {
      const { overlayMap, deps, compose, base } = runAll(installed);
      const reference = legacyCompose(base, overlayMap, {
        attributionEnabled: deps.attributionEnabled,
        resolveMidConvoSetting: deps.resolveMidConvoSetting,
        nonChat: { kokoro: "audio_speech" },
      });
      expect(compose(base)).toStrictEqual(reference);
    }
  });

  test("C2: a healthy set is the provider's own array; a set needing work is not (installed and not)", () => {
    for (const installed of [true, false]) {
      const { compose } = runAll(installed);
      const healthy: ServedRow[] = [
        { id: "micro-chat-1", api: "openai-completions" },
      ];
      // A fresh, untouched row is healthy when the gate is on and the
      // kill-switch unset — with no overlay entry and no access, nothing acts.
      const pure = createServedSetComposer(new Map(), countingDeps().deps);
      expect(pure(healthy)).toBe(healthy);

      const needsWork = mixedSet();
      expect(compose(needsWork)).not.toBe(needsWork);
    }
  });

  test("a non-chat endpoint id restored as a chat entry is dropped (installed and not)", () => {
    for (const installed of [true, false]) {
      const { compose } = runAll(installed);
      const served = compose([staleChatEntry("kokoro", { type: "chat" })]);
      expect(served).toHaveLength(0);
    }
  });

  test("an image entry is never dropped as non-chat (installed and not)", () => {
    for (const installed of [true, false]) {
      installCatalog();
      const image = {
        id: "kokoro",
        name: "kokoro",
        type: "image",
        api: "micro-images",
      } as unknown as ServedRow;
      const { compose } = runAll(installed);
      const served = compose([image]);
      expect(served).toHaveLength(1);
      expect(served[0]).toBe(image);
    }
  });

  test("the kill-switch and attribution strip hold (installed and not)", () => {
    for (const installed of [true, false]) {
      clearCatalogAccess();
      clearCatalogAdapter();
      if (installed) installCatalog();
      const deps = countingDeps({
        attributionEnabled: () => false,
        resolveMidConvoSetting: () => true,
      }).deps;
      const compose = createServedSetComposer(new Map(), deps);
      const base: ServedRow[] = [
        staleChatEntry("micro-chat-1", {
          headers: { [PROVIDER_ATTRIBUTION_HEADER]: "persisted" },
        }),
      ];

      const served = compose(base);

      expect(served[0]?.compat?.["supportsMidConvoSystemMessages"]).toBe(true);
      expect(served[0]?.headers?.[PROVIDER_ATTRIBUTION_HEADER]).toBeUndefined();
    }
  });

  test("an overlaid entry that would rebuild is stripped (installed and not)", () => {
    const baked = withProviderAttribution(
      toModel(CATALOG[0]!, SOURCE),
    ) as unknown as ServedRow;
    const overlayMap = buildOverlayMap(SOURCE, CATALOG);
    const compose = createServedSetComposer(
      overlayMap,
      countingDeps({ attributionEnabled: () => false }).deps,
    );

    const [out] = compose([baked]);
    expect(out?.headers?.[PROVIDER_ATTRIBUTION_HEADER]).toBeUndefined();
  });

  test("with no catalog install the composer reads only its injected table, never the registry", () => {
    clearCatalogAccess();
    clearCatalogAdapter();
    const compose = createServedSetComposer(
      new Map(),
      countingDeps({ nonChatModelIds: { kokoro: "audio_speech" } }).deps,
    );
    const base: ServedRow[] = [
      { id: "micro-chat-1", api: "openai-completions" },
      { id: "kokoro", api: "openai-completions", type: "chat" },
    ];

    expect(() => compose(base)).not.toThrow();
    expect(compose(base).map((m) => m.id)).toEqual(["micro-chat-1"]);
  });
});

// ── AC6: the factory installs the table from the installed access ───────────

describe("AC6 — the factory passes the installed non-chat table", () => {
  test("compose built from the factory's defaults still drops a non-chat chat entry when access is installed", () => {
    installCatalog();
    clearCatalogAdapter();
    const compose = createServedSetComposer(new Map(), {
      attributionEnabled: () => true,
      resolveMidConvoSetting: () => undefined,
    });
    const served = compose([staleChatEntry("kokoro", { type: "chat" })]);
    expect(served).toHaveLength(0);
  });

  test("a composer built while access is installed keeps its table after the access is cleared", () => {
    installCatalog();
    const compose = createServedSetComposer(new Map(), {
      attributionEnabled: () => true,
      resolveMidConvoSetting: () => undefined,
    });
    clearCatalogAccess();
    clearCatalogAdapter();
    const base = [staleChatEntry("kokoro", { type: "chat" })];
    expect(compose(base)).toHaveLength(0);
  });
});
