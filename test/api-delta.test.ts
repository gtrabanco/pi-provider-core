/**
 * api-delta contract (unit 15, P5 / AC5).
 *
 * The release-time proof that a version bump did not silently remove a public
 * name. The previous side is the committed unit-13 snapshot
 * (`test/public-surface.snapshot.json`) or a historical tarball's declarations;
 * the next side is a fresh `npm pack` preview of the tree. Both sides reduce to
 * the same boring shape — a sorted namespace → name-list map plus the set of
 * shipped `dist/**\/*.d.ts` paths — so the delta is a plain text diff a human
 * reviews and CI can gate.
 *
 * Error taxonomy declared:
 *   delta-nondeterministic | the same inputs print two different outputs
 *   delta-semantics       | a name is inferred from source text instead of the
 *                           published declaration surface (no marker/semantic
 *                           field in the snapshot is read)
 *   delta-silent-removal  | a removed name does not fail the run under
 *                           `--fail-on-removal` (or fails when not asked)
 *   delta-unreadable      | an unparsable snapshot / tarball / declaration set
 *                           passes silently instead of exiting non-zero
 *   delta-entry-drift     | the demo pair is not real (the snapshot and the
 *                           tarball disagree on the release surface)
 *
 * No network: `npm pack` and `tar` are injected, every fixture is local.
 */
import { describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  buildTarballNamespaces,
  diffSurfaces,
  extractSurface,
  formatDelta,
  isDeltaSpace,
  parseSnapshot,
  readDeclaredNames,
  type ApiDelta,
  type DeltaSurface,
} from "../scripts/api-delta.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const SNAPSHOT_PATH = join(REPO_ROOT, "test", "public-surface.snapshot.json");

/** A minimal declaration file: a default-marker plus two named exports. */
function decl(body: string): string {
  return `// fixture declaration\nexport declare ${body}\n`;
}

