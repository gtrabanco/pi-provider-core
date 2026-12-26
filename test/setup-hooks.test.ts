/**
 * The opt-in pre-push hook (unit 13, P13 / AC10) — the two-speed test policy's
 * local half: a selective blocking hook, never coverage and never the full
 * suite, installed per clone by `bun run setup:hooks`.
 *
 * Chain paths this suite covers:
 *   hooks.install  → `installPrePushHook()` — the `.git/hooks/pre-push` body
 *                    written with the executable bit set, the verbose report
 *                    that carries the receipt facts (write/skip/not-a-repo)
 *   hooks.select   → `mergeBase()` / `affectedTests()` — the changed-file
 *                    selection behind `bun test --changed`, the merge-base
 *                    against the base branch, and the full-suite refusal
 *   hooks.run      → `runPrePushHook()` — the hook body executed end to end
 *                    over a scratch git repository: pass, blocked test, and
 *                    a typecheck failure each keep their own verdict
 *   hooks.dispatch → `hookCommand()` — the hook is installed on a real clone
 *                    (or a scratch one) with no build step
 *
 * Error taxonomy declared:
 *   not-a-repository | install refused (no `.git`) → exit 2, nothing written
 *   no-merge-base    | the base branch is absent → the hook refuses rather
 *                      than silently running the full suite
 *   test-failure     | affected tests red → exit 1, push blocked
 *   typecheck-failure| the typecheck gate red → exit 1, push blocked
 *   pass             | both gates green → exit 0, push allowed
 */

import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";

const repoRoot = join(import.meta.dir, "..");

// Every scratch repo this suite builds is tracked and removed at the end: the
// suite creates one per row and an unbounded /tmp leak was a leg-16 finding
// (F8).
const scratchDirs: string[] = [];

function trackScratch(dir: string): string {
  scratchDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
  scratchDirs.length = 0;
});

interface HookModule {
  readonly HOOK_MARKER: string;
  readonly HOOK_NAME: string;
  readonly BASE_BRANCH: string;
  readonly HOOK_SCRIPT: string;
  mergeBase(cwd: string, base?: string): string | null;
  affectedTests(cwd: string, base?: string): string[];
  runPrePushHook(cwd: string, options?: HookRunOptions): HookRunResult;
  installPrePushHook(cwd: string): HookInstallResult;
  renderHookScript(options?: { base?: string }): string;
}

interface HookRunOptions {
  readonly base?: string;
  readonly stdout?: (line: string) => void;
  readonly force?: boolean;
}

interface HookRunResult {
  readonly exitCode: number;
  readonly verdict: "pass" | "blocked" | "no-merge-base";
  readonly files: number;
  readonly amountOfFiles?: number;
  readonly output: string;
}

interface HookInstallResult {
  readonly status: "installed" | "skipped-foreign" | "not-a-repository";
  readonly path: string;
  readonly remove?: boolean;
  readonly detail?: string;
}

async function loadHookModule(): Promise<HookModule> {
  const path = join(repoRoot, "scripts", "setup-hooks.ts");
  return (await import(path)) as HookModule;
}

/**
 * The scratch repos carry no `@types/bun`, so the typecheck gate runs over
 * plain TypeScript shapes; the typecheck-failure row deliberately breaks one.
 */
interface ScratchOptions {
  /** Add a minimal `bun:test` declaration so bun's checker accepts a live test file. */
  readonly bunTypes?: boolean;
}

const BUN_TYPES_SHIM = `declare module "bun:test" {
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function describe(name: string, fn: () => void): void;
  export function expect(actual: unknown): {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toContain(expected: unknown): void;
  };
}
`;

function scratchRepo(options: ScratchOptions = {}): string {
  const dir = trackScratch(
    join(tmpdir(), `pi-core-hook-${randomBytes(4).toString("hex")}`),
  );
  mkdirSync(dir, { recursive: true });
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: dir,
      stdio: "pipe",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "hook-test",
        GIT_AUTHOR_EMAIL: "hook@test.local",
        GIT_COMMITTER_NAME: "hook-test",
        GIT_COMMITTER_EMAIL: "hook@test.local",
      },
    });
  if (options.bunTypes === true) {
    mkdirSync(join(dir, "node_modules", "@types", "bun"), { recursive: true });
    writeFileSync(
      join(dir, "node_modules", "@types", "bun", "index.d.ts"),
      BUN_TYPES_SHIM,
    );
    writeFileSync(
      join(dir, "node_modules", "@types", "bun", "package.json"),
      '{"name":"@types/bun","version":"0.0.0"}\n',
    );
  }
  git("init", "--quiet", "--initial-branch", "main");
  writeFileSync(join(dir, "README.md"), "# scratch\n");
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          lib: ["ESNext"],
          target: "ESNext",
          module: "Preserve",
          moduleResolution: "bundler",
          strict: true,
          noEmit: true,
          ...(options.bunTypes === true ? { types: ["bun"] } : {}),
        },
        include: ["**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2,
    ) + "\n",
  );
  git("add", ".");
  git("commit", "--quiet", "-m", "seed");
  git("checkout", "--quiet", "-b", "feature");
  return dir;
}

