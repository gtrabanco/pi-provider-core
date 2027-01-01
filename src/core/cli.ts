/**
 * Injectable wrapper for the provider's GPU CLI (issue #120, S3).
 *
 * Contract:
 *   - version gate: >= 0.2.14 before any operation;
 *   - capabilities --json before hosted managed-job operations;
 *   - stdout and stderr stay separated and the exit code is checked first;
 *   - JSON is validated and malformed output is loud;
 *   - mutation commands (launch/publish) turn lost or unreadable output into
 *     an explicit outcome-unknown error, never a silent retry;
 *   - never reads or prints credential files (the CLI owns its own session).
 */

import { spawn } from "node:child_process";
import { activeProfile } from "./profile.ts";
import {
  GpuPolicyError,
  assertManagedCapabilities,
  formatMicrosAsEur,
  refuseCustomWorkload,
  validateCheckImageResult,
  validatePreparePythonResult,
  type GpuCapabilities,
  type GpuQuoteKind,
  type ManagedJobKind,
} from "./policy.ts";

/** The CLI binary, provider-chosen via the profile's `gpuCliBin` default. */
export function gpuCliBin(): string {
  // Unset: the provider id, never a vendor literal.
  return (
    activeProfile().defaults?.gpuCliBin ?? activeProfile().id.toLowerCase()
  );
}
export const GPU_MIN_CLI_VERSION = "0.2.14";
const DEFAULT_CLI_TIMEOUT_MS = 30_000;
const MAX_CLI_OUTPUT_BYTES = 8 * 1024 * 1024;
const ERROR_TEXT_CAP = 2_000;

export interface GpuExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
}

export interface GpuExecOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  cwd?: string;
}

export type GpuExec = (
  args: readonly string[],
  options?: GpuExecOptions,
) => Promise<GpuExecResult>;

export class GpuCliError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly exitCode?: number;
  readonly outcomeUnknown?: boolean;
  constructor(
    code: string,
    message: string,
    options: {
      status?: number;
      exitCode?: number;
      outcomeUnknown?: boolean;
    } = {},
  ) {
    super(message);
    this.name = "GpuCliError";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    if (options.exitCode !== undefined) this.exitCode = options.exitCode;
    if (options.outcomeUnknown !== undefined)
      this.outcomeUnknown = options.outcomeUnknown;
  }
}

function capErrorText(text: string): string {
  return text.length > ERROR_TEXT_CAP
    ? `${text.slice(0, ERROR_TEXT_CAP)}…`
    : text;
}

/** Default executor: `spawn` with no shell, separate streams, timeout and signal. */
export function createNodeGpuExec(bin: string = gpuCliBin()): GpuExec {
  return (args, options = {}) =>
    new Promise<GpuExecResult>((resolve, reject) => {
      const child = spawn(bin, [...args], {
        stdio: ["ignore", "pipe", "pipe"],
        cwd: options.cwd,
        shell: false,
      });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let settled = false;
      const limit = options.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, limit);
      const onAbort = () => child.kill("SIGKILL");
      options.signal?.addEventListener("abort", onAbort, { once: true });
      const finish = (result: GpuExecResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        resolve(result);
      };
      child.stdout?.setEncoding("utf8");
      child.stderr?.setEncoding("utf8");
      child.stdout?.on("data", (chunk: string) => {
        if (stdout.length < MAX_CLI_OUTPUT_BYTES)
          stdout += chunk.slice(0, MAX_CLI_OUTPUT_BYTES - stdout.length);
      });
      child.stderr?.on("data", (chunk: string) => {
        if (stderr.length < MAX_CLI_OUTPUT_BYTES)
          stderr += chunk.slice(0, MAX_CLI_OUTPUT_BYTES - stderr.length);
      });
      child.on("error", (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
        reject(error);
      });
      child.on("close", (code) => {
        finish({
          exitCode: code ?? -1,
          stdout,
          stderr,
          ...(timedOut ? { timedOut: true } : {}),
        });
      });
    });
}

