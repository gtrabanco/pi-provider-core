/**
 * Manifest→import contract (#14, unit 03-dependencias-host).
 *
 * The declared dependency manifest must state the truth about what `src/`
 * imports, and importing the package must not resolve a host peer at module
 * evaluation: the peers are declared `optional`, which is only honest when no
 * module loads them eagerly.
 *
 * The contracts pinned here:
 *   - every runtime-resolvable specifier imported by `src/` (and the emitted
 *     `dist/`) is declared in the manifest (typebox included);
 *   - no module in `src/` imports a `@earendil-works/*` value statically — the
 *     specifier only resolves inside a function call;
 *   - importing the root, `./core` and `./pi-roam` in a host-free tree resolves
 *     no `@earendil-works/*` specifier at module evaluation;
 *   - `./pi-roam` is server-safe: its two host-drawing value re-exports stay
 *     retired and its comment tells the true story;
 *   - the peer ranges allow the tested pi line (typebox stays exact 1.3.27,
 *     peers are ^1.11.0) and the optional marks stay.
 */

import { beforeAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");
const SRC_ROOT = resolve(REPO_ROOT, "src");
const DIST_ROOT = resolve(REPO_ROOT, "dist");

interface Manifest {
  name: string;
  version: string;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function manifest(): Manifest {
  return JSON.parse(readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"));
}

/** The package's own specifiers, split into declared buckets. */
function declaredSpecifiers(pkg: Manifest): Set<string> {
  return new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.peerDependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
}

/** Every module file under a tree, skipping non-runtime artifacts. */
function moduleFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of new Bun.Glob("**/*").scanSync({
    cwd: root,
    onlyFiles: true,
    dot: false,
  })) {
    if (!/\.(ts|js|mjs|cjs)$/.test(entry)) continue;
    if (entry.endsWith(".d.ts") || entry.endsWith(".test.ts")) continue;
    files.push(join(root, entry));
  }
  return files.sort();
}

/** The emitted tree is built once for the whole suite. */
function buildDist(): void {
  const proc = Bun.spawnSync([process.execPath, "run", "scripts/build.ts"], {
    cwd: REPO_ROOT,
  });
  if (proc.exitCode !== 0) {
    throw new Error(
      `build failed: ${proc.stderr.toString().trim() || proc.stdout.toString().trim()}`,
    );
  }
}

beforeAll(() => {
  buildDist();
}, 60_000);

/** Strips comments so prose never reads as an import. */
function stripComments(source: string): string {
  // Block comments first (keep newlines to preserve line numbers), then line comments.
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

/**
 * Runtime specifiers a module loads, parsed by Bun's own transpiler.
 *
 * A regex cannot do this honestly on minified bundles: `from"typebox"` has no
 * whitespace, and loosening it to `\s*` makes minified string literals report
 * bogus specifiers (`","`, `,g.resumeFrom);else…`). `scanImports` is the real
 * parser: it reports static imports, re-exports and dynamic imports, and it
 * erases type-only imports exactly like the runtime does.
 */
const TRANSPILERS = new Map([
  ["js", new Bun.Transpiler({ loader: "js" })],
  ["ts", new Bun.Transpiler({ loader: "ts" })],
  ["tsx", new Bun.Transpiler({ loader: "tsx" })],
]);

function runtimeImports(
  file: string,
): { path: string; kind: string; line: number }[] {
  const loader = file.endsWith(".tsx")
    ? "tsx"
    : file.endsWith(".ts")
      ? "ts"
      : "js";
  const source = readFileSync(file, "utf-8");
  const transpiler = TRANSPILERS.get(loader);
  if (!transpiler) throw new Error(`no transpiler for ${loader}`);
  return transpiler.scanImports(source).map((item) => ({
    path: item.path,
    kind: item.kind,
    // scanImports carries no line numbers; the first occurrence of the
    // specifier is close enough for the failure message this feeds.
    line: source.slice(0, Math.max(0, source.indexOf(item.path))).split("\n")
      .length,
  }));
}

/** Bare specifiers a module loads at runtime (static, re-export, dynamic). */
function runtimeSpecifiers(file: string): string[] {
  return runtimeImports(file)
    .map((item) => item.path)
    .filter(
      (specifier) =>
        !specifier.startsWith(".") &&
        !specifier.startsWith("node:") &&
        !specifier.startsWith("bun:"),
    );
}

function barePackageName(specifier: string): string {
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.slice(0, 2).join("/");
  }
  return specifier.split("/")[0] ?? specifier;
}

function importsByFile(root: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const file of moduleFiles(root)) {
    map.set(file, runtimeSpecifiers(file));
  }
  return map;
}

