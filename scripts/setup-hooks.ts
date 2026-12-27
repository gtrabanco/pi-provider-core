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
 * The selective test run reads the repo's `bunfig.toml` preload lines, so it
 * inherits the network-guard and the agent-dir isolation. It must NOT inherit
 * `coverage = true`: the hook writes a throwaway config beside the installed
 * project (preload lines copied, `coverage = false`) and passes it with
 * `bun --config <file>`, so a push never instruments coverage nor rewrites
 * `coverage/lcov.info`.
 *
 * Exit codes for the installer: 0 installed, 1 nothing written (a foreign
 * hook already lives there), 2 not a git repository.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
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

/**
 * The hooks directory git itself resolves for `root`. A linked worktree or a
 * submodule has a `.git` FILE, so `join(root, ".git", "hooks")` would crash
 * with ENOTDIR; git answers the real path (`.git/hooks` in a normal clone, the
 * shared hooks dir in a worktree).
 */
function hooksDir(root: string): string | null {
  const result = git(root, ["rev-parse", "--git-path", "hooks"]);
  if (!result.ok) return null;
  const path = result.out.trim();
  if (path.length === 0) return null;
  return resolve(root, path);
}

/** The hook path inside `root`, resolved the one way git resolves it. */
function hookPath(root: string): string {
  return join(hooksDir(root) ?? join(root, ".git", "hooks"), HOOK_NAME);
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
 * The hook body written into the clone's hooks dir. It carries no gate logic
 * of its own: it resolves this script and runs the `run` subcommand, so the
 * selective selection, the coverage-off config, the typecheck gate and the
 * exit codes have exactly one implementation (a shell copy of the rules would
 * drift from the contract suite that pins them).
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

/** Write the hook into the clone's hooks dir with the executable bit. */
export function installPrePushHook(cwd: string): HookInstallResult {
  const root = repoRoot(cwd);
  if (root === null) {
    return {
      status: "not-a-repository",
      path: join(resolve(cwd), ".git", "hooks", HOOK_NAME),
      detail: "no git work tree here",
    };
  }
  const dir = hooksDir(root) ?? join(root, ".git", "hooks");
  const target = join(dir, HOOK_NAME);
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
  mkdirSync(dir, { recursive: true });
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
 * The `[test] preload` list of the repo's own bunfig, keeping the paths as
 * written (`./test/network-guard.ts`) so bun resolves them against the same
 * cwd. Accepts the inline array form bun ships (`preload = ["./a", "./b"]`).
 */
function preloadLines(root: string): string[] {
  const path = join(root, "bunfig.toml");
  if (!existsSync(path)) return [];
  const text = readFileSync(path, "utf8");
  const match = text.match(/^\s*preload\s*=\s*\[([^\]]*)\]/m);
  if (!match) return [];
  const raw = match[1] ?? "";
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim().replace(/^["']|["']$/g, "");
    if (trimmed.length > 0) out.push(trimmed);
  }
  return out;
}

/**
 * The bunfig the hook runs under, written beside the project's own so the
 * preload lines keep resolving against the same cwd (bun resolves a config's
 * preload entries relative to the config file's directory, so a copy in
 * `tmpdir` would look for `tmpdir/test/network-guard.ts`). The rewrite drops
 * coverage; when the project has none there is nothing to neutralise and the
 * hook inherits bun's defaults.
 */
function hookBunfig(
  root: string,
): { path: string; cleanup: () => void } | null {
  if (!existsSync(join(root, "bunfig.toml"))) return null;
  const preload = preloadLines(root);
  // The throwaway config lives under `coverage/` (gitignored) rather than at
  // the repository root: a crash between write and cleanup would otherwise
  // leave an untracked file at the top of the tree.
  mkdirSync(join(root, "coverage"), { recursive: true });
  const path = join(root, "coverage", ".pi-core-hook-bunfig.toml");
  const rows = ["[test]"];
  if (preload.length > 0) {
    rows.push(
      `preload = [${preload.map((entry) => JSON.stringify(entry)).join(", ")}]`,
    );
  }
  rows.push("coverage = false");
  writeFileSync(path, `${rows.join("\n")}\n`);
  return {
    path,
    cleanup: () => {
      try {
        rmSync(path, { force: true });
      } catch {
        // The scratch config is disposable: a leftover never fails the hook.
      }
    },
  };
}

/**
 * Run the affected tests coverage-off. `bunfig.toml` sets `coverage = true`
 * project-wide, so a bare `bun test --changed` instruments coverage and
 * rewrites `coverage/lcov.info` on every push — AC10 forbids that ("never
 * coverage"). The selective run passes the throwaway coverage-off config
 * instead, so the preloads stay and the coverage table never appears.
 */
function runAffectedTests(
  root: string,
  mergeBaseSha: string,
): { exitCode: number; out: string } {
  const config = hookBunfig(root);
  const args = ["bun"];
  if (config !== null) args.push("--config", config.path);
  args.push("test", `--changed=${mergeBaseSha}`);
  const result = Bun.spawnSync(args, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  config?.cleanup();
  const out = `${result.stdout?.toString?.() ?? ""}${result.stderr?.toString?.() ?? ""}`;
  return { exitCode: result.exitCode ?? 1, out };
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
    const selective = runAffectedTests(root, resolved);
    testRun = { ok: selective.exitCode === 0, out: selective.out };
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
    const path = hookPath(root);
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