export function parseCliVersion(output: string): string | undefined {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(output);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : undefined;
}

/** @deprecated Use `parseCliVersion`. */
export const parseNanCliVersion = parseCliVersion;

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((part) => Number.parseInt(part, 10));
  const pb = b.split(".").map((part) => Number.parseInt(part, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const av = pa[i] ?? 0;
    const bv = pb[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

export interface QuoteCliRequest {
  kind?: GpuQuoteKind | string;
  model?: string;
  file?: string;
  minutes?: number;
  region?: string;
  spot?: boolean;
  lora?: string;
  textOnly?: boolean;
  contextLength?: number;
  maxSequences?: number;
  dataId?: string;
  steps?: number;
  sequenceLength?: number;
  learningRate?: number;
  seed?: number;
  rank?: number;
  basePrecision?: string;
  adapter?: boolean;
  quantization?: string;
  diffusion?: number;
  resumeFrom?: string;
}

export interface LaunchCliRequest {
  kind: GpuQuoteKind | string;
  quoteId: string;
  maxMicros: number;
  acceptUnverified: boolean;
  acceptRestricted: boolean;
  spot?: boolean;
}

export interface ProviderGpuCliOptions {
  exec?: GpuExec;
  bin?: string;
  timeoutMs?: number;
  now?: () => Date;
}

function wrapPolicyError(error: unknown): never {
  if (error instanceof GpuPolicyError) {
    throw new GpuCliError(error.code, error.message);
  }
  throw error;
}

interface ParsedStderr {
  code?: string;
  message?: string;
  status?: number;
}

function parseStderrError(stderr: string): ParsedStderr | undefined {
  const trimmed = stderr.trim();
  if (trimmed === "") return undefined;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const code =
        typeof parsed.error === "string"
          ? parsed.error
          : typeof parsed.code === "string"
            ? parsed.code
            : undefined;
      const message =
        typeof parsed.message === "string" ? parsed.message : undefined;
      const status =
        typeof parsed.status === "number" ? parsed.status : undefined;
      return {
        ...(code ? { code } : {}),
        ...(message ? { message } : {}),
        ...(status !== undefined ? { status } : {}),
      };
    }
  } catch {
    // Plain text stderr is handled by the caller as a generic CLI error.
  }
  return undefined;
}

export class ProviderGpuCli {
  /** The binary name for user-facing messages. */
  private readonly bin: string;
  private readonly exec: GpuExec;
  private readonly timeoutMs: number;
  private versionPromise?: Promise<string>;
  private capabilitiesPromise?: Promise<GpuCapabilities>;

  constructor(options: ProviderGpuCliOptions = {}) {
    this.bin = options.bin ?? gpuCliBin();
    this.exec = options.exec ?? createNodeGpuExec(this.bin);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_CLI_TIMEOUT_MS;
  }

  private async raw(
    args: readonly string[],
    options: GpuExecOptions = {},
  ): Promise<GpuExecResult> {
    let result: GpuExecResult;
    try {
      result = await this.exec(args, {
        timeoutMs: options.timeoutMs ?? this.timeoutMs,
        signal: options.signal,
        cwd: options.cwd,
      });
    } catch (error) {
      if (error instanceof GpuCliError) throw error;
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code === "ENOENT") {
        throw new GpuCliError(
          "cli_missing",
          `${this.bin} CLI not found: install the ${activeProfile().name} CLI ${GPU_MIN_CLI_VERSION}+ on PATH; no request was sent.`,
        );
      }
      throw new GpuCliError(
        "cli_exec_failed",
        `${this.bin} CLI could not be executed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (result.timedOut) {
      throw new GpuCliError(
        "cli_timeout",
        `${this.bin} CLI timed out after ${options.timeoutMs ?? this.timeoutMs}ms; mutation outcomes are uncertain and must be verified before retrying.`,
        { exitCode: result.exitCode, outcomeUnknown: true },
      );
    }
    return result;
  }

  private throwForExit(
    args: readonly string[],
    result: GpuExecResult,
    mutation: boolean,
    outcomeCode: string,
  ): never {
    const parsed = parseStderrError(result.stderr);
    const code = parsed?.code ?? (mutation ? outcomeCode : "cli_error");
    const fallback = capErrorText(
      result.stderr.trim() ||
        result.stdout.trim() ||
        `${this.bin} CLI exited with code ${result.exitCode}`,
    );
    const message = parsed?.message
      ? `${code}: ${capErrorText(parsed.message)}`
      : `${code}: ${fallback}`;
    const outcomeUnknown =
      mutation && (code === outcomeCode || parsed?.code === undefined);
    throw new GpuCliError(
      code,
      `${this.bin} ${args.join(" ")} failed: ${message}`,
      {
        ...(parsed?.status !== undefined ? { status: parsed.status } : {}),
        exitCode: result.exitCode,
        outcomeUnknown,
      },
    );
  }

  private async runJson(
    args: readonly string[],
    options: {
      mutation?: boolean;
      outcomeCode?: string;
      timeoutMs?: number;
      signal?: AbortSignal;
    } = {},
  ): Promise<unknown> {
    const mutation = options.mutation === true;
    const outcomeCode = options.outcomeCode ?? "mutation_outcome_unknown";
    const result = await this.raw(args, {
      timeoutMs: options.timeoutMs,
      signal: options.signal,
    });
    if (result.exitCode !== 0) {
      this.throwForExit(args, result, mutation, outcomeCode);
    }
    try {
      return JSON.parse(result.stdout) as unknown;
    } catch {
      if (mutation) {
        throw new GpuCliError(
          outcomeCode,
          `${this.bin} ${args.join(" ")} produced unreadable output; mutation outcome is unknown. Verify state before any retry.`,
          { exitCode: result.exitCode, outcomeUnknown: true },
        );
      }
      throw new GpuCliError(
        "invalid_cli_json",
        `${this.bin} ${args.join(" ")} returned invalid JSON: ${capErrorText(result.stdout.trim())}`,
        { exitCode: result.exitCode },
      );
    }
  }

  /** Assert the CLI --version parses and is >= 0.2.14; returns the version. */
  async getVersion(): Promise<string> {
    if (!this.versionPromise) {
      this.versionPromise = (async () => {
        const result = await this.raw(["--version"]);
        if (result.exitCode !== 0) {
          throw new GpuCliError(
            "cli_missing",
            `${this.bin} --version failed with exit code ${result.exitCode}: ${capErrorText(result.stderr.trim() || result.stdout.trim())}`,
            { exitCode: result.exitCode },
          );
        }
        const parsed = parseCliVersion(result.stdout || result.stderr);
        if (!parsed) {
          throw new GpuCliError(
            "invalid_cli_version",
            `${this.bin} --version returned an unreadable version: ${capErrorText(result.stdout.trim() || result.stderr.trim())}`,
          );
        }
        if (compareSemver(parsed, GPU_MIN_CLI_VERSION) < 0) {
          throw new GpuCliError(
            "cli_too_old",
            `${this.bin} CLI ${parsed} is too old; ${GPU_MIN_CLI_VERSION}+ is required (update the CLI). Nothing was sent.`,
          );
        }
        return parsed;
      })();
    }
    return this.versionPromise;
  }

  async getCapabilities(): Promise<GpuCapabilities> {
    await this.getVersion();
    if (!this.capabilitiesPromise) {
      this.capabilitiesPromise = (async () => {
        const value = await this.runJson([
          "gpu",
          "jobs",
          "capabilities",
          "--json",
        ]);
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          throw new GpuCliError(
            "invalid_capabilities",
            "gpu jobs capabilities returned no JSON object.",
          );
        }
        return value as GpuCapabilities;
      })();
    }
    return this.capabilitiesPromise;
  }

  async requireManaged(kind: string, spot: boolean): Promise<GpuCapabilities> {
    if (kind === "inference") {
      throw new GpuCliError(
        "invalid_arguments",
        "inference is not a managed job kind.",
      );
    }
    try {
      const capabilities = await this.getCapabilities();
      return assertManagedCapabilities(capabilities, { kind, spot });
    } catch (error) {
      if (error instanceof GpuPolicyError) wrapPolicyError(error);
      throw error;
    }
  }

  async status(): Promise<Record<string, unknown>> {
    await this.getVersion();
    const value = await this.runJson(["gpu", "status", "--json"]);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu status --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async checkModel(
    model: string,
    options: {
      lora?: string;
      textOnly?: boolean;
      contextLength?: number;
      maxSequences?: number;
    } = {},
  ): Promise<Record<string, unknown>> {
    await this.getVersion();
    const args = ["gpu", "check", model];
    if (options.lora) args.push("--lora", options.lora);
    if (options.textOnly) args.push("--text-only");
    if (options.contextLength !== undefined)
      args.push("--context-length", String(options.contextLength));
    if (options.maxSequences !== undefined)
      args.push("--max-sequences", String(options.maxSequences));
    args.push("--json");
    const value = await this.runJson(args);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu check --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async checkJob(
    kind: ManagedJobKind | string,
    model: string | undefined,
    options: {
      spot?: boolean;
      sequenceLength?: number;
      quantization?: string;
      basePrecision?: string;
      adapter?: boolean;
      textOnly?: boolean;
    } = {},
  ): Promise<Record<string, unknown>> {
    if (kind === "inference")
      throw new GpuCliError(
        "invalid_arguments",
        "checkJob requires a managed job kind.",
      );
    await this.requireManaged(kind, options.spot ?? false);
    const args = ["gpu", "jobs", "check", kind];
    if (model) args.push(model);
    if (options.spot) args.push("--spot");
    if (options.sequenceLength !== undefined)
      args.push("--sequence-length", String(options.sequenceLength));
    if (options.quantization) args.push("--quantization", options.quantization);
    if (options.basePrecision)
      args.push("--base-precision", options.basePrecision);
    if (options.adapter) args.push("--adapter");
    if (options.textOnly) args.push("--text-only");
    args.push("--json");
    const value = await this.runJson(args);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu jobs check --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async checkImage(
    directory: string,
    digest: string,
  ): Promise<Record<string, unknown>> {
    await this.getVersion();
    if (!/^sha256:[0-9a-f]{64}$/.test(digest)) {
      throw new GpuCliError(
        "invalid_digest",
        "Image digest must be sha256:<64 lowercase hex>.",
      );
    }
    const value = await this.runJson([
      "gpu",
      "jobs",
      "check-image",
      directory,
      "--digest",
      digest,
      "--json",
    ]);
    try {
      return validateCheckImageResult(value, digest) as unknown as Record<
        string,
        unknown
      >;
    } catch (error) {
      wrapPolicyError(error);
    }
  }

  async checkTensor(file: string): Promise<Record<string, unknown>> {
    await this.getVersion();
    const value = await this.runJson([
      "gpu",
      "jobs",
      "check-tensor",
      file,
      "--json",
    ]);
    if (
      !value ||
      typeof value !== "object" ||
      Array.isArray(value) ||
      (value as { local_only?: unknown }).local_only !== true
    ) {
      throw new GpuCliError(
        "invalid_check_tensor",
        "check-tensor must return local_only=true.",
      );
    }
    return value as Record<string, unknown>;
  }

  async preparePython(input: {
    script: string;
    input?: string;
    out: string;
  }): Promise<Record<string, unknown>> {
    await this.getVersion();
    const args = ["gpu", "jobs", "prepare-python", input.script];
    if (input.input) args.push("--input", input.input);
    args.push("--out", input.out, "--json");
    const value = await this.runJson(args);
    try {
      return validatePreparePythonResult(value) as unknown as Record<
        string,
        unknown
      >;
    } catch (error) {
      wrapPolicyError(error);
    }
  }

  async quote(request: QuoteCliRequest): Promise<Record<string, unknown>> {
    await this.getVersion();
    const kind = request.kind ?? "inference";
    if (
      kind !== "inference" &&
      ![
        "train",
        "finetune",
        "abliterate",
        "simulation",
        "quantize",
        "tensor",
      ].includes(kind)
    ) {
      try {
        refuseCustomWorkload(kind);
      } catch (error) {
        wrapPolicyError(error);
      }
    }
    const minutes = request.minutes ?? 15;
    if (!Number.isSafeInteger(minutes) || minutes < 5 || minutes > 120) {
      throw new GpuCliError(
        "invalid_arguments",
        "--minutes must be an integer from 5 to 120.",
      );
    }
    const args: string[] = [];
    if (kind === "inference") {
      if (!request.model)
        throw new GpuCliError(
          "invalid_arguments",
          "Inference quote needs an OWNER/MODEL.",
        );
      args.push("gpu", "quote", request.model, "--minutes", String(minutes));
      if (request.region) args.push("--region", request.region);
      if (request.spot) args.push("--spot");
      if (request.lora) args.push("--lora", request.lora);
      if (request.textOnly) args.push("--text-only");
      if (request.contextLength !== undefined)
        args.push("--context-length", String(request.contextLength));
      if (request.maxSequences !== undefined)
        args.push("--max-sequences", String(request.maxSequences));
      args.push("--json");
    } else if (kind === "tensor") {
      await this.requireManaged("tensor", request.spot === true);
      if (!request.file)
        throw new GpuCliError(
          "invalid_arguments",
          "Tensor quote needs a script file.",
        );
      args.push(
        "gpu",
        "jobs",
        "tensor",
        request.file,
        "--minutes",
        String(minutes),
      );
      if (request.region) args.push("--region", request.region);
      if (request.spot) args.push("--spot");
      args.push("--json");
    } else {
      await this.requireManaged(kind, request.spot === true);
      args.push("gpu", "jobs", "quote", kind);
      if (request.resumeFrom) {
        args.push("--resume-from", request.resumeFrom);
      } else {
        if (request.model) args.push(request.model);
        else if (kind !== "simulation") {
          throw new GpuCliError(
            "invalid_arguments",
            `Job quote ${kind} needs an OWNER/MODEL.`,
          );
        }
        if (request.dataId) args.push("--data-id", request.dataId);
        if (request.steps !== undefined)
          args.push("--steps", String(request.steps));
        if (request.sequenceLength !== undefined)
          args.push("--sequence-length", String(request.sequenceLength));
        if (request.learningRate !== undefined)
          args.push("--learning-rate", String(request.learningRate));
        if (request.seed !== undefined)
          args.push("--seed", String(request.seed));
        if (request.rank !== undefined)
          args.push("--rank", String(request.rank));
        if (request.basePrecision)
          args.push("--base-precision", request.basePrecision);
        if (request.adapter) args.push("--adapter");
        if (request.quantization)
          args.push("--quantization", request.quantization);
        if (request.diffusion !== undefined)
          args.push("--diffusion", String(request.diffusion));
      }
      args.push("--minutes", String(minutes));
      if (request.region) args.push("--region", request.region);
      if (request.spot) args.push("--spot");
      args.push("--json");
    }
    const value = await this.runJson(args);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu quote --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async launch(request: LaunchCliRequest): Promise<Record<string, unknown>> {
    await this.getVersion();
    const kind = request.kind;
    if (
      kind !== "inference" &&
      ![
        "train",
        "finetune",
        "abliterate",
        "simulation",
        "quantize",
        "tensor",
      ].includes(kind)
    ) {
      try {
        refuseCustomWorkload(kind);
      } catch (error) {
        wrapPolicyError(error);
      }
    }
    if (kind !== "inference")
      await this.requireManaged(kind, request.spot === true);
    const maxEur = formatMicrosAsEur(request.maxMicros);
    const args =
      kind === "inference"
        ? ["gpu", "launch", request.quoteId, "--max-eur", maxEur]
        : ["gpu", "jobs", "launch", request.quoteId, "--max-eur", maxEur];
    if (request.acceptUnverified) args.push("--accept-unverified");
    if (request.acceptRestricted) args.push("--accept-restricted");
    args.push("--json");
    const value = await this.runJson(args, {
      mutation: true,
      outcomeCode: "launch_outcome_unknown",
    });
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "launch_outcome_unknown",
        "gpu launch returned no object; launch outcome is unknown. Verify status/jobs before any retry.",
        { outcomeUnknown: true },
      );
    }
    const deployment = (value as { deployment?: unknown }).deployment;
    const deploymentId =
      deployment &&
      typeof deployment === "object" &&
      typeof (deployment as { id?: unknown }).id === "string"
        ? (deployment as { id: string }).id
        : undefined;
    if (!deploymentId) {
      throw new GpuCliError(
        "launch_outcome_unknown",
        "gpu launch response has no deployment.id; launch outcome is unknown. Verify status/jobs before any retry.",
        { outcomeUnknown: true },
      );
    }
    return value as Record<string, unknown>;
  }

  async jobsList(): Promise<Record<string, unknown>> {
    await this.getVersion();
    const value = await this.runJson(["gpu", "jobs", "ls", "--json"]);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu jobs ls --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async jobsShow(id: string): Promise<Record<string, unknown>> {
    await this.getVersion();
    const value = await this.runJson(["gpu", "jobs", "show", id, "--json"]);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu jobs show --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async stop(input: {
    kind: "inference" | "job";
    id: string;
  }): Promise<{ id: string; kind: string; stdout: string; stderr: string }> {
    await this.getVersion();
    const args =
      input.kind === "inference"
        ? ["gpu", "stop", input.id]
        : ["gpu", "jobs", "stop", input.id];
    const result = await this.raw(args);
    if (result.exitCode !== 0)
      this.throwForExit(args, result, false, "stop_failed");
    return {
      id: input.id,
      kind: input.kind,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  async download(input: {
    jobId: string;
    out: string;
  }): Promise<Record<string, unknown>> {
    await this.getVersion();
    const value = await this.runJson(
      ["gpu", "jobs", "download", input.jobId, "--out", input.out, "--json"],
      {
        mutation: true,
        outcomeCode: "download_outcome_unknown",
      },
    );
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu jobs download --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }

  async publishHelp(): Promise<string> {
    await this.getVersion();
    const args = ["gpu", "jobs", "publish", "--help"];
    const result = await this.raw(args);
    if (result.exitCode !== 0)
      this.throwForExit(args, result, false, "publish_help_failed");
    return result.stdout || result.stderr;
  }

  async publish(input: {
    jobId: string;
    privateRepo: string;
    confirm: boolean;
    wait?: boolean;
  }): Promise<Record<string, unknown>> {
    await this.getVersion();
    if (input.confirm !== true) {
      throw new GpuCliError(
        "publish_confirm_required",
        "Publication requires confirm=true (--confirm).",
      );
    }
    const args = [
      "gpu",
      "jobs",
      "publish",
      input.jobId,
      "--private-repo",
      input.privateRepo,
    ];
    if (input.wait) args.push("--wait");
    args.push("--confirm", "--json");
    const value = await this.runJson(args, {
      mutation: true,
      outcomeCode: "publish_outcome_unknown",
    });
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new GpuCliError(
        "invalid_cli_json",
        "gpu jobs publish --json returned no object.",
      );
    }
    return value as Record<string, unknown>;
  }
}
