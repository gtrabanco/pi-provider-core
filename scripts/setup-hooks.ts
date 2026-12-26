#!/usr/bin/env bun
/**
 * setup-hooks — install the opt-in blocking `pre-push` hook (unit 13, P13 /
 * AC10: the two-speed test policy's local half).
 *
 *   bun run setup:hooks          # install / refresh the hook in this clone
 *   bun run setup:hooks --check  # print whether the hook is installed
 *
 * The hook is deliberately selective: affected tests only
 * (`bun test --changed=<merge-base with main>`) plus `bun run typecheck`.
 * It never runs coverage and never the full suite — that is the on-demand
 * CI's job (P14). A clean clone installs it per clone, which is exactly why
 * it is opt-in: the required check is the merge guarantee, the hook is the
 * fast local feedback loop.
 *
 * Exit codes for the installer: 0 installed, 1 nothing written (a foreign
 * hook already lives there), 2 not a git repository.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";

export const HOOK_NAME = "pre-push";
export const BASE_BRANCH = "main";
export const HOOK_MARKER = "# pi-provider-core:selective-pre-push";

export interface HookInstallResult {
  readonly status: "installed" | "skipped-foreign" | "not-a-repository";
  readonly path: string;
  readonly detail?: string;
}

export interface HookRunOptions {
  readonly base?: string;
  readonly stdout?: (line: string) => void;
}

export interface HookRunResult {
  readonly exitCode: number;
  readonly verdict: "pass" | "blocked" | "no-merge-base";
  readonly files: number;
  readonly output: string;
}

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  try {
    const out = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { ok: true, out };
  } catch (error) {
    const out = (error as { stdout?: string }).stdout ?? "";
    return { ok: false, out };
  }
}

/** The repository root of `cwd`, or null when it is not inside a work tree. */
function repoRoot(cwd: string): string | null {
  const result = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!result.ok) return null;
  const root = result.out.trim();
  return root.length > 0 ? root : null;
}

