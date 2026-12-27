/**
 * GPU CLI wrapper micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/cli.ts — the `ProviderGpuCli` wrapper that
 * turns the CLI's exit codes, stderr JSON rows and JSON bodies into typed
 * errors and records; every GPU operation and tool goes through it):
 *   - `parseNanCliVersion` / `compareSemver`: the version parse and the
 *     ordering ladder;
 *   - `ProviderGpuCli.getVersion`: the cached promise, the version floor
 *     (`cli_too_old`), the unreadable row (`invalid_cli_version`) and the
 *     non-zero exit (`cli_missing`);
 *   - `raw`: the ENOENT row (`cli_missing`), the exec throw
 *     (`cli_exec_failed`) and the timeout row (`cli_timeout` with
 *     `outcomeUnknown: true`);
 *   - `runJson`: the exit-code error path (`throwForExit`: the stderr JSON
 *     code/message/status rows, the mutation outcome codes), the unreadable
 *     JSON row (`invalid_cli_json` for reads, the outcome code for mutations);
 *   - `getCapabilities` / `requireManaged`: the capabilities promise, the
 *     non-object row and the managed-kind policy rows (`requireManaged`
 *     refuses `inference`);
 *   - `status` / `checkModel` / `checkJob`: the args each verb builds and the
 *     non-object refusal row;
 *   - `quote`: the inference, tensor and managed branches, the minutes range,
 *     the custom-workload refusal and the `--resume-from` flag;
 *   - `launch`: the deployment.id requirement and the outcome-unknown rows;
 *   - `jobsList` / `jobsShow` / `stop` / `download` / `publishHelp` /
 *     `publish`: the args, the confirm refusal, the wait flag and the
 *     non-object rows.
 *
 * Error taxonomy declared:
 *   4xx — a stderr JSON row with a code (`invalid_quote`, `publish_failed`,
 *         …) surfaces as that code on `GpuCliError`, with its `status` when
 *         the row carried one;
 *   5xx — a status row is carried as `GpuCliError.status` (the classifier
 *         reads it; the wrapper never retries);
 *   timeout — a `timedOut` exec answer is `cli_timeout` with
 *         `outcomeUnknown: true`;
 *   partial stream — not applicable: one-shot CLI invocations, never a
 *         stream body; the unreadable-output rows are the local analogue.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  GPU_MIN_CLI_VERSION,
  GpuCliError,
  ProviderGpuCli,
  compareSemver,
  gpuCliBin,
  parseNanCliVersion,
  type GpuExec,
  type GpuExecResult,
} from "../src/core/cli.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

const VERSION_OK: GpuExecResult = {
  exitCode: 0,
  stdout: "micro 0.2.14\n",
  stderr: "",
};

type Handler = (
  args: readonly string[],
) => GpuExecResult | Promise<GpuExecResult>;

function exec(handler: Handler): GpuExec {
  return async (args) => {
    if (args.length === 1 && args[0] === "--version") return VERSION_OK;
    return handler(args);
  };
}

function json(value: unknown): GpuExecResult {
  return { exitCode: 0, stdout: JSON.stringify(value), stderr: "" };
}

const CAPS: GpuExecResult = json({
  version: 1,
  managed: {
    available: true,
    kinds: ["train", "finetune", "tensor"],
    spot: true,
    on_demand: true,
  },
});

function cli(handler: Handler): ProviderGpuCli {
  return new ProviderGpuCli({ exec: exec(handler) });
}

async function codeOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GpuCliError) return error.code;
    if (error instanceof Error && "code" in error)
      return String((error as { code: unknown }).code);
    return "unknown";
  }
  return "no error";
}

beforeEach(() => {
  activateProfile(PROFILE);
  delete process.env.MICRO_API_KEY;
});

afterEach(() => {
  deactivateProfile();
});

describe("the version helpers", () => {
  test("parseNanCliVersion and compareSemver", () => {
    expect(parseNanCliVersion("micro 0.2.14\n")).toBe("0.2.14");
    expect(parseNanCliVersion("no version here")).toBeUndefined();
    expect(compareSemver("0.2.14", GPU_MIN_CLI_VERSION)).toBe(0);
    expect(compareSemver("0.2.13", "0.2.14")).toBe(-1);
    expect(compareSemver("0.3.0", "0.2.14")).toBe(1);
    expect(compareSemver("1", "1.0.0")).toBe(0);
  });

  test("gpuCliBin answers a stable bin name", () => {
    expect(typeof gpuCliBin()).toBe("string");
    expect(gpuCliBin().length).toBeGreaterThan(0);
  });
});

describe("getVersion — the floor", () => {
  test("the version is cached across calls", async () => {
    let calls = 0;
    const instance = new ProviderGpuCli({
      exec: (async (args: readonly string[]) => {
        if (args.length === 1 && args[0] === "--version") {
          calls += 1;
          return VERSION_OK;
        }
        return CAPS;
      }) as GpuExec,
    });
    expect(await instance.getVersion()).toBe("0.2.14");
    expect(await instance.getVersion()).toBe("0.2.14");
    expect(calls).toBe(1);
  });

  test("an old version, an unreadable one and a failing probe each have their code", async () => {
    expect(
      await codeOf(
        new ProviderGpuCli({
          exec: (async () => ({
            exitCode: 0,
            stdout: "micro 0.2.1\n",
            stderr: "",
          })) as GpuExec,
        }).getVersion(),
      ),
    ).toBe("cli_too_old");
    expect(
      await codeOf(
        new ProviderGpuCli({
          exec: (async () => ({
            exitCode: 0,
            stdout: "nope",
            stderr: "",
          })) as GpuExec,
        }).getVersion(),
      ),
    ).toBe("invalid_cli_version");
    expect(
      await codeOf(
        new ProviderGpuCli({
          exec: (async () => ({
            exitCode: 1,
            stdout: "",
            stderr: "boom",
          })) as GpuExec,
        }).getVersion(),
      ),
    ).toBe("cli_missing");
  });
});

describe("raw / runJson — the transport errors", () => {
  test("ENOENT, a generic exec throw and a timeout each map to their code", async () => {
    const enoent = new ProviderGpuCli({
      exec: (async () => {
        const error = new Error("not found") as Error & { code?: string };
        error.code = "ENOENT";
        throw error;
      }) as GpuExec,
    });
    expect(await codeOf(enoent.getVersion())).toBe("cli_missing");
    const generic = new ProviderGpuCli({
      exec: (async () => {
        throw new Error("nope");
      }) as GpuExec,
    });
    expect(await codeOf(generic.getVersion())).toBe("cli_exec_failed");
    const timeout = new ProviderGpuCli({
      exec: (async (args: readonly string[]) =>
        args[0] === "--version"
          ? VERSION_OK
          : {
              exitCode: null,
              stdout: "",
              stderr: "",
              timedOut: true,
            }) as GpuExec,
    });
    expect(await codeOf(timeout.status())).toBe("cli_timeout");
  });

  test("a non-zero exit carries the stderr JSON row's code, message and status", async () => {
    const instance = cli((args) => {
      if (args[0] === "gpu" && args[1] === "status") {
        return {
          exitCode: 1,
          stdout: "",
          stderr: JSON.stringify({
            code: "invalid_quote",
            message: "bad quote",
            status: 400,
          }),
        };
      }
      return json({});
    });
    try {
      await instance.status();
      throw new Error("expected a throw");
    } catch (error) {
      expect(error).toBeInstanceOf(GpuCliError);
      const cliError = error as GpuCliError;
      expect(cliError.code).toBe("invalid_quote");
      expect(cliError.status).toBe(400);
      expect(cliError.message).toContain("bad quote");
    }
  });

  test("a mutation exit without a code answers the outcome code and marks the outcome unknown", async () => {
    const instance = cli((args) => {
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "download") {
        return { exitCode: 1, stdout: "", stderr: "sudden death" };
      }
      return CAPS;
    });
    try {
      await instance.download({ jobId: "j-1", out: "/tmp/a.tar" });
      throw new Error("expected a throw");
    } catch (error) {
      const cliError = error as GpuCliError;
      expect(cliError.code).toBe("download_outcome_unknown");
      expect(cliError.outcomeUnknown).toBe(true);
    }
  });

  test("unreadable JSON is its own code for reads and the outcome code for mutations", async () => {
    const read = cli((args) =>
      args[0] === "gpu" && args[1] === "status"
        ? { exitCode: 0, stdout: "not json", stderr: "" }
        : json({}),
    );
    expect(await codeOf(read.status())).toBe("invalid_cli_json");
    const mutation = cli((args) =>
      args[0] === "gpu" && args[1] === "jobs" && args[2] === "publish"
        ? { exitCode: 0, stdout: "not json", stderr: "" }
        : json({}),
    );
    expect(
      await codeOf(
        mutation.publish({
          jobId: "j-1",
          privateRepo: "owner/repo",
          confirm: true,
        }),
      ),
    ).toBe("publish_outcome_unknown");
  });
});

describe("capabilities and the managed gate", () => {
  test("getCapabilities caches and refuses a non-object row", async () => {
    const instance = cli(() => json(["not", "an", "object"]));
    expect(await codeOf(instance.getCapabilities())).toBe(
      "invalid_capabilities",
    );
    const good = cli(() => CAPS);
    const first = await good.getCapabilities();
    expect(await good.getCapabilities()).toBe(first);
  });

  test("requireManaged refuses inference and delegates the policy gate", async () => {
    const instance = cli(() => CAPS);
    expect(await codeOf(instance.requireManaged("inference", false))).toBe(
      "invalid_arguments",
    );
    const capabilities = await instance.requireManaged("train", false);
    expect(capabilities.managed).toBeDefined();
    expect(await codeOf(instance.requireManaged("abliterate", false))).toBe(
      "capability_missing",
    );
  });
});

describe("the verb walks", () => {
  test("status, checkModel, checkJob and jobsList/jobsShow build their args", async () => {
    const calls: string[][] = [];
    const instance = cli((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "status") return json({ ok: true });
      if (args[0] === "gpu" && args[1] === "check") return json({ ok: true });
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "capabilities")
        return CAPS;
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "check")
        return json({ ok: true });
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "ls")
        return json({ jobs: [] });
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "show")
        return json({ id: "j-1" });
      return CAPS;
    });
    await instance.status();
    await instance.checkModel("micro-chat-1", {
      lora: "l",
      textOnly: true,
      contextLength: 128,
      maxSequences: 2,
    });
    await instance.checkJob("train", "micro-chat-1", {
      spot: true,
      sequenceLength: 1024,
      quantization: "q4",
      basePrecision: "bf16",
      adapter: true,
      textOnly: true,
    });
    await instance.jobsList();
    await instance.jobsShow("j-1");
    expect(calls.some((args) => args.includes("--lora"))).toBe(true);
    expect(calls.some((args) => args.includes("--spot"))).toBe(true);
    expect(calls.some((args) => args.includes("--max-sequences"))).toBe(true);
    expect(calls.some((args) => args.includes("--quantization"))).toBe(true);

    expect(await codeOf(instance.checkJob("inference", "m"))).toBe(
      "invalid_arguments",
    );
  });

  test("a non-object answer on each verb is its own refusal", async () => {
    const instance = cli(() => json("nope"));
    expect(await codeOf(instance.status())).toBe("invalid_cli_json");
    expect(await codeOf(instance.checkModel("m"))).toBe("invalid_cli_json");
    expect(await codeOf(instance.jobsList())).toBe("invalid_cli_json");
    expect(await codeOf(instance.jobsShow("j"))).toBe("invalid_cli_json");
  });

  test("quote covers the inference, tensor and managed branches", async () => {
    const calls: string[][] = [];
    const instance = cli((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "quote") return json({ quotes: [] });
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "tensor")
        return json({ quotes: [] });
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "quote")
        return json({ quotes: [] });
      return CAPS;
    });
    await instance.quote({ kind: "inference", model: "micro-chat-1" });
    await instance.quote({
      kind: "inference",
      model: "micro-chat-1",
      minutes: 30,
      region: "eu",
      spot: true,
      lora: "l",
      textOnly: true,
      contextLength: 64,
      maxSequences: 2,
    });
    await instance.quote({ kind: "tensor", file: "script.py" });
    await instance.quote({ kind: "train", model: "micro-chat-1" });
    await instance.quote({ kind: "train", resumeFrom: "j-1" });
    expect(calls.some((args) => args.includes("--resume-from"))).toBe(true);
    expect(calls.some((args) => args.includes("tensor"))).toBe(true);
    expect(calls.some((args) => args.includes("--lora"))).toBe(true);
  });

  test("quote refusals: minutes range, missing model, custom workload", async () => {
    const instance = cli((args) =>
      args[0] === "gpu" && args[1] === "quote" ? json({ quotes: [] }) : CAPS,
    );
    expect(
      await codeOf(
        instance.quote({ kind: "inference", model: "m", minutes: 2 }),
      ),
    ).toBe("invalid_arguments");
    expect(
      await codeOf(
        instance.quote({ kind: "inference", model: "m", minutes: 200 }),
      ),
    ).toBe("invalid_arguments");
    expect(await codeOf(instance.quote({ kind: "inference" }))).toBe(
      "invalid_arguments",
    );
    // The tensor branch asks capabilities first; with the kind advertised the
    // missing file is the refusal the operation reaches.
    expect(await codeOf(instance.quote({ kind: "tensor" }))).toBe(
      "invalid_arguments",
    );
    expect(await codeOf(instance.quote({ kind: "docker", model: "m" }))).toBe(
      "custom_workload_refused",
    );
  });

  test("launch requires deployment.id and carries the consent flags", async () => {
    const calls: string[][] = [];
    const instance = cli((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "launch") {
        return json({ deployment: { id: "d-1" } });
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "launch") {
        return json({ deployment: { id: "d-2" } });
      }
      return CAPS;
    });
    const launched = await instance.launch({
      kind: "inference",
      quoteId: "q-1",
      maxMicros: 2_000_000,
      acceptUnverified: true,
      acceptRestricted: true,
    });
    expect((launched as { deployment: { id: string } }).deployment.id).toBe(
      "d-1",
    );
    expect(calls.some((args) => args.includes("--accept-unverified"))).toBe(
      true,
    );
    await instance.launch({
      kind: "train",
      quoteId: "q-2",
      maxMicros: 1_000_000,
      acceptUnverified: false,
      acceptRestricted: false,
    });
    const noDeployment = cli((args) => {
      if (args[0] === "gpu" && args[1] === "launch") return json({});
      return CAPS;
    });
    expect(
      await codeOf(
        noDeployment.launch({
          kind: "inference",
          quoteId: "q-1",
          maxMicros: 1_000_000,
          acceptUnverified: false,
          acceptRestricted: false,
        }),
      ),
    ).toBe("launch_outcome_unknown");
  });

  test("stop, download, publishHelp and publish cover their shapes", async () => {
    const calls: string[][] = [];
    const instance = cli((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "stop") {
        return { exitCode: 0, stdout: "stopped", stderr: "" };
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "stop") {
        return { exitCode: 0, stdout: "stopped", stderr: "" };
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "download") {
        return json({ out: "/tmp/a.tar" });
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "publish") {
        return args.includes("--help")
          ? { exitCode: 0, stdout: "--wait is supported", stderr: "" }
          : json({ private: true });
      }
      return CAPS;
    });
    expect(await instance.stop({ kind: "inference", id: "d-1" })).toMatchObject(
      { id: "d-1", kind: "inference" },
    );
    expect(await instance.stop({ kind: "job", id: "j-1" })).toMatchObject({
      kind: "job",
    });
    expect(
      await instance.download({ jobId: "j-1", out: "/tmp/a.tar" }),
    ).toEqual({ out: "/tmp/a.tar" });
    expect(await instance.publishHelp()).toContain("--wait");
    expect(
      await instance.publish({
        jobId: "j-1",
        privateRepo: "owner/repo",
        confirm: true,
        wait: true,
      }),
    ).toEqual({ private: true });
    expect(calls.some((args) => args.includes("--wait"))).toBe(true);
    expect(
      await codeOf(
        instance.publish({
          jobId: "j-1",
          privateRepo: "owner/repo",
          confirm: false,
        }),
      ),
    ).toBe("publish_confirm_required");
  });
});