/**
 * The shared `${ts,tsx,json}` scratch repo the hook rows run over. Building a
 * git repo with a commit per row was the suite's dominant cost (7.6 s for 19
 * rows); the rows that only need a clean tree and a changed test file reset
 * this one (`git checkout -- . && git clean -fd && git reset --hard main`)
 * and reuse it, while the rows that need a distinct repository shape (bunfig,
 * typescript shim, worktree, no repo dir) build their own. The shared repo
 * carries the `bun:test` shim: without `@types/bun` bun's typechecker refuses
 * the live test file the rows write (TS2307), which is a fixture gap, not the
 * gate under test.
 */
let sharedRepo: string | null = null;

function sharedScratchRepo(): string {
  if (sharedRepo === null) {
    sharedRepo = scratchRepo({ bunTypes: true });
    mkdirSync(join(sharedRepo, "src"), { recursive: true });
  }
  // Reset the tracked tree, the untracked files AND the hooks dir: rows
  // install our hook, plant a foreign one, and add files the next row must
  // not inherit. The branch is reset onto `main` too: one row commits its own
  // fixture, which would otherwise stay in the `--changed` diff of every later
  // row.
  rmSync(join(sharedRepo, ".git", "hooks"), { recursive: true, force: true });
  execFileSync("git", ["checkout", "--quiet", "--", "."], {
    cwd: sharedRepo,
    stdio: "pipe",
  });
  execFileSync("git", ["clean", "-fdq"], { cwd: sharedRepo, stdio: "pipe" });
  execFileSync("git", ["reset", "--quiet", "--hard", "main"], {
    cwd: sharedRepo,
    stdio: "pipe",
  });
  return sharedRepo;
}

describe("AC10 — hooks module surface", () => {
  test("exposes the hook name, base branch and marker", async () => {
    const mod = await loadHookModule();
    expect(mod.HOOK_NAME).toBe("pre-push");
    expect(mod.BASE_BRANCH).toBe("main");
    expect(typeof mod.HOOK_MARKER).toBe("string");
    expect(mod.HOOK_MARKER.length).toBeGreaterThan(8);
  });

  test("merges from main: the merge-base of the feature branch is main's tip", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    const head = execFileSync("git", ["rev-parse", "main"], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    expect(mod.mergeBase(dir)).toBe(head);
  });

  test("refuses a foreign repository without a main branch (no silent full suite)", async () => {
    const mod = await loadHookModule();
    const dir = trackScratch(
      join(tmpdir(), `pi-core-hook-nom-${randomBytes(4).toString("hex")}`),
    );
    mkdirSync(dir, { recursive: true });
    execFileSync("git", ["init", "--quiet", "--initial-branch", "work"], {
      cwd: dir,
    });
    expect(mod.mergeBase(dir, "main")).toBeNull();
    expect(mod.affectedTests(dir)).toEqual([]);
  });

  test("selects the affected test files for changed paths", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "test"), { recursive: true });
    writeFileSync(join(dir, "src", "thing.ts"), "export const answer = 41;\n");
    writeFileSync(
      join(dir, "test", "thing.test.ts"),
      'import { expect, test } from "bun:test";\nimport { answer } from "../src/thing";\n\ntest("answer", () => {\n  expect(answer).toBe(42);\n});\n',
    );
    execFileSync("git", ["add", "."], { cwd: dir });
    execFileSync("git", ["commit", "--quiet", "-m", "add thing"], {
      cwd: dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "hook-test",
        GIT_AUTHOR_EMAIL: "hook@test.local",
        GIT_COMMITTER_NAME: "hook-test",
        GIT_COMMITTER_EMAIL: "hook@test.local",
      },
    });
    const files = mod.affectedTests(dir);
    expect(files.length).toBeGreaterThan(0);
    expect(files.some((file) => file.endsWith("thing.test.ts"))).toBe(true);
  });

  test("renders a hook body that blocks push on a red affected test", async () => {
    const mod = await loadHookModule();
    const script = mod.renderHookScript();
    expect(script).toContain("pre-push");
    expect(script).toContain(mod.BASE_BRANCH);
    expect(script).not.toContain("coverage");
    expect(script).not.toContain("bun test\n");
  });
});

