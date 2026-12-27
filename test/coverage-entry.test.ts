/**
 * Coverage entry (P1, AC1 — unit 13, issue #25).
 *
 * `bunfig.toml` turns the coverage gate on at `lines = 0.55`; Bun's threshold
 * only measures files some suite actually imported, so a public module that
 * no suite reaches is invisible to the gate (the vacuous-gate gotcha, memory
 * `bunfig-coverage-gate-verified`).
 *
 * This suite is the loud import surface that makes the gate honest: every
 * public module of `./`, `./core`, `./pi` and `./pi-roam` is imported
 * dynamically here, plus the modules that only resolve lazily inside a call
 * (the mid-convo pi-ai seam and the two widget doors). A module that leaves
 * the tree, is renamed, or stops resolving turns this suite red instead of
 * silently dropping out of the coverage table.
 *
 * RED-first observable: the four entrypoints are imported from the paths the
 * package's `exports` map names; deleting or renaming a public module fails
 * the import pin for the entrypoint that re-exports it.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const SRC_DIR = join(REPO_ROOT, "src");
const CORE_DIR = join(SRC_DIR, "core");
const ROAM_DIR = join(SRC_DIR, "pi-roam");

/** The four published entrypoints, addressed exactly as `exports` maps them. */
const ENTRYPOINTS: readonly (readonly [string, string])[] = [
  ["./", join(SRC_DIR, "index.ts")],
  ["./core", join(SRC_DIR, "core", "index.ts")],
  ["./pi", join(SRC_DIR, "pi", "index.ts")],
  ["./pi-roam", join(SRC_DIR, "pi-roam", "index.ts")],
];

function modulesIn(dir: string, extension: RegExp): string[] {
  return readdirSync(dir)
    .filter((name) => extension.test(name))
    .sort();
}

const CORE_MODULES = modulesIn(CORE_DIR, /\.ts$/);
const PI_MODULES = modulesIn(join(SRC_DIR, "pi"), /\.ts$/);
const ROAM_MODULES = modulesIn(ROAM_DIR, /\.tsx?$/);

describe("coverage entry — the whole public surface imports (AC1)", () => {
  for (const [subpath, path] of ENTRYPOINTS) {
    test(`the ${subpath} entrypoint imports and exports names`, async () => {
      const namespace = (await import(path)) as Record<string, unknown>;
      expect(Object.keys(namespace).length).toBeGreaterThan(0);
    });
  }

  test("every core module imports (src/core/*.ts)", async () => {
    expect(CORE_MODULES.length).toBeGreaterThan(0);
    for (const name of CORE_MODULES) {
      await import(join(CORE_DIR, name));
    }
  });

  test("every pi adapter module imports (src/pi/*.ts)", async () => {
    expect(PI_MODULES.length).toBeGreaterThan(0);
    for (const name of PI_MODULES) {
      await import(join(SRC_DIR, "pi", name));
    }
  });

  test("every pi-roam module imports (src/pi-roam/*.ts,*.tsx)", async () => {
    expect(ROAM_MODULES.length).toBeGreaterThan(0);
    for (const name of ROAM_MODULES) {
      await import(join(ROAM_DIR, name));
    }
  });

  test("the lazy mid-convo set resolves through its seams", async () => {
    // mid-convo-system.ts lazily resolves pi-ai inside the repair branch;
    // importing the module here keeps it in the measured surface even when no
    // suite drives that branch (the vacuous-gate gotcha).
    const midConvo = await import(join(CORE_DIR, "mid-convo-system.ts"));
    expect(typeof midConvo.withMidConvoSystemGuard).toBe("function");

    const hostLazy = await import(join(CORE_DIR, "host-lazy.ts"));
    expect(typeof hostLazy.getAgentDir).toBe("function");

    const piAiLoader = await import(join(CORE_DIR, "pi-ai-loader.ts"));
    expect(typeof piAiLoader.resolveOpenAICompletionsApi).toBe("function");
  });

  test("the two widget doors resolve their lazy renderers", async () => {
    const gallery = await import(join(ROAM_DIR, "widget-gallery.ts"));
    const galleryModule = await gallery.loadWidgetGallery();
    expect(typeof galleryModule.FileCard).toBe("function");

    const answerFoot = await import(join(ROAM_DIR, "widget-contract.ts"));
    const answerFootModule = await answerFoot.loadAnswerFoot();
    expect(typeof answerFootModule.WidgetAnswerFoot).toBe("function");
  });

  test("the `./pi-roam` namespace names no host or React at module evaluation", async () => {
    // The u03 lazy-host shield: the namespace is server-safe, so importing it
    // here cannot pull a host package into the coverage table by accident.
    const roamEntry = ENTRYPOINTS[3]?.[1] ?? "";
    const namespace = (await import(roamEntry)) as Record<string, unknown>;
    expect(typeof namespace.defineRoamProviderPlugin).toBe("function");
    expect(typeof namespace.loadWidgetGallery).toBe("function");
  });
});
