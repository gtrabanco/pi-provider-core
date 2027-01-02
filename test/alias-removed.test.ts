/**
 * Issue #59 contract: the 19 deprecated vendor-marked aliases (18
 * `@deprecated` names + the `NAN_IMAGE_API` re-export) are purged from the
 * published surface. The suite is RED-first at the cut and turns green only
 * when the removal lands, the README carries the Removed table, the snapshot
 * drops the runtime names, and the doc-sweeps seam list drops the qdiv0
 * aliases.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import * as core from "../src/index.ts";
import * as pi from "../src/pi/index.ts";
import * as piRoam from "../src/pi-roam/index.ts";
import * as coreNamespace from "../src/core/index.ts";
import type * as CoreNs from "../src/core/index.ts";
import type * as RootNs from "../src/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

/** The issue #59 inventory, with the canonical replacement that stays. */
const REMOVED: readonly {
  readonly name: string;
  readonly canonical: string;
  readonly runtime: boolean;
}[] = [
  {
    name: "resolveNanApiKey",
    canonical: "resolveProviderApiKey",
    runtime: true,
  },
  {
    name: "isGenericNanBadRequest",
    canonical: "isGenericBadRequest",
    runtime: true,
  },
  { name: "parseNanCliVersion", canonical: "parseCliVersion", runtime: true },
  { name: "NAN_COMPAT_API", canonical: "OPENAI_COMPAT_API", runtime: true },
  {
    name: "NanChatApi",
    canonical: "OpenAIChatApi",
    runtime: false,
  },
  {
    name: "fetchNanCompatibleModels",
    canonical: "fetchOpenAICompatibleModels",
    runtime: true,
  },
  {
    name: "validateNanImageSize",
    canonical: "validateProviderImageSize",
    runtime: true,
  },
  {
    name: "resolveNanImageSize",
    canonical: "resolveProviderImageSize",
    runtime: true,
  },
  {
    name: "CreateNanImagesApiOptions",
    canonical: "CreateProviderImagesApiOptions",
    runtime: false,
  },
  {
    name: "Qdiv0ParanoidMode",
    canonical: "GatewayParanoidMode",
    runtime: false,
  },
  {
    name: "withQdiv0PlatformFeatures",
    canonical: "withProfilePlatformFeatures",
    runtime: true,
  },
  { name: "Qdiv0Config", canonical: "ProfileConfig", runtime: false },
  {
    name: "QDIV0_CONFIG_FILE",
    canonical: "PROFILE_CONFIG_FILE",
    runtime: true,
  },
  {
    name: "parseQdiv0Config",
    canonical: "parseProfileConfig",
    runtime: true,
  },
  {
    name: "loadQdiv0Config",
    canonical: "loadProfileConfig",
    runtime: true,
  },
  {
    name: "NanCompatibleProviderOptions",
    canonical: "OpenAICompatibleProviderOptions",
    runtime: false,
  },
  {
    name: "createNanCompatibleProvider",
    canonical: "createOpenAICompatibleProvider",
    runtime: true,
  },
  {
    name: "registerQdiv0AutoRouter",
    canonical: "registerProfileAutoRouter",
    runtime: true,
  },
  {
    name: "NAN_IMAGE_API",
    canonical: "imageApiId()",
    runtime: true,
  },
] as const;

const RUNTIME_NAMES = REMOVED.filter((row) => row.runtime).map(
  (row) => row.name,
);
const QDIV0_ALIASES = [
  "loadQdiv0Config",
  "parseQdiv0Config",
  "Qdiv0Config",
  "Qdiv0ParanoidMode",
  "withQdiv0PlatformFeatures",
  "registerQdiv0AutoRouter",
  "QDIV0_CONFIG_FILE",
] as const;

const NAMESPACES: readonly (readonly [string, Record<string, unknown>])[] = [
  ["./", core as Record<string, unknown>],
  ["./core", coreNamespace as Record<string, unknown>],
  ["./pi", pi as Record<string, unknown>],
  ["./pi-roam", piRoam as Record<string, unknown>],
];

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...sourceFiles(full));
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) files.push(full);
  }
  return files;
}

