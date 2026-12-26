/**
 * Built-bundle runtime contract (issue #26; H1 from the independent
 * verification).
 *
 * The source-mode suite imports `src/`, where `new URL("../package.json",
 * import.meta.url)` resolves to `src/package.json` (absent) — the attribution
 * header and `packageVersion()` fall back there by construction, so a
 * source-only test can never see what the bundled chunk at `dist/` root
 * returns. This suite probes the built entries in both runtimes: node on
 * `dist/`, bun on `dist-bun/`.
 *
 * Contracts pinned here:
 *   - `providerAttributionHeaderValue()` is
 *     `<active profile packageName>@<manifest version>` — a well-formed value,
 *     never a stringified function — and `withProviderAttribution` attaches
 *     exactly that value to `X-Pi-Provider`, keeping other headers;
 *   - `packageVersion()` returns the manifest version;
 *   - pi-ai-loader resolution works from the bundle: the anchored
 *     `import.meta.resolve` returns the peer's file URL, and the
 *     `createRequire(import.meta.url)` fallback resolves from the bundle's
 *     location (`typebox`, a CJS-resolvable package; the ESM-only pi peer is
 *     never resolvable through `require` on either runtime);
 *   - minification keeps original exported function and class names (public,
 *     observable `Function.name`, also what stack traces and logs show) and
 *     error instances keep their `name` string.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DIST_NODE = resolve(REPO_ROOT, "dist");
const DIST_BUN = resolve(REPO_ROOT, "dist-bun");
const MANIFEST = JSON.parse(
  readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"),
) as { version: string };
const ANCHOR_URL = pathToFileURL(resolve(REPO_ROOT, "package.json")).href;
const PROFILE_PACKAGE = "pi-provider-core";

function build(): void {
  const proc = Bun.spawnSync([process.execPath, "run", "scripts/build.ts"], {
    cwd: REPO_ROOT,
  });
  if (proc.exitCode !== 0) {
    throw new Error(
      `build failed: ${proc.stderr.toString().trim() || proc.stdout.toString().trim()}`,
    );
  }
}

beforeAll(() => {
  build();
}, 60_000);

/** Node >= 22.19 is the package floor; without it the node probe skips. */
function nodeAvailable(): boolean {
  try {
    const proc = Bun.spawnSync(["node", "--version"]);
    if (proc.exitCode !== 0) return false;
    const [major, minor] = proc.stdout
      .toString()
      .trim()
      .replace(/^v/, "")
      .split(".")
      .map((part) => Number(part));
    if (!Number.isFinite(major) || !Number.isFinite(minor)) return false;
    return major! > 22 || (major === 22 && minor! >= 19);
  } catch {
    return false;
  }
}

function probeScript(entryUrl: string): string {
  return `
const entry = await import(${JSON.stringify(entryUrl)});
entry.activateProfile({
  id: "probe", name: "Probe", envPrefix: "PROBE", sidecarPrefix: "probe",
  logTag: "[probe]", settingsFile: "probe.json", packageName: ${JSON.stringify(PROFILE_PACKAGE)},
  defaultBaseUrl: "https://probe.invalid/v1",
  signals: { genericBadRequest: "g", coldCacheCeilingTokens: 1, truncationMarker: "t" },
});
const attribution = entry.providerAttributionHeaderValue();
const version = entry.packageVersion();
const sizeError = new entry.RequestSizeLimitError(10, 5);
const names = {
  activateProfile: entry.activateProfile.name,
  withStreamIdleGuard: entry.withStreamIdleGuard.name,
  providerAttributionHeaderValue: entry.providerAttributionHeaderValue.name,
  classStatic: entry.RequestSizeLimitError.name,
  errorInstance: sizeError.name,
  instanceOf: sizeError instanceof entry.RequestSizeLimitError,
};
const attributed = entry.withProviderAttribution({ id: "probe-model", headers: { "X-Other": "1" } });
let anchored;
try {
  anchored = { ok: entry.resolvePiAiSpecifier("@earendil-works/pi-ai", { anchorUrl: ${JSON.stringify(ANCHOR_URL)}, warn: () => {} }) };
} catch (error) {
  anchored = { error: String((error && error.message) || error) };
}
let fallback;
try {
  fallback = { ok: entry.resolvePiAiSpecifier("typebox", { resolve: () => { throw new Error("injected resolver failure"); }, warn: () => {} }) };
} catch (error) {
  fallback = { error: String((error && error.message) || error) };
}
process.stdout.write(JSON.stringify({
  runtime: typeof Bun !== "undefined" ? "bun" : "node",
  attribution, version, headers: attributed.headers, anchored, fallback, names,
}));
`;
}