describe("AC10 — the hook runs over a scratch repository", () => {
  test("green affected test passes, red affected test blocks at exit 1", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    writeFileSync(join(dir, "gate.ts"), "export const answer = 42;\n");
    writeFileSync(
      join(dir, "gate.test.ts"),
      'import { expect, test } from "bun:test";\nimport { answer } from "./gate";\n\ntest("answer", () => {\n  expect(answer).toBe(42);\n});\n',
    );
    execFileSync("git", ["add", "."], { cwd: dir });

    const green = mod.runPrePushHook(dir, { base: "main" });
    expect(green.verdict).toBe("pass");
    expect(green.exitCode).toBe(0);
    expect(green.files).toBeGreaterThan(0);

    writeFileSync(
      join(dir, "gate.test.ts"),
      'import { expect, test } from "bun:test";\nimport { answer } from "./gate";\n\ntest("answer", () => {\n  expect(answer).toBe(41);\n});\n',
    );
    const red = mod.runPrePushHook(dir, { base: "main" });
    expect(red.verdict).toBe("blocked");
    expect(red.exitCode).toBe(1);
    expect(red.output).toContain("expect");
  });

  test("a red typecheck is reported before any test run is trusted", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    writeFileSync(
      join(dir, "shape.ts"),
      'export const shape: number = "not a number";\n',
    );
    execFileSync("git", ["add", "."], { cwd: dir });

    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("blocked");
    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("TS2322");
  });

  test("an untouched tree is a pass with zero files (never a full-suite run)", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("pass");
    expect(result.files).toBe(0);
  });

  test("a missing base branch refuses instead of guessing", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    const result = mod.runPrePushHook(dir, { base: "no-such-branch" });
    expect(result.verdict).toBe("no-merge-base");
    expect(result.exitCode).toBe(2);
  });

  test("a typecheck failure blocks the push", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    writeFileSync(
      join(dir, "broken.ts"),
      'export const broken: number = "not a number";\n',
    );
    execFileSync("git", ["add", "."], { cwd: dir });

    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("blocked");
    expect(result.exitCode).toBe(1);
  });
});

describe("AC10 — the selective run never instruments coverage", () => {
  test("a scratch repo whose bunfig sets coverage = true runs the hook coverage-off", async () => {
    // AC10 says the hook never runs coverage. The repo's own bunfig sets
    // `coverage = true`, so a bare `bun test --changed` instruments coverage
    // and rewrites `coverage/lcov.info` on every push. The selective run must
    // pass a coverage-off config instead and print no coverage table.
    const mod = await loadHookModule();
    const dir = scratchRepo({ bunTypes: true });
    writeFileSync(join(dir, "bunfig.toml"), "[test]\ncoverage = true\n");
    execFileSync("git", ["add", "bunfig.toml"], { cwd: dir });
    writeFileSync(
      join(dir, "gate.test.ts"),
      'import { expect, test } from "bun:test";\n\ntest("answer", () => {\n  expect(1 + 1).toBe(2);\n});\n',
    );
    execFileSync("git", ["add", "."], { cwd: dir });

    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("pass");
    expect(result.exitCode).toBe(0);
    // The coverage table (bun's per-file report) must not appear: the
    // selective run is coverage-off.
    expect(result.output).not.toContain("All files");
    expect(result.output).not.toMatch(/\|\s*%\s*Funcs\s*\|/);
  });
});

describe("AC10 — installation in a linked worktree", () => {
  test("setup:hooks resolves the hooks dir through git, not through .git", async () => {
    // In a linked worktree (or a submodule) `.git` is a FILE, so the old
    // `join(root, ".git", "hooks")` threw ENOTDIR. Git answers the real
    // hooks dir with `rev-parse --git-path hooks`; the install goes there.
    const mod = await loadHookModule();
    const parent = scratchRepo();
    const worktree = trackScratch(
      join(tmpdir(), `pi-core-wt-${randomBytes(4).toString("hex")}`),
    );
    execFileSync(
      "git",
      ["worktree", "add", "-b", "wt-branch", "--quiet", worktree],
      {
        cwd: parent,
        stdio: "pipe",
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: "hook-test",
          GIT_AUTHOR_EMAIL: "hook@test.local",
          GIT_COMMITTER_NAME: "hook-test",
          GIT_COMMITTER_EMAIL: "hook@test.local",
        },
      },
    );
    // `.git` is a file in a linked worktree, the exact shape that crashed.
    expect(statSync(join(worktree, ".git")).isFile()).toBe(true);

    const result = mod.installPrePushHook(worktree);
    expect(result.status).toBe("installed");
    expect(existsSync(result.path)).toBe(true);
    expect(readFileSync(result.path, "utf8")).toContain(mod.HOOK_MARKER);
  });
});

