/**
 * Issue #49 — a provider package reports its own version.
 *
 * `CoreProfile.packageVersion` replaces the core `package.json` version in
 * both places that report the provider version:
 *   - the `X-Pi-Provider` header value (`providerAttributionHeaderValue`);
 *   - `packageVersion()`, which feeds `versions.provider` in the debug report
 *     and the client version in `--report` feedback drafts.
 *
 * Without `packageVersion` every output keeps today's fallback: the core
 * manifest version where it is readable (the built bundle), `unknown` in
 * source mode.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setCatalogMeta } from "../src/core/catalog-meta.ts";
import { buildDebugReport, packageVersion } from "../src/core/debug-report.ts";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const MANIFEST_VERSION = (
  JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf-8")) as {
    version: string;
  }
).version;

const PROFILE: CoreProfile = {
  id: "micro",
  name: "Micro",
  envPrefix: "MICRO",
  sidecarPrefix: "micro",
  logTag: "[pi-micro-provider]",
  settingsFile: "micro-provider.json",
  packageName: "pi-micro-provider",
  defaultBaseUrl: "https://gateway.example/v1",
  signals: {},
};

let scratch: string;

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogMeta({ source: "test", fetchedAt: null, modelCount: 1 });
  scratch = mkdtempSync(join(tmpdir(), "issue-49-provider-version-"));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
  deactivateProfile();
});

/**
 * The source-mode fallback never sees the core manifest (`src/package.json`
 * is absent), so the real fallback is probed from a small bundle beside a
 * copied manifest, the same technique issue #41 uses for the header.
 */
interface VersionBundle {
  activateProfile: (profile: CoreProfile) => void;
  providerAttributionHeaderValue: () => string | undefined;
  packageVersion: () => string;
}

let probeBundle: Promise<VersionBundle> | undefined;

function bundledVersionProbe(): Promise<VersionBundle> {
  if (!probeBundle) {
    probeBundle = (async () => {
      const root = mkdtempSync(join(tmpdir(), "issue-49-version-bundle-"));
      const outdir = join(root, "dist");
      mkdirSync(outdir);
      writeFileSync(
        join(root, "package.json"),
        readFileSync(join(REPO_ROOT, "package.json")),
      );
      const entry = join(root, "probe-entry.ts");
      await Bun.write(
        entry,
        [
          `export { activateProfile } from ${JSON.stringify(join(REPO_ROOT, "src", "core", "profile.ts"))};`,
          `export { providerAttributionHeaderValue } from ${JSON.stringify(join(REPO_ROOT, "src", "core", "attribution.ts"))};`,
          `export { packageVersion } from ${JSON.stringify(join(REPO_ROOT, "src", "core", "debug-report.ts"))};`,
        ].join("\n"),
      );
      const built = await Bun.build({
        entrypoints: [entry],
        outdir,
        target: "bun",
      });
      expect(built.success).toBe(true);
      process.on("exit", () => rmSync(root, { recursive: true, force: true }));
      return (await import(built.outputs[0]!.path)) as VersionBundle;
    })();
  }
  return probeBundle;
}

describe("R1/R2 — a profile with packageVersion reports its own version", () => {
  test("the header carries the profile's packageVersion", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    expect(bundle.providerAttributionHeaderValue()).toBe(
      "pi-micro-provider@9.8.7",
    );
  });

  test("a scoped package name keeps drop-the-scope formatting with the profile version", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile({
      ...PROFILE,
      packageName: "@gtrabanco/pi-nan-provider",
      packageVersion: "9.8.7",
    });
    expect(bundle.providerAttributionHeaderValue()).toBe(
      "gtrabanco/pi-nan-provider@9.8.7",
    );
  });

  test("packageVersion() answers the profile's packageVersion", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    expect(bundle.packageVersion()).toBe("9.8.7");
  });

  test("packageVersion() in source mode answers the profile's packageVersion", () => {
    activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    expect(packageVersion()).toBe("9.8.7");
  });

  test("debug report versions.provider carries the profile's packageVersion", async () => {
    activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    const report = await buildDebugReport({ agentDir: scratch });
    expect(report.metadata.versions).toMatchObject({ provider: "9.8.7" });
  });
});

describe("R3 — without packageVersion the fallback is unchanged", () => {
  test("the header falls back to the core manifest version", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile(PROFILE);
    expect(bundle.providerAttributionHeaderValue()).toBe(
      `pi-micro-provider@${MANIFEST_VERSION}`,
    );
  });

  test("packageVersion() falls back to the core manifest version", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile(PROFILE);
    expect(bundle.packageVersion()).toBe(MANIFEST_VERSION);
  });

  test("debug report versions.provider keeps the core fallback", async () => {
    const report = await buildDebugReport({ agentDir: scratch });
    expect(report.metadata.versions).toMatchObject({
      provider: packageVersion(),
    });
  });

  test("packageVersion() without an active profile keeps the core fallback", () => {
    deactivateProfile();
    expect(packageVersion()).toBe("unknown");
  });
});