interface BundleProbe {
  runtime: string;
  attribution: string | undefined;
  version: string;
  headers: Record<string, string>;
  anchored: { ok?: string; error?: string };
  fallback: { ok?: string; error?: string };
  names: Record<string, string | boolean>;
}

function runProbe(runtime: "node" | "bun", entryPath: string): BundleProbe {
  const script = probeScript(pathToFileURL(entryPath).href);
  const argv =
    runtime === "node"
      ? ["node", "--input-type=module", "-e", script]
      : [process.execPath, "-e", script];
  const proc = Bun.spawnSync(argv, {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    throw new Error(
      `${runtime} probe failed (exit ${proc.exitCode}): ${proc.stderr.toString().trim()}`,
    );
  }
  return JSON.parse(proc.stdout.toString()) as BundleProbe;
}

function expectWellFormed(probe: BundleProbe): void {
  const expected = `${PROFILE_PACKAGE}@${MANIFEST.version}`;
  expect(probe.attribution).toBe(expected);
  // Never a stringified function or minified identifier: the header is a
  // package identity and version, nothing else.
  expect(probe.attribution ?? "").not.toContain("=>");
  expect(probe.attribution ?? "").not.toContain("()");
  expect(probe.version).toBe(MANIFEST.version);
  expect(probe.headers["X-Pi-Provider"]).toBe(expected);
  expect(probe.headers["X-Other"]).toBe("1");
  // Layout-dependent peer resolution still works from the bundle chunk:
  expect(probe.anchored.error).toBeUndefined();
  expect(probe.anchored.ok).toContain("@earendil-works/pi-ai");
  expect(probe.anchored.ok?.startsWith("file:")).toBe(true);
  expect(probe.fallback.error).toBeUndefined();
  expect(probe.fallback.ok).toContain("typebox");
  // Minified bundles keep the original exported names (public observable
  // Function.name, stack traces, logs) and error instances keep their name.
  expect(probe.names.activateProfile).toBe("activateProfile");
  expect(probe.names.withStreamIdleGuard).toBe("withStreamIdleGuard");
  expect(probe.names.providerAttributionHeaderValue).toBe(
    "providerAttributionHeaderValue",
  );
  expect(probe.names.classStatic).toBe("RequestSizeLimitError");
  expect(probe.names.errorInstance).toBe("RequestSizeLimitError");
  expect(probe.names.instanceOf).toBe(true);
}

describe("built bundle runtime contract (#26 H1)", () => {
  test("bun bundle (dist-bun/) reports the real attribution and version", () => {
    const probe = runProbe("bun", resolve(DIST_BUN, "index.js"));
    expect(probe.runtime).toBe("bun");
    expectWellFormed(probe);
  }, 60_000);

  test("concurrent builds serialize and a fresh build is a no-op", async () => {
    // `bun test` runs files in parallel and four suites call the build: the
    // lock serializes them and the freshness stamp makes later callers skip
    // instead of `rm -rf dist/` under another suite's feet (issue #26, L3).
    const spawnBuild = () =>
      Bun.spawn([process.execPath, "run", "scripts/build.ts"], {
        cwd: REPO_ROOT,
        stdout: "pipe",
        stderr: "pipe",
      });
    const first = spawnBuild();
    const second = spawnBuild();
    const codes = await Promise.all([first.exited, second.exited]);
    expect(codes).toEqual([0, 0]);
    const outputs = [
      await new Response(first.stdout).text(),
      await new Response(second.stdout).text(),
    ];
    // beforeAll already built: neither caller rebuilds, both report fresh or
    // (if the stamp was missing) one builds and the other waits then skips.
    for (const output of outputs) {
      expect(output).toMatch(/build: (up to date|dist\/)/);
    }
    expect(outputs.some((output) => output.includes("up to date"))).toBe(true);
    expect(existsSync(resolve(DIST_NODE, "index.js"))).toBe(true);
    expect(existsSync(resolve(DIST_BUN, "index.js"))).toBe(true);
  }, 60_000);

  test("node bundle (dist/) reports the real attribution and version", () => {
    if (!nodeAvailable()) {
      console.warn(
        "[bundle-runtime] skipped node probe: no Node >= 22.19 runtime on PATH",
      );
      return;
    }
    const probe = runProbe("node", resolve(DIST_NODE, "index.js"));
    expect(probe.runtime).toBe("node");
    expectWellFormed(probe);
  }, 60_000);
});
