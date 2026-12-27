/**
 * GPU shell-guard micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/shell-guard.ts — the
 * `gpuShell block` guard: when the persisted block is on, a `tool_call`
 * hook rejects shell invocations of the GPU CLI so the model cannot bypass
 * the GPU tool gate):
 *   - `isGpuShellInvocation`: the lexer table — a plain invocation, flags
 *     before the word, a path (`/usr/local/bin/micro gpu`), quoting, env
 *     assignments, wrappers with value flags (`sudo -u root`, `timeout 30`,
 *     `xargs -I {}`), `bash -c`/`sh -lc` payloads, backtick substitution,
 *     `$( ... )` inside double quotes, compound separators (`;`, `&&`, `||`,
 *     `|`, newline, parens), brace groups and negation, a `$`-dependent
 *     command word (conservative match) and the non-matches (`--version`,
 *     `status`, `echo micro gpu`, a foreign first command, recursion depth);
 *   - `gpuShellBlockReason`: the profile-phrased sentence naming the CLI bin;
 *   - `registerGpuShellGuard`: the `tool_call` hook answers the block only
 *     while the persisted block is on, only for a shell-ish tool name, and
 *     only when the command matches; a non-shell tool, a non-object input and
 *     a non-blocked state all pass through.
 *
 * Error taxonomy declared:
 *   4xx — not applicable: this is a static guard decision, no network or CLI
 *         call is made; the refusal is the `{ block: true, reason }` answer;
 *   5xx — not applicable, same reason;
 *   timeout — not applicable: no timer or request exists on this path;
 *   partial stream — not applicable: the guard reads one command string.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import {
  gpuShellBlockReason,
  gpuShellBlocked,
  isGpuShellInvocation,
  registerGpuShellGuard,
} from "../src/core/shell-guard.ts";
import { writeGpuShellBlocked } from "../src/core/provider-state.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

let scratch: ReturnType<typeof throwawayAgentDir>;

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-shell-guard-");
  process.env.PI_CODING_AGENT_DIR = scratch.dir;
});

afterEach(() => {
  delete process.env.PI_CODING_AGENT_DIR;
  scratch.cleanup();
  deactivateProfile();
});

describe("isGpuShellInvocation — the lexer table", () => {
  test("a plain invocation and its flags match", () => {
    expect(isGpuShellInvocation("micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("micro --json gpu quote model")).toBe(true);
    expect(isGpuShellInvocation("/usr/local/bin/micro gpu stop id")).toBe(true);
    expect(isGpuShellInvocation('"micro" "gpu" status')).toBe(true);
  });

  test("non-invocations are ignored", () => {
    expect(isGpuShellInvocation("")).toBe(false);
    expect(isGpuShellInvocation("   ")).toBe(false);
    expect(isGpuShellInvocation("micro --version")).toBe(false);
    expect(isGpuShellInvocation("micro status")).toBe(false);
    expect(isGpuShellInvocation("echo micro gpu")).toBe(false);
    expect(isGpuShellInvocation("git status")).toBe(false);
  });

  test("compound segments and separators match", () => {
    expect(isGpuShellInvocation("ls; micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("ls && micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("ls || micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("ls | micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("ls\nmicro gpu status")).toBe(true);
    expect(isGpuShellInvocation("(micro gpu status)")).toBe(true);
    expect(isGpuShellInvocation("{ micro gpu status; }")).toBe(true);
    expect(isGpuShellInvocation("! micro gpu status")).toBe(true);
  });

  test("wrappers and their value flags are skipped", () => {
    expect(isGpuShellInvocation("sudo micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("sudo -u root micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("timeout 30 micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("env FOO=1 micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("xargs -I {} micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("nice -n 5 micro gpu status")).toBe(true);
    expect(isGpuShellInvocation("FOO=1 micro gpu status")).toBe(true);
  });

  test("shell payloads and command substitutions match", () => {
    expect(isGpuShellInvocation("bash -c 'micro gpu status'")).toBe(true);
    expect(isGpuShellInvocation("sh -lc 'micro gpu status'")).toBe(true);
    expect(isGpuShellInvocation("echo `micro gpu status`")).toBe(true);
    expect(isGpuShellInvocation('echo "$(micro gpu status)"')).toBe(true);
    // A non-matching shell payload does not match.
    expect(isGpuShellInvocation("bash -c 'ls'")).toBe(false);
    expect(isGpuShellInvocation("bash -c")).toBe(false);
  });

  test("a data-dependent command word matches conservatively", () => {
    expect(isGpuShellInvocation("$BIN gpu status")).toBe(true);
    expect(isGpuShellInvocation("micro${IFS}gpu")).toBe(true);
  });

  test("direction changes and escapes are respected", () => {
    expect(isGpuShellInvocation("echo 'micro gpu'")).toBe(false);
    expect(isGpuShellInvocation("echo micro gpu > out")).toBe(false);
    expect(isGpuShellInvocation("echo olleh | rev")).toBe(false);
    expect(isGpuShellInvocation('echo "micro \\"gpu"')).toBe(false);
  });

  test("recursion depth is bounded", () => {
    expect(isGpuShellInvocation("micro gpu status", 9)).toBe(false);
  });
});

describe("the guard hook", () => {
  function harness() {
    const handlers: Record<string, (event: unknown) => Promise<unknown>> = {};
    registerGpuShellGuard({
      on: (name: string, handler: never) => {
        handlers[name] = handler as never;
      },
    } as never);
    return handlers.tool_call!;
  }

  test("the block reason names the profile and the CLI bin", () => {
    const reason = gpuShellBlockReason();
    expect(reason).toContain("Blocked by the micro-settings command");
    expect(reason).toContain("gpu");
    expect(reason).toContain("/micro-gpu command");
  });

  test("with the block on, a matching shell call is blocked and others pass", async () => {
    await writeGpuShellBlocked(true);
    expect(await gpuShellBlocked()).toBe(true);
    const hook = harness();
    const blocked = await hook({
      toolName: "bash",
      input: { command: "micro gpu status" },
    });
    expect(blocked).toEqual({
      block: true,
      reason: gpuShellBlockReason(),
    });
    expect(
      await hook({ toolName: "bash", input: { command: "ls" } }),
    ).toBeUndefined();
    expect(
      await hook({ toolName: "read", input: { command: "micro gpu status" } }),
    ).toBeUndefined();
    expect(await hook({ toolName: "bash", input: null })).toBeUndefined();
    expect(await hook(undefined)).toBeUndefined();
  });

  test("with the block off, even a matching call passes", async () => {
    await writeGpuShellBlocked(false);
    expect(await gpuShellBlocked()).toBe(false);
    const hook = harness();
    expect(
      await hook({ toolName: "bash", input: { command: "micro gpu status" } }),
    ).toBeUndefined();
  });
});
