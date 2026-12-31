import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { providerAttributionHeaderValue } from "../src/core/attribution.ts";
import { setCatalogMeta } from "../src/core/catalog-meta.ts";
import { buildDebugReport, packageVersion } from "../src/core/debug-report.ts";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import { MANIFEST_VERSION, bundledVersionProbe } from "./helpers/index.ts";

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

describe("provider package version", () => {
  test("the header carries the profile's packageVersion", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    expect(bundle.providerAttributionHeaderValue()).toBe(
      "pi-micro-provider@9.8.7",
    );
  });

  test("a scoped package name drops the scope glyph with the profile version", async () => {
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

  test("packageVersion is trimmed and a blank one counts as unset", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile({ ...PROFILE, packageVersion: "  9.8.7  " });
    expect(bundle.packageVersion()).toBe("9.8.7");
    bundle.activateProfile({ ...PROFILE, packageVersion: "   " });
    expect(bundle.packageVersion()).toBe(MANIFEST_VERSION);
  });

  test("the debug report versions.provider carries the profile's packageVersion", async () => {
    activateProfile({ ...PROFILE, packageVersion: "9.8.7" });
    const report = await buildDebugReport({ agentDir: scratch });
    expect(report.metadata.versions).toMatchObject({ provider: "9.8.7" });
  });
});

describe("package version fallback", () => {
  test("the header is omitted when no version can be read", () => {
    expect(providerAttributionHeaderValue()).toBeUndefined();
  });

  test("packageVersion() falls back to the core manifest version", async () => {
    const bundle = await bundledVersionProbe();
    bundle.activateProfile(PROFILE);
    expect(bundle.packageVersion()).toBe(MANIFEST_VERSION);
  });

  test("the debug report keeps the core fallback", async () => {
    const report = await buildDebugReport({ agentDir: scratch });
    expect(report.metadata.versions).toMatchObject({ provider: "unknown" });
  });

  test("packageVersion() works with no active profile", () => {
    deactivateProfile();
    expect(packageVersion()).toBe("unknown");
  });
});