/**
 * A `@earendil-works/*` value import at module evaluation scope: any static
 * `import`/`export ... from` the parser reports. Dynamic `import()` is
 * `dynamic-import` and stays allowed; type-only imports are erased by the
 * parser and never appear here.
 */
function staticHostValueImports(root: string): string[] {
  const hits: string[] = [];
  for (const file of moduleFiles(root)) {
    for (const item of runtimeImports(file)) {
      if (item.kind !== "import-statement") continue;
      if (!item.path.startsWith("@earendil-works/")) continue;
      hits.push(
        `${file.slice(REPO_ROOT.length + 1)}:${item.line} → ${item.path}`,
      );
    }
  }
  return hits;
}

describe("manifest → import agreement (S1/S2)", () => {
  test("every runtime-resolvable specifier src/ imports is declared", () => {
    const declared = declaredSpecifiers(manifest());
    const undeclared: string[] = [];
    for (const [file, specifiers] of importsByFile(SRC_ROOT)) {
      for (const specifier of specifiers) {
        if (specifier.startsWith("bun:") || specifier.startsWith("node:"))
          continue;
        const name = barePackageName(specifier);
        if (!declared.has(name)) {
          undeclared.push(`${file.slice(REPO_ROOT.length + 1)} → ${specifier}`);
        }
      }
    }
    expect(undeclared).toEqual([]);
  });

  test("typebox is declared as an exact peer at 1.3.27 (single shared copy)", () => {
    const pkg = manifest();
    expect(pkg.peerDependencies?.typebox).toBe("1.3.27");
    expect(pkg.dependencies?.typebox).toBeUndefined();
  });

  test("no src/ module imports a @earendil-works/* value at module evaluation", () => {
    expect(staticHostValueImports(SRC_ROOT)).toEqual([]);
  });

  test("the emitted dist/ keeps the same agreement", () => {
    const declared = declaredSpecifiers(manifest());
    expect(existsSync(DIST_ROOT)).toBe(true);
    const undeclared: string[] = [];
    for (const [file, specifiers] of importsByFile(DIST_ROOT)) {
      for (const specifier of specifiers) {
        if (specifier.startsWith("bun:") || specifier.startsWith("node:"))
          continue;
        const name = barePackageName(specifier);
        if (!declared.has(name))
          undeclared.push(`${file.slice(REPO_ROOT.length + 1)} → ${specifier}`);
      }
    }
    expect(undeclared).toEqual([]);
    expect(staticHostValueImports(DIST_ROOT)).toEqual([]);
  });

  test("the dist scanner sees static imports in minified bundles", () => {
    // Minified output writes `from"typebox"` / `from"react"` with no
    // whitespace; the manifest agreement above is only a guarantee if the
    // scanner actually finds those specifiers.
    const scanned = importsByFile(DIST_ROOT);
    const all = new Set([...scanned.values()].flat());
    expect(all.has("typebox")).toBe(true);
    expect(all.has("react")).toBe(true);
    expect(all.has("@earendil-works/pi-ai")).toBe(true);
  });
});

