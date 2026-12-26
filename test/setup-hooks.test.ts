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

import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";

const repoRoot = join(import.meta.dir, "..");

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
  const dir = join(tmpdir(), `pi-core-hook-${randomBytes(4).toString("hex")}`);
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
    const dir = scratchRepo();
    const head = execFileSync("git", ["rev-parse", "main"], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
    expect(mod.mergeBase(dir)).toBe(head);
  });

  test("refuses a foreign repository without a main branch (no silent full suite)", async () => {
    const mod = await loadHookModule();
    const dir = join(
      tmpdir(),
      `pi-core-hook-nom-${randomBytes(4).toString("hex")}`,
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
    const dir = scratchRepo();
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
    const dir = scratchRepo({ bunTypes: true });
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
    const dir = scratchRepo();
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
    const dir = scratchRepo();
    const result = mod.runPrePushHook(dir, { base: "main" });
    expect(result.verdict).toBe("pass");
    expect(result.files).toBe(0);
  });

  test("a missing base branch refuses instead of guessing", async () => {
    const mod = await loadHookModule();
    const dir = scratchRepo();
    const result = mod.runPrePushHook(dir, { base: "no-such-branch" });
    expect(result.verdict).toBe("no-merge-base");
    expect(result.exitCode).toBe(2);
  });

  test("a typecheck failure blocks the push", async () => {
    const mod = await loadHookModule();
    const dir = scratchRepo();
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

describe("AC10 — installation", () => {
  test("installs the executable hook into .git/hooks/pre-push", async () => {
    const mod = await loadHookModule();
    const dir = scratchRepo();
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
    const dir = scratchRepo();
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
    const dir = scratchRepo();
    expect(mod.installPrePushHook(dir).status).toBe("installed");
    expect(mod.installPrePushHook(dir).status).toBe("installed");
  });

  test("the installer CLI exits 0 on install and 2 outside a repository", async () => {
    const script = join(repoRoot, "scripts", "setup-hooks.ts");
    const dir = scratchRepo();
    const installed = Bun.spawnSync(["bun", "run", script], {
      cwd: dir,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(installed.exitCode).toBe(0);
    expect(existsSync(join(dir, ".git", "hooks", "pre-push"))).toBe(true);

    const outside = join(
      tmpdir(),
      `pi-core-note-${randomBytes(4).toString("hex")}`,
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
    const dir = scratchRepo();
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
    const dir = join(
      tmpdir(),
      `pi-core-no-repo-${randomBytes(4).toString("hex")}`,
    );
    mkdirSync(dir, { recursive: true });
    const result = mod.installPrePushHook(dir);
    expect(result.status).toBe("not-a-repository");
    expect(result.path).toBe(join(dir, ".git", "hooks", "pre-push"));
    expect(existsSync(result.path)).toBe(false);
  });
});
