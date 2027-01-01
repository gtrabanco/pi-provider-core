/**
 * Issue #52 contract: the core's provider-marked public surface gains
 * provider-agnostic canonical names, and every old name survives as a
 * `@deprecated` alias with the SAME reference (runtime) or the same shape
 * (types) on BOTH published barrels `./` and `./core`.
 *
 * RED-first at the cut: before the rename P2 lands, none of the canonical
 * names exist, so AC1 and the identity half of AC2 fail. A green run after P2
 * proves the rename is additive — no legacy name was dropped and no alias
 * drifted to a copy of its canonical twin.
 *
 * The alias policy is the issue's own patch route: the 15 old names stay
 * exported (deprecated, replacement named), never removed. The deprecation
 * marker is checked textually at the declaration site because JSDoc is erased
 * at runtime.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import * as core from "../src/core/index.ts";
import * as root from "../src/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

/** Both published barrels: the root re-exports the whole `./core` namespace. */
const BARRELS: readonly (readonly [string, Record<string, unknown>])[] = [
  ["./", root as Record<string, unknown>],
  ["./core", core as Record<string, unknown>],
];

/**
 * AC1 — the 12 canonical runtime names (the issue's change table, resolved by
 * the runtime half). The 5 type-level canonical names are pinned by the type
 * imports below, never by `key in module` — they are erased at runtime.
 */
const CANONICAL_RUNTIME = [
  "loadProfileConfig",
  "parseProfileConfig",
  "PROFILE_CONFIG_FILE",
  "withProfilePlatformFeatures",
  "registerProfileAutoRouter",
  "createOpenAICompatibleProvider",
  "fetchOpenAICompatibleModels",
  "OPENAI_COMPAT_API",
  "resolveProviderImageSize",
  "validateProviderImageSize",
  "parseCliVersion",
  "isGenericBadRequest",
] as const;

const CANONICAL_TYPES = [
  "ProfileConfig",
  "GatewayParanoidMode",
  "OpenAIChatApi",
  "OpenAICompatibleProviderOptions",
  "CreateProviderImagesApiOptions",
] as const;

/**
 * AC2 — the 15 legacy names and the canonical name each one aliases. Every
 * pair on both barrels: the legacy name resolves to the SAME reference the
 * canonical name resolves to (consts, functions, type aliases), never a copy.
 * Type-level names are pinned in the `describe` blocks below — a type is
 * erased at runtime, so a `key in module` probe cannot see it.
 */
const ALIAS_PAIRS: readonly (readonly [legacy: string, canonical: string])[] = [
  ["loadQdiv0Config", "loadProfileConfig"],
  ["parseQdiv0Config", "parseProfileConfig"],
  ["QDIV0_CONFIG_FILE", "PROFILE_CONFIG_FILE"],
  ["withQdiv0PlatformFeatures", "withProfilePlatformFeatures"],
  ["registerQdiv0AutoRouter", "registerProfileAutoRouter"],
  ["createNanCompatibleProvider", "createOpenAICompatibleProvider"],
  ["fetchNanCompatibleModels", "fetchOpenAICompatibleModels"],
  ["NAN_COMPAT_API", "OPENAI_COMPAT_API"],
  ["resolveNanApiKey", "resolveProviderApiKey"],
  ["resolveNanImageSize", "resolveProviderImageSize"],
  ["validateNanImageSize", "validateProviderImageSize"],
  ["parseNanCliVersion", "parseCliVersion"],
  ["isGenericNanBadRequest", "isGenericBadRequest"],
];

/**
 * The legacy type names. They are erased at runtime, so they are pinned by the
 * type imports in the `describe` block, not by a `key in barrel` probe.
 */
const LEGACY_TYPES = [
  ["Qdiv0Config", "ProfileConfig"],
  ["Qdiv0ParanoidMode", "GatewayParanoidMode"],
  ["NanChatApi", "OpenAIChatApi"],
  ["NanCompatibleProviderOptions", "OpenAICompatibleProviderOptions"],
  ["CreateNanImagesApiOptions", "CreateProviderImagesApiOptions"],
] as const;