// Compile-time pins: every removed type must fail to resolve from both
// published barrels. `bun check` rejects an unused directive when the name
// is still exported, so these are real negative type assertions.
// @ts-expect-error — Qdiv0Config is purged by issue #59
type RemovedCoreConfig = CoreNs.Qdiv0Config;
// @ts-expect-error — Qdiv0Config is purged by issue #59
type RemovedRootConfig = RootNs.Qdiv0Config;
// @ts-expect-error — Qdiv0ParanoidMode is purged by issue #59
type RemovedCoreParanoid = CoreNs.Qdiv0ParanoidMode;
// @ts-expect-error — Qdiv0ParanoidMode is purged by issue #59
type RemovedRootParanoid = RootNs.Qdiv0ParanoidMode;
// @ts-expect-error — NanChatApi is purged by issue #59
type RemovedCoreChatApi = CoreNs.NanChatApi;
// @ts-expect-error — NanChatApi is purged by issue #59
type RemovedRootChatApi = RootNs.NanChatApi;
// @ts-expect-error — NanCompatibleProviderOptions is purged by issue #59
type RemovedCoreOptions = CoreNs.NanCompatibleProviderOptions;
// @ts-expect-error — NanCompatibleProviderOptions is purged by issue #59
type RemovedRootOptions = RootNs.NanCompatibleProviderOptions;
// @ts-expect-error — CreateNanImagesApiOptions is purged by issue #59
type RemovedCoreImagesOptions = CoreNs.CreateNanImagesApiOptions;
// @ts-expect-error — CreateNanImagesApiOptions is purged by issue #59
type RemovedRootImagesOptions = RootNs.CreateNanImagesApiOptions;

describe("issue #59 — the 19 purged names are gone from the published surface", () => {
  for (const [namespace, barrel] of NAMESPACES) {
    for (const name of RUNTIME_NAMES) {
      test(`${namespace} no longer exports ${name}`, () => {
        expect(Object.hasOwn(barrel, name)).toBe(false);
        expect(barrel[name]).toBeUndefined();
      });
    }
  }

  test("src/ carries zero occurrences of the 19 purged names", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(join(REPO_ROOT, "src"))) {
      const source = readFileSync(file, "utf8");
      for (const { name } of REMOVED) {
        if (source.includes(name)) {
          offenders.push(`${file.slice(REPO_ROOT.length + 1)}: ${name}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the snapshot dropped every purged runtime name on ./ and ./core (469 → 455)", () => {
    const snapshot = JSON.parse(
      readFileSync(
        join(REPO_ROOT, "test", "public-surface.snapshot.json"),
        "utf8",
      ),
    ) as Record<string, readonly string[]>;
    expect(snapshot["./"]).toHaveLength(455);
    expect(snapshot["./core"]).toHaveLength(455);
    for (const namespace of ["./", "./core"]) {
      const names = snapshot[namespace] ?? [];
      const stillListed = RUNTIME_NAMES.filter((name) => names.includes(name));
      expect(stillListed).toEqual([]);
    }
  });

  test("README carries the Removed table with all 19 migrations", () => {
    const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    const start = readme.indexOf("\n## Removed\n");
    expect(start).toBeGreaterThanOrEqual(0);
    const tail = readme.slice(start + 1);
    const next = tail.indexOf("\n## ", 4);
    const section = next === -1 ? tail : tail.slice(0, next);
    for (const { name, canonical } of REMOVED) {
      expect(section).toContain(`\`${name}\``);
      expect(section).toContain(`\`${canonical}\``);
    }
    expect(
      section.split("**Removed in: pending**").length - 1,
    ).toBeGreaterThanOrEqual(19);
  });

  test("tools/doc-sweeps.ts dropped the 7 qdiv0 aliases from SEAM_IDENTIFIERS", () => {
    const source = readFileSync(
      join(REPO_ROOT, "tools", "doc-sweeps.ts"),
      "utf8",
    );
    const stillListed = QDIV0_ALIASES.filter((name) => source.includes(name));
    expect(stillListed).toEqual([]);
  });
});
