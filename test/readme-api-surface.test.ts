/**
 * README ↔ public-surface agreement (the documentation gate).
 *
 * `test/public-surface.snapshot.json` is the machine twin of the README's API
 * reference: it pins the sorted export names per published namespace. This
 * suite refuses an undocumented public API — a name that ships in `dist/` and
 * is not backticked in `README.md` turns the gate red, so an addition cannot
 * reach a provider package without its documented row (AGENTS.md, "README
 * discipline").
 *
 * The marker legend the same discipline mandates must exist too: rows cite the
 * release that changed them (`Since`), and a deprecated row is kept with its
 * replacement (`Deprecated in`) instead of being deleted.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");

const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
const surface = JSON.parse(
  readFileSync(join(REPO_ROOT, "test", "public-surface.snapshot.json"), "utf8"),
) as Record<string, readonly string[]>;

describe("README documents the public API", () => {
  for (const [namespace, names] of Object.entries(surface)) {
    test(`${namespace}: every public export is backticked in README.md`, () => {
      const missing = names.filter((name) => !readme.includes(`\`${name}\``));
      expect(missing).toEqual([]);
    });
  }

  test("the README explains the version markers a changed row must carry", () => {
    expect(readme).toContain("**Since x.y.z**");
    expect(readme).toContain("**Deprecated in x.y.z**");
    expect(readme).toContain("**Removed in x.y.z**");
    expect(readme).toContain("**Changed in x.y.z**");
  });
});