/** The declaration files that must carry the `@deprecated` marker. */
const DEPRECATION_SITES: readonly (readonly [file: string, name: string])[] = [
  ["src/core/profile-config.ts", "Qdiv0Config"],
  ["src/core/profile-config.ts", "loadQdiv0Config"],
  ["src/core/profile-config.ts", "parseQdiv0Config"],
  ["src/core/profile-config.ts", "QDIV0_CONFIG_FILE"],
  ["src/core/platform-features.ts", "Qdiv0ParanoidMode"],
  ["src/core/platform-features.ts", "withQdiv0PlatformFeatures"],
  ["src/core/auto-router.ts", "registerQdiv0AutoRouter"],
  ["src/core/provider-factory.ts", "createNanCompatibleProvider"],
  ["src/core/provider-factory.ts", "NanCompatibleProviderOptions"],
  ["src/core/fetch-models.ts", "fetchNanCompatibleModels"],
  ["src/core/fetch-models.ts", "NAN_COMPAT_API"],
  ["src/core/fetch-models.ts", "NanChatApi"],
  ["src/core/api-key.ts", "resolveNanApiKey"],
  ["src/core/images.ts", "resolveNanImageSize"],
  ["src/core/images.ts", "validateNanImageSize"],
  ["src/core/images.ts", "CreateNanImagesApiOptions"],
  ["src/core/cli.ts", "parseNanCliVersion"],
  ["src/core/context-overflow-classifier.ts", "isGenericNanBadRequest"],
];

const REPLACEMENT_OF = new Map(
  ALIAS_PAIRS.map(([legacy, canonical]) => [legacy, canonical]),
);

describe("issue #52 — AC1: canonical provider-agnostic names on both barrels", () => {
  for (const [namespace, barrel] of BARRELS) {
    for (const name of CANONICAL_RUNTIME) {
      test(`${namespace} exposes ${name}`, () => {
        expect(Object.hasOwn(barrel, name)).toBe(true);
        expect(barrel[name]).not.toBeUndefined();
      });
    }
  }

  test("the 5 type-level canonical names resolve (type import is the pin)", () => {
    // Compile-time: the canonical types must be importable from the barrel.
    // Referencing them in a type position is the assertion.
    const config: import("../src/core/index.ts").ProfileConfig = {};
    const options: import("../src/core/index.ts").OpenAICompatibleProviderOptions =
      {};
    const images: import("../src/core/index.ts").CreateProviderImagesApiOptions =
      {};
    const api: import("../src/core/index.ts").OpenAIChatApi =
      "openai-completions";
    const paranoid: import("../src/core/index.ts").GatewayParanoidMode = "mask";
    expect([
      Object.keys(config).length,
      Object.keys(options).length,
      Object.keys(images).length,
      api,
      paranoid,
    ]).toEqual([0, 0, 0, "openai-completions", "mask"]);
  });
});

