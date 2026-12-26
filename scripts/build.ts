#!/usr/bin/env bun
/**
 * build — compile the published surface into twin-target bundles (issue #26,
 * P5).
 *
 * Route history: this used to be Route B (`tsc -p tsconfig.build.json`
 * emitting one `.js` per source file, 169 files / 1.5 MB in `dist/`). The
 * published JavaScript now comes from `bun build`, once per target:
 *
 *   - `dist/`     target=node — what Node resolves through the `node`/`import`
 *                 export conditions (pi extensions run under Node);
 *   - `dist-bun/` target=bun  — what Bun resolves through the `bun` condition.
 *                 Home of the measured-switch seam (P4); today both targets
 *                 carry the same code path because neither measured switch
 *                 passed its semantics gate.
 *
 * Bundling rules that keep the published contract:
 *
 *   - One `bun build` invocation per target with `--splitting`: every module
 *     shared between `./`, `./core`, `./pi`, `./pi-roam` lands in a single
 *     chunk, so within one target module state (the active profile, the
 *     catalog seams) is the same instance whichever entry a consumer
 *     imported. Four independent bundles would silently duplicate that
 *     state. The guarantee is per target: a process that loads BOTH targets
 *     (Bun with jiti resolving the node/import copy and a native import
 *     taking the `bun` copy) gets one instance per condition — see the unit
 *     doc, M1.
 *   - `--minify` strips dead branches and keeps the tarball small; public
 *     export names survive because each entry re-exports them explicitly, and
 *     `--keep-names` keeps the original function and class names so
 *     `Function.name` (observable to consumers, in stack traces and logs)
 *     does not become a minified identifier.
 *   - `--external` keeps peers and optional peers as plain imports:
 *     `react`, `react-dom`, `typebox`, `marked` and `@earendil-works/*`.
 *   - Declarations are still per-file: `tsc --emitDeclarationOnly` writes the
 *     `.d.ts` tree into `dist/` (the `types` condition). TypeScript resolves
 *     the relative `.js` import specifiers inside them to their `.d.ts`
 *     siblings, so the tree stays valid without per-file `.js` files.
 *
 * The build is the last gate before publication: it fails loudly when a
 * target is missing an entry, when a package.json target does not resolve to
 * a file on disk, or when the Node bundle references a Bun API (the Node
 * runtime has no `Bun` global; a target-conditional branch must disappear in
 * this bundle, never survive as dead code).
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");
const distBun = join(root, "dist-bun");
const tsc = join(root, "node_modules", ".bin", "tsc");

const ENTRIES = [
  "index.ts",
  "core/index.ts",
  "pi/index.ts",
  "pi-roam/index.ts",
] as const;
const ENTRY_JS = ENTRIES.map((entry) => entry.replace(/\.ts$/, ".js"));

/** Peers and optional peers stay imports; never bundled into the tarball. */
const EXTERNALS = [
  "react",
  "react-dom",
  "typebox",
  "marked",
  "@earendil-works/*",
];

function fail(message: string): never {
  console.error(`build: ${message}`);
  process.exit(1);
}

function run(argv: string[], what: string): void {
  const proc = Bun.spawnSync(argv, {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (proc.exitCode !== 0) {
    const output =
      `${proc.stdout.toString()}\n${proc.stderr.toString()}`.trim();
    fail(`${what} exited ${proc.exitCode}\n${output}`);
  }
}

function human(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
    : `${(bytes / 1024).toFixed(1)} KB`;
}

function jsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files.push(...jsFiles(path));
    else if (name.endsWith(".js")) files.push(path);
  }
  return files;
}

function dirBytes(dir: string): number {
  let total = 0;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    total += stat.isDirectory() ? dirBytes(path) : stat.size;
  }
  return total;
}

if (!existsSync(tsc)) fail(`missing TypeScript compiler at ${tsc}`);
for (const dir of [dist, distBun])
  rmSync(dir, { recursive: true, force: true });

function bundle(target: "node" | "bun", outdir: string): void {
  const argv = [
    process.execPath,
    "build",
    ...ENTRIES.map((entry) => join("src", entry)),
    `--outdir=${relative(root, outdir)}`,
    `--target=${target}`,
    "--splitting",
    "--root=src",
    "--minify",
    // Keep original exported function/class names: Function.name is public
    // and observable (stack traces, logs, consumers). Measured cost of the
    // flag: +19.4 KB per target JS (+6.7%) — the unit doc, L1.
    "--keep-names",
  ];
  for (const external of EXTERNALS) argv.push(`--external=${external}`);
  run(argv, `bun build (--target=${target})`);
}

const startedBundle = performance.now();
bundle("node", dist);
bundle("bun", distBun);
const bundleMs = performance.now() - startedBundle;

const startedDeclarations = performance.now();
run(
  [tsc, "-p", join(root, "tsconfig.build.json"), "--emitDeclarationOnly"],
  "tsc --emitDeclarationOnly",
);
const declarationsMs = performance.now() - startedDeclarations;

// Every entry must exist in both targets: a missing file means the export
// conditions would resolve a package that cannot be imported.
for (const [target, dir] of [
  ["node", dist],
  ["bun", distBun],
] as const) {
  const missing = ENTRY_JS.filter((entry) => !existsSync(join(dir, entry)));
  if (missing.length > 0)
    fail(`target ${target} is missing entries: ${missing.join(", ")}`);
}

// A package.json-visible target (main + every exports condition) must resolve
// to a file on disk — for `types` that is the declaration, for `node`/`import`
// the dist bundle, for `bun` the dist-bun bundle.
const pkg = (await Bun.file(join(root, "package.json")).json()) as {
  main?: string;
  exports?: Record<string, unknown>;
};

const targets = new Set<string>();
if (typeof pkg.main === "string") targets.add(pkg.main);
const collect = (value: unknown): void => {
  if (typeof value === "string") targets.add(value);
  else if (value && typeof value === "object")
    for (const nested of Object.values(value)) collect(nested);
};
for (const value of Object.values(pkg.exports ?? {})) collect(value);

const missingTargets = [...targets].filter(
  (target) => !existsSync(join(root, target)),
);
if (missingTargets.length > 0)
  fail(`exports point outside the build: ${missingTargets.join(", ")}`);

// Node has no `Bun` global: the node target must not even reference a Bun API.
// A target-conditional branch has to be gone from this bundle, not dead code.
for (const file of jsFiles(dist)) {
  const source = readFileSync(file, "utf8");
  const hit = source.match(/\bBun\.[A-Za-z]/);
  if (hit) fail(`node bundle ${relative(dist, file)} references ${hit[0]}`);
}

console.log(
  `build: dist/ ${human(dirBytes(dist))} (node), dist-bun/ ${human(dirBytes(distBun))} (bun), declarations ${declarationsMs.toFixed(0)} ms, bundles ${bundleMs.toFixed(0)} ms`,
);
console.log(`build: ${targets.size} package entry targets resolve`);
