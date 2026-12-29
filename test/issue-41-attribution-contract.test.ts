/**
 * Attribution contract (issue #41, deviations 2 and 3).
 *
 * The NaN vendor layer carries two repairs of pi-provider-core's attribution
 * seam (`pi-nan-provider/src/nan-attribution.ts`, D-138-03 rows 1–2), each with
 * a self-delete clause: once the core ships the published contract the repair
 * deletes itself. This suite pins that contract.
 *
 *   AC2 — the opt-out is the full profile env family, never the bare suffix:
 *         `<PREFIX>_NO_ATTRIBUTION` → profile aliases → `PI_CORE_NO_ATTRIBUTION`,
 *         with the bare `NO_ATTRIBUTION` name kept as a documented alias (the
 *         old core read). `resolveProviderAttributionEnabled` still honours the
 *         legacy `enableInstallTelemetry: false` after the opt-out.
 *   AC3 — the header value is `<identity>@<version>` where identity is the
 *         profile's package name without the leading npm scope glyph:
 *         `gtrabanco/pi-nan-provider@<version>` (vendor README rows 106/169).
 *
 * Written RED-first: at the base commit `providerAttributionOptedOut` reads the
 * bare suffix only and `providerAttributionHeaderValue` keeps the leading `@`.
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
import {
  PROVIDER_ATTRIBUTION_HEADER,
  configureProviderAttribution,
  providerAttributionEnabled,
  providerAttributionOptedOut,
  resolveProviderAttributionEnabled,
  withProviderAttribution,
} from "../src/core/attribution.ts";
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

const NAN: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[pi-nan-provider]",
  settingsFile: "nan-provider.json",
  packageName: "@gtrabanco/pi-nan-provider",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {
    genericBadRequest: "Invalid request. Check your request parameters.",
    coldCacheCeilingTokens: 200_000,
    truncationMarker: "nan_truncation",
  },
};

const QDIV0: CoreProfile = {
  id: "qdiv0",
  name: "QDivZero",
  envPrefix: "QDIV0",
  sidecarPrefix: "qdiv0",
  logTag: "[pi-qdiv0-unlimited]",
  settingsFile: "qdiv0-provider.json",
  packageName: "pi-qdiv0-unlimited",
  defaultBaseUrl: "https://api.qdiv0.com/v1",
  signals: {},
};

/** The opt-out key names on the nan profile: historical, alias, generic core. */
function clearOptOutEnv(): void {
  for (const name of [
    "NAN_NO_ATTRIBUTION",
    "NO_ATTRIBUTION",
    "PI_CORE_NO_ATTRIBUTION",
  ]) {
    delete process.env[name];
  }
}

beforeEach(() => {
  activateProfile(NAN);
  clearOptOutEnv();
});

afterEach(() => {
  clearOptOutEnv();
  deactivateProfile();
  configureProviderAttribution(() => true);
});

describe("AC2 — opt-out resolves the profile env family", () => {
  test("NAN_NO_ATTRIBUTION opts out on the nan profile", () => {
    expect(providerAttributionOptedOut({ NAN_NO_ATTRIBUTION: "1" })).toBe(true);
  });

  test("any truthy token opts out (true / yes / on, case-insensitive, padded)", () => {
    for (const token of ["1", "true", "TRUE", "yes", "Yes", "on", " on "]) {
      expect(providerAttributionOptedOut({ NAN_NO_ATTRIBUTION: token })).toBe(
        true,
      );
    }
  });

  test("falsy or empty tokens leave attribution on", () => {
    for (const token of ["", "0", "false", "no", "off", "  "]) {
      expect(providerAttributionOptedOut({ NAN_NO_ATTRIBUTION: token })).toBe(
        false,
      );
    }
  });

  test("the bare NO_ATTRIBUTION suffix stays a documented alias", () => {
    expect(providerAttributionOptedOut({ NO_ATTRIBUTION: "1" })).toBe(true);
  });

  test("PI_CORE_NO_ATTRIBUTION resolves when no prefixed name is set", () => {
    expect(providerAttributionOptedOut({ PI_CORE_NO_ATTRIBUTION: "1" })).toBe(
      true,
    );
  });

  test("provider-historical wins over the generic core knob", () => {
    expect(
      providerAttributionOptedOut({
        NAN_NO_ATTRIBUTION: "0",
        PI_CORE_NO_ATTRIBUTION: "1",
      }),
    ).toBe(false);
    expect(
      providerAttributionOptedOut({
        NAN_NO_ATTRIBUTION: "1",
        PI_CORE_NO_ATTRIBUTION: "0",
      }),
    ).toBe(true);
  });

  test("the family follows the active profile, never a hard-coded prefix", () => {
    activateProfile(QDIV0);
    expect(providerAttributionOptedOut({ QDIV0_NO_ATTRIBUTION: "1" })).toBe(
      true,
    );
    expect(providerAttributionOptedOut({ NAN_NO_ATTRIBUTION: "1" })).toBe(
      false,
    );
  });

  test("process.env is the default environment", () => {
    expect(providerAttributionOptedOut()).toBe(false);
    process.env["NAN_NO_ATTRIBUTION"] = "true";
    expect(providerAttributionOptedOut()).toBe(true);
    clearOptOutEnv();
    expect(providerAttributionOptedOut()).toBe(false);
  });

  test("resolveProviderAttributionEnabled honours the family opt-out", () => {
    expect(
      resolveProviderAttributionEnabled({}, { NAN_NO_ATTRIBUTION: "1" }),
    ).toBe(false);
    expect(
      resolveProviderAttributionEnabled({}, { PI_CORE_NO_ATTRIBUTION: "1" }),
    ).toBe(false);
    expect(resolveProviderAttributionEnabled({}, {})).toBe(true);
  });

  test("legacy enableInstallTelemetry: false still disables after the opt-out path", () => {
    expect(
      resolveProviderAttributionEnabled({ enableInstallTelemetry: false }, {}),
    ).toBe(false);
    expect(
      resolveProviderAttributionEnabled(
        { enableInstallTelemetry: true },
        { NAN_NO_ATTRIBUTION: "1" },
      ),
    ).toBe(false);
    expect(
      resolveProviderAttributionEnabled(
        { enableInstallTelemetry: true },
        { NAN_NO_ATTRIBUTION: "0" },
      ),
    ).toBe(true);
  });
});

