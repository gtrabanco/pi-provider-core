/**
 * Twin-target bundle verification (issue #26, P6).
 *
 * The published JavaScript is two bundles: `dist/` (target=node, what a pi
 * extension running under Node loads) and `dist-bun/` (target=bun, what Bun
 * loads through the "bun" export condition). Neither target is a second-class
 * citizen, so this suite proves, in the runtime that actually loads each one:
 *
 *   - every entry (`./`, `./core`, `./pi`, `./pi-roam`) imports and exposes
 *     the same names in node and in bun;
 *   - module state is shared across entries within one target: activating a
 *     profile through `./core` is visible from `./` and `./pi`, and through
 *     `./pi-roam`'s kit from `./` — one instance, not four copies (bundling
 *     must not duplicate `profile.ts` between entries of the same target);
 *     across targets the instance is per condition (a Bun process can hold
 *     both a jiti-loaded `dist/` copy and a native `dist-bun/` copy — unit
 *     doc, M1, an owner decision);
 *   - the node bundle references no Bun API at all (Node has no `Bun` global;
 *     a target-conditional branch has to be gone, not dead);
 *   - the golden snapshot produced by the node bundle under node and by the
 *     bun bundle under bun is byte-identical to `bench/snapshot.json` — output
 *     identity across targets, not merely a bundle that imports.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DIST_NODE = resolve(REPO_ROOT, "dist");
const DIST_BUN = resolve(REPO_ROOT, "dist-bun");
const BASELINE = resolve(REPO_ROOT, "bench", "snapshot.json");
const ENTRIES = [
  "index.js",
  "core/index.js",
  "pi/index.js",
  "pi-roam/index.js",
] as const;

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

/**
 * Node >= 22.19 runs erasable TypeScript with type stripping unflagged, the
 * same floor the package declares for its consumers; below that the snapshot
 * runner (`bench/snapshot-bundle.ts`, a .ts file) cannot start.
 */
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

/** One probe run in a runtime: imports the four entries and reports facts. */
function probeScript(distDir: string): string {
  const urls = ENTRIES.map(
    (entry) => pathToFileURL(resolve(distDir, entry)).href,
  );
  return `
const [rootM, coreM, piM, roamM] = await Promise.all(
  ${JSON.stringify(urls)}.map((url) => import(url)),
);
const names = (m) => Object.keys(m).sort();
const profile = {
  id: "probe", name: "Probe", envPrefix: "PROBE", sidecarPrefix: "probe",
  logTag: "[probe]", settingsFile: "probe.json", packageName: "pi-provider-core",
  defaultBaseUrl: "https://probe.invalid/v1",
  signals: { genericBadRequest: "g", coldCacheCeilingTokens: 1, truncationMarker: "t" },
};
coreM.activateProfile(profile);
const viaCore = coreM.activeProfile().id;
const viaRoot = rootM.activeProfile().id;
const piEnv = piM.gpuToolsEnvNames();
const sameActiveProfile = rootM.activeProfile === coreM.activeProfile;
const roamProfile = { ...profile, id: "roamprobe", envPrefix: "ROAMPROBE" };
roamM.defineRoamProviderPlugin(roamProfile, {
  profile: roamProfile,
  auth: "stored-credential-env",
  defaultBaseUrl: profile.defaultBaseUrl,
  apiKeyEnvSuffix: "API_KEY",
  catalog: { baseline: [], loadBaseline: () => [] },
});
const viaRoam = rootM.activeProfile().id;
const roamPiEnv = piM.gpuToolsEnvNames();
process.stdout.write(JSON.stringify({
  runtime: typeof Bun !== "undefined" ? "bun" : "node",
  names: { root: names(rootM), core: names(coreM), pi: names(piM), roam: names(roamM) },
  viaCore, viaRoot, piEnv, sameActiveProfile, viaRoam, roamPiEnv,
}));
`;
}

interface ProbeResult {
  runtime: string;
  names: Record<string, string[]>;
  viaCore: string;
  viaRoot: string;
  piEnv: string[];
  sameActiveProfile: boolean;
  viaRoam: string;
  roamPiEnv: string[];
}

