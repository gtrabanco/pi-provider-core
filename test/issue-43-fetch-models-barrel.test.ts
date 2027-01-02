/**
 * Issue #43 contract: the published core barrel must expose every runtime
 * symbol `src/core/fetch-models.ts` declares (and the curated catalog-export
 * facade must carry the full fetch-models surface except the registry
 * passthrough collisions owned by catalog-registry).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as core from "../src/core/index.ts";
import * as root from "../src/index.ts";
import * as catalogExport from "../src/core/catalog-export.ts";
import * as fetchModels from "../src/core/fetch-models.ts";
import type {
  CatalogSource,
  FetchModelsOptions,
  GeneratedModelEntry,
  LiveModelCapabilities,
  LiveModelListOptions,
  MergedCatalog,
  Model,
  OpenAIChatApi,
  OverlayEntry,
  ResolvedCatalog,
} from "../src/core/index.ts";
import type * as RootTypes from "../src/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

/**
 * The 17 names the issue measured absent from the 1.12.1 published barrel that
 * survive the issue #59 purge (NAN_COMPAT_API and fetchNanCompatibleModels were
 * removed as deprecated vendor-marked aliases).
 */
const ISSUE_ABSENT = [
  "UNKNOWN_MODEL_LIMITS",
  "DEDICATED_MODEL_PREFIX",
  "NON_CHAT_MODEL_IDS",
  "isCatalogCurrent",
  "NON_CHAT_MODES",
  "measuredPinFor",
  "listLiveModels",
  "listLiveModelIds",
  "setLiveCapabilities",
  "resetLiveCapabilities",
  "chatCompletionsToolsFor",
  "catalogToolPolicyPins",
  "catalogToolPolicyNeverOnChatPins",
  "applyLiveCapabilities",
  "mergeLiveWithGenerated",
  "buildGeneratedCatalogMap",
  "generatedCatalogMap",
] as const;

/** Names the barrel deliberately keeps from catalog-registry/catalog-access. */
const REGISTRY_PASSTHROUGHS = new Set([
  "chatCompletionsToolPolicyFor",
  "isDedicatedModelId",
  "responsesTwinBaseId",
]);

type Namespace = Record<string, unknown>;

describe("fetch-models barrel surface (#43)", () => {
  test("the 17 surviving issue-listed names resolve on the core and root barrels", () => {
    const missingCore = ISSUE_ABSENT.filter(
      (name) => typeof (core as Namespace)[name] === "undefined",
    );
    expect(missingCore).toEqual([]);
    const missingRoot = ISSUE_ABSENT.filter(
      (name) => typeof (root as Namespace)[name] === "undefined",
    );
    expect(missingRoot).toEqual([]);
  });

  test("all 31 fetch-models runtime exports are present on the core barrel", () => {
    const names = Object.keys(fetchModels);
    expect(names).toHaveLength(31);
    const missing = names.filter(
      (name) => typeof (core as Namespace)[name] === "undefined",
    );
    expect(missing).toEqual([]);
  });

  test("catalog-export publishes the complete fetch-models facade minus the registry passthroughs", () => {
    const expected = Object.keys(fetchModels)
      .filter((name) => !REGISTRY_PASSTHROUGHS.has(name))
      .sort();
    expect(Object.keys(catalogExport).sort()).toEqual(expected);
  });

  test("the root barrel re-exports the core namespace", () => {
    expect(Object.keys(root).sort()).toEqual(Object.keys(core).sort());
  });

  test("the package exports map still publishes only the four namespaces", () => {
    const manifest = JSON.parse(
      readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
    ) as { exports: Record<string, unknown> };
    expect(Object.keys(manifest.exports).sort()).toEqual([
      ".",
      "./core",
      "./pi",
      "./pi-roam",
    ]);
  });

  test("public fetch-models types stay exported from the core and root barrels", () => {
    // Compile-time pin: the type-only imports above MUST resolve from the
    // barrels; this function body only makes the row visible at runtime.
    const kinds: readonly string[] = [
      "CatalogSource",
      "FetchModelsOptions",
      "GeneratedModelEntry",
      "LiveModelCapabilities",
      "LiveModelListOptions",
      "MergedCatalog",
      "Model",
      "OpenAIChatApi",
      "OverlayEntry",
      "ResolvedCatalog",
    ];
    expect(kinds.length).toBeGreaterThan(0);
  });
});