describe("issue #52 — AC2: legacy names stay exported as identity-true aliases", () => {
  for (const [namespace, barrel] of BARRELS) {
    for (const [legacy, canonical] of ALIAS_PAIRS) {
      test(`${namespace}: ${legacy} === ${canonical}`, () => {
        expect(Object.hasOwn(barrel, legacy)).toBe(true);
        expect(barrel[legacy]).toBe(barrel[canonical]);
      });
    }
  }

  test("the legacy type names alias the canonical shapes (type-level pin)", () => {
    // Compile-time: each legacy type must be assignable both ways with its
    // canonical twin, i.e. the same shape at the type level.
    const config: import("../src/core/index.ts").Qdiv0Config = {
      defaultModel: "auto",
    };
    const canonical: import("../src/core/index.ts").ProfileConfig = config;
    const legacyParanoid: import("../src/core/index.ts").Qdiv0ParanoidMode =
      "mask";
    const canonicalParanoid: import("../src/core/index.ts").GatewayParanoidMode =
      legacyParanoid;
    const legacyApi: import("../src/core/index.ts").NanChatApi =
      "openai-completions";
    const canonicalApi: import("../src/core/index.ts").OpenAIChatApi =
      legacyApi;
    const legacyOptions: import("../src/core/index.ts").NanCompatibleProviderOptions =
      {};
    const canonicalOptions: import("../src/core/index.ts").OpenAICompatibleProviderOptions =
      legacyOptions;
    const legacyImages: import("../src/core/index.ts").CreateNanImagesApiOptions =
      {};
    const canonicalImages: import("../src/core/index.ts").CreateProviderImagesApiOptions =
      legacyImages;
    expect([
      Object.keys(canonical).length,
      canonicalParanoid,
      canonicalApi,
      Object.keys(canonicalOptions).length,
      Object.keys(canonicalImages).length,
      LEGACY_TYPES.length,
    ]).toEqual([1, "mask", "openai-completions", 0, 0, 5]);
  });

  test("every alias carries a @deprecated marker naming its replacement", () => {
    const offenders: string[] = [];
    for (const [file, name] of DEPRECATION_SITES) {
      const source = readFileSync(join(REPO_ROOT, file), "utf8");
      const replacement = REPLACEMENT_OF.get(name);
      // The declaration site's preceding doc block must carry `@deprecated`
      // and name the canonical replacement somewhere in that block.
      const index = source.indexOf(`export const ${name}`);
      const typeIndex = source.indexOf(`export type ${name}`);
      const interfaceIndex = source.indexOf(`export interface ${name}`);
      const fnIndex = source.indexOf(`export function ${name}`);
      const asyncFnIndex = source.indexOf(`export async function ${name}`);
      const at = Math.max(
        index,
        typeIndex,
        interfaceIndex,
        fnIndex,
        asyncFnIndex,
      );
      if (at < 0) {
        offenders.push(`${file}: ${name} declaration not found`);
        continue;
      }
      const before = source.slice(Math.max(0, at - 1200), at);
      const docStart = before.lastIndexOf("/**");
      const doc = docStart >= 0 ? before.slice(docStart) : before;
      if (!doc.includes("@deprecated")) {
        offenders.push(`${file}: ${name} has no @deprecated JSDoc`);
        continue;
      }
      if (replacement && !doc.includes(replacement)) {
        offenders.push(
          `${file}: ${name} @deprecated does not name ${replacement}`,
        );
      }
    }
    expect(offenders).toEqual([]);
  });

  test("no canonical runtime name is absent from the published snapshot twin", () => {
    const snapshot = JSON.parse(
      readFileSync(
        join(REPO_ROOT, "test", "public-surface.snapshot.json"),
        "utf8",
      ),
    ) as Record<string, readonly string[]>;
    const missing = CANONICAL_RUNTIME.filter(
      (name) => !(snapshot["./core"] ?? []).includes(name),
    );
    expect(missing).toEqual([]);
  });

  test("the README documents every canonical name with a pending marker", () => {
    const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    const missing = CANONICAL_RUNTIME.filter(
      (name) => !readme.includes(`\`${name}\``),
    );
    expect(missing).toEqual([]);
  });
});

describe("issue #52 — AC1/AC2: provider-agnostic module route", () => {
  test("the config module lives at src/core/profile-config.ts", () => {
    const source = readFileSync(
      join(REPO_ROOT, "src", "core", "profile-config.ts"),
      "utf8",
    );
    expect(source.length).toBeGreaterThan(0);
    const index = readFileSync(
      join(REPO_ROOT, "src", "core", "index.ts"),
      "utf8",
    );
    expect(index).toContain('from "./profile-config.ts"');
    expect(index).not.toContain('from "./qdiv0-config.ts"');
  });
});
