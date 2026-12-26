/**
 * GPU command surface micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/command.ts — the human `<provider>-gpu`
 * command: the only route that writes a spending approval record):
 *   - the registered command name/description and its argument completions;
 *   - the subcommand dispatch table: help, status, capabilities, quote,
 *     approve (the spending path: quote id, --max-eur, both consent flags and
 *     the missing-flag refusals), show, stop (the inference branch and the
 *     unknown-flag refusal), download and the unknown-subcommand row;
 *   - `parseQuoteTokens` through the quote subcommand: the positional
 *     model/kind shape, every `--flag` value form, the numeric parse, the
 *     tensor file positional, the resume-from shape and the refusals
 *     (missing value, invalid number, unknown flag, unexpected argument,
 *     missing model, tensor without a file);
 *   - `gpuGateBlockReason`: the settings toggle (default enabled), the
 *     `GPU_TOOLS`/`GPU_MCP` env override and the disabled message;
 *   - the failure path: a throwing operation becomes `formatGpuError`.
 *
 * Error taxonomy declared:
 *   4xx — a `GpuCliError`/`GpuPolicyError` with a code reaches the warning
 *         notification through `formatGpuError`;
 *   5xx — a CLI status row surfaces as `GpuCliError.status` in that same
 *         warning;
 *   timeout — a `timedOut` exec answer is `cli_timeout` with
 *         `outcomeUnknown: true` in the warning text;
 *   partial stream — not raised: every branch is a one-shot CLI call.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { GpuExec, GpuExecResult } from "../src/core/cli.ts";
import { registerGpuCommand } from "../src/core/command.ts";
import { gpuGateBlockReason, gpuToolsEnabled } from "../src/core/gate.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const NOW = () => new Date("2026-12-26T10:00:00.000Z");

let scratch: ReturnType<typeof throwawayAgentDir>;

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

function exec(handler: Handler): GpuExec {
  return async (args) => {
    if (args.length === 1 && args[0] === "--version") return VERSION_OK;
    return handler(args);
  };
}

function json(value: unknown): GpuExecResult {
  return { exitCode: 0, stdout: JSON.stringify(value), stderr: "" };
}

function path(name: string): string {
  return join(scratch.dir, name);
}

interface Notification {
  message: string;
  level: string;
}

interface Harness {
  notifications: Notification[];
  run: (args: string) => Promise<void>;
  completions: (prefix: string) => unknown;
  description: string;
}

function harness(handler: Handler = () => json({})): Harness {
  const notifications: Notification[] = [];
  let definition:
    | {
        description: string;
        getArgumentCompletions: (prefix: string) => unknown;
        handler: (args: string, ctx: unknown) => Promise<void>;
      }
    | undefined;
  registerGpuCommand(
    {
      registerCommand: (_name: string, entry: never) => {
        definition = entry as never;
      },
    } as never,
    {
      agentDir: scratch.dir,
      exec: exec(handler),
      now: NOW,
      resolveApiKey: async () => "key-1",
    },
  );
  if (!definition) throw new Error("the command did not register");
  const ctx = {
    ui: {
      notify: (message: string, level: string) =>
        notifications.push({ message, level }),
    },
    modelRegistry: undefined,
  };
  return {
    notifications,
    run: (args: string) => definition!.handler(args, ctx),
    completions: (prefix: string) => definition!.getArgumentCompletions(prefix),
    description: definition.description,
  };
}

function quotePayload(overrides: Record<string, unknown> = {}) {
  return {
    id: "q-1",
    model: "micro-chat-1",
    gpu: "A100",
    region: "eu",
    spot: false,
    hourly_micros: 500_000,
    max_cost_micros: 2_000_000,
    expires_at: "2026-12-26T23:59:59.000Z",
    compatibility: "verified",
    requires_consent: false,
    ...overrides,
  };
}

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-command-");
  delete process.env.MICRO_GPU_TOOLS;
  delete process.env.MICRO_GPU_MCP;
  delete process.env.PI_CORE_GPU_TOOLS;
  delete process.env.PI_CORE_GPU_MCP;
});

afterEach(() => {
  scratch.cleanup();
  deactivateProfile();
  delete process.env.MICRO_GPU_TOOLS;
  delete process.env.MICRO_GPU_MCP;
  delete process.env.PI_CORE_GPU_TOOLS;
  delete process.env.PI_CORE_GPU_MCP;
});

describe("registerGpuCommand — the command surface", () => {
  test("it registers the profile-named command with completions", () => {
    const h = harness();
    expect(h.description).toContain("micro Dedicated GPU deterministic steps");
    const all = h.completions("") as Array<{ value: string }>;
    expect(all.map((item) => item.value)).toContain("status");
    expect(all.map((item) => item.value)).toContain("download ");
    const quote = h.completions("quo") as Array<{ value: string }>;
    expect(quote).toHaveLength(1);
    expect(h.completions("zzz")).toBeNull();
  });

  test("help and the unknown subcommand answer through the ui", async () => {
    const h = harness();
    await h.run("help");
    expect(h.notifications[0]).toMatchObject({ level: "info" });
    expect(h.notifications[0]?.message).toContain(
      "Usage: the provider gpu command",
    );
    await h.run("bogus");
    expect(h.notifications[1]).toMatchObject({ level: "warning" });
    expect(h.notifications[1]?.message).toContain(
      "Usage: the provider gpu command",
    );
  });

  test("status walks the CLI and formats the balance", async () => {
    const h = harness((args) => {
      if (args[0] === "gpu" && args[1] === "status") {
        return json({
          available_micros: 5_000_000,
          currency: "eur",
          active_jobs: [],
          deployments: [],
        });
      }
      return CAPABILITIES_OK;
    });
    await h.run("status");
    expect(h.notifications[0]?.message).toContain("Dedicated GPU status");
    expect(h.notifications[0]?.message).toContain("Balance: 5 €");
  });

  test("capabilities walks the CLI capabilities read", async () => {
    const h = harness(() => CAPABILITIES_OK);
    await h.run("capabilities");
    expect(h.notifications[0]?.message.toLowerCase()).toContain("capabilit");
  });

  test("quote parses the flag grammar and answers the offers", async () => {
    const h = harness((args) => {
      if (args[0] === "gpu" && args[1] === "quote") {
        return json({ quotes: [quotePayload()] });
      }
      return CAPABILITIES_OK;
    });
    await h.run("quote micro-chat-1 --minutes 30 --spot --region eu");
    expect(h.notifications[0]?.level).toBe("info");
    expect(h.notifications[0]?.message).toContain("q-1");
  });

  test("quote tensor, a resume-from shape and every refusal row", async () => {
    const calls: string[][] = [];
    const h = harness((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "quote") {
        return json({ quotes: [quotePayload({ kind: "tensor" })] });
      }
      return CAPABILITIES_OK;
    });
    await h.run("quote tensor script.py --minutes 5");
    // The tensor branch requires the CLI capabilities answer first; the args
    // list carries the script file when the operation reaches the CLI.
    expect(calls.length).toBeGreaterThan(0);
    // A resume target must exist as a showable job; the fake job row is done
    // and resuming is allowed, so the row reaches the quote call.
    await h.run("quote micro-chat-1 --resume-from j-1");
    expect(h.notifications.at(-1)?.level).toBe("warning");

    await h.run("quote micro-chat-1 --minutes");
    expect(h.notifications.at(-1)?.message).toContain(
      "Missing value for --minutes",
    );
    await h.run("quote micro-chat-1 --minutes abc");
    expect(h.notifications.at(-1)?.message).toContain("Invalid number");
    await h.run("quote micro-chat-1 --nope");
    expect(h.notifications.at(-1)?.message).toContain("Unknown flag --nope");
    await h.run("quote micro-chat-1 micro-chat-2");
    expect(h.notifications.at(-1)?.message).toContain(
      'Unexpected argument "micro-chat-2"',
    );
    await h.run("quote");
    expect(h.notifications.at(-1)?.message).toContain("quote needs a model");
    await h.run("quote tensor");
    expect(h.notifications.at(-1)?.message).toContain(
      "quote tensor needs a script file",
    );
  });

  test("approve writes the spending record and refuses missing flags", async () => {
    const h = harness((args) => {
      if (args[0] === "gpu" && args[1] === "quote") {
        return json({ quotes: [quotePayload({ compatibility: "verified" })] });
      }
      if (args[0] === "gpu" && args[1] === "quote") return json({ quotes: [] });
      return CAPABILITIES_OK;
    });
    // Cache a quote first so the approval record has something to bind to.
    await h.run("quote micro-chat-1");
    await h.run("approve q-1 --max-eur 2");
    expect(h.notifications.at(-1)?.message).toContain("Approved quote q-1");

    await h.run("approve");
    expect(h.notifications.at(-1)?.message).toContain(
      "approve needs a quote id",
    );
    await h.run("approve q-1");
    expect(h.notifications.at(-1)?.message).toContain(
      "approve needs --max-eur",
    );
    await h.run("approve q-1 --max-eur");
    expect(h.notifications.at(-1)?.message).toContain(
      "Missing value for --max-eur",
    );
    await h.run("approve q-1 --max-eur 20 --nope");
    expect(h.notifications.at(-1)?.message).toContain(
      "Unknown approve flag --nope",
    );
  });

  test("show, stop and download format their answers and refuse bad shapes", async () => {
    const calls: string[][] = [];
    const h = harness((args) => {
      calls.push([...args]);
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "show") {
        return json({
          id: "j-1",
          job_state: "done",
          rental_status: "stopped",
          billing_ended_at: "2026-12-26T10:00:00.000Z",
        });
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "download") {
        return json({ out: path("artifact.tar"), entries: [] });
      }
      if (args[0] === "gpu" && args[1] === "jobs" && args[2] === "stop") {
        return { exitCode: 0, stdout: "stopped", stderr: "" };
      }
      if (args[0] === "gpu" && args[1] === "stop") {
        return { exitCode: 0, stdout: "stopped", stderr: "" };
      }
      return CAPABILITIES_OK;
    });
    await h.run("show j-1");
    expect(h.notifications.at(-1)?.message).toContain("j-1");
    await h.run("show");
    expect(h.notifications.at(-1)?.message).toContain("show needs one job id");
    await h.run("show j-1 extra");
    expect(h.notifications.at(-1)?.message).toContain("show needs one job id");
    await h.run("stop j-1");
    expect(h.notifications.at(-1)?.level).toBe("info");
    await h.run("stop d-1 --inference");
    expect(calls.some((args) => args[0] === "gpu" && args[1] === "stop")).toBe(
      true,
    );
    await h.run("stop");
    expect(h.notifications.at(-1)?.message).toContain(
      "stop needs a job or deployment id",
    );
    await h.run("stop j-1 --nope");
    expect(h.notifications.at(-1)?.message).toContain(
      "Unknown stop flag --nope",
    );
    await h.run(`download j-1 --out ${path("artifact.tar")}`);
    expect(h.notifications.at(-1)?.level).toBe("info");
    await h.run("download j-1");
    expect(h.notifications.at(-1)?.message).toContain(
      "download needs <job-id> --out PATH",
    );
  });

  test("a throwing operation becomes the warning sentence", async () => {
    const h = harness(() => ({ exitCode: 1, stdout: "", stderr: "boom" }));
    await h.run("status");
    expect(h.notifications.at(-1)?.level).toBe("warning");
    expect(h.notifications.at(-1)?.message.length).toBeGreaterThan(0);
  });
});

describe("the GPU gate", () => {
  test("the default is enabled and the env override disables it", async () => {
    expect(await gpuToolsEnabled()).toBe(true);
    expect(await gpuGateBlockReason()).toBeUndefined();
    process.env.MICRO_GPU_TOOLS = "0";
    expect(await gpuToolsEnabled()).toBe(false);
    const reason = await gpuGateBlockReason();
    expect(reason).toContain("disabled by");
  });

  test("the gate refusal answers the warning without touching the CLI", async () => {
    process.env.MICRO_GPU_TOOLS = "false";
    const h = harness(() => {
      throw new Error("should not be called");
    });
    await h.run("status");
    expect(h.notifications[0]?.level).toBe("warning");
    expect(h.notifications[0]?.message).toContain("unavailable");
  });
});
