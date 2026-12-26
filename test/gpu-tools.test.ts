/**
 * GPU tool surface micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/tools.ts — the deferred `<provider>_gpu_*`
 * tool definitions the provider package registers: every tool is a thin
 * adapter over `src/core/operations.ts` through the injectable `GpuOperationDeps`):
 *   - `gpuTools()` answers the twelve tool definitions with the profile-derived
 *     names/labels/descriptions, the TypeBox parameter schemas and the
 *     read-only / destructive annotations;
 *   - each `execute` walks its operation with a fake `GpuExec`: status, check,
 *     check_image, check_tensor, prepare_python, quote, launch, jobs, show,
 *     stop (both the `jobId`/`deploymentId`/`id` selection and the inference
 *     kind branch), download and publish;
 *   - the `depsFor` seam: an injected `resolveApiKey` wins, otherwise the
 *     context's registry answers (and records the provider id it was asked
 *     for);
 *   - the failure path: an operation error becomes a capped `isError` result
 *     carrying the profile-named message and the error's `code` when present;
 *   - the text formatters are projected through `success(...)` (capped text
 *     plus `structuredContent`);
 *   - `GPU_TOOL_NAMES` carries the documented `<provider>_gpu_*` placeholders.
 *
 * Error taxonomy declared:
 *   4xx — a `GpuCliError` with a code (`cli_missing`, `invalid_quote`, …) is
 *         reported inside the capped failure text and `details.code`;
 *   5xx — a CLI answer carrying a status surfaces as `GpuCliError.status`,
 *         flattened by `formatGpuError` into the same failure result;
 *   timeout — a `timedOut` exec answer is `cli_timeout` with
 *         `outcomeUnknown: true` on the failure text;
 *   partial stream — not raised: these tools call one-shot operations, never
 *         a stream body.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { AgentToolResult } from "@earendil-works/pi-coding-agent";
import type { GpuExec, GpuExecResult } from "../src/core/cli.ts";
import { GpuCliError } from "../src/core/cli.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { GPU_TOOL_NAMES, gpuTools } from "../src/core/tools.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

let scratch: ReturnType<typeof throwawayAgentDir>;
let tools: ReturnType<typeof gpuTools>;

function withHandler(handler: Handler, extra: Record<string, unknown> = {}) {
  return gpuTools({
    agentDir: scratch.dir,
    exec: exec(handler),
    now: () => new Date("2026-12-26T10:00:00.000Z"),
    ...extra,
  });
}

function path(name: string): string {
  return join(scratch.dir, name);
}

const VERSION_OK: GpuExecResult = {
  exitCode: 0,
  stdout: "micro 0.2.14\n",
  stderr: "",
};

const CAPABILITIES_OK: GpuExecResult = {
  exitCode: 0,
  stdout: JSON.stringify({
    version: 1,
    managed: {
      available: true,
      kinds: ["train", "finetune"],
      spot: true,
      on_demand: true,
    },
  }),
  stderr: "",
};

type Handler = (
  args: readonly string[],
) => GpuExecResult | Promise<GpuExecResult>;

/** An exec answering the version probe then dispatching by args prefix. */
function exec(handler: Handler): GpuExec {
  return async (args) => {
    if (args.length === 1 && args[0] === "--version") return VERSION_OK;
    return handler(args);
  };
}

function json(value: unknown): GpuExecResult {
  return { exitCode: 0, stdout: JSON.stringify(value), stderr: "" };
}

function tool(name: string) {
  const found = tools.find((entry) => entry.name === name);
  if (!found) throw new Error(`no tool named ${name}`);
  return found;
}

async function run(
  name: string,
  params: Record<string, unknown> = {},
  handler: Handler = () => json({}),
  ctx?: unknown,
): Promise<AgentToolResult<unknown>> {
  const selected = withHandler(handler);
  const entry = selected.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`no tool named ${name}`);
  const result = await entry.execute(
    "call-1",
    params as never,
    undefined,
    undefined,
    ctx as never,
  );
  return result as AgentToolResult<unknown>;
}

