/**
 * GH Release notes — the shipped version's CHANGELOG section (unit 19, S4).
 *
 * Run bodies were the literal tag (`gh release create … --notes "$TAG"`),
 * which tells a reader nothing about what shipped. The notes are now the
 * Keep-a-Changelog section of the released version — Added / Fixed / Broken
 * / Performance, the way the fragments group them — extracted from
 * CHANGELOG.md and never the tag literal.
 *
 * Error taxonomy declared:
 *   tag-literal-notes | the release body is the tag string ("v1.12.1") or
 *                       empty instead of the version's changelog section
 *   missing-section   | the changelog carries no `## [<version>]` section
 *   section-bleed     | the extraction leaks a neighbouring version's
 *                       section or its `## [` heading
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { extractReleaseNotes } from "../scripts/release-notes.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CHANGELOG_PATH = join(REPO_ROOT, "CHANGELOG.md");

const SAMPLE = `# Changelog

## [1.12.1] - 2026-12-27

### Fixed

- The equality state is a stamping run again (#37)
- Notice copy names the core release

### Performance

- Skip the registry call when the lock file is fresh

## [1.12.0] - 2026-12-26

### Added

- The defensive request chain surface

### Broken

- The retired publish flag no longer parses
`;

describe("release notes — the shipped version's CHANGELOG section (AC6)", () => {
  test("extracts only the requested version's section, headings and all", () => {
    const notes = extractReleaseNotes(SAMPLE, "1.12.1");

    // The real section content: the Added/Fixed/Broken/Performance grouping
    // the fragments produce, version heading included.
    expect(notes).toContain("## [1.12.1]");
    expect(notes).toContain("### Fixed");
    expect(notes).toContain("The equality state is a stamping run again (#37)");
    expect(notes).toContain("### Performance");

    // section-bleed: the neighbouring release never travels into the body.
    expect(notes).not.toContain("1.12.0");
    expect(notes).not.toContain("defensive request chain surface");
    expect(notes).not.toContain("The retired publish flag");
  });

  test("the notes are never the tag literal", () => {
    const notes = extractReleaseNotes(SAMPLE, "1.12.1");

    // tag-literal-notes: the body is not "v1.12.1" and not empty; it is the
    // section text, longer than the tag and carrying the bullets.
    expect(notes.trim()).not.toBe("v1.12.1");
    expect(notes).not.toMatch(/^v?\d+\.\d+\.\d+$/);
    expect(notes).toContain("- ");
    expect(notes.length).toBeGreaterThan("v1.12.1".length);
  });

  test("a version with no section throws naming the missing section", () => {
    expect(() => extractReleaseNotes(SAMPLE, "9.9.9")).toThrow(
      /no .*section|missing/i,
    );
  });

  test("the real CHANGELOG.md yields the shipped 1.12.1 section with its bullets", () => {
    const changelog = readFileSync(CHANGELOG_PATH, "utf8");
    const notes = extractReleaseNotes(changelog, "1.12.1");

    expect(notes).toContain("## [1.12.1]");
    expect(notes).toMatch(/### (Added|Fixed|Broken|Performance)/);
    expect(notes).toContain("- ");
    // The next release's heading never bleeds in.
    expect(notes).not.toContain("## [1.12.0]");
  });

  test("the workflow wires the GH Release body to the extractor, not --notes \"$TAG\"", () => {
    const workflow = readFileSync(
      join(REPO_ROOT, ".github", "workflows", "publish.yml"),
      "utf8",
    );
    const script = readFileSync(
      join(REPO_ROOT, "scripts", "release-notes.ts"),
      "utf8",
    );

    // The extractor exists and is runnable as a CLI.
    expect(script).toMatch(/extractReleaseNotes/);
    expect(workflow).not.toMatch(/--notes\s+"?\$\{?TAG\}?"?/);
    expect(workflow).toMatch(/release-notes\.ts/);
    expect(workflow).toMatch(/--notes-file/);
  });

  test("the extractor CLI prints the section for --version against --changelog", () => {
    const dir = mkdtempSync(join(tmpdir(), "release-notes-"));
    try {
      const changelog = join(dir, "CHANGELOG.md");
      writeFileSync(changelog, SAMPLE);

      const run = Bun.spawnSync([
        "bun",
        "run",
        "scripts/release-notes.ts",
        "--version",
        "1.12.0",
        "--changelog",
        changelog,
      ]);
      expect(run.exitCode).toBe(0);
      const stdout = run.stdout.toString();
      expect(stdout).toContain("## [1.12.0]");
      expect(stdout).toContain("### Added");
      expect(stdout).not.toContain("1.12.1");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
