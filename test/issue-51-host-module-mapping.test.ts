/**
 * Pi loads an extension through jiti. Its loader maps static host imports,
 * while a dynamic `import()` inside a natively loaded chunk resolves from the
 * plugin's node_modules instead (issue #51). This suite packs the core away
 * from the repository's node_modules, loads it through the loader options Pi
 * uses for its alias and virtual-module paths, and exercises the host-backed
 * paths: agent dir, stored credential, host versions, mid-conversation repair
 * through pi-ai, and both the root and `./pi` entry points.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");
const PI_CODING_AGENT_ENTRY = fileURLToPath(
  import.meta.resolve("@earendil-works/pi-coding-agent"),
);
const PI_AI_VIEW_URL = new URL(
  "./core/extensions/pi-ai-extension-view.js",
  pathToFileURL(PI_CODING_AGENT_ENTRY),
);
const TYPEBOX_ENTRY = fileURLToPath(import.meta.resolve("typebox"));
const TYPEBOX_PACKAGE = join(REPO_ROOT, "node_modules", "typebox");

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
  withMidConvoSystemGuard,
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

  const gatewayError = {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: "probe",
    model: "probe-model",
    usage: {},
    stopReason: "error",
    errorMessage: "generic bad request",
    timestamp: 0,
  };
  const context = {
    messages: [
      { role: "system", content: "head" },
      { role: "user", content: "hi" },
      { role: "system", content: "tool redefinition" },
    ],
  };
  let repairCalls = 0;
  let collapsedRoles = [];
  const inner = {
    stream(_model, requestContext) {
      repairCalls += 1;
      if (repairCalls === 1) {
        return (async function* () {
          yield { type: "error", reason: "error", error: gatewayError };
        })();
      }
      collapsedRoles = requestContext.messages.map((message) => message.role);
      return (async function* () {
        yield {
          type: "text_delta",
          contentIndex: 0,
          delta: "repaired",
          partial: { role: "assistant", content: [] },
        };
      })();
    },
    streamSimple() {
      throw new Error("not used");
    },
  };
  const repaired = [];
  const guarded = withMidConvoSystemGuard(inner, { sink: { record() {} } });
  for await (const event of guarded.stream(
    {
      id: "probe-model",
      compat: { supportsMidConvoSystemMessages: true },
      contextWindow: 200000,
    },
    context,
  )) {
    repaired.push(event.type === "text_delta" ? "delta:" + event.delta : event.type);
  }

  return {
    storedKey,
    pi: versions.pi,
    piAi: versions.pi_ai,
    piEntryHandlers: [
      typeof registerDebugCommand,
      typeof registerSettingsCommand,
    ],
    repair: { calls: repairCalls, events: repaired, collapsedRoles },
  };
}
`;

interface ExtensionResult {
  storedKey: string | undefined;
  pi: string;
  piAi: string;
  piEntryHandlers: string[];
  repair: { calls: number; events: string[]; collapsedRoles: string[] };
}

let packTarball: string;
let packScratch: string;

function installLayout(withTypebox: boolean): {
  dir: string;
  agentDir: string;
  extension: string;
} {
  const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-host-mapping-"));
  installPackedCore(dir, packTarball);
  if (withTypebox) {
    cpSync(TYPEBOX_PACKAGE, join(dir, "node_modules", "typebox"), {
      recursive: true,
    });
  }
  const agentDir = join(dir, "agent");
  mkdirSync(agentDir);
  writeFileSync(
    join(agentDir, "auth.json"),
    JSON.stringify({ probe: { type: "api_key", key: "sk-probe-stored" } }),
  );
  const extension = join(dir, "extension.ts");
  writeFileSync(extension, EXTENSION_SOURCE);
  return { dir, agentDir, extension };
}

async function loaderOptions(mode: "alias" | "virtual") {
  if (mode === "alias") {
    return {
      alias: {
        "@earendil-works/pi-coding-agent": PI_CODING_AGENT_ENTRY,
        "@earendil-works/pi-ai": fileURLToPath(PI_AI_VIEW_URL),
        typebox: TYPEBOX_ENTRY,
      },
      tryNative: false,
    };
  }
  const [piCodingAgent, piAiView, typebox] = await Promise.all([
    import("@earendil-works/pi-coding-agent"),
    import(PI_AI_VIEW_URL.href),
    import("typebox"),
  ]);
  return {
    virtualModules: {
      "@earendil-works/pi-coding-agent": piCodingAgent,
      "@earendil-works/pi-ai": piAiView,
      typebox,
    },
    tryNative: false,
  };
}

const LOADER_CASES = [
  ["alias mapping, without typebox", "alias", false],
  ["alias mapping, with typebox", "alias", true],
  ["virtual modules, without typebox", "virtual", false],
  ["virtual modules, with typebox", "virtual", true],
] as const;

describe("packed core under pi's extension module mapping", () => {
  beforeAll(() => {
    build();
    packScratch = mkdtempSync(join(tmpdir(), "pi-provider-core-pack-"));
    const packDir = join(packScratch, "pack");
    mkdirSync(packDir);
    packTarball = packCore(packDir);
  }, 60_000);

  afterAll(() => {
    rmSync(packScratch, { recursive: true, force: true });
  });

  test.each(LOADER_CASES)(
    "host-backed entry points resolve through Pi's mapping: %s",
    async (_label, mode, withTypebox) => {
      const layout = installLayout(withTypebox);
      const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
      try {
        const [{ createJiti }, piCodingAgent, piAiView] = await Promise.all([
          import("jiti"),
          import("@earendil-works/pi-coding-agent"),
          import(PI_AI_VIEW_URL.href),
        ]);
        process.env.PI_CODING_AGENT_DIR = layout.agentDir;
        const jiti = createJiti(import.meta.url, {
          moduleCache: false,
          ...(await loaderOptions(mode)),
        });
        const load = (await jiti.import(layout.extension, {
          default: true,
        })) as () => Promise<ExtensionResult>;
        const result = await load();
        expect(result).toEqual({
          storedKey: "sk-probe-stored",
          pi: piCodingAgent.VERSION,
          piAi: piAiView.PI_AI_VERSION,
          piEntryHandlers: ["function", "function"],
          repair: {
            calls: 2,
            events: ["delta:repaired"],
            collapsedRoles: ["user"],
          },
        });
      } finally {
        if (originalAgentDir === undefined) {
          delete process.env.PI_CODING_AGENT_DIR;
        } else {
          process.env.PI_CODING_AGENT_DIR = originalAgentDir;
        }
        rmSync(layout.dir, { recursive: true, force: true });
      }
    },
    60_000,
  );

  test("root, ./core and ./pi-roam import outside Pi with only typebox installed", () => {
    const layout = installLayout(true);
    try {
      const probe = `
const entries = ["pi-provider-core", "pi-provider-core/core", "pi-provider-core/pi-roam"];
for (const entry of entries) {
  const mod = await import(entry);
  if (Object.keys(mod).length === 0) throw new Error("empty export: " + entry);
}
process.stdout.write("ok");
`;
      const proc = Bun.spawnSync([process.execPath, "-e", probe], {
        cwd: layout.dir,
      });
      expect(proc.stderr.toString()).toBe("");
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toContain("ok");
    } finally {
      rmSync(layout.dir, { recursive: true, force: true });
    }
  });
});