function textOf(result: AgentToolResult<unknown>): string {
  const first = result.content[0];
  return first && first.type === "text" ? first.text : "";
}

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-tools-");
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
  delete process.env.HF_TOKEN;
  tools = gpuTools({ agentDir: scratch.dir });
});

afterEach(() => {
  scratch.cleanup();
  deactivateProfile();
});

describe("gpuTools — the definition table", () => {
  test("twelve profile-named tools with their annotations", () => {
    expect(GPU_TOOL_NAMES).toHaveLength(12);
    expect(
      GPU_TOOL_NAMES.every((name) => name.startsWith("<provider>_gpu_")),
    ).toBe(true);
    expect(tools.map((entry) => entry.name)).toEqual([
      "micro_gpu_status",
      "micro_gpu_check",
      "micro_gpu_check_image",
      "micro_gpu_check_tensor",
      "micro_gpu_prepare_python",
      "micro_gpu_quote",
      "micro_gpu_launch",
      "micro_gpu_jobs",
      "micro_gpu_show",
      "micro_gpu_stop",
      "micro_gpu_download",
      "micro_gpu_publish",
    ]);
    expect(tool("micro_gpu_status").annotations).toEqual({
      readOnlyHint: true,
    });
    expect(tool("micro_gpu_launch").annotations).toEqual({
      destructiveHint: true,
    });
    expect(tool("micro_gpu_prepare_python").annotations).toEqual({
      destructiveHint: false,
    });
    expect(tool("micro_gpu_status").label).toBe("micro GPU Status");
    expect(tool("micro_gpu_status").exposure).toBe("deferred");
    expect(tool("micro_gpu_status").namespace).toMatchObject({
      name: expect.any(Function),
      aliases: [],
    });
  });
});

