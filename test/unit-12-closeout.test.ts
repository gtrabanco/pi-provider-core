/**
 * P22 (unit 12) — the close-out contract: what a reader of this package is
 * promised at the release boundary.
 *
 * The unit's DoD closes with `both-to-green`, and P22 names the close-out
 * itself: the changeset fragments covering the unit's surface growth plus the
 * one ordered removal, the docs/personalities of the extraction copies, and
 * the PR carrying `Closes #12` with the unit doc as its verification record.
 * This suite pins the two halves a test can read in the tree:
 *
 *   - every unit-12 capability has a changeset fragment naming this issue, so
 *     the release notes are the unit's own story and not a later guess; the
 *     ordered `MODEL_QUOTAS` removal has its own fragment (AC6);
 *   - the README tells the pi-roam namespace and the widget standard it
 *     ships (the theme slot included) instead of only the two original seams;
 *
 *   - the extraction copies under `src/pi-roam/` carry their docs (a header
 *     comment that says what the module is for) and no stub comment — a copy
 *     that arrives generalized carries its docs/personalities, never a
 *     `TODO`/`FIXME` placeholder.
 *
 * RED-first: the README advertised only the two original seams and named no
 * widget standard at all.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const ROAM_DIR = join(REPO_ROOT, "src", "pi-roam");
const CHANGESET_DIR = join(REPO_ROOT, ".changesets");

function roamSources(): string[] {
  return readdirSync(ROAM_DIR)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .sort();
}

function changesets(): { file: string; text: string }[] {
  return readdirSync(CHANGESET_DIR)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort()
    .map((file) => ({
      file,
      text: readFileSync(join(CHANGESET_DIR, file), "utf8"),
    }));
}

/** One fragment per unit-12 surface the release notes must tell. */
const UNIT_12_FRAGMENTS = [
  "2026-12-26-feature-piroam-plugin-kit.md",
  "2026-12-26-feature-piroam-contract-blueprint.md",
  "2026-12-26-feature-piroam-server-facet.md",
  "2026-12-26-feature-piroam-worker-facet.md",
  "2026-12-26-feature-defense-chain-sink-mode.md",
  "2026-12-26-feature-piroam-images-counterpart.md",
  "2026-12-26-feature-piroam-usage-service.md",
  "2026-12-26-feature-piroam-audio-engine.md",
  "2026-12-26-feature-piroam-catalog-tooling.md",
  "2026-12-26-feature-piroam-widget-file-detection.md",
  "2026-12-26-feature-piroam-widget-loaders.md",
  "2026-12-26-feature-piroam-widget-renderers.md",
  "2026-12-26-breaking-core-image-models-install-seam.md",
  "2026-12-26-feature-measured-pins-provider-data.md",
];

describe("the close-out changeset fragments", () => {
  test("every unit-12 surface carries its own fragment naming the issue", () => {
    const present = new Map(changesets().map((c) => [c.file, c.text]));
    for (const file of UNIT_12_FRAGMENTS) {
      const text = present.get(file);
      expect(`${file}: ${text === undefined ? "missing" : "present"}`).toBe(
        `${file}: present`,
      );
      expect(text).toMatch(/^---\n[\s\S]*?\bissue: 12\b/);
    }
  });

  test("the ordered MODEL_QUOTAS removal has its fragment (AC6)", () => {
    const usage = changesets().find(
      (c) => c.file === "2026-12-26-feature-piroam-usage-service.md",
    );
    expect(usage?.text).toContain("MODEL_QUOTAS");
  });

  test("a fix fragment carries issue 1 (unit 09), not unit 12", () => {
    const fix = changesets().find(
      (c) => c.file === "2026-12-26-fix-01228ec0.md",
    );
    expect(fix?.text).toMatch(/\bissue: 1\b/);
  });
});

describe("the extraction copies keep their docs/personalities", () => {
  test("every module under src/pi-roam opens with its header doc", () => {
    for (const name of roamSources()) {
      const text = readFileSync(join(ROAM_DIR, name), "utf8");
      expect(`${name} has a header comment`).toBe(
        `${name} has a header comment`,
      );
      expect(text.startsWith("/**")).toBe(true);
    }
  });

  test("no extraction copy carries a stub placeholder comment", () => {
    const STUB = /\b(TODO|FIXME|TBD|XXX|WIP|placeholder stub)\b/;
    for (const name of roamSources()) {
      const text = readFileSync(join(ROAM_DIR, name), "utf8");
      expect(
        `${name}: ${STUB.test(text) ? STUB.exec(text)?.[0] : "clean"}`,
      ).toBe(`${name}: clean`);
    }
  });
});

describe("the README tells the pi-roam standard", () => {
  test("names the widget standard and its theme slot", () => {
    const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
    expect(readme).toContain("pi-roam");
    expect(readme.toLowerCase()).toContain("widget");
    expect(readme).toContain("widgetTheme");
  });
});
