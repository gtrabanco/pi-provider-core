/**
 * Public-surface snapshot — the release surface pin (unit 13, P11 / AC8).
 *
 * `public-surface.snapshot.json` (beside this suite) pins, per published
 * namespace, the sorted list of names the entrypoint exports. The snapshot is
 * the api-delta entry point for unit 15 (#27): a flat name list per namespace
 * is boring to diff and carries no semantics.
 *
 * The snapshot is re-derived here on every run, so a silent removal, rename or
 * accidental export turns this suite red instead of reaching a provider
 * package. Updating it is a deliberate act (`PI_CORE_UPDATE_SNAPSHOT=1 bun test
 * test/public-surface.test.ts` writes the file, then the change is reviewed
 * and committed — a removal is a breaking change and needs its changeset
 * type).
 *
 * RED-first observable: the snapshot file is absent until the namespace lists
 * are derived from the real entrypoints and committed.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const HERE = import.meta.dir;
const REPO_ROOT = resolve(HERE, "..");
const SNAPSHOT_PATH = join(HERE, "public-surface.snapshot.json");

/** Published subpaths, in the order the package's `exports` map declares them. */
const NAMESPACES: readonly (readonly [string, string])[] = [
  ["./", join(REPO_ROOT, "src", "index.ts")],
  ["./core", join(REPO_ROOT, "src", "core", "index.ts")],
  ["./pi", join(REPO_ROOT, "src", "pi", "index.ts")],
  ["./pi-roam", join(REPO_ROOT, "src", "pi-roam", "index.ts")],
];

type Snapshot = Record<string, string[]>;

async function deriveSurface(): Promise<Snapshot> {
  const snapshot: Snapshot = {};
  for (const [namespace, entry] of NAMESPACES) {
    const module = (await import(entry)) as Record<string, unknown>;
    snapshot[namespace] = Object.keys(module).sort();
  }
  return snapshot;
}

function readSnapshot(): Snapshot {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as Snapshot;
}

/**
 * `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts` writes the
 * derived surface instead of only comparing it. A test-runner flag cannot
 * carry it: bun strips its own argv and the test file only sees its path, so
 * the switch is an env knob.
 */
function wantsUpdate(): boolean {
  return process.env["PI_CORE_UPDATE_SNAPSHOT"] === "1";
}

const update = wantsUpdate();

describe("public-surface snapshot (AC8)", () => {
  test("the snapshot file is committed and matches the derived surface", async () => {
    const derived = await deriveSurface();
    if (update)
      writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(derived, null, 2)}\n`);
    expect(existsSync(SNAPSHOT_PATH)).toBe(true);
    expect(readSnapshot()).toEqual(derived);
  });

  test("every published namespace exports names", async () => {
    const snapshot = readSnapshot();
    for (const [namespace] of NAMESPACES) {
      expect(snapshot[namespace]?.length ?? 0).toBeGreaterThan(0);
    }
  });

  test("the snapshot pins exactly the four published entrypoints", async () => {
    const snapshot = readSnapshot();
    expect(Object.keys(snapshot).sort()).toEqual(
      NAMESPACES.map(([namespace]) => namespace).sort(),
    );
  });

  test("the `./` root re-exports the whole `./core` namespace", async () => {
    const derived = await deriveSurface();
    expect(derived["./"]).toEqual(derived["./core"]);
  });
});
