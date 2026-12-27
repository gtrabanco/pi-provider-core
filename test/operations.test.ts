/**
 * GPU operation glue — table-driven micro-tests (unit 13, P10 / AC7).
 *
 * Chain paths covered (src/core/operations.ts — the glue the GPU tools and
 * the human `gpu` command call; every operation receives an injectable
 * `GpuExec` so the real `ProviderGpuCli` wrapper runs without a binary):
 *   - `getGpuStatus`: a CLI status answers balance + funding classification +
 *     safe deployments; a failing CLI answers `cliError` (`cli_missing` /
 *     `cli_too_old` carry the install guidance, other codes do not) and
 *     throws a `GpuCliError` when nothing else answered; a dedicated REST
 *     answer (injected fetch) can cover a missing CLI;
 *   - `checkGpu`: the kind table (inference needs a model, tensor needs a
 *     file, managed kinds need their OWNER/MODEL, a custom workload is
 *     refused `custom_workload_refused`);
 *   - `quoteGpu`: a `quotes[]` array is validated and cached (a missing array
 *     is `invalid_quote`, an empty one `no_quotes`); a resume target is
 *     checked through `canResumeGpuJob` (`resume_not_allowed`) and must keep
 *     its original kind (`resume_kind_mismatch`);
 *   - `approveGpu`: binds only to a cached quote (`unknown_quote`) and
 *     writes the approval record through the policy builder;
 *   - `launchGpu`: requires a cached quote + a valid approval (the policy's
 *     launch gate), calls the CLI and requires `deployment.id` (a missing id
 *     is `launch_outcome_unknown` with `outcomeUnknown: true`);
 *   - `showGpu` / `stopGpu`: the release predicate over the CLI answer, the
 *     `job` vs `inference` branch, a missing deployment, and the
 *     verification-error path;
 *   - `downloadGpu`: a receipt with an existing file is inspected (a
 *     policy error becomes `inspectionError`, not a throw);
 *   - `publishGpu`: the publish preconditions gate (job done, artifact,
 *     repo shape, confirm, HF token, `--wait` support via `publishHelp`),
 *     and the private=true / commit-sha response checks;
 *   - `preparePythonGpu`: the result is validated and a present file is
 *     digest-checked (a mismatch is `prepare_receipt_mismatch`, a missing
 *     file with `verifyPreparedFile` is `prepare_file_missing`);
 *   - the text formatters (quote summary/quotes/status/show/stop/download/
 *     publish/capabilities) project only the safe fields, and
 *     `formatGpuError` folds a CLI/policy error into its code + guidance.
 *
 * Error taxonomy declared:
 *   4xx — the CLI's own stderr JSON code/status rows (`invalid_arguments`,
 *         `invalid_quote`, `invalid_quote_consent`, `no_quotes`,
 *         `resume_not_allowed`, `resume_kind_mismatch`, `unknown_quote`,
 *         `custom_workload_refused`, `quote_expired`, `invalid_max_eur`,
 *         `max_below_quote`/`max_above_quote`, `consent_mismatch`,
 *         `publish_confirm_required`, `publish_job_not_done`,
 *         `publish_no_artifact`, `invalid_private_repo`, `hf_token_missing`,
 *         `publish_wait_unsupported`, `publish_not_private`,
 *         `publish_no_commit`, `prepare_receipt_mismatch`,
 *         `prepare_file_missing`);
 *   5xx — a CLI answer carrying a `status` stderr row surfaces as
 *         `GpuCliError.status` (the classifier reads it); the operations
 *         themselves never retry on a status;
 *   timeout — a `timedOut` exec answer is `cli_timeout` with
 *         `outcomeUnknown: true` (mutations must be verified, never retried);
 *   partial stream — not raised here: these are one-shot CLI/REST reads,
 *         never a stream body; a REST dedicated answer is parsed defensively
 *         and a malformed payload becomes a structured `{ok:false}`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { GpuExec, GpuExecResult } from "../src/core/cli.ts";
import { GpuCliError } from "../src/core/cli.ts";
import { GpuPolicyError } from "../src/core/policy.ts";
import {
  approveGpu,
  cachedQuotes,
  checkGpu,
  downloadGpu,
  formatCapabilitiesText,
  formatDownloadText,
  formatGpuError,
  formatPublishText,
  formatQuoteSummary,
  formatQuotesText,
  formatShowText,
  formatStatusText,
  formatStopText,
  getGpuStatus,
  launchGpu,
  preparePythonGpu,
  publishGpu,
  quoteGpu,
  showGpu,
  stopGpu,
  type GpuOperationDeps,
} from "../src/core/operations.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({
  id: "micro",
  envPrefix: "MICRO",
  defaultBaseUrl: "https://gateway.example/v1",
});

let scratch: ReturnType<typeof throwawayAgentDir>;

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-ops-");
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
  delete process.env.HF_TOKEN;
});

afterEach(() => {
  scratch.cleanup();
  deactivateProfile();
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
  delete process.env.HF_TOKEN;
});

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

/** A valid quote the operations layer can validate and cache. */
function quotePayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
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