describe("api-delta contract (AC5)", () => {
  describe("snapshot reading (the unit-13 entry)", () => {
    test("a flat per-namespace name list map parses verbatim", () => {
      const snapshot = parseSnapshot(
        JSON.stringify({ "./": ["A", "B"], "./pi": ["registerX"] }),
      );
      expect(snapshot).toEqual({ "./": ["A", "B"], "./pi": ["registerX"] });
    });

    test("a sorted mirror is normalized (the diff never depends on file order)", () => {
      const snapshot = parseSnapshot(
        JSON.stringify({ "./pi": ["b", "a"], "./": ["Z", "A"] }),
      );
      expect(snapshot["./pi"]).toEqual(["a", "b"]);
      expect(snapshot["./"]).toEqual(["A", "Z"]);
    });

    test("a snapshot carrying semantics is refused, not silently reduced", () => {
      expect(() =>
        parseSnapshot(
          JSON.stringify({ "./": [{ name: "A", kind: "function" }] }),
        ),
      ).toThrow(/flat name list|string/i);
    });

    test("an unreadable snapshot exits loudly", () => {
      expect(() => parseSnapshot("{ not json")).toThrow();
      expect(() => parseSnapshot("[]")).toThrow();
      expect(() => parseSnapshot(JSON.stringify({ "./": "A" }))).toThrow();
    });

    test("a snapshot with no namespaces is refused", () => {
      expect(() => parseSnapshot("{}")).toThrow();
    });
  });

  describe("declaration parsing (the export surface of a shipped build)", () => {
    test("named exports are read from the published declaration", () => {
      expect(readDeclaredNames(decl("function alpha(): void;"))).toEqual([
        "alpha",
      ]);
    });

    test("re-exported values resolve to the name list; type-only names stay out", () => {
      const source = [
        "export type Shape = { a: number };",
        "export interface Contract { id: string; }",
        "export const VERSION: string;",
        "export declare class Engine {}",
      ].join("\n");
      // The surface is the VALUE surface: type aliases and interfaces have no
      // runtime key, so they never appear in the per-namespace name list.
      expect(readDeclaredNames(source)).toEqual(["Engine", "VERSION"]);
    });

    test("`export * from` resolves through the target file; a named re-export carries only its own list", () => {
      const files = new Map<string, string>([
        ["./index.d.ts", 'export * from "./core/index.ts";'],
        ["./core/index.d.ts", "export declare function alpha(): void;"],
      ]);
      const names = readDeclaredNames(files.get("./index.d.ts") ?? "", {
        fromFile: "./index.d.ts",
        resolve: (specifier) => {
          const key = `./${specifier.replace(/^\.\//, "").replace(/\.ts$/, ".d.ts")}`;
          const source = files.get(key);
          return source === undefined ? undefined : { path: key, source };
        },
      });
      expect(names).toEqual(["alpha"]);

      const named = new Map<string, string>([
        ["./index.d.ts", 'export { one } from "./a.ts";'],
        [
          "./a.d.ts",
          "export declare const one: number;\nexport declare const two: number;",
        ],
      ]);
      const namedNames = readDeclaredNames(named.get("./index.d.ts") ?? "", {
        fromFile: "./index.d.ts",
        resolve: (specifier) => {
          const key = `./${specifier.replace(/^\.\//, "").replace(/\.ts$/, ".d.ts")}`;
          const source = named.get(key);
          return source === undefined ? undefined : { path: key, source };
        },
      });
      expect(namedNames).toEqual(["one"]);
    });

    test("a declaration exporting nothing yields an empty list, never a throw", () => {
      expect(readDeclaredNames("// side-effect only\nexport {};\n")).toEqual(
        [],
      );
    });

    test("duplicate names across re-export chains collapse", () => {
      const files = new Map<string, string>([
        [
          "./index.d.ts",
          'export * from "./a.d.ts";\nexport * from "./b.d.ts";',
        ],
        ["./a.d.ts", "export declare const DUP: number;"],
        ["./b.d.ts", "export declare const DUP: number;"],
      ]);
      const names = readDeclaredNames(files.get("./index.d.ts") ?? "", {
        fromFile: "./index.d.ts",
        resolve: (specifier) => {
          const source = files.get(specifier);
          return source === undefined ? undefined : { path: specifier, source };
        },
      });
      expect(names).toEqual(["DUP"]);
    });

    test("maps a declaration tree to one namespace surface", () => {
      const tree = new Map<string, string>([
        ["dist/index.d.ts", 'export * from "./core/index.ts";'],
        ["dist/core/index.d.ts", "export declare function alpha(): void;"],
        ["dist/pi/index.d.ts", "export declare const BETA: string;"],
        ["dist/pi-roam/index.d.ts", "export declare const GAMMA: string;"],
      ]);
      const surface = buildTarballNamespaces(tree);
      expect(surface["./"]).toEqual(["alpha"]);
      expect(surface["./pi"]).toEqual(["BETA"]);
      expect(surface["./pi-roam"]).toEqual(["GAMMA"]);
    });
  });

  describe("the delta itself", () => {
    const before: DeltaSurface = {
      namespaces: {
        "./": ["ALPHA", "BETA", "GAMMA"],
        "./pi": ["registerGpuCommand"],
      },
      declarations: {
        "dist/index.d.ts": "sig:aaa",
        "dist/core/gone.d.ts": "sig:bbb",
      },
    };
    const after: DeltaSurface = {
      namespaces: {
        "./": ["ALPHA", "GAMMA", "DELTA"],
        "./pi": ["registerGpuCommand", "registerMenuCommand"],
      },
      declarations: {
        "dist/index.d.ts": "sig:ccc",
        "dist/core/new.d.ts": "sig:ddd",
      },
    };

    test("added and removed names are reported per namespace", () => {
      const delta = diffSurfaces(before, after);
      expect(delta.namespaces["./"]).toEqual({
        added: ["DELTA"],
        removed: ["BETA"],
      });
      expect(delta.namespaces["./pi"]).toEqual({
        added: ["registerMenuCommand"],
        removed: [],
      });
    });

    test("the `.d.ts` set diff reports added, removed and changed files", () => {
      const delta = diffSurfaces(before, after);
      expect(delta.declarations.added).toEqual(["dist/core/new.d.ts"]);
      expect(delta.declarations.removed).toEqual(["dist/core/gone.d.ts"]);
      expect(delta.declarations.changed).toEqual(["dist/index.d.ts"]);
    });

    test("identical surfaces are an empty delta", () => {
      const delta = diffSurfaces(before, before);
      expect(delta.namespaces["./"]).toEqual({ added: [], removed: [] });
      expect(delta.declarations).toEqual({
        added: [],
        removed: [],
        changed: [],
      });
    });

    test("removals are surfaced deterministically (sorted, one order)", () => {
      const delta = diffSurfaces(before, after);
      expect(delta.removedNames).toEqual(["BETA"]);
      expect(delta.addedNames).toEqual(["DELTA", "registerMenuCommand"]);
    });

    test("`hasRemoval` is true when a namespace loses a name or a file disappears", () => {
      expect(diffSurfaces(before, after).hasRemoval).toBe(true);
      expect(diffSurfaces(before, before).hasRemoval).toBe(false);
    });

    test("`isDeltaSpace` recognizes a delta payload and rejects a bare snapshot", () => {
      const delta = diffSurfaces(before, after);
      expect(isDeltaSpace(delta)).toBe(true);
      expect(
        isDeltaSpace({ namespaces: { "./": ["A"] }, declarations: {} }),
      ).toBe(false);
    });
  });

  describe("diffable text output", () => {
    test("the text form names every namespace with its + and - lists", () => {
      const delta = diffSurfaces(
        {
          namespaces: { "./": ["A", "B"] },
          declarations: { "dist/a.d.ts": "x" },
        },
        {
          namespaces: { "./": ["A", "C"] },
          declarations: { "dist/a.d.ts": "x" },
        },
      );
      const text = formatDelta(delta);
      expect(text).toContain("namespace ./");
      expect(text).toContain("+ C");
      expect(text).toContain("- B");
    });

    test("the text is stable for the same input (no ordering noise)", () => {
      const delta = diffSurfaces(
        {
          namespaces: { "./": ["A", "B", "C"] },
          declarations: {},
        },
        {
          namespaces: { "./": ["A"] },
          declarations: {},
        },
      );
      expect(formatDelta(delta)).toBe(formatDelta(delta));
    });

    test("an empty delta prints its own line instead of a blank page", () => {
      const delta = diffSurfaces(
        { namespaces: { "./": ["A"] }, declarations: {} },
        { namespaces: { "./": ["A"] }, declarations: {} },
      );
      expect(formatDelta(delta)).toContain("no delta");
    });
  });

  describe("extractSurface (the two release-side entries)", () => {
    test("a sidecar snapshot is accepted as the previous side", () => {
      const scratch = mkdtempSync(join(tmpdir(), "api-delta-"));
      try {
        const snapshotPath = join(scratch, "snapshot.json");
        writeFileSync(snapshotPath, JSON.stringify({ "./": ["A", "B"] }));
        const surface = extractSurface(snapshotPath, { kind: "snapshot" });
        expect(surface.namespaces).toEqual({ "./": ["A", "B"] });
        expect(surface.declarations).toEqual({});
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });

    test("a packaged tarball is read from its declaration set", () => {
      const scratch = mkdtempSync(join(tmpdir(), "api-delta-"));
      try {
        const root = join(scratch, "package");
        mkdirSync(join(root, "dist", "core"), { recursive: true });
        mkdirSync(join(root, "dist", "pi"), { recursive: true });
        mkdirSync(join(root, "dist", "pi-roam"), { recursive: true });
        writeFileSync(
          join(root, "dist", "index.d.ts"),
          'export * from "./core/index.ts";',
        );
        writeFileSync(
          join(root, "dist", "core", "index.d.ts"),
          "export declare function alpha(): void;",
        );
        writeFileSync(
          join(root, "dist", "pi", "index.d.ts"),
          "export declare const BETA: string;",
        );
        writeFileSync(
          join(root, "dist", "pi-roam", "index.d.ts"),
          "export declare const GAMMA: string;",
        );
        const surface = extractSurface(root, { kind: "dir" });
        expect(surface.namespaces["./"]).toEqual(["alpha"]);
        expect(surface.namespaces["./pi"]).toEqual(["BETA"]);
        expect(Object.keys(surface.declarations).sort()).toEqual([
          "dist/core/index.d.ts",
          "dist/index.d.ts",
          "dist/pi-roam/index.d.ts",
          "dist/pi/index.d.ts",
        ]);
        expect(surface.declarations["dist/core/index.d.ts"]).toMatch(
          /^[0-9a-f]{12}$/,
        );
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });

    test("a directory with no declarations is refused, not reported as empty", () => {
      const scratch = mkdtempSync(join(tmpdir(), "api-delta-"));
      try {
        const root = join(scratch, "package");
        mkdirSync(join(root, "dist"), { recursive: true });
        expect(() => extractSurface(root, { kind: "dir" })).toThrow(
          /no \.d\.ts/i,
        );
        expect(() => extractSurface(scratch, { kind: "dir" })).toThrow(
          /no dist\//i,
        );
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });
  });

  describe("the CLI exit contract (AC5: non-zero on a gated removal)", () => {
    const script = join(REPO_ROOT, "scripts", "api-delta.ts");

    function runCli(args: string[]): {
      code: number;
      out: string;
      err: string;
    } {
      const proc = Bun.spawnSync([process.execPath, "run", script, ...args], {
        cwd: REPO_ROOT,
        stdout: "pipe",
        stderr: "pipe",
      });
      return {
        code: proc.exitCode ?? -1,
        out: proc.stdout.toString(),
        err: proc.stderr.toString(),
      };
    }

    test("an identical pair exits 0 and prints the no-delta line", () => {
      const run = runCli([
        "--before",
        SNAPSHOT_PATH,
        "--after",
        REPO_ROOT,
        "--fail-on-removal",
      ]);
      expect(run.code).toBe(0);
      expect(run.out).toContain("no delta");
    });

    test("a gated removal exits 1 and names the removed names", () => {
      const scratch = mkdtempSync(join(tmpdir(), "api-delta-cli-"));
      try {
        const beforeDir = join(scratch, "before");
        const afterDir = join(scratch, "after");
        for (const root of [beforeDir, afterDir]) {
          mkdirSync(join(root, "dist", "core"), { recursive: true });
          mkdirSync(join(root, "dist", "pi"), { recursive: true });
          mkdirSync(join(root, "dist", "pi-roam"), { recursive: true });
          writeFileSync(
            join(root, "dist", "index.d.ts"),
            'export * from "./core/index.ts";',
          );
          writeFileSync(
            join(root, "dist", "pi", "index.d.ts"),
            "export declare const PIN: string;",
          );
          writeFileSync(
            join(root, "dist", "pi-roam", "index.d.ts"),
            "export declare const ROAM: string;",
          );
        }
        writeFileSync(
          join(beforeDir, "dist", "core", "index.d.ts"),
          "export declare function KEPT(): void;\nexport declare function DROPPED(): void;",
        );
        writeFileSync(
          join(afterDir, "dist", "core", "index.d.ts"),
          "export declare function KEPT(): void;",
        );

        const gated = runCli([
          "--before",
          beforeDir,
          "--after",
          afterDir,
          "--fail-on-removal",
        ]);
        expect(gated.code).toBe(1);
        expect(gated.out).toContain("- DROPPED");
        expect(gated.err).toContain("DROPPED");

        const ungated = runCli(["--before", beforeDir, "--after", afterDir]);
        expect(ungated.code).toBe(0);
        expect(ungated.out).toContain("- DROPPED");
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
    });

    test("an unreadable input exits 2, never a silent pass", () => {
      const missing = runCli([
        "--before",
        join(REPO_ROOT, "does-not-exist.json"),
        "--after",
        REPO_ROOT,
      ]);
      expect(missing.code).toBe(2);
      expect(missing.err).toContain("does not exist");

      const badArg = runCli(["--bogus"]);
      expect(badArg.code).toBe(2);
      expect(badArg.err).toContain("unknown argument");
    });

    test("--json prints a machine delta that `isDeltaSpace` recognizes", () => {
      const run = runCli([
        "--before",
        SNAPSHOT_PATH,
        "--after",
        REPO_ROOT,
        "--json",
      ]);
      expect(run.code).toBe(0);
      expect(isDeltaSpace(JSON.parse(run.out))).toBe(true);
    });
  });

  describe("the committed snapshot is the release-side entry (unit 13)", () => {
    test("it parses under the shipped reader and carries the four namespaces", () => {
      const snapshot = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
      expect(Object.keys(snapshot).sort()).toEqual([
        "./",
        "./core",
        "./pi",
        "./pi-roam",
      ]);
      expect(snapshot["./"]?.length ?? 0).toBeGreaterThan(400);
    });
  });
});
