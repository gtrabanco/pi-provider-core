#!/usr/bin/env bun
/**
 * GH Release notes — the shipped version's CHANGELOG section (unit 19, S4).
 *
 * A release body that is the literal tag (`v1.12.1`) tells a reader nothing
 * about what shipped. The notes are the Keep-a-Changelog section of the
 * released version — Added / Fixed / Broken / Performance, the way the
 * fragments group them — cut out of `CHANGELOG.md`.
 *
 * Error taxonomy declared:
 *   missing-section   | the changelog carries no `## [<version>]` section
 *   tag-literal-notes | the extracted body is empty or the bare tag literal
 *   section-bleed     | a neighbouring `## [` heading leaked into the body
 *
 * As a module:
 *   extractReleaseNotes(changelog, version) → the section text
 *
 * As a CLI (the workflow's "GitHub Release" step):
 *   bun run scripts/release-notes.ts --version <x.y.z> [--changelog <file>]
 */
import { parseArgs } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const SEMVER = /^\d+\.\d+\.\d+$/;

/** The heading line that opens a version section. */
function sectionHeading(version: string): RegExp {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^## \\[${escaped}\\]`, "m");
}

/**
 * The changelog section of one version, headings and bullets included.
 *
 * The section runs from its `## [<version>]` heading to the next `## [`
 * heading (or end of file), so a neighbouring release never bleeds in.
 */
export function extractReleaseNotes(
  changelog: string,
  version: string,
): string {
  if (!SEMVER.test(version)) {
    throw new Error(
      `missing-section: ${JSON.stringify(version)} is not an x.y.z version — the release notes name a released version`,
    );
  }

  const heading = sectionHeading(version);
  const match = heading.exec(changelog);
  if (!match) {
    throw new Error(
      `missing-section: CHANGELOG.md carries no "## [${version}]" section — the release notes come from the shipped version's changelog entry`,
    );
  }

  const start = match.index;
  const rest = changelog.slice(start);
  const next = rest.slice(match[0].length).search(/^## \[/m);
  const section = (
    next === -1 ? rest : rest.slice(0, match[0].length + next)
  ).trimEnd();

  const body = section.slice(match[0].length).trim();
  if (body.length === 0 || /^v?\d+\.\d+\.\d+$/.test(body)) {
    throw new Error(
      `tag-literal-notes: the "## [${version}]" section is empty or the bare tag literal — the release body must be the changelog section`,
    );
  }

  if (/^## \[/m.test(body)) {
    throw new Error(
      `section-bleed: a neighbouring release heading leaked into the ${version} notes`,
    );
  }

  return `${section}\n`;
}

function fail(message: string): never {
  console.error(`::error::${message}`);
  process.exit(1);
}

/** The CLI face — never runs on import (the test suite imports the module). */
if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      version: { type: "string" },
      changelog: { type: "string" },
    },
    strict: true,
  });

  const version = values.version ?? "";
  if (!SEMVER.test(version)) {
    fail(
      `--version ${JSON.stringify(version)} is not x.y.z semver — pass the shipped version`,
    );
  }

  const changelogPath = resolve(values.changelog ?? "CHANGELOG.md");
  if (!existsSync(changelogPath)) {
    fail(
      `--changelog ${changelogPath} does not exist — the release notes are extracted from CHANGELOG.md`,
    );
  }

  try {
    process.stdout.write(
      extractReleaseNotes(readFileSync(changelogPath, "utf8"), version),
    );
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }
}