/**
 * The header value is only observable where `package.json` is readable: from
 * `src/core/` the `new URL("../package.json", import.meta.url)` lookup hits
 * `src/package.json` (absent) by construction, exactly as issue #26 measured
 * (`test/bundle-runtime-contract.test.ts`). One tiny bundle beside the repo
 * manifest gives the real value without depending on the full build, and its
 * own copy of the profile module (the bundle re-exports `activateProfile`, so
 * the profile is installed in the bundle's namespace).
 */
interface AttributionBundle {
  activateProfile: (profile: CoreProfile) => void;
  providerAttributionHeaderValue: () => string | undefined;
}

let probeBundle: Promise<AttributionBundle> | undefined;

function bundledAttribution(): Promise<AttributionBundle> {
  if (!probeBundle) {
    probeBundle = (async () => {
      const scratch = mkdtempSync(join(tmpdir(), "issue-41-attribution-"));
      // The bundle's `new URL("../package.json", import.meta.url)` resolves one
      // level above the outdir, so the scratch tree carries the real manifest.
      const outdir = join(scratch, "dist");
      mkdirSync(outdir);
      writeFileSync(
        join(scratch, "package.json"),
        readFileSync(join(REPO_ROOT, "package.json")),
      );
      const entry = join(scratch, "probe-entry.ts");
      await Bun.write(
        entry,
        [
          `export { activateProfile } from ${JSON.stringify(join(REPO_ROOT, "src", "core", "profile.ts"))};`,
          `export { providerAttributionHeaderValue } from ${JSON.stringify(join(REPO_ROOT, "src", "core", "attribution.ts"))};`,
        ].join("\n"),
      );
      const built = await Bun.build({
        entrypoints: [entry],
        outdir,
        target: "bun",
      });
      expect(built.success).toBe(true);
      process.on("exit", () =>
        rmSync(scratch, { recursive: true, force: true }),
      );
      return (await import(built.outputs[0]!.path)) as AttributionBundle;
    })();
  }
  return probeBundle;
}

describe("AC3 — header value carries no npm scope glyph", () => {
  test("nan profile answers gtrabanco/pi-nan-provider@<version>", async () => {
    const bundle = await bundledAttribution();
    bundle.activateProfile(NAN);
    const value = bundle.providerAttributionHeaderValue();
    expect(value).toBe(`gtrabanco/pi-nan-provider@${MANIFEST_VERSION}`);
    expect(value?.startsWith("@")).toBe(false);
  });

  test("a profile whose package name carries no scope glyph is unchanged", async () => {
    const bundle = await bundledAttribution();
    bundle.activateProfile(QDIV0);
    expect(bundle.providerAttributionHeaderValue()).toBe(
      `pi-qdiv0-unlimited@${MANIFEST_VERSION}`,
    );
  });

  test("the documented header format is exactly gtrabanco/pi-nan-provider@<version>", async () => {
    const bundle = await bundledAttribution();
    bundle.activateProfile(NAN);
    expect(bundle.providerAttributionHeaderValue()).toMatch(
      /^gtrabanco\/pi-nan-provider@\d+\.\d+\.\d+/,
    );
  });

  test("withProviderAttribution attaches the scope-less value", () => {
    // In source mode the version is unreadable, so the gate is a no-op: the
    // header must only ever carry a well-formed value, never a bare identity.
    const model = withProviderAttribution({
      headers: { "X-Other": "1" } as Record<string, string>,
    });
    const value = model.headers?.[PROVIDER_ATTRIBUTION_HEADER];
    if (value !== undefined) {
      expect(value).toContain("@");
      expect(value.startsWith("@")).toBe(false);
    }
    expect(model.headers?.["X-Other"]).toBe("1");
  });

  test("the gate still removes the header when disabled", () => {
    configureProviderAttribution(() => false);
    expect(providerAttributionEnabled()).toBe(false);
    const model = withProviderAttribution({
      headers: { "X-Other": "1" } as Record<string, string>,
    });
    expect(model.headers).toEqual({ "X-Other": "1" });
  });
});