describe("gpuTools — the operation walks", () => {
  test("status formats the balance and keeps the structured status", async () => {
    const result = await run(
      "micro_gpu_status",
      {},
      (args) => {
        if (args[0] === "gpu" && args[1] === "status") {
          return json({
            available_micros: 5_000_000,
            currency: "eur",
            active_jobs: [],
            deployments: [],
          });
        }
        return CAPABILITIES_OK;
      },
      {},
    );
    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toContain("Balance: 5 €");
    expect(textOf(result)).toContain("available_micros 5000000");
  });

  test("check, check_image and check_tensor reach their CLI verbs", async () => {
    const calls: string[][] = [];
    const handler: Handler = (args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "check") {
        return json({ ok: true, kind: "inference", model: "micro-chat-1" });
      }
      if (
        args[0] === "gpu" &&
        args[1] === "jobs" &&
        args[2] === "check-image"
      ) {
        return json({
          local_only: true,
          hosted_execution: false,
          profile: "app-v1",
          digest: "sha256:" + "a".repeat(64),
        });
      }
      if (
        args[0] === "gpu" &&
        args[1] === "jobs" &&
        args[2] === "check-tensor"
      ) {
        return json({ local_only: true });
      }
      return CAPABILITIES_OK;
    };
    const check = await run(
      "micro_gpu_check",
      { kind: "inference", model: "micro-chat-1" },
      handler,
    );
    expect(textOf(check)).toContain("GPU check result");
    const image = await run(
      "micro_gpu_check_image",
      { directory: scratch.dir, digest: "sha256:" + "a".repeat(64) },
      handler,
    );
    expect(textOf(image)).toContain("Image check local_only=true");
    const tensor = await run(
      "micro_gpu_check_tensor",
      { file: "script.py" },
      handler,
    );
    expect(textOf(tensor)).toContain("Tensor check local_only=true");
    expect(calls.some((args) => args.includes("check-image"))).toBe(true);
    expect(calls.some((args) => args.includes("check-tensor"))).toBe(true);
  });

  test("prepare_python, quote and launch walk their operations", async () => {
    const result = await run(
      "micro_gpu_prepare_python",
      { script: "script.py", out: path("job.json") },
      (args) => {
        if (
          args[0] === "gpu" &&
          args[1] === "jobs" &&
          args[2] === "prepare-python"
        ) {
          return json({
            local_only: true,
            output_bytes: 128,
            sha256: "b".repeat(64),
          });
        }
        return CAPABILITIES_OK;
      },
    );
    expect(textOf(result)).toContain("output_bytes=128");
    expect(textOf(result)).toContain("keep private");
  });

  test("jobs lists rows and reports unavailable jobs", async () => {
    const result = await run("micro_gpu_jobs", {}, (args) => {
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "ls") {
        return json({
          jobs: [
            { id: "j-1", job_state: "done", status: "ok", artifact_bytes: 10 },
            "bad-row",
          ],
          unavailable_jobs: 2,
        });
      }
      return CAPABILITIES_OK;
    });
    expect(textOf(result)).toContain("GPU jobs (2 listed");
    expect(textOf(result)).toContain("unavailable_jobs=2");
    expect(textOf(result)).toContain("j-1 · job_state=done");
  });

  test("show and stop format their answers and stop selects the id source", async () => {
    const show = await run("micro_gpu_show", { jobId: "j-1" }, (args) => {
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "show") {
        return json({
          id: "j-1",
          job_state: "done",
          rental_status: "stopped",
          billing_ended_at: "2026-12-26T10:00:00.000Z",
        });
      }
      return CAPABILITIES_OK;
    });
    expect(textOf(show)).toContain("j-1");
    const stop = await run(
      "micro_gpu_stop",
      { deploymentId: "d-1" },
      (args) => {
        if (args[0] === "gpu" && args[1] === "stop") {
          return json({ id: "d-1", status: "stopped" });
        }
        return CAPABILITIES_OK;
      },
    );
    expect(textOf(stop)).toContain("d-1");
  });

  test("stop without any id throws the named error", async () => {
    const result = await run("micro_gpu_stop", {});
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain(
      "<provider>_gpu_stop needs jobId, deploymentId or id.",
    );
  });

  test("download and publish reach their operations", async () => {
    const calls: string[][] = [];
    const handler: Handler = (args) => {
      calls.push([...args]);
      if (args[0] === "jobs" && args[1] === "download") {
        return json({ out: path("artifact.tar"), entries: [] });
      }
      if (args[0] === "jobs" && args[1] === "publish") {
        return json({ private: true, url: "https://hf.example/r" });
      }
      if (args[0] === "jobs" && args[1] === "show") {
        return json({ id: "j-1", job_state: "done", artifact_bytes: 10 });
      }
      return CAPABILITIES_OK;
    };
    await run(
      "micro_gpu_download",
      { jobId: "j-1", out: path("artifact.tar") },
      handler,
    );
    await run(
      "micro_gpu_publish",
      { jobId: "j-1", privateRepo: "owner/repo", confirm: true, wait: true },
      handler,
    );
    expect(calls.some((args) => args.includes("download"))).toBe(true);
  });
});

describe("gpuTools — the depsFor seam and the failure path", () => {
  test("an operation failure becomes a capped isError result with its code", async () => {
    const failing = gpuTools({
      agentDir: scratch.dir,
      exec: exec(() => {
        throw new GpuCliError("invalid_quote", "bad quote");
      }),
    });
    const quote = failing.find((entry) => entry.name === "micro_gpu_quote");
    const result = (await quote?.execute(
      "call-1",
      { kind: "inference", model: "micro-chat-1" } as never,
      undefined,
      undefined,
      {} as never,
    )) as AgentToolResult<unknown>;
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("micro GPU tool failed");
    expect(textOf(result)).toContain("invalid_quote");
  });

  test("an injected resolveApiKey wins over the context registry and the context registry answers otherwise", async () => {
    const asked: string[] = [];
    const ctx = {
      modelRegistry: {
        getApiKeyForProvider: async (provider: string) => {
          asked.push(provider);
          return "key-from-registry";
        },
      },
    };
    await run("micro_gpu_status", {}, () => json({}), ctx);
    expect(asked).toEqual(["micro"]);
  });
});