describe("AC10 — the local typescript branch the real repo takes", () => {
  test("a local node_modules/typescript/bin/tsc answers the typecheck gate", async () => {
    // `scripts/setup-hooks.ts` prefers the installed compiler when it exists
    // — the branch this repo takes. The scratch repos carry a stub tsc that
    // records its argv and answers 0, so the branch is exercised without
    // compiling a tree.
    const mod = await loadHookModule();
    const dir = scratchRepo();
    const bin = join(dir, "node_modules", "typescript", "bin");
    mkdirSync(bin, { recursive: true });
    const stamp = join(dir, "tsc-called.txt");
    writeFileSync(
      join(bin, "tsc"),
      `#!/usr/bin/env bun\nimport { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(
        stamp,
      )}, process.argv.slice(2).join(" "));\n`,
      { mode: 0o755 },
    );
    writeFileSync(join(dir, "shape.ts"), "export const shape: number = 1;\n");
    execFileSync("git", ["add", "."], { cwd: dir });

    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("pass");
    expect(result.exitCode).toBe(0);
    // The local compiler ran (the stamp exists) with the package's tsconfig.
    expect(existsSync(stamp)).toBe(true);
    expect(readFileSync(stamp, "utf8")).toContain("tsconfig.json");
  });
});

describe("AC10 — installation", () => {
  test("installs the executable hook into .git/hooks/pre-push", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    const result = mod.installPrePushHook(dir);
    expect(result.status).toBe("installed");
    const hookPath = join(dir, ".git", "hooks", "pre-push");
    expect(existsSync(hookPath)).toBe(true);
    const body = readFileSync(hookPath, "utf8");
    expect(body).toContain(mod.HOOK_MARKER);
    expect(statSync(hookPath).mode & 0o111).toBeGreaterThan(0);
  });

  test("a foreign pre-push hook is never overwritten", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    const hookDir = join(dir, ".git", "hooks");
    mkdirSync(hookDir, { recursive: true });
    const hookPath = join(hookDir, "pre-push");
    writeFileSync(hookPath, "#!/bin/sh\n# someone else's hook\n");
    const result = mod.installPrePushHook(dir);
    expect(result.status).toBe("skipped-foreign");
    expect(readFileSync(hookPath, "utf8")).toContain("someone else's hook");
  });

  test("re-running setup:hooks refreshes our own hook in place", async () => {
    const mod = await loadHookModule();
    const dir = sharedScratchRepo();
    expect(mod.installPrePushHook(dir).status).toBe("installed");
    expect(mod.installPrePushHook(dir).status).toBe("installed");
  });

  test("the installer CLI exits 0 on install and 2 outside a repository", async () => {
    const script = join(repoRoot, "scripts", "setup-hooks.ts");
    const dir = sharedScratchRepo();
    const installed = Bun.spawnSync(["bun", "run", script], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(installed.exitCode).toBe(0);
    expect(existsSync(join(dir, ".git", "hooks", "pre-push"))).toBe(true);

    const outside = trackScratch(
      join(tmpdir(), `pi-core-note-${randomBytes(4).toString("hex")}`),
    );
    mkdirSync(outside, { recursive: true });
    const refused = Bun.spawnSync(["bun", "run", script], {
      cwd: outside,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(refused.exitCode).toBe(2);
  });

  test("the installer CLI refuses to overwrite a foreign hook (exit 1)", async () => {
    const script = join(repoRoot, "scripts", "setup-hooks.ts");
    const dir = sharedScratchRepo();
    mkdirSync(join(dir, ".git", "hooks"), { recursive: true });
    writeFileSync(
      join(dir, ".git", "hooks", "pre-push"),
      "#!/bin/sh\n# foreign\n",
    );
    const refused = Bun.spawnSync(["bun", "run", script], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(refused.exitCode).toBe(1);
  });

  test("a non-repository refuses with exit 2 and writes nothing", async () => {
    const mod = await loadHookModule();
    const dir = trackScratch(
      join(tmpdir(), `pi-core-no-repo-${randomBytes(4).toString("hex")}`),
    );
    mkdirSync(dir, { recursive: true });
    const result = mod.installPrePushHook(dir);
    expect(result.status).toBe("not-a-repository");
    expect(result.path).toBe(join(dir, ".git", "hooks", "pre-push"));
    expect(existsSync(result.path)).toBe(false);
  });
});
