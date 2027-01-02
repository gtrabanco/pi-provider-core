/**
 * Issue #59 (S4): the purge is a breaking change and ships exactly one
 * pending `breaking` changeset fragment naming issue 59, while
 * `package.json#version` stays untouched until `bun run release` stamps it.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseFragment } from "../scripts/release-changesets.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CHANGESETS = join(REPO_ROOT, ".changesets");

describe("issue #59 — one breaking changeset fragment, version untouched", () => {
  test("exactly one pending fragment, type breaking, issue 59", () => {
    const pending = readdirSync(CHANGESETS)
      .filter((name) => name.endsWith(".md") && name !== "README.md")
      .sort();
    expect(pending).toHaveLength(1);
    const name = pending[0]!;
    const fragment = parseFragment(
      name,
      readFileSync(join(CHANGESETS, name), "utf8"),
    );
    expect(fragment.type).toBe("breaking");
    expect(fragment.issue).toBe(59);
    expect(fragment.summary.length).toBeGreaterThan(0);
  });

  test("package.json#version is not bumped by the PR", () => {
    const manifest = JSON.parse(
      readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
    ) as { version: string };
    expect(manifest.version).toBe("1.12.3");
  });
});