describe("module-evaluation host-freedom and peer shape (AC2/AC3)", () => {
  test("peer ranges allow the tested pi line and optionality stays", () => {
    const pkg = manifest();
    expect(pkg.peerDependencies?.["@earendil-works/pi-ai"]).toBe("^1.11.0");
    expect(pkg.peerDependencies?.["@earendil-works/pi-coding-agent"]).toBe(
      "^1.11.0",
    );
    expect(pkg.peerDependencies?.["@earendil-works/pi-roam"]).toBe("^1.11.0");
    for (const peer of [
      "@earendil-works/pi-ai",
      "@earendil-works/pi-coding-agent",
      "@earendil-works/pi-roam",
    ]) {
      expect(pkg.peerDependenciesMeta?.[peer]?.optional).toBe(true);
    }
    // The optionality of typebox mirrors the shared-copy contract too.
    expect(pkg.peerDependenciesMeta?.typebox?.optional).toBe(true);
  });

  test("importing ./pi-roam in a host-free tree resolves no @earendil-works specifier", () => {
    const entry = join(DIST_ROOT, "pi-roam", "index.js");
    expect(existsSync(entry)).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-entry-"));
    try {
      const probe = join(dir, "probe.mjs");
      writeFileSync(
        probe,
        `await import(${JSON.stringify(pathToFileURL(entry).href)});\n` +
          `process.stdout.write("ok");\n`,
      );
      const proc = Bun.spawnSync([process.execPath, probe], { cwd: dir });
      expect(proc.stderr.toString()).not.toContain("@earendil-works");
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toContain("ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("./pi-roam server safety (AC4)", () => {
  test("the two host-drawing value re-exports stay retired", () => {
    const source = stripComments(
      readFileSync(resolve(SRC_ROOT, "pi-roam", "index.ts"), "utf-8"),
    );
    expect(source).not.toContain("composeDefenseChain");
    expect(source).not.toContain("wrapApiForStrictSanitization");
  });

  test("importing ./pi-roam in a host-free jiti tree succeeds (#11 reproduction)", () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-pi-roam-"));
    try {
      // The importable tree without any node_modules and without a mounted
      // host: jiti resolves bare specifiers from this tree, so a missing
      // @earendil-works peer fails exactly like the #11 reproduction.
      const copy = join(dir, "dist");
      mkdirSync(copy, { recursive: true });
      const copyTree = (from: string, to: string): void => {
        for (const entry of new Bun.Glob("**/*").scanSync({
          cwd: from,
          onlyFiles: true,
        })) {
          if (!/\.(js|mjs|cjs)$/.test(entry)) continue;
          const source = join(from, entry);
          const target = join(to, entry);
          mkdirSync(join(target, ".."), { recursive: true });
          writeFileSync(target, readFileSync(source));
        }
      };
      // Bundle layout (issue #26, P5): entries and the chunks they share
      // with `./` and `./core` live together under dist/, so the host-free
      // tree is the whole built tree — copying only the two subdirectories
      // would drop the shared chunk the pi-roam entry imports.
      copyTree(DIST_ROOT, copy);
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({ name: "pi-roam-probe", type: "module" }),
      );
      const probe = join(dir, "probe.mjs");
      writeFileSync(
        probe,
        `import { createJiti } from ${JSON.stringify(resolve(REPO_ROOT, "node_modules", "jiti", "lib", "jiti.mjs"))};\n` +
          `const jiti = createJiti(${JSON.stringify(probe)});\n` +
          `const m = await jiti.import(${JSON.stringify(join(copy, "pi-roam", "index.js"))});\n` +
          `process.stdout.write(JSON.stringify(Object.keys(m)));\n`,
      );
      const proc = Bun.spawnSync([process.execPath, probe], { cwd: dir });
      expect(proc.stderr.toString()).not.toContain(
        "Cannot find module '@earendil-works",
      );
      expect(proc.exitCode).toBe(0);
      const keys = JSON.parse(proc.stdout.toString()) as string[];
      expect(Array.isArray(keys)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
