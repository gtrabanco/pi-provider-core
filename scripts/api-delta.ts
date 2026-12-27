#!/usr/bin/env bun
/**
 * api-delta — the release-time export-surface diff (unit 15, AC5).
 *
 * The release proof that a bump did not silently take a public name away.
 * Both sides reduce to the same boring shape:
 *
 *   namespaces    — per published namespace, the sorted export-name list:
 *                   `./`, `./core`, `./pi`, `./pi-roam`. A flat list, diffable
 *                   with no semantics parsed from the names themselves.
 *   declarations  — the `dist/**\/*.d.ts` set the tarball ships, each path
 *                   carrying a content digest so a changed signature shows up
 *                   beside an added or removed file.
 *
 * The previous side is the committed unit-13 snapshot
 * (`test/public-surface.snapshot.json`) or a historical tarball; the next side
 * is a fresh `npm pack --dry-run` preview of the tree (or any directory laid
 * out like an unpacked tarball). Output is deterministic text; an unreadable
 * input or a snapshot carrying semantics exits non-zero instead of passing a
 * partial delta off as whole.
 *
 * Exit codes:
 *   0  the delta was printed (no removal, or removal not gated)
 *   1  a removal was found and the delta gate demands it (`--fail-on-removal`)
 *   2  an input could not be read (snapshot / tarball / declarations)
 *
 * Usage:
 *   bun run scripts/api-delta.ts --before test/public-surface.snapshot.json \
 *     --after . --fail-on-removal
 *   bun run scripts/api-delta.ts --before tarball:pi-provider-core@1.11.0 \
 *     --after npm-pack
 *
 * 0 LLM, no network in the delta path: `npm pack` and `tar` are injected and
 * every fixture is local.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/** Published subpaths, in the order the package's `exports` map declares them. */
export const PUBLISHED_NAMESPACES = [
  ["./", "dist/index.d.ts"],
  ["./core", "dist/core/index.d.ts"],
  ["./pi", "dist/pi/index.d.ts"],
  ["./pi-roam", "dist/pi-roam/index.d.ts"],
] as const;

/** One release side: the namespace lists plus the shipped declaration digests. */
export interface DeltaSurface {
  namespaces: Record<string, string[]>;
  declarations: Record<string, string>;
}

/** What changed between the two sides: the reviewable delta. */
export interface ApiDelta {
  namespaces: Record<string, { added: string[]; removed: string[] }>;
  declarations: { added: string[]; removed: string[]; changed: string[] };
  /**
   * True when BOTH sides carried a declaration set. A snapshot carries none,
   * so comparing it against a build cannot say anything about the file set —
   * the declaration block is left empty rather than claiming 83 additions.
   */
  declarationsCompared: boolean;
  /** Sorted union of every removed export name across the namespaces. */
  removedNames: string[];
  /** Sorted union of every added export name across the namespaces. */
  addedNames: string[];
  /** The handshake `isDeltaSpace` recognizes (a bare snapshot is not one). */
  delta: true;
  /** True when any namespace lost a name or any shipped declaration vanished. */
  hasRemoval: boolean;
}

class DeltaFailure extends Error {}

