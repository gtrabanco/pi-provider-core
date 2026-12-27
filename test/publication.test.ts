/**
 * Publication contract (S2, issue #4; bundle form from issue #26, P7): the
 * published surface is Node JavaScript plus declarations, not TypeScript
 * sources.
 *
 * Node 22/24/26 refuses `.ts` inside `node_modules` (type stripping is off
 * there), so `main` and every `exports` condition must resolve to a built
 * `.js` and its sibling `.d.ts`. The published JavaScript is now twin-target
 * bundles (issue #26): `dist/` for `node`/`import`, `dist-bun/` for `bun`,
 * both shipped in the tarball (`files`). The test pins the metadata, the
 * condition routing in a real Node process and in a real Bun process, and a
 * consumer-strict tsc run over the shipped declarations. Node probes run when
 * Node >= 22 is on the runner; when absent they report an explicit
 * skip-with-reason rather than passing silently.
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
const TSC = resolve(REPO_ROOT, "node_modules", ".bin", "tsc");
const ENTRY_KEYS = [".", "./core", "./pi", "./pi-roam"] as const;

type ExportValue = string | Record<string, string>;

function packageJson(): {
  main: string;
  files: string[];
  exports: Record<string, ExportValue>;
} {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"));
}

/** Every string target the manifest points at (`main` + all conditions). */
function exportTargets(): string[] {
  const pkg = packageJson();
  const targets = new Set<string>([pkg.main]);
  for (const value of Object.values(pkg.exports)) {
    if (typeof value === "string") {
      targets.add(value);
      continue;
    }
    for (const target of Object.values(value)) targets.add(target);
  }
  return [...targets];
}

/** The conditions object of one exports key (`./`, `./core`, …). */
function exportConditions(key: string): Record<string, string> {
  const value = packageJson().exports[key];
  if (typeof value !== "object" || value === null) {
    throw new Error(`exports["${key}"] must be a conditions object`);
  }
  return value;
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
    expect(pkg.files).toContain("dist-bun/");

    for (const target of exportTargets()) {
      expect(target.endsWith(".js") || target.endsWith(".d.ts")).toBe(true);
      expect(existsSync(resolve(REPO_ROOT, target))).toBe(true);
    }
    for (const key of ENTRY_KEYS) {
      const value = exportConditions(key);
      const types = value.types ?? "";
      const nodeTarget = value.node ?? "";
      expect(types.endsWith(".d.ts")).toBe(true);
      expect(existsSync(resolve(REPO_ROOT, types))).toBe(true);
      expect(nodeTarget.endsWith(".js")).toBe(true);
      // The declaration sibling of the Node/import entry is part of the
      // shipped surface: consumers resolve types through the same base name.
      expect(
        existsSync(resolve(REPO_ROOT, nodeTarget.replace(/\.js$/, ".d.ts"))),
      ).toBe(true);
    }
  }, 60_000);

  test("export conditions route bun to dist-bun/ and node/import to dist/", () => {
    ensureBuild();
    for (const key of ENTRY_KEYS) {
      const value = exportConditions(key);
      expect(value.types).toStartWith("./dist/");
      expect(value.node).toStartWith("./dist/");
      expect(value.import).toStartWith("./dist/");
      expect(value.bun).toStartWith("./dist-bun/");
      // Same entry path in both targets: only the output directory differs.
      expect(value.bun).toBe(
        `./dist-bun/${value.node?.replace(/^\.\/dist\//, "")}`,
      );
    }
  }, 60_000);

  test("a real Node process imports every entry through the exports map", () => {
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

    // Self-reference resolves through package.json "exports": this is the
    // exact path a consumer's `import "pi-provider-core/pi-roam"` takes.
    const script = `
const specs = ["pi-provider-core", "pi-provider-core/core", "pi-provider-core/pi", "pi-provider-core/pi-roam"];
const result = {};
for (const spec of specs) {
  const resolved = import.meta.resolve(spec);
  const mod = await import(spec);
  result[spec] = { resolved, exports: Object.keys(mod).length };
}
process.stdout.write(JSON.stringify(result));
`;
    const proc = Bun.spawnSync(["node", "--input-type=module", "-e", script], {
      cwd: REPO_ROOT,
    });
    const stderr = proc.stderr.toString().trim();
    expect(stderr).not.toContain("no provider profile active");
    expect(stderr).toBe("");
    expect(proc.exitCode).toBe(0);
    const result = JSON.parse(proc.stdout.toString()) as Record<
      string,
      { resolved: string; exports: number }
    >;
    for (const spec of Object.keys(result)) {
      const entry = result[spec]!;
      expect(entry.exports).toBeGreaterThan(0);
      // Node never takes the "bun" condition: every entry comes from dist/.
      expect(entry.resolved).toContain("/dist/");
      expect(entry.resolved).not.toContain("/dist-bun/");
    }
  }, 60_000);

  test("a Bun process resolves every entry through the bun condition", () => {
    ensureBuild();
    for (const spec of [
      "pi-provider-core",
      "pi-provider-core/core",
      "pi-provider-core/pi",
      "pi-provider-core/pi-roam",
    ]) {
      const resolved = import.meta.resolve(spec);
      expect(resolved).toContain("/dist-bun/");
    }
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
