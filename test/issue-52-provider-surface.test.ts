/**
 * Issue #52 contract (updated by issue #59): the canonical provider-agnostic
 * names of the shared core surface stay exported from BOTH published barrels
 * `./` and `./core`, and the module route stays `src/core/profile-config.ts`.
 *
 * Issue #59 purged the 18 deprecated aliases that #52 had kept; their removal
 * is pinned by `test/alias-removed.test.ts`. This suite keeps the canonical
 * half alive: the names consumers migrated to must not drift or disappear.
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

/** AC1 — the 12 canonical runtime names (the 5 types are pinned below). */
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

/** The legacy names #52 kept and #59 purged; none may reappear on a barrel. */
const PURGED_BY_59 = [
  "loadQdiv0Config",
  "parseQdiv0Config",
  "QDIV0_CONFIG_FILE",
  "withQdiv0PlatformFeatures",
  "registerQdiv0AutoRouter",
  "createNanCompatibleProvider",
  "fetchNanCompatibleModels",
  "NAN_COMPAT_API",
  "resolveNanApiKey",
  "resolveNanImageSize",
  "validateNanImageSize",
  "parseNanCliVersion",
  "isGenericNanBadRequest",
] as const;

describe("issue #52/#59 — canonical provider-agnostic names on both barrels", () => {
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

  for (const [namespace, barrel] of BARRELS) {
    test(`${namespace} carries none of the purged #59 aliases`, () => {
      const stillExported = PURGED_BY_59.filter((name) =>
        Object.hasOwn(barrel, name),
      );
      expect(stillExported).toEqual([]);
    });
  }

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

describe("issue #52/#59 — provider-agnostic module route", () => {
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
