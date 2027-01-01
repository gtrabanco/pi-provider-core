/**
 * Sync sidecars + persisted settings key (issue #41, deviations 4 and 5).
 *
 * The NaN vendor layer carries two repairs of pi-provider-core's evidence
 * sidecar seam (`pi-nan-provider/src/nan-sidecar.ts`, D-138-03 rows 3–4), each
 * with a self-delete clause: once the core ships the published contract the
 * repair deletes itself. This suite pins that contract.
 *
 *   AC4 — each of the four file sinks' `record()` leaves its JSONL row on disk
 *         BEFORE returning, both on the default agent-dir path and with an
 *         explicit `filePath` (issue #77 row-on-disk contract). The bounded
 *         sinks keep the core's `sidecarCompactionPlan` arithmetic, and the
 *         bounded writer still serves a caller passing an async resolver
 *         through the lazy host fallback (the #14 contract).
 *   AC5 — `writeGpuShellBlocked(true)` persists the profile's historical key
 *         (`nanGpuShellBlocked` under the nan profile, `gpuShellBlocked` under
 *         a generic profile), `readGpuShellBlocked()` answers it, and a file
 *         written by the vendor's raw key is read by the core reader under
 *         the nan profile.
 *
 * Written RED-first: at the base commit the four sinks resolve the agent dir
 * asynchronously (the row lands a tick later, never at `record()` return) and
 * the GPU key is the fixed `gpuShellBlocked`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  cacheAgentDir,
  clearAgentDirCache,
  resolveAgentDirSync,
} from "../src/core/host-lazy.ts";
import {
  HTTP_ATTEMPTS_MAX_LINES,
  createHttpAttemptFileSink,
  defaultHttpAttemptPath,
} from "../src/core/http-attempts.ts";
import {
  RESPONSE_RAYS_MAX_LINES,
  createResponseRayFileSink,
  defaultResponseRayPath,
} from "../src/core/response-rays.ts";
import {
  createCacheAnomalyFileSink,
  defaultCacheAnomalyPath,
} from "../src/core/cache-anomaly.ts";
import {
  ADMISSION_SHADOW_MAX_LINES,
  createAdmissionShadowFileSink,
  defaultAdmissionShadowPath,
} from "../src/core/admission.ts";
import { createBoundedJsonlSink } from "../src/core/jsonl-sink.ts";
import {
  readGpuShellBlocked,
  resetProviderStateCache,
  writeGpuShellBlocked,
} from "../src/core/provider-state.ts";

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

/** A generic core profile: no pre-sweep settings file, so no historical key. */
const GENERIC: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[pi-acme]",
  settingsFile: "acme.json",
  packageName: "pi-acme",
  defaultBaseUrl: "https://acme.example/v1",
  signals: {},
};

let scratch: string;

/** Point the agent dir at a fresh scratch dir; the isolation guard keeps it. */
function useScratchAgentDir(): string {
  scratch = mkdtempSync(join(tmpdir(), "issue-41-sidecars-"));
  process.env.PI_CODING_AGENT_DIR = scratch;
  clearAgentDirCache();
  resetProviderStateCache();
  return scratch;
}

function cleanupScratch(): void {
  try {
    rmSync(scratch, { recursive: true, force: true });
  } catch {
    // Best-effort scratch cleanup.
  }
}

/** Read a JSONL file into parsed rows; a missing file is an empty list. */
function readRows(path: string): unknown[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as unknown);
}

function readLines(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0);
}

const HTTP_ATTEMPT_ROW = {
  kind: "attempt",
  request_id: "req-1",
  attempt_n: 1,
  model: "m",
  started_at: "2026-12-29T00:00:00.000Z",
  ended_at: "2026-12-29T00:00:00.100Z",
  time_to_header_ms: 100,
  status: 200,
  headers: {},
  payload_bytes: 10,
  request: null,
  inflight_process_at_start: 0,
  inflight_same_model_at_start: 0,
  starts_last_60s_process: 1,
  starts_last_60s_same_model: 1,
  error_type: null,
  error_code: null,
  transport_error: null,
} as const;

const RESPONSE_RAY_ROW = {
  response_id: "resp-1",
  cf_ray: "cf-1",
  model: "m",
  observed_at: "2026-12-29T00:00:00.000Z",
} as const;

const CACHE_ANOMALY_ROW = {
  detected_at: "2026-12-29T00:00:00.000Z",
  kind: "duplicate_gateway_id",
  model: "m",
  id: "resp-1",
  created: 1,
  payload_match: true,
  requests: [
    { cf_ray: "cf-1", at: "2026-12-29T00:00:00.000Z" },
    { cf_ray: "cf-2", at: "2026-12-29T00:00:01.000Z" },
  ],
} as const;

const ADMISSION_ROW = {
  kind: "post",
  at: "2026-12-29T00:00:00.000Z",
  mode: "shadow",
  model: "m",
  key_fingerprint: "fp",
  window_posts: 1,
  rpm_limit: 10,
  would_wait_ms: 0,
  waited_ms: 0,
  decision: "admit",
} as const;

