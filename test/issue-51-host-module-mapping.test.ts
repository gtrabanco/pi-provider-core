/**
 * Pi loads an extension through jiti with host packages supplied as virtual
 * modules. A core chunk that jiti native-imports never reaches that mapping,
 * so its lazy `import("@earendil-works/pi-coding-agent")` and
 * `import("@earendil-works/pi-ai")` resolve from the plugin's own
 * `node_modules` and fail on a clean install (issue #51).
 *
 * This suite reproduces the loaded shape from a packed core placed away from
 * the repository's `node_modules`: an extension module imports the root and
 * `./pi` entries under the same resolutions Pi gives them (virtual modules,
 * `tryNative: false`), then runs the host-backed paths (agent dir, stored
 * credential and the host versions in the debug report).
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const JITI_ENTRY = resolve(
  REPO_ROOT,
  "node_modules",
  "jiti",
  "lib",
  "jiti.mjs",
);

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

function packCore(destination: string): string {
  const proc = Bun.spawnSync(
    [process.execPath, "pm", "pack", "--destination", destination, "--quiet"],
    { cwd: REPO_ROOT },
  );
  if (proc.exitCode !== 0) {
    throw new Error(
      `pack failed: ${proc.stderr.toString().trim() || proc.stdout.toString().trim()}`,
    );
  }
  const tarball = readdirSync(destination).find((name) =>
    name.endsWith(".tgz"),
  );
  if (!tarball) throw new Error("pack produced no tarball");
  return join(destination, tarball);
}

function installPackedCore(destination: string, tarball: string): void {
  const proc = Bun.spawnSync(["tar", "-xzf", tarball, "-C", destination]);
  if (proc.exitCode !== 0) {
    throw new Error(`tar failed: ${proc.stderr.toString().trim()}`);
  }
  const nodeModules = join(destination, "node_modules");
  mkdirSync(nodeModules, { recursive: true });
  renameSync(
    join(destination, "package"),
    join(nodeModules, "pi-provider-core"),
  );
}

const EXTENSION_SOURCE = `
import {
  activateProfile,
  buildDebugReport,
  resolveStoredProviderApiKey,
  setCatalogMeta,
} from "pi-provider-core";
import {
  registerDebugCommand,
  registerSettingsCommand,
} from "pi-provider-core/pi";

export default async function load() {
  activateProfile({
    id: "probe",
    name: "Probe",
    envPrefix: "PROBE",
    sidecarPrefix: "probe",
    logTag: "[probe]",
    settingsFile: "probe.json",
    packageName: "pi-provider-core",
    defaultBaseUrl: "https://probe.invalid/v1",
    signals: {
      genericBadRequest: "generic bad request",
      coldCacheCeilingTokens: 1,
      truncationMarker: "probe_truncation",
    },
  });
  setCatalogMeta({ source: "probe", fetchedAt: null, modelCount: 0 });
  const storedKey = await resolveStoredProviderApiKey();
  const report = await buildDebugReport();
  const versions = report.metadata.versions;
  return {
    storedKey,
    pi: versions.pi,
    piAi: versions.pi_ai,
    piEntryHandlers: [
      typeof registerDebugCommand,
      typeof registerSettingsCommand,
    ],
  };
}
`;

interface ExtensionResult {
  storedKey: string | undefined;
  pi: string;
  piAi: string;
  piEntryHandlers: string[];
}

describe("packed core under pi's extension module mapping", () => {
  let scratch: string;
  let originalAgentDir: string | undefined;

  beforeAll(() => {
    build();
    scratch = mkdtempSync(join(tmpdir(), "pi-provider-core-host-mapping-"));
    const packDir = join(scratch, "pack");
    mkdirSync(packDir);
    installPackedCore(scratch, packCore(packDir));
    writeFileSync(
      join(scratch, "auth.json"),
      JSON.stringify({ probe: { type: "api_key", key: "sk-probe-stored" } }),
    );
    writeFileSync(join(scratch, "extension.ts"), EXTENSION_SOURCE);
  }, 60_000);

  afterAll(() => {
    if (originalAgentDir === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    }
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  test("host-backed entry points resolve through the virtual host modules", async () => {
    const [{ createJiti }, piCodingAgent, piAi, typebox] = await Promise.all([
      import(JITI_ENTRY),
      import("@earendil-works/pi-coding-agent"),
      import("@earendil-works/pi-ai"),
      import("typebox"),
    ]);
    const virtualModules = {
      "@earendil-works/pi-coding-agent": piCodingAgent,
      "@earendil-works/pi-ai": piAi,
      typebox,
    };
    originalAgentDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = scratch;
    const jiti = createJiti(import.meta.url, {
      moduleCache: false,
      virtualModules,
      tryNative: false,
    });
    const load = (await jiti.import(join(scratch, "extension.ts"), {
      default: true,
    })) as () => Promise<ExtensionResult>;
    const result = await load();
    expect(result).toEqual({
      storedKey: "sk-probe-stored",
      pi: piCodingAgent.VERSION,
      piAi: piAi.PI_AI_VERSION,
      piEntryHandlers: ["function", "function"],
    });
  }, 60_000);
});
