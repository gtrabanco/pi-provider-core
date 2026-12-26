/**
 * Publication contract (S2, issue #4): the published surface is plain Node
 * JavaScript plus declarations, not TypeScript sources.
 *
 * Node 22/24/26 refuses `.ts` inside `node_modules` (type stripping is off
 * there), so `main` and every `exports` key must resolve to compiled `.js`
 * and a sibling `.d.ts`. The test pins both halves: the metadata points into
 * `dist/`, and a real Node process imports the built root without a loader.
 * The probe runs when Node >= 22 is on the runner; when absent it reports an
 * explicit skip-with-reason rather than passing silently.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DIST_ROOT = resolve(REPO_ROOT, "dist", "index.js");
const TSC = resolve(REPO_ROOT, "node_modules", ".bin", "tsc");
function packageJson(): {
  main: string;
  exports: Record<string, string | Record<string, string>>;
  files: string[];
} {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"));
}

function exportTargets(): string[] {
  const pkg = packageJson();
  const targets = new Set<string>([pkg.main]);
  for (const value of Object.values(pkg.exports)) {
    if (typeof value === "string") {
      targets.add(value);
      continue;
    }
    // Only the runtime (`import`) target is a JS entry; `types` points at
    // the declaration sibling checked below.
    if (typeof value.import === "string") targets.add(value.import);
  }
  return [...targets];
}

function ensureBuild(): void {
  const proc = Bun.spawnSync([process.execPath, "run", "scripts/build.ts"], {
    cwd: REPO_ROOT,
  });
  if (proc.exitCode !== 0) {
    throw new Error(
      `build failed: ${proc.stderr.toString().trim() || proc.stdout.toString().trim()}`,
    );
  }
}

function nodeVersion(): { major: number } | undefined {
  try {
    const proc = Bun.spawnSync(["node", "--version"]);
    if (proc.exitCode !== 0) return undefined;
    const major = Number(
      proc.stdout.toString().trim().replace(/^v/, "").split(".")[0],
    );
    return Number.isFinite(major) ? { major } : undefined;
  } catch {
    return undefined;
  }
}

describe("publication surface (S2)", () => {
  test("main and exports resolve to emitted .js plus a sibling .d.ts", () => {
    expect(existsSync(TSC)).toBe(true);
    ensureBuild();
    const pkg = packageJson();
    expect(pkg.main.startsWith("./dist/")).toBe(true);
    expect(pkg.files).toContain("dist/");

    for (const target of exportTargets()) {
      expect(target.endsWith(".js")).toBe(true);
      expect(existsSync(resolve(REPO_ROOT, target))).toBe(true);
      const declaration = target.replace(/\.js$/, ".d.ts");
      expect(existsSync(resolve(REPO_ROOT, declaration))).toBe(true);
    }
  }, 60_000);

  test("a real Node process imports the built root without a loader", () => {
    ensureBuild();
    const version = nodeVersion();
    if (version === undefined) {
      console.warn(
        "[publication] skipped Node import probe: no Node runtime on PATH",
      );
      return;
    }
    if (version.major < 22) {
      console.warn(
        `[publication] skipped Node import probe: Node ${version.major} < 22`,
      );
      return;
    }

    const script = `const m = await import(${JSON.stringify(DIST_ROOT)}); process.stdout.write(String(Object.keys(m).length));`;
    const proc = Bun.spawnSync(["node", "--input-type=module", "-e", script], {
      cwd: REPO_ROOT,
    });
    const stderr = proc.stderr.toString().trim();
    expect(stderr).not.toContain("no provider profile active");
    expect(proc.exitCode).toBe(0);
    expect(Number(proc.stdout.toString())).toBeGreaterThan(0);
  }, 60_000);

  test("consumer-strict tsc over the shipped declarations reports zero errors", () => {
    ensureBuild();
    const scratch = mkdtempSync(join(tmpdir(), "pi-provider-core-consumer-"));
    try {
      mkdirSync(join(scratch, "node_modules", "pi-provider-core"), {
        recursive: true,
      });
      symlinkSync(
        join(REPO_ROOT, "package.json"),
        join(scratch, "node_modules", "pi-provider-core", "package.json"),
      );
      symlinkSync(
        join(REPO_ROOT, "dist"),
        join(scratch, "node_modules", "pi-provider-core", "dist"),
      );
      writeFileSync(
        join(scratch, "consumer.ts"),
        `import { withStreamIdleGuard } from "pi-provider-core";\nconst probe: typeof withStreamIdleGuard = withStreamIdleGuard;\nexport { probe };\n`,
      );
      writeFileSync(
        join(scratch, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            noUncheckedIndexedAccess: true,
            noEmit: true,
            skipLibCheck: true,
            target: "ESNext",
            lib: ["ESNext"],
            module: "NodeNext",
            moduleResolution: "NodeNext",
            types: [],
          },
          include: ["consumer.ts"],
        }),
      );
      const proc = Bun.spawnSync(
        [TSC, "-p", join(scratch, "tsconfig.json"), "--pretty", "false"],
        { cwd: scratch },
      );
      const output =
        `${proc.stdout.toString()}\n${proc.stderr.toString()}`.trim();
      expect(output).toBe("");
      expect(proc.exitCode).toBe(0);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 60_000);
});