beforeEach(() => {
  activateProfile(NAN);
  useScratchAgentDir();
});

afterEach(() => {
  resetProviderStateCache();
  clearAgentDirCache();
  deactivateProfile();
  cleanupScratch();
});

describe("AC4 — a sync agent-dir resolver in host-lazy", () => {
  test("PI_CODING_AGENT_DIR is read per call, never cached at module scope", () => {
    const first = join(scratch, "one");
    process.env.PI_CODING_AGENT_DIR = first;
    expect(resolveAgentDirSync()).toBe(first);
    // --agent-dir moves the env after module load; the resolver follows it.
    const second = join(scratch, "two");
    process.env.PI_CODING_AGENT_DIR = second;
    expect(resolveAgentDirSync()).toBe(second);
  });

  test("a tilde path expands against the home dir (pi's normalizePath semantics)", () => {
    process.env.PI_CODING_AGENT_DIR = "~/custom-agent-dir";
    const resolved = resolveAgentDirSync();
    expect(resolved.endsWith(join("custom-agent-dir"))).toBe(true);
    expect(resolved.startsWith("~")).toBe(false);
  });

  test("a pre-seed via cacheAgentDir answers until the env moves", () => {
    clearAgentDirCache();
    // No env and no host import: the pre-seed is the answer.
    const seed = join(scratch, "seeded");
    cacheAgentDir(seed);
    try {
      expect(resolveAgentDirSync()).toBe(seed);
      // The seed is forgotten when the env is set afterwards.
      process.env.PI_CODING_AGENT_DIR = join(scratch, "moved");
      expect(resolveAgentDirSync()).toBe(join(scratch, "moved"));
    } finally {
      clearAgentDirCache();
    }
  });

  test("getAgentDir uses the registered host, else the derived directory", async () => {
    const fresh = await import(
      `${pathToFileURL(join(import.meta.dir, "..", "src", "core", "host-lazy.ts")).href}?registered-host`
    );
    const derived = join(scratch, "derived-dir");
    process.env.PI_CODING_AGENT_DIR = derived;
    fresh.clearAgentDirCache();
    expect(await fresh.getAgentDir()).toBe(derived);
    const hostDir = join(scratch, "host-dir");
    fresh.registerHostPackages({
      codingAgent: { getAgentDir: () => hostDir } as never,
      piAi: {} as never,
    });
    expect(await fresh.getAgentDir()).toBe(hostDir);
  });

  test("resolveAgentDirSync matches Pi's getAgentDir for unset, normal and ~ paths", () => {
    const hostLazyUrl = pathToFileURL(
      join(import.meta.dir, "..", "src", "core", "host-lazy.ts"),
    ).href;
    const piEntryUrl = import.meta.resolve("@earendil-works/pi-coding-agent");
    const probe = `
const { clearAgentDirCache, resolveAgentDirSync } = await import(${JSON.stringify(hostLazyUrl)});
const { getAgentDir } = await import(${JSON.stringify(piEntryUrl)});
const cases = [undefined, ${JSON.stringify(join(scratch, "normal-agent"))}, "~/tilde-agent"];
for (const value of cases) {
  if (value === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = value;
  clearAgentDirCache();
  const core = resolveAgentDirSync();
  const pi = getAgentDir();
  if (core !== pi) throw new Error("mismatch for " + String(value) + ": " + core + " != " + pi);
}
process.stdout.write("parity-ok");
`;
    const env = { ...process.env };
    delete env.PI_CODING_AGENT_DIR;
    const proc = Bun.spawnSync([process.execPath, "-e", probe], {
      cwd: tmpdir(),
      env,
    });
    expect(proc.stderr.toString()).toBe("");
    expect(proc.exitCode).toBe(0);
    expect(proc.stdout.toString()).toContain("parity-ok");
  });
});