const NOW = () => new Date("2026-12-26T10:00:00.000Z");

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

/** Deps carrying the fake exec + a throwaway agent dir + a fixed clock. */
function deps(
  handler: Handler,
  extra: Partial<GpuOperationDeps> = {},
): GpuOperationDeps {
  return { exec: exec(handler), agentDir: scratch.dir, now: NOW, ...extra };
}

describe("getGpuStatus", () => {
  test("a CLI status answers balance, funding classification and safe deployments", async () => {
    const status = await getGpuStatus(
      deps((args) => {
        if (args[0] === "gpu" && args[1] === "status") {
          return json({
            available_micros: 5_000_000,
            currency: "eur",
            active_jobs: [{ id: "j-1" }],
            deployments: [
              {
                id: "d-1",
                status: "running",
                endpoint_id: "e-1",
                base_model: "micro-chat-1",
              },
              { id: 42 },
              "not-an-object",
            ],
          });
        }
        throw new Error(`unexpected ${args.join(" ")}`);
      }),
    );
    expect(status.cli?.available_micros).toBe(5_000_000);
    expect(status.funding?.state).toBe("available");
    // every object entry survives as a projected record (unknown fields drop)
    expect(status.cli?.deployments).toEqual([
      {
        id: "d-1",
        status: "running",
        endpoint_id: "e-1",
        base_model: "micro-chat-1",
      },
      {},
    ]);
    expect(status.cliError).toBeUndefined();
  });

  test("a cli_missing status carries the install guidance; another failure does not, and no source throws", async () => {
    const noSource = (args: readonly string[]) => {
      if (args[0] === "--version") return VERSION_OK;
      const error = new Error("not found") as NodeJS.ErrnoException;
      error.code = "ENOENT";
      throw error;
    };
    // nothing answers at all: the status call itself fails loud
    await expect(getGpuStatus(deps(noSource))).rejects.toBeInstanceOf(
      GpuCliError,
    );

    // a dedicated endpoint answers, so the cliError row is returned with guidance
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ object: "list", data: [{ id: "d-1" }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as unknown as typeof fetch;
    const missing = await getGpuStatus(
      deps(noSource, { fetchImpl, resolveApiKey: async () => "sk-test" }),
    );
    expect(missing.cliError?.code).toBe("cli_missing");
    expect(missing.cliError?.guidance).toContain("micro");

    const invalid = await getGpuStatus(
      deps(
        (args) => {
          if (args[0] === "--version") return VERSION_OK;
          return { exitCode: 0, stdout: "not json", stderr: "" };
        },
        { fetchImpl, resolveApiKey: async () => "sk-test" },
      ),
    );
    expect(invalid.cliError?.code).toBe("invalid_cli_json");
    expect(invalid.cliError?.guidance).toBeUndefined();
  });

  test("no CLI and no dedicated endpoints throws a GpuCliError; a dedicated answer covers the gap", async () => {
    await expect(
      getGpuStatus(
        deps(() => {
          const error = new Error("not found") as NodeJS.ErrnoException;
          error.code = "ENOENT";
          throw error;
        }),
      ),
    ).rejects.toBeInstanceOf(GpuCliError);

    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          object: "list",
          data: [
            {
              id: "d-1",
              object: "model",
              created: 1_700_000_000,
              base_model: "micro-chat-1",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as unknown as typeof fetch;
    const status = await getGpuStatus(
      deps(
        () => {
          const error = new Error("not found") as NodeJS.ErrnoException;
          error.code = "ENOENT";
          throw error;
        },
        { fetchImpl, resolveApiKey: async () => "sk-test" },
      ),
    );
    expect(status.dedicated?.ok).toBe(true);
    expect(status.cli).toBeUndefined();
    expect(status.cliError?.code).toBe("cli_missing");
  });
});

describe("checkGpu — the kind table", () => {
  test("inference needs a model; a missing one is a policy error before any CLI call", async () => {
    const calls: string[] = [];
    await expect(
      checkGpu(
        { kind: "inference" },
        deps((args) => {
          calls.push(args.join(" "));
          return json({});
        }),
      ),
    ).rejects.toBeInstanceOf(GpuPolicyError);
    expect(calls.length).toBe(0);
    const result = await checkGpu(
      {
        kind: "inference",
        model: "micro-chat-1",
        textOnly: true,
        contextLength: 128_000,
      },
      deps((args) => {
        calls.push(args.join(" "));
        return json({ ok: true });
      }),
    );
    expect(result).toEqual({ ok: true });
    expect(calls[0]).toContain("gpu check micro-chat-1");
    expect(calls[0]).toContain("--text-only");
  });

  test("tensor needs a file; managed kinds need their OWNER/MODEL; a custom workload is refused", async () => {
    await expect(
      checkGpu(
        { kind: "tensor" },
        deps(() => json({})),
      ),
    ).rejects.toThrow(/needs file/);
    await expect(
      checkGpu(
        { kind: "train" },
        deps(() => json({})),
      ),
    ).rejects.toThrow(/OWNER\/MODEL/);
    await expect(
      checkGpu(
        { kind: "python" },
        deps(() => json({})),
      ),
    ).rejects.toThrow(/custom_workload_refused|NOT supported/);

    const tensor = await checkGpu(
      { kind: "tensor", file: "tensor.json" },
      deps((args) => {
        if (args.includes("check-tensor"))
          return json({ local_only: true, ok: true });
        throw new Error(`unexpected ${args.join(" ")}`);
      }),
    );
    expect(tensor.ok).toBe(true);
  });

  test("a managed check requires the capability gate first", async () => {
    const result = await checkGpu(
      { kind: "train", model: "owner/m1", spot: true, sequenceLength: 4096 },
      deps((args) => {
        if (args.includes("capabilities")) return CAPABILITIES_OK;
        if (args.includes("check")) return json({ ok: true });
        throw new Error(`unexpected ${args.join(" ")}`);
      }),
    );
    expect(result).toEqual({ ok: true });
  });
});

describe("quoteGpu, approveGpu — the cache and the approval gate", () => {
  test("quotes are validated and cached; a missing array and an empty list are distinct policy errors", async () => {
    const quoted = await quoteGpu(
      { kind: "inference", model: "micro-chat-1", minutes: 15 },
      deps(() => json({ quotes: [quotePayload()] })),
    );
    expect(quoted.quotes.length).toBe(1);
    expect(quoted.quotes[0]!.id).toBe("q-1");
    expect((await cachedQuotes(scratch.dir)).map((q) => q.id)).toEqual(["q-1"]);

    await expect(
      quoteGpu(
        { kind: "inference", model: "micro-chat-1" },
        deps(() => json({ no_quotes: true })),
      ),
    ).rejects.toThrow(/no quotes\[\] array/);
    await expect(
      quoteGpu(
        { kind: "inference", model: "micro-chat-1" },
        deps(() => json({ quotes: [] })),
      ),
    ).rejects.toThrow(/no_quotes|returned no quotes/);
  });

  test("a resume target must be resumable and must keep its original kind", async () => {
    const resumableJob = {
      id: "j-1",
      kind: "train",
      job_state: "stopped",
      artifact_bytes: 100,
      has_checkpoint: true,
      checkpoint_expires_at: "2026-12-27T10:00:00.000Z",
      rental: {
        status: "stopped",
        billing_ended_at: "2026-12-26T09:00:00.000Z",
      },
    };
    const resumeExec = (job: unknown) => (args: readonly string[]) => {
      if (args.includes("capabilities")) return CAPABILITIES_OK;
      if (args.includes("show")) return json({ job });
      return json({ quotes: [quotePayload()] });
    };
    await expect(
      quoteGpu(
        { kind: "train", resumeFrom: "j-1" },
        deps(resumeExec(resumableJob)),
      ),
    ).resolves.toBeDefined();

    // the guard only fires for a non-inference kind: an inference quote may
    // resume a foreign job kind by design, a managed kind must match its own
    await expect(
      quoteGpu(
        { kind: "finetune", resumeFrom: "j-1", model: "owner/m1" },
        deps(resumeExec(resumableJob)),
      ),
    ).rejects.toThrow(/resume_kind_mismatch|original kind/);

    await expect(
      quoteGpu(
        { kind: "train", resumeFrom: "j-2" },
        deps(resumeExec({ ...resumableJob, job_state: "running" })),
      ),
    ).rejects.toThrow(/resume_not_allowed|cannot be resumed|not/i);
  });

  test("approveGpu binds only to a cached quote and writes the approval record", async () => {
    await expect(
      approveGpu(
        {
          quoteId: "q-missing",
          maxEur: "2",
          acceptUnverified: false,
          acceptRestricted: false,
        },
        { agentDir: scratch.dir, now: NOW },
      ),
    ).rejects.toThrow(/unknown_quote|Unknown quote/);

    await quoteGpu(
      { kind: "inference", model: "micro-chat-1" },
      deps(() => json({ quotes: [quotePayload()] })),
    );
    const record = await approveGpu(
      {
        quoteId: "q-1",
        maxEur: "2",
        acceptUnverified: false,
        acceptRestricted: false,
      },
      { agentDir: scratch.dir, now: NOW },
    );
    expect(record.quote_id).toBe("q-1");
    expect(record.max_micros).toBe(2_000_000);
  });
});

describe("launchGpu — the approval gate and the response check", () => {
  async function seedQuote() {
    await quoteGpu(
      { kind: "inference", model: "micro-chat-1" },
      deps(() => json({ quotes: [quotePayload()] })),
    );
  }

  test("a missing quote or missing approval stops before any launch call", async () => {
    const calls: string[] = [];
    await expect(
      launchGpu(
        { quoteId: "q-missing" },
        deps((args) => {
          calls.push(args.join(" "));
          return json({});
        }),
      ),
    ).rejects.toThrow(/Unknown quote/);
    expect(calls.length).toBe(0);

    await seedQuote();
    await expect(
      launchGpu(
        { quoteId: "q-1" },
        deps((args) => {
          calls.push(args.join(" "));
          return json({});
        }),
      ),
    ).rejects.toThrow(/approval|quote/i);
    expect(calls.length).toBe(0);
  });

  test("a launch answer without deployment.id is launch_outcome_unknown with outcomeUnknown", async () => {
    await seedQuote();
    await approveGpu(
      {
        quoteId: "q-1",
        maxEur: "2",
        acceptUnverified: false,
        acceptRestricted: false,
      },
      { agentDir: scratch.dir, now: NOW },
    );
    const error = await launchGpu(
      { quoteId: "q-1", maxEur: "2" },
      deps(() => json({ deployment: {} })),
    ).catch((e) => e);
    expect(error).toBeInstanceOf(GpuCliError);
    expect(error.code).toBe("launch_outcome_unknown");
    expect(error.outcomeUnknown).toBe(true);
  });

  test("a good launch answers the deployment id, endpoint, status and raw payload", async () => {
    await seedQuote();
    await approveGpu(
      {
        quoteId: "q-1",
        maxEur: "2",
        acceptUnverified: false,
        acceptRestricted: false,
      },
      { agentDir: scratch.dir, now: NOW },
    );
    const result = await launchGpu(
      { quoteId: "q-1", maxEur: "2" },
      deps((args) => {
        if (args.includes("launch")) {
          return json({
            deployment: { id: "d-1", endpoint_id: "e-1", status: "starting" },
          });
        }
        throw new Error(`unexpected ${args.join(" ")}`);
      }),
    );
    expect(result).toMatchObject({
      quoteId: "q-1",
      kind: "inference",
      deploymentId: "d-1",
      endpointId: "e-1",
      status: "starting",
    });
  });
});

describe("showGpu / stopGpu — the release predicate", () => {
  test("showGpu folds the job's rental into the release predicate", async () => {
    const shown = await showGpu(
      "j-1",
      deps(() =>
        json({
          job: {
            id: "j-1",
            job_state: "done",
            rental: {
              status: "stopped",
              billing_ended_at: "2026-12-26T09:00:00.000Z",
            },
          },
        }),
      ),
    );
    expect(shown.released).toBe(true);
    expect(shown.release.billingEndedAt).toBe("2026-12-26T09:00:00.000Z");
  });

  test("stopGpu answers the job branch, the inference branch, and a missing deployment", async () => {
    const stoppedJob = await stopGpu(
      { id: "j-1", kind: "job" },
      deps((args) => {
        if (args.includes("stop"))
          return { exitCode: 0, stdout: "", stderr: "" };
        return json({
          job: {
            id: "j-1",
            rental: {
              status: "stopped",
              billing_ended_at: "2026-12-26T09:00:00.000Z",
            },
          },
        });
      }),
    );
    expect(stoppedJob.released).toBe(true);
    expect(stoppedJob.job?.id).toBe("j-1");

    const stoppedInference = await stopGpu(
      { id: "d-1", kind: "inference" },
      deps((args) => {
        if (args.includes("stop"))
          return { exitCode: 0, stdout: "", stderr: "" };
        return json({
          deployments: [
            {
              id: "d-1",
              rental: {
                status: "stopped",
                billing_ended_at: "2026-12-26T09:00:00.000Z",
              },
            },
          ],
        });
      }),
    );
    expect(stoppedInference.kind).toBe("inference");
    expect(stoppedInference.released).toBe(true);

    const missing = await stopGpu(
      { id: "d-404", kind: "inference" },
      deps((args) => {
        if (args.includes("stop"))
          return { exitCode: 0, stdout: "", stderr: "" };
        return json({ deployments: [] });
      }),
    );
    expect(missing.released).toBe(false);
    expect(missing.release.reason).toContain("Deployment not found");
  });

  test("a failed verification after stop answers the verificationError branch instead of throwing", async () => {
    const result = await stopGpu(
      { id: "j-1", kind: "job" },
      deps((args) => {
        if (args.includes("stop"))
          return { exitCode: 0, stdout: "", stderr: "" };
        return { exitCode: 1, stdout: "", stderr: "gpu jobs show failed" };
      }),
    );
    expect(result.released).toBe(false);
    expect(result.verificationError).toContain("failed");
    expect(result.release.reason).toContain("release verification failed");
  });
});

describe("downloadGpu and publishGpu", () => {
  test("downloadGpu inspects an existing file; a policy error becomes inspectionError", async () => {
    const out = join(scratch.dir, "artifact.tar");
    writeFileSync(out, "not a tar");
    const result = await downloadGpu(
      { jobId: "j-1", out },
      deps(() => json({ path: out }), {
        inspectArtifact: () => {
          throw new GpuPolicyError("invalid_artifact", "bad archive");
        },
      }),
    );
    expect(result.inspectionError).toBe("bad archive");
    expect(result.artifact).toBeUndefined();

    const noFile = await downloadGpu(
      { jobId: "j-1", out: join(scratch.dir, "absent.tar") },
      deps(() => json({ path: "absent.tar" })),
    );
    expect(noFile.receipt.path).toBe("absent.tar");
    expect(noFile.artifact).toBeUndefined();
  });

  test("publishGpu requires the publish preconditions before calling publish", async () => {
    const calls: string[] = [];
    const job = { id: "j-1", job_state: "done", artifact_bytes: 100 };
    await expect(
      publishGpu(
        { jobId: "j-1", privateRepo: "owner/repo", confirm: false },
        deps((args) => {
          calls.push(args.join(" "));
          if (args.includes("show")) return json({ job });
          return json({});
        }),
      ),
    ).rejects.toThrow(/confirm/i);
    expect(calls.some((c) => c.includes("publish"))).toBe(false);

    process.env.HF_TOKEN = "hf-test";
    const published = await publishGpu(
      { jobId: "j-1", privateRepo: "owner/repo", confirm: true, wait: true },
      deps(
        (args) => {
          if (args.includes("show")) return json({ job });
          if (args.includes("--help")) {
            return {
              exitCode: 0,
              stdout: "usage: gpu jobs publish --wait",
              stderr: "",
            };
          }
          return json({ private: true, commit: { sha: "abc123" } });
        },
        { env: { HF_TOKEN: "hf-test" } },
      ),
    );
    expect(published).toMatchObject({
      jobId: "j-1",
      privateRepo: "owner/repo",
      wait: true,
      sha: "abc123",
    });
  });

  test("a publish answer that is not private or has no commit sha is a policy error", async () => {
    const job = { id: "j-1", job_state: "done", artifact_bytes: 100 };
    await expect(
      publishGpu(
        { jobId: "j-1", privateRepo: "owner/repo", confirm: true },
        deps(
          (args) => {
            if (args.includes("show")) return json({ job });
            return json({ private: false, sha: "abc" });
          },
          { env: { HF_TOKEN: "hf-test" } },
        ),
      ),
    ).rejects.toThrow(/publish_not_private|private=true/);

    await expect(
      publishGpu(
        { jobId: "j-1", privateRepo: "owner/repo", confirm: true },
        deps(
          (args) => {
            if (args.includes("show")) return json({ job });
            return json({ private: true });
          },
          { env: { HF_TOKEN: "hf-test" } },
        ),
      ),
    ).rejects.toThrow(/publish_no_commit|no commit sha/);
  });
});

describe("preparePythonGpu — the receipt check", () => {
  test("the validated result is digest-checked when the file exists", async () => {
    const out = join(scratch.dir, "job.json");
    const body = '{"job":true}';
    writeFileSync(out, body);
    const sha = createHash("sha256").update(Buffer.from(body)).digest("hex");
    const result = await preparePythonGpu(
      { script: "script.py", out },
      deps(() =>
        json({
          local_only: true,
          output_bytes: Buffer.byteLength(body),
          sha256: sha,
        }),
      ),
    );
    expect(result.sha256).toBe(sha);
  });

  test("a size/sha mismatch and a missing file with verifyPreparedFile are policy errors", async () => {
    const out = join(scratch.dir, "job.json");
    writeFileSync(out, "different");
    const rightSha = createHash("sha256")
      .update(Buffer.from("different"))
      .digest("hex");
    await expect(
      preparePythonGpu(
        { script: "script.py", out },
        deps(() =>
          json({ local_only: true, output_bytes: 1, sha256: rightSha }),
        ),
      ),
    ).rejects.toThrow(/prepare_receipt_mismatch|does not match/);

    await expect(
      preparePythonGpu(
        { script: "script.py", out: join(scratch.dir, "absent.json") },
        deps(
          () =>
            json({ local_only: true, output_bytes: 0, sha256: "0".repeat(64) }),
          { verifyPreparedFile: true },
        ),
      ),
    ).rejects.toThrow(/prepare_file_missing|does not exist/);
  });
});

describe("the text formatters", () => {
  const quote = quotePayload() as never;
  test("a quote summary projects the safe fields and its consent flags", () => {
    const line = formatQuoteSummary(quote);
    expect(line).toContain("q-1");
    expect(line).toContain("micro-chat-1");
    expect(line).toContain("A100");
    expect(line).not.toContain("expires null");
    expect(formatQuotesText([quote])).toContain("Quotes (compare price");
  });

  test("the status text covers the CLI, dedicated, error and no-source branches", () => {
    const withCli = formatStatusText({
      cli: {
        available_micros: 5_000_000,
        deployments: [{ id: "d-1", status: "running" }],
      },
      funding: {
        state: "available",
        available_micros: 5_000_000,
        canStartNewRental: true,
        requiresFreshQuoteAfterTopUp: false,
      },
    });
    expect(withCli).toContain("Balance:");
    expect(withCli).toContain("deployments:");
    const withDedicated = formatStatusText({
      dedicated: {
        ok: true,
        endpoints: [
          { id: "d-1", base_model: "micro-chat-1", created: 1_700_000_000 },
        ],
      },
    });
    expect(withDedicated).toContain("dedicated endpoints");
    const withError = formatStatusText({
      cliError: {
        code: "cli_missing",
        message: "not found",
        guidance: "install it",
      },
    });
    expect(withError).toContain("CLI: cli_missing");
    expect(withError).toContain("install it");
    expect(formatStatusText({})).toContain("No dedicated endpoints");
  });

  test("show / stop / download / publish / capabilities texts name their fields", () => {
    expect(
      formatShowText({
        job: {
          id: "j-1",
          job_state: "done",
          artifact_bytes: 10,
          has_checkpoint: true,
          kind: "train",
        },
        released: true,
        release: {
          released: true,
          billed: true,
          status: "stopped",
          billingEndedAt: "then",
        },
      }),
    ).toContain("job_state=done");
    expect(
      formatStopText({
        id: "j-1",
        kind: "job",
        released: false,
        release: {
          released: false,
          billed: false,
          status: "running",
          billingEndedAt: null,
          reason: "not terminal",
        },
      }),
    ).toContain("released=no");
    expect(
      formatDownloadText({
        receipt: { path: "a.tar" },
        inspectionError: "bad",
      }),
    ).toContain("inspection: bad");
    expect(
      formatDownloadText({
        receipt: { path: "a.tar" },
        artifact: {
          entries: [{ name: "report.json", size: 3, type: "file" }],
          report: {
            name: "report.json",
            size: 3,
            truncated: false,
            text: "{}",
          },
        },
      } as never),
    ).toContain("report.json");
    expect(
      formatPublishText({
        jobId: "j-1",
        privateRepo: "o/r",
        wait: true,
        sha: "abc",
        raw: {},
      }),
    ).toContain("Published j-1");
    expect(
      formatCapabilitiesText({
        version: 1,
        managed: { available: true, kinds: ["train"] },
      }),
    ).toContain("kinds=train");
  });

  test("formatGpuError folds a CLI or policy error into code + guidance", () => {
    expect(
      formatGpuError(
        new GpuCliError("launch_outcome_unknown", "unknown", {
          outcomeUnknown: true,
        }),
      ),
    ).toContain("launch_outcome_unknown:");
    expect(
      formatGpuError(new GpuPolicyError("invalid_quote", "bad quote")),
    ).toContain("invalid_quote: bad quote");
    expect(formatGpuError(new Error("plain"))).toBe("plain");
    expect(formatGpuError("not an error")).toBe("not an error");
  });
});