function runProbe(runtime: "node" | "bun", distDir: string): ProbeResult {
  const script = probeScript(distDir);
  const argv =
    runtime === "node"
      ? ["node", "--input-type=module", "-e", script]
      : [process.execPath, "-e", script];
  const proc = Bun.spawnSync(argv, {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(`${proc.stderr.toString().trim()} (exit ${proc.exitCode})`).toBe(
    " (exit 0)",
  );
  return JSON.parse(proc.stdout.toString()) as ProbeResult;
}

describe("twin-target bundles (#26 P6)", () => {
  test("all entries import in their runtime with the same names and shared module state within the target", () => {
    const bunProbe = runProbe("bun", DIST_BUN);
    expect(bunProbe.runtime).toBe("bun");
    // Root and ./core expose the same surface; no entry lost or gained names.
    expect(bunProbe.names.root).toEqual(bunProbe.names.core);
    for (const entry of Object.keys(bunProbe.names)) {
      expect(bunProbe.names[entry]!.length).toBeGreaterThan(0);
    }
    // Activating through ./core is visible from ./ and ./pi (same module
    // instance, not a per-entry copy of profile.ts).
    expect(bunProbe.viaCore).toBe("probe");
    expect(bunProbe.viaRoot).toBe("probe");
    expect(bunProbe.sameActiveProfile).toBe(true);
    expect(bunProbe.piEnv).toEqual(["PROBE_GPU_TOOLS", "PROBE_GPU_MCP"]);
    // Activating through ./pi-roam is visible from ./ and ./pi too.
    expect(bunProbe.viaRoam).toBe("roamprobe");
    expect(bunProbe.roamPiEnv).toEqual([
      "ROAMPROBE_GPU_TOOLS",
      "ROAMPROBE_GPU_MCP",
    ]);

    if (!nodeAvailable()) {
      console.warn(
        "[dual-target] skipped node probe: no Node >= 22.19 runtime on PATH",
      );
      return;
    }
    const nodeProbe = runProbe("node", DIST_NODE);
    expect(nodeProbe.runtime).toBe("node");
    expect(nodeProbe.viaCore).toBe("probe");
    expect(nodeProbe.viaRoot).toBe("probe");
    expect(nodeProbe.sameActiveProfile).toBe(true);
    expect(nodeProbe.piEnv).toEqual(["PROBE_GPU_TOOLS", "PROBE_GPU_MCP"]);
    expect(nodeProbe.viaRoam).toBe("roamprobe");
    expect(nodeProbe.roamPiEnv).toEqual([
      "ROAMPROBE_GPU_TOOLS",
      "ROAMPROBE_GPU_MCP",
    ]);
    // The two targets publish the same export names for every entry.
    expect(nodeProbe.names).toEqual(bunProbe.names);
  }, 60_000);

  test("the node bundle references no Bun API", () => {
    const glob = new Bun.Glob("**/*.js");
    const files = [...glob.scanSync({ cwd: DIST_NODE, onlyFiles: true })];
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(join(DIST_NODE, file), "utf-8");
      expect(/\bBun\.[A-Za-z]/.test(source)).toBe(false);
    }
  });

  test("the golden snapshot is byte-identical on both targets and matches the baseline", () => {
    expect(Bun.file(BASELINE).size).toBeGreaterThan(0);
    const dir = mkdtempSync(join(tmpdir(), "dual-target-snapshot-"));
    try {
      const baseline = readFileSync(BASELINE);
      const nodeOut = join(dir, "node.json");
      const bunOut = join(dir, "bun.json");
      const runner = resolve(REPO_ROOT, "bench", "snapshot-bundle.ts");

      const bunProc = Bun.spawnSync(
        [process.execPath, runner, resolve(DIST_BUN, "index.js"), bunOut],
        { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
      );
      if (bunProc.exitCode !== 0) {
        throw new Error(
          `bun snapshot failed (exit ${bunProc.exitCode}): ${bunProc.stderr.toString().trim()}`,
        );
      }
      expect(readFileSync(bunOut).equals(baseline)).toBe(true);

      if (!nodeAvailable()) {
        console.warn(
          "[dual-target] skipped node snapshot: no Node >= 22.19 runtime on PATH",
        );
        return;
      }
      const nodeProc = Bun.spawnSync(
        ["node", runner, resolve(DIST_NODE, "index.js"), nodeOut],
        { cwd: REPO_ROOT, stdout: "pipe", stderr: "pipe" },
      );
      if (nodeProc.exitCode !== 0) {
        throw new Error(
          `node snapshot failed (exit ${nodeProc.exitCode}): ${nodeProc.stderr.toString().trim()}`,
        );
      }
      const nodeBytes = readFileSync(nodeOut);
      expect(nodeBytes.equals(baseline)).toBe(true);
      // Outputs are byte-identical across targets, not merely each valid.
      expect(nodeBytes.equals(readFileSync(bunOut))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