describe("AC4 — every file sink leaves its row on disk when record() returns", () => {
  test("default paths are sync strings in the current agent dir", () => {
    expect(defaultHttpAttemptPath()).toBe(
      join(scratch, "nan-http-attempts.jsonl"),
    );
    expect(defaultResponseRayPath()).toBe(
      join(scratch, "nan-response-rays.jsonl"),
    );
    expect(defaultCacheAnomalyPath()).toBe(
      join(scratch, "nan-cache-anomalies.jsonl"),
    );
    expect(defaultAdmissionShadowPath()).toBe(
      join(scratch, "nan-admission-shadow.jsonl"),
    );
  });

  test("http-attempts: row on disk at record() return, default path", () => {
    const sink = createHttpAttemptFileSink();
    sink.record(HTTP_ATTEMPT_ROW as never);
    const path = join(scratch, "nan-http-attempts.jsonl");
    expect(existsSync(path)).toBe(true);
    expect(readRows(path)).toEqual([HTTP_ATTEMPT_ROW as never]);
  });

  test("response-rays: row on disk at record() return, default path", () => {
    const sink = createResponseRayFileSink();
    sink.record(RESPONSE_RAY_ROW as never);
    const path = join(scratch, "nan-response-rays.jsonl");
    expect(existsSync(path)).toBe(true);
    expect(readRows(path)).toEqual([RESPONSE_RAY_ROW as never]);
  });

  test("cache-anomaly: row on disk at record() return, default path", () => {
    const sink = createCacheAnomalyFileSink();
    sink.record(CACHE_ANOMALY_ROW as never);
    const path = join(scratch, "nan-cache-anomalies.jsonl");
    expect(existsSync(path)).toBe(true);
    expect(readRows(path)).toEqual([CACHE_ANOMALY_ROW as never]);
  });

  test("admission-shadow: row on disk at record() return, default path", () => {
    const sink = createAdmissionShadowFileSink();
    sink.record(ADMISSION_ROW as never);
    const path = join(scratch, "nan-admission-shadow.jsonl");
    expect(existsSync(path)).toBe(true);
    expect(readRows(path)).toEqual([ADMISSION_ROW as never]);
  });

  test("an explicit filePath is written synchronously in every sink", () => {
    const dir = join(scratch, "explicit");
    mkdirSync(dir, { recursive: true });
    const cases: Array<[string, () => void]> = [
      [
        join(dir, "http.jsonl"),
        () =>
          createHttpAttemptFileSink(join(dir, "http.jsonl")).record(
            HTTP_ATTEMPT_ROW as never,
          ),
      ],
      [
        join(dir, "rays.jsonl"),
        () =>
          createResponseRayFileSink(join(dir, "rays.jsonl")).record(
            RESPONSE_RAY_ROW as never,
          ),
      ],
      [
        join(dir, "anomaly.jsonl"),
        () =>
          createCacheAnomalyFileSink(join(dir, "anomaly.jsonl")).record(
            CACHE_ANOMALY_ROW as never,
          ),
      ],
      [
        join(dir, "admission.jsonl"),
        () =>
          createAdmissionShadowFileSink(join(dir, "admission.jsonl")).record(
            ADMISSION_ROW as never,
          ),
      ],
    ];
    for (const [path, record] of cases) {
      record();
      // No await, no tick: the row exists at return.
      expect(existsSync(path)).toBe(true);
      expect(readLines(path).length).toBe(1);
    }
  });

  test("the bounded sinks keep the core's compaction plan arithmetic", () => {
    const path = join(scratch, "bounded.jsonl");
    const sink = createResponseRayFileSink(path, { maxLines: 10 });
    for (let i = 0; i < 25; i += 1) {
      sink.record({ ...RESPONSE_RAY_ROW, response_id: `resp-${i}` } as never);
    }
    const lines = readLines(path);
    expect(lines.length).toBeLessThanOrEqual(10);
    expect(lines.at(-1)).toContain('"response_id":"resp-24"');
    // One sink per file: the watermark plan keeps 90 % of the cap.
    expect(RESPONSE_RAYS_MAX_LINES).toBeGreaterThan(10);
    expect(HTTP_ATTEMPTS_MAX_LINES).toBe(50_000);
    expect(ADMISSION_SHADOW_MAX_LINES).toBe(50_000);
  });

  test("the writer still serves an async resolver (lazy host backstop)", async () => {
    const path = join(scratch, "async.jsonl");
    const sink = createBoundedJsonlSink({
      resolvePath: async () => path,
      maxLines: 10,
      warn: () => undefined,
    });
    sink.record({ i: 0 });
    // The async branch lands after a tick (the previous contract).
    expect(existsSync(path)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(readRows(path)).toEqual([{ i: 0 }]);
  });
});

describe("AC5 — the GPU shell block persists under the profile's historical key", () => {
  test("the nan profile persists and reads nanGpuShellBlocked", async () => {
    await writeGpuShellBlocked(true);
    const file = join(scratch, NAN.settingsFile);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      nanGpuShellBlocked: true,
    });
    expect(await readGpuShellBlocked()).toBe(true);
  });

  test("a generic profile persists and reads gpuShellBlocked", async () => {
    activateProfile(GENERIC);
    await writeGpuShellBlocked(true);
    const file = join(scratch, GENERIC.settingsFile);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      gpuShellBlocked: true,
    });
    expect(await readGpuShellBlocked()).toBe(true);
  });

  test("a file written by the vendor's raw key is read under the nan profile", async () => {
    const file = join(scratch, NAN.settingsFile);
    writeFileSync(file, JSON.stringify({ nanGpuShellBlocked: true }));
    resetProviderStateCache();
    expect(await readGpuShellBlocked()).toBe(true);
  });

  test("write(false) persists the profile key and reads back false", async () => {
    await writeGpuShellBlocked(true);
    await writeGpuShellBlocked(false);
    expect(await readGpuShellBlocked()).toBe(false);
    const file = join(scratch, NAN.settingsFile);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      nanGpuShellBlocked: false,
    });
  });
});