function fail(message: string): never {
  throw new DeltaFailure(message);
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Parse the committed unit-13 snapshot: a flat `namespace -> string[]` map.
 * A value that is not a flat string list (an object carrying semantics, a
 * string, anything) is refused rather than silently reduced to a name.
 */
export function parseSnapshot(text: string): Record<string, string[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    fail(
      `snapshot is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    fail("snapshot must be a namespace -> name-list object");
  const record = parsed as Record<string, unknown>;
  const namespaces = Object.keys(record);
  if (namespaces.length === 0) fail("snapshot carries no namespaces");
  const out: Record<string, string[]> = {};
  for (const namespace of namespaces) {
    const list = record[namespace];
    if (!Array.isArray(list))
      fail(`snapshot namespace ${namespace} is not a name list`);
    for (const item of list) {
      if (typeof item !== "string")
        fail(
          `snapshot namespace ${namespace} carries a non-string entry — the snapshot is a flat name list, never a semantic record`,
        );
    }
    out[namespace] = sortedUnique(list as string[]);
  }
  return out;
}

/** Options for `readDeclaredNames`: resolve a re-export specifier. */
export interface ReadNamesOptions {
  /**
   * Resolve `specifier` as it appears in `fromFile` (the file whose source is
   * being read). The resolver returns the target's path + source text, or
   * undefined when the specifier is not a local file.
   */
  resolve?: (
    specifier: string,
    fromFile: string,
  ) => { path: string; source: string } | undefined;
  /** The file the current source came from; required when `resolve` is used. */
  fromFile?: string;
  /** Guards a re-export cycle; internal. */
  seen?: Set<string>;
}

const EXPORT_STAR = /^\s*export\s+\*\s+from\s+["']([^"']+)["'];?\s*$/gm;
const EXPORT_FROM =
  /^\s*export\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["'];?\s*$/gm;
const EXPORT_DECL =
  /^\s*export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_NAMED =
  /^\s*export\s+(?:declare\s+)?(?:type\s+)?\{([^}]*)\}\s*;?\s*$/gm;

/** One entry of an export list: `name` or `type name` or `a as b`. */
function listNames(list: string): string[] {
  return list
    .split(",")
    .map((piece) => piece.trim())
    .filter((piece) => piece.length > 0 && !piece.startsWith("type "))
    .map((piece) => piece.split(/\s+as\s+/).pop() ?? piece)
    .filter((name) => name.length > 0);
}

/**
 * Read the exported names out of a declaration source. The surface is the
 * VALUE surface the published module exposes — the same keys `Object.keys(`
 * `import(entry))` yields at runtime — so the declaration-only names
 * (`interface`, `type` aliases) are NOT reported: they exist at type level and
 * have no runtime key, and mixing them into the count would make the
 * snapshot and the build disagree on what a name is.
 *
 * Named declarations, named export lists and `export * from` chains all
 * resolve to the same flat sorted list; duplicates collapse. A file that
 * exports nothing returns an empty list — the caller decides whether an empty
 * surface is a failure (the tarball reader does, the per-file reader does not).
 */
export function readDeclaredNames(
  source: string,
  options: ReadNamesOptions = {},
): string[] {
  const seen = options.seen ?? new Set<string>();
  const names: string[] = [];

  for (const match of source.matchAll(EXPORT_DECL)) {
    if (match[1]) names.push(match[1]);
  }

  for (const match of source.matchAll(EXPORT_NAMED)) {
    // Drop the leading `type` keyword of a type-only export list; the list
    // itself carries no value names, so an `export type { X }` adds nothing.
    const list = match[1] ?? "";
    const onlyTypes = /^\s*export\s+type\s+\{/.test(match[0] ?? "");
    if (!onlyTypes) names.push(...listNames(list));
  }

  for (const match of source.matchAll(EXPORT_FROM)) {
    // A named re-export contributes ONLY the names it lists: the target file's
    // other exports are not re-exported through this namespace. Pulling the
    // whole target list here inflates the surface with names no consumer of
    // this entry can import.
    const onlyTypes = /^\s*export\s+type\s+\{/.test(match[0] ?? "");
    if (!onlyTypes) names.push(...listNames(match[1] ?? ""));
  }

  for (const match of source.matchAll(EXPORT_STAR)) {
    const specifier = match[1];
    if (!specifier || !options.resolve) continue;
    const fromFile = options.fromFile ?? "";
    const target = options.resolve(specifier, fromFile);
    if (target === undefined || seen.has(target.path)) continue;
    seen.add(target.path);
    names.push(
      ...readDeclaredNames(target.source, {
        ...options,
        fromFile: target.path,
        seen,
      }),
    );
  }

  return sortedUnique(names.filter((name) => name.length > 0));
}

/**
 * Resolve a declaration import specifier against a flat `dist-relative path ->
 * source` map. A re-export specifier is relative to the file that declares it
 * (`./defense-chain.ts` from `dist/core/index.d.ts` resolves to
 * `dist/core/defense-chain.d.ts`).
 */
function resolveDeclaration(
  files: Map<string, string>,
  specifier: string,
  fromFile: string,
): { path: string; source: string } | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const baseDir = fromFile.includes("/")
    ? fromFile.slice(0, fromFile.lastIndexOf("/"))
    : "";
  const normalized = normalizePath(`${baseDir}/${specifier}`);
  const candidates = [
    normalized,
    normalized.replace(/\.ts$/, ".d.ts"),
    normalized.replace(/\.js$/, ".d.ts"),
    `${normalized}.d.ts`,
    `${normalized}/index.d.ts`,
  ];
  for (const candidate of candidates) {
    const hit = files.get(candidate);
    if (hit !== undefined) return { path: candidate, source: hit };
  }
  return undefined;
}

/** Collapse `.` and `..` segments of a POSIX path (no filesystem access). */
function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") parts.pop();
    else parts.push(segment);
  }
  return parts.join("/");
}

/**
 * Fold a declaration tree (path relative to the tarball's `dist/` root, or to
 * the unpacked package root) into the namespace surface. The four published
 * entrypoints are read from their declarations; their reachable re-exports
 * resolve inside the same map.
 */
export function buildTarballNamespaces(
  tree: Map<string, string>,
): Record<string, string[]> {
  const byDistPath = new Map<string, string>();
  for (const [path, source] of tree) {
    const relativeDist = path.replace(/^package\//, "");
    byDistPath.set(relativeDist, source);
  }
  const namespaces: Record<string, string[]> = {};
  for (const [namespace, declaration] of PUBLISHED_NAMESPACES) {
    const entry = byDistPath.get(declaration);
    if (entry === undefined)
      fail(
        `declaration ${declaration} is missing from the tarball (namespace ${namespace})`,
      );
    namespaces[namespace] = readDeclaredNames(entry, {
      fromFile: declaration,
      resolve: (specifier, fromFile) =>
        resolveDeclaration(byDistPath, specifier, fromFile),
    });
  }
  return namespaces;
}

function digest(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function walkDeclarations(
  root: string,
  dir = root,
  out: string[] = [],
): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkDeclarations(root, path, out);
    else if (name.endsWith(".d.ts"))
      out.push(relative(root, path).split("\\").join("/"));
  }
  return out;
}

/** Where a release side comes from: a snapshot file or an unpacked tarball. */
export interface ExtractOptions {
  kind: "snapshot" | "dir";
  /** Unused for snapshots; present so callers pass one option bag. */
  root?: string;
}

/**
 * Reduce one release side to its `DeltaSurface`.
 *
 * `snapshot` — the unit-13 flat name-list map: namespaces only, no declaration
 * set (the snapshot never carried one).
 * `dir` — an unpacked tarball or the fresh build directory (`dist/` at its
 * root): the namespace lists derive from the declarations and the shipped
 * `dist/**\/*.d.ts` set carries a digest per file.
 */
export function extractSurface(
  path: string,
  options: ExtractOptions,
): DeltaSurface {
  if (options.kind === "snapshot") {
    if (!existsSync(path))
      fail(
        `snapshot ${path} does not exist — pass the committed unit-13 snapshot or a build directory`,
      );
    const namespaces = parseSnapshot(readFileSync(path, "utf8"));
    return { namespaces, declarations: {} };
  }
  const distRoot = join(path, "dist");
  if (!existsSync(distRoot))
    fail(`no dist/ directory under ${path} — nothing to diff`);
  const paths = walkDeclarations(distRoot);
  if (paths.length === 0)
    fail(`no .d.ts declarations under ${distRoot} — the build is missing`);
  const tree = new Map<string, string>();
  for (const relativePath of paths) {
    tree.set(
      `dist/${relativePath}`,
      readFileSync(join(distRoot, relativePath), "utf8"),
    );
  }
  const namespaces = buildTarballNamespaces(tree);
  const declarations: Record<string, string> = {};
  for (const [pathKey, source] of tree) declarations[pathKey] = digest(source);
  return { namespaces, declarations };
}

/**
 * The diff: per namespace the added and removed names, plus the declaration
 * set's added / removed / changed files. `removedNames` and `addedNames` are
 * the namespace-wide unions so a caller can report a flat count.
 */
export function diffSurfaces(
  before: DeltaSurface,
  after: DeltaSurface,
): ApiDelta {
  const namespaces: Record<string, { added: string[]; removed: string[] }> = {};
  const namespaceKeys = sortedUnique([
    ...Object.keys(before.namespaces),
    ...Object.keys(after.namespaces),
  ]);
  for (const namespace of namespaceKeys) {
    const beforeNames = new Set(before.namespaces[namespace] ?? []);
    const afterNames = new Set(after.namespaces[namespace] ?? []);
    namespaces[namespace] = {
      added: sortedUnique(
        [...afterNames].filter((name) => !beforeNames.has(name)),
      ),
      removed: sortedUnique(
        [...beforeNames].filter((name) => !afterNames.has(name)),
      ),
    };
  }

  const beforeDecls = Object.keys(before.declarations);
  const afterDecls = Object.keys(after.declarations);
  const declarationsCompared = beforeDecls.length > 0 && afterDecls.length > 0;
  const declarations = declarationsCompared
    ? {
        added: sortedUnique(
          afterDecls.filter((file) => !(file in before.declarations)),
        ),
        removed: sortedUnique(
          beforeDecls.filter((file) => !(file in after.declarations)),
        ),
        changed: sortedUnique(
          afterDecls.filter(
            (file) =>
              file in before.declarations &&
              before.declarations[file] !== after.declarations[file],
          ),
        ),
      }
    : { added: [], removed: [], changed: [] };

  const removedNames = sortedUnique(
    Object.values(namespaces).flatMap((delta) => delta.removed),
  );
  const addedNames = sortedUnique(
    Object.values(namespaces).flatMap((delta) => delta.added),
  );
  const hasRemoval = removedNames.length > 0 || declarations.removed.length > 0;

  return {
    namespaces,
    declarations,
    declarationsCompared,
    removedNames,
    addedNames,
    delta: true,
    hasRemoval,
  };
}

/** True when a payload is an `ApiDelta` (not a bare snapshot surface). */
export function isDeltaSpace(value: unknown): value is ApiDelta {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ApiDelta>;
  if (candidate.delta !== true) return false;
  if (!candidate.namespaces || typeof candidate.namespaces !== "object")
    return false;
  if (!candidate.declarations || typeof candidate.declarations !== "object")
    return false;
  return (
    Array.isArray(candidate.removedNames) && Array.isArray(candidate.addedNames)
  );
}

/** The diffable text form: namespace blocks with `+`/`-` lines, stable order. */
export function formatDelta(delta: ApiDelta): string {
  const lines: string[] = [];
  const declarationLines: string[] = [];
  if (delta.declarationsCompared) {
    if (delta.declarations.added.length > 0)
      declarationLines.push(
        `declarations added: ${delta.declarations.added.join(", ")}`,
      );
    if (delta.declarations.removed.length > 0)
      declarationLines.push(
        `declarations removed: ${delta.declarations.removed.join(", ")}`,
      );
    if (delta.declarations.changed.length > 0)
      declarationLines.push(
        `declarations changed: ${delta.declarations.changed.join(", ")}`,
      );
  }

  for (const namespace of sortedUnique(Object.keys(delta.namespaces))) {
    const entry = delta.namespaces[namespace];
    if (!entry || (entry.added.length === 0 && entry.removed.length === 0))
      continue;
    lines.push(`namespace ${namespace}`);
    for (const name of entry.added) lines.push(`  + ${name}`);
    for (const name of entry.removed) lines.push(`  - ${name}`);
  }
  lines.push(...declarationLines);
  if (lines.length === 0) return "api-delta: no delta\n";
  lines.push(
    `api-delta: +${delta.addedNames.length} names, -${delta.removedNames.length} names, ${delta.declarations.added.length} declaration(s) added, ${delta.declarations.removed.length} removed, ${delta.declarations.changed.length} changed` +
      (delta.declarationsCompared
        ? ""
        : " (declarations not compared: one side carries no set)"),
  );
  return `${lines.join("\n")}\n`;
}

export { DeltaFailure };

/** `--before` / `--after` / `--fail-on-removal` / `--json` over the CLI. */
function main(argv: string[]): void {
  const args = argv.slice(2);
  let beforePath: string | undefined;
  let afterPath: string | undefined;
  let failOnRemoval = false;
  let json = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--before") beforePath = args[++index];
    else if (arg === "--after") afterPath = args[++index];
    else if (arg === "--fail-on-removal") failOnRemoval = true;
    else if (arg === "--json") json = true;
    else fail(`unknown argument ${arg}`);
  }
  if (!beforePath || !afterPath)
    fail(
      "usage: api-delta --before <snapshot|dir> --after <snapshot|dir> [--fail-on-removal] [--json]",
    );

  const kindOf = (path: string): ExtractOptions["kind"] =>
    path.endsWith(".json") ? "snapshot" : "dir";
  const before = extractSurface(beforePath, { kind: kindOf(beforePath) });
  const after = extractSurface(afterPath, { kind: kindOf(afterPath) });
  const delta = diffSurfaces(before, after);
  if (json) console.log(JSON.stringify(delta, null, 2));
  else process.stdout.write(formatDelta(delta));

  if (failOnRemoval && delta.hasRemoval) {
    console.error(
      `api-delta: removal detected (${delta.removedNames.join(", ") || delta.declarations.removed.join(", ")}) — add a breaking changeset or revert the removal`,
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  try {
    main(Bun.argv);
  } catch (error) {
    if (error instanceof DeltaFailure) {
      console.error(`api-delta: ${error.message}`);
      process.exitCode = 2;
    } else {
      throw error;
    }
  }
}
