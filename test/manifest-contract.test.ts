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
 *   - `./pi-roam` is server-safe: importing it in a host-free jiti tree
 *     resolves no `@earendil-works/*` specifier.
 *
 * P5 (AC4): the textual rows — the peer-range pins, the optional marks and the
 * retired `./pi-roam` re-exports — moved to `tools/doc-sweeps.ts` with the
 * other documentary sweeps. The behavioral rows stay here: the declared
 * specifiers over src/ and dist/, the module-evaluation host-freedom probe and
 * the host-free jiti probe.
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

interface StaticHostImport {
  file: string;
  line: number;
  specifier: string;
}

function formatStaticHostImport(hit: StaticHostImport): string {
  return `${hit.file.slice(REPO_ROOT.length + 1)}:${hit.line} → ${hit.specifier}`;
}

/**
 * A `@earendil-works/*` value import at module evaluation scope: any static
 * `import`/`export ... from` the parser reports. Dynamic `import()` is
 * `dynamic-import` and stays allowed; type-only imports are erased by the
 * parser and never appear here.
 */
function staticHostValueImportHits(root: string): StaticHostImport[] {
  const hits: StaticHostImport[] = [];
  for (const file of moduleFiles(root)) {
    for (const item of runtimeImports(file)) {
      if (item.kind !== "import-statement") continue;
      if (!item.path.startsWith("@earendil-works/")) continue;
      hits.push({ file, line: item.line, specifier: item.path });
    }
  }
  return hits;
}

const HOST_REGISTRATION_MODULE = resolve(
  SRC_ROOT,
  "core",
  "host-loader-registration.ts",
);

/** Files reachable from an entry through relative runtime imports. */
function reachableFiles(entry: string): Set<string> {
  const resolvedEntry = resolve(entry);
  if (!existsSync(resolvedEntry)) throw new Error(`missing entry: ${entry}`);
  const seen = new Set<string>();
  const visit = (file: string): void => {
    const resolved = resolve(file);
    if (seen.has(resolved) || !existsSync(resolved)) return;
    seen.add(resolved);
    for (const item of runtimeImports(resolved)) {
      if (!item.path.startsWith(".")) continue;
      visit(resolve(resolved, "..", item.path));
    }
  };
  visit(resolvedEntry);
  return seen;
}

const HOST_FREE_ENTRIES = [
  ["index.ts", "index.js"],
  ["core/index.ts", "core/index.js"],
  ["pi-roam/index.ts", "pi-roam/index.js"],
] as const;

function emittedHostValueViolations(): string[] {
  const piReachable = reachableFiles(join(DIST_ROOT, "pi", "index.js"));
  const closedGraphs = HOST_FREE_ENTRIES.map(([, entry]) =>
    reachableFiles(join(DIST_ROOT, entry)),
  );
  const hits = staticHostValueImportHits(DIST_ROOT);
  if (hits.length === 0) return ["dist/ has no static host value import"];
  return hits
    .filter((hit) => {
      const file = resolve(hit.file);
      return (
        !piReachable.has(file) || closedGraphs.some((graph) => graph.has(file))
      );
    })
    .map(formatStaticHostImport);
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

  test("only the host registration module imports a @earendil-works/* value at module evaluation", () => {
    const outsideRegistration = staticHostValueImportHits(SRC_ROOT)
      .filter((hit) => resolve(hit.file) !== HOST_REGISTRATION_MODULE)
      .map(formatStaticHostImport);
    expect(outsideRegistration).toEqual([]);
  });

  test("the host registration module is reachable only from ./pi", () => {
    for (const [entry] of HOST_FREE_ENTRIES) {
      expect(
        reachableFiles(join(SRC_ROOT, entry)).has(HOST_REGISTRATION_MODULE),
      ).toBe(false);
    }
    expect(
      reachableFiles(join(SRC_ROOT, "pi", "index.ts")).has(
        HOST_REGISTRATION_MODULE,
      ),
    ).toBe(true);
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
    expect(emittedHostValueViolations()).toEqual([]);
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

describe("module-evaluation host-freedom (AC2/AC3)", () => {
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