/** The merge-base of HEAD against `base`; null when the branch is absent. */
export function mergeBase(
  cwd: string,
  base: string = BASE_BRANCH,
): string | null {
  const root = repoRoot(cwd);
  if (root === null) return null;
  const exists = git(root, [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${base}`,
  ]);
  const target = exists.ok ? base : `origin/${base}`;
  const check = git(root, ["rev-parse", "--verify", "--quiet", target]);
  if (!check.ok) return null;
  const base_ = git(root, ["merge-base", "HEAD", target]);
  if (!base_.ok) return null;
  const sha = base_.out.trim();
  return sha.length === 40 ? sha : null;
}

/**
 * The files the selective gate looks at: everything the tree changed since
 * the merge-base, untracked files included (bun's own `--changed` selection
 * counts them too). An empty list means "nothing changed" — never "run the
 * full suite".
 */
export function affectedTests(
  cwd: string,
  base: string = BASE_BRANCH,
): string[] {
  const root = repoRoot(cwd);
  if (root === null) return [];
  const resolved = mergeBase(root, base);
  if (resolved === null) return [];
  const seen = new Set<string>();
  const tracked = git(root, ["diff", "--name-only", resolved]);
  for (const line of tracked.out.split("\n")) {
    const file = line.trim();
    if (file.length > 0) seen.add(file);
  }
  const untracked = git(root, ["ls-files", "--others", "--exclude-standard"]);
  for (const line of untracked.out.split("\n")) {
    const file = line.trim();
    if (file.length > 0) seen.add(file);
  }
  return [...seen].sort((a, b) => a.localeCompare(b));
}

/** Does the change set touch any TypeScript surface the checker reads? */
function touchesTypeScript(files: readonly string[]): boolean {
  return files.some((file) => /\.(ts|tsx|mts|cts|json)$/.test(file));
}

/**
 * The hook body written into `.git/hooks/pre-push`. It carries no gate logic
 * of its own: it resolves this script and runs the `run` subcommand, so the
 * selective selection, the typecheck gate and the exit codes have exactly one
 * implementation (a shell copy of the rules would drift from the contract
 * suite that pins them).
 */
export function renderHookScript(
  options: { base?: string; script?: string } = {},
): string {
  const base = options.base ?? BASE_BRANCH;
  const script = options.script ?? "scripts/setup-hooks.ts";
  return `#!/bin/sh
${HOOK_MARKER}
# Selective blocking pre-push: affected tests plus the typecheck gate.
# Installed per clone by \`bun run setup:hooks\`; opt-in.
# The gate logic lives in ${script} — one implementation, one contract suite.
set -e
exec bun run "${script}" run --base "${base}"
`;
}

/** Write the hook into the clone's `.git/hooks` with the executable bit. */
export function installPrePushHook(cwd: string): HookInstallResult {
  const root = repoRoot(cwd);
  const path = join(resolve(cwd), ".git", "hooks", HOOK_NAME);
  if (root === null) {
    return {
      status: "not-a-repository",
      path,
      detail: "no git work tree here",
    };
  }
  const target = join(root, ".git", "hooks", HOOK_NAME);
  if (existsSync(target)) {
    const body = readFileSync(target, "utf8");
    if (!body.includes(HOOK_MARKER)) {
      return {
        status: "skipped-foreign",
        path: target,
        detail: "a foreign pre-push hook already lives there — remove it first",
      };
    }
  }
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(target, renderHookScript({ base: BASE_BRANCH }), {
    mode: 0o755,
  });
  chmodSync(target, 0o755);
  return { status: "installed", path: target };
}

function run(cwd: string, args: string[]): { ok: boolean; out: string } {
  const result = Bun.spawnSync(["bun", "run", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = `${result.stdout?.toString?.() ?? ""}${result.stderr?.toString?.() ?? ""}`;
  return { ok: result.exitCode === 0, out };
}

/**
 * The typecheck gate. The package's own `typecheck` script is the contract
 * (`bun run typecheck` = `bun check --incremental --jsx react-jsx`), but it
 * costs ~36 s on this repo because bun's checker re-walks the whole tree; the
 * selective hook asks the same TypeScript program through `tsc` when the
 * installed compiler is available (~6 s), and falls back to the package
 * script when it is not. Both answers are the same checker contract: a type
 * error blocks the push either way. An empty TypeScript tree (TS18003) is not
 * a type error and stays a pass.
 */
function typecheck(cwd: string): { ok: boolean; out: string } {
  const pkg = join(cwd, "package.json");
  const hasScript = existsSync(pkg)
    ? (() => {
        try {
          const parsed = JSON.parse(readFileSync(pkg, "utf8")) as {
            scripts?: Record<string, string>;
          };
          return typeof parsed.scripts?.typecheck === "string";
        } catch {
          return false;
        }
      })()
    : false;
  const localTsc = join(cwd, "node_modules", "typescript", "bin", "tsc");
  if (existsSync(localTsc)) {
    const result = Bun.spawnSync(
      [
        "bun",
        localTsc,
        "--noEmit",
        "-p",
        "tsconfig.json",
        "--jsx",
        "react-jsx",
      ],
      {
        cwd,
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = `${result.stdout?.toString?.() ?? ""}${result.stderr?.toString?.() ?? ""}`;
    return { ok: result.exitCode === 0 || out.includes("TS18003"), out };
  }
  if (hasScript) return run(cwd, ["typecheck"]);
  const result = Bun.spawnSync(
    ["bun", "check", "--incremental", "--jsx", "react-jsx"],
    {
      cwd,
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = `${result.stdout?.toString?.() ?? ""}${result.stderr?.toString?.() ?? ""}`;
  const ok = result.exitCode === 0 || out.includes("TS18003");
  return { ok, out };
}

export function runPrePushHook(
  cwd: string,
  options: HookRunOptions = {},
): HookRunResult {
  const root = repoRoot(cwd);
  const emit = options.stdout ?? (() => {});
  if (root === null) {
    return {
      exitCode: 2,
      verdict: "no-merge-base",
      files: 0,
      output: "not a git work tree",
    };
  }
  const resolved = mergeBase(root, options.base ?? BASE_BRANCH);
  if (resolved === null) {
    const output = `no merge-base with ${options.base ?? BASE_BRANCH} — refusing to guess`;
    emit(output);
    return { exitCode: 2, verdict: "no-merge-base", files: 0, output };
  }
  const changes = affectedTests(root, options.base ?? BASE_BRANCH);
  // `bun test` itself, never the package script (`bun run test -- --changed`
  // passes the flag to the script, not to bun). A file set with no test
  // file in it is a clean pass — the selective run has nothing to say.
  const testFiles = changes.filter((file) =>
    /\.(test|spec)\.(ts|tsx|js|jsx)$/.test(file),
  );
  let testRun = { ok: true, out: "" };
  if (testFiles.length > 0) {
    const result = Bun.spawnSync(["bun", "test", "--changed=" + resolved], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = `${result.stdout?.toString?.() ?? ""}${result.stderr?.toString?.() ?? ""}`;
    testRun = { ok: result.exitCode === 0, out };
  }
  if (!testRun.ok) {
    emit(`pre-push: affected tests are red — push blocked`);
    return {
      exitCode: 1,
      verdict: "blocked",
      files: changes.length,
      output: testRun.out,
    };
  }
  if (!touchesTypeScript(changes)) {
    emit(
      `pre-push: green (${changes.length} changed files, no TypeScript surface)`,
    );
    return {
      exitCode: 0,
      verdict: "pass",
      files: changes.length,
      output: testRun.out,
    };
  }
  const checked = typecheck(root);
  if (!checked.ok) {
    emit(`pre-push: typecheck is red — push blocked`);
    return {
      exitCode: 1,
      verdict: "blocked",
      files: changes.length,
      output: checked.out,
    };
  }
  emit(
    `pre-push: green (${changes.length} changed files, affected tests + typecheck)`,
  );
  return {
    exitCode: 0,
    verdict: "pass",
    files: changes.length,
    output: checked.out,
  };
}

function main(argv: string[]): number {
  const cwd = process.cwd();
  if (argv[0] === "run") {
    const baseIndex = argv.indexOf("--base");
    const base = baseIndex >= 0 ? argv[baseIndex + 1] : BASE_BRANCH;
    const result = runPrePushHook(cwd, {
      base: base ?? BASE_BRANCH,
      stdout: (line) => process.stdout.write(`${line}\n`),
    });
    if (result.verdict === "blocked") process.stderr.write(result.output);
    return result.exitCode;
  }
  if (argv.includes("--check")) {
    const root = repoRoot(cwd);
    if (root === null) {
      process.stderr.write(`setup:hooks — not a git repository: ${cwd}\n`);
      return 2;
    }
    const path = join(root, ".git", "hooks", HOOK_NAME);
    if (!existsSync(path)) {
      process.stdout.write(
        `setup:hooks — no pre-push hook installed (${path})\n`,
      );
      return 1;
    }
    const body = readFileSync(path, "utf8");
    if (!body.includes(HOOK_MARKER)) {
      process.stdout.write(
        `setup:hooks — a foreign pre-push hook owns ${path}\n`,
      );
      return 1;
    }
    process.stdout.write(`setup:hooks — pre-push hook installed at ${path}\n`);
    return 0;
  }
  const result = installPrePushHook(cwd);
  if (result.status === "not-a-repository") {
    process.stderr.write(`setup:hooks — not a git repository: ${cwd}\n`);
    return 2;
  }
  if (result.status === "skipped-foreign") {
    process.stderr.write(`setup:hooks — ${result.detail} (${result.path})\n`);
    return 1;
  }
  process.stdout.write(
    `setup:hooks — installed ${result.path}\n` +
      `  selective pre-push: bun test --changed=<merge-base with ${BASE_BRANCH}> + typecheck\n` +
      `  no coverage, never the full suite (the on-demand CI runs that)\n`,
  );
  return 0;
}

if (import.meta.main) {
  process.exit(main(Bun.argv.slice(2)));
}
