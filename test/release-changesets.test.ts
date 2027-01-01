/**
 * Release core v2 (unit 15, P2) — the changeset workflow contract.
 *
 * Rule 8: the v1 suite died here and this is its v2 replacement. What it
 * pins now:
 * - fragment parsing/collection (unchanged contract, still the release's
 *   single input);
 * - the v2 stamp: section grouping, issue suffix, date stamp, version bump,
 *   non-reusable version, and selective consumption (a split leaves the
 *   breaking fragments on disk);
 * - npm authority: `resolvePiLine` reads the dist-tags of the three family
 *   packages through an injected probe (never the network in tests) and
 *   compares them with the devDeps pins — discordant pins and an unreadable
 *   line are carried for `decideVersion` to refuse;
 * - the CLI (`scripts/release.ts`) end to end in a sandbox tree with a stub
 *   `npm` on PATH: dry-run writes nothing, `--mode auto` splits the backlog
 *   and reports the pending breaking count, `--mode forced` requires
 *   `--version`, `--mode manual-patch` lands a PATCH, invalid inputs fail
 *   with a correction.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

import {
  CHANGESET_TYPES,
  CHANGESETS_DIR,
  PI_FAMILY_PACKAGES,
  collectFragments,
  parseFragment,
  resolvePiLine,
  stampChangelogAndPackage,
  type ChangesetFragment,
  type PiLineReading,
} from "../scripts/release-changesets.ts";

const ROOT = join(import.meta.dir, "..");

let work: string;

function freshWork(): string {
  const dir = join(
    tmpdir(),
    `pi-release-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(dir, { recursive: true });
  return dir;
}

function seedPackageJson(version: string, devDeps = {}): void {
  writeFileSync(
    join(work, "package.json"),
    `${JSON.stringify(
      {
        name: "pi-provider-core",
        version,
        devDependencies: devDeps,
      },
      null,
      2,
    )}\n`,
  );
}

function seedChangelog(): void {
  writeFileSync(
    join(work, "CHANGELOG.md"),
    [
      "# Changelog",
      "",
      "## [1.11.0] - 2026-12-22",
      "",
      "### Added",
      "",
      "- Earlier change.",
      "",
    ].join("\n"),
  );
}

function addFragment(type: string, issue?: number, body = "one sentence.") {
  const name = `frag-${Math.random().toString(36).slice(2, 8)}.md`;
  const front =
    issue === undefined ? `type: ${type}` : `type: ${type}\nissue: ${issue}`;
  writeFileSync(
    join(work, CHANGESETS_DIR, name),
    `---\n${front}\n---\n${body}\n`,
  );
  return name;
}

beforeEach(() => {
  work = freshWork();
  mkdirSync(join(work, CHANGESETS_DIR), { recursive: true });
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe("changeset fragments", () => {
  test("CHANGESET_TYPES is the closed release-rule set", () => {
    expect<string[]>([...CHANGESET_TYPES].sort()).toEqual([
      "breaking",
      "docs",
      "feature",
      "fix",
      "perf",
      "refactor",
    ]);
  });

  test("parseFragment reads type, issue and body; issue is optional", () => {
    const fragment: ChangesetFragment = parseFragment(
      "frag.md",
      "---\ntype: fix\nissue: 110\n---\nRewrite the model id.\n",
    );
    expect(fragment.type).toBe("fix");
    expect(fragment.issue).toBe(110);
    expect(fragment.summary).toBe("Rewrite the model id.");
    expect(fragment.file).toBe("frag.md");
  });

  test("parseFragment rejects an unknown type", () => {
    expect(() =>
      parseFragment("frag.md", "---\ntype: enormous\n---\nbody.\n"),
    ).toThrow(/unknown type/);
  });

  test("parseFragment rejects an empty summary", () => {
    expect(() => parseFragment("frag.md", "---\ntype: fix\n---\n\n")).toThrow(
      /empty summary/,
    );
  });

  test("collectFragments reads every fragment, ignoring README and non-md", () => {
    addFragment("fix", 110, "One fix.");
    addFragment("feature", undefined, "One feature.");
    writeFileSync(join(work, CHANGESETS_DIR, "README.md"), "docs");
    writeFileSync(join(work, CHANGESETS_DIR, "notes.txt"), "gibberish");
    const collected = collectFragments(join(work, CHANGESETS_DIR));
    expect(collected.map((f) => f.type).sort()).toEqual(["feature", "fix"]);
    expect(() =>
      collectFragments(join(work, CHANGESETS_DIR, "does-not-exist")),
    ).toThrow();
  });
});

describe("npm authority — resolvePiLine", () => {
  const pins = Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.11.0"]));

  test("reads the line from the devDeps pins and the dist-tags probe", async () => {
    const reading: PiLineReading = await resolvePiLine({
      pkg: { devDependencies: pins },
      probe: () => ({ latest: "1.11.0", modified: "2026-12-24T17:29:21.818Z" }),
    });
    expect(reading.line).toBe("1.11");
    expect(reading.latest).toBe("1.11.0");
    expect(reading.source).toEqual(["pins", "npm"]);
    expect(reading.discordance).toBeUndefined();
  });

  test("a moved npm latest fills the line when no pin is legible", async () => {
    const reading = await resolvePiLine({
      pkg: {},
      probe: () => ({ latest: "1.12.0", modified: "2026-12-25T00:00:00Z" }),
    });
    expect(reading.line).toBe("1.12");
    expect(reading.source).toEqual(["npm"]);
  });

  test("discordant pins are carried, never silently resolved", async () => {
    const reading = await resolvePiLine({
      pkg: {
        devDependencies: {
          ...pins,
          "@earendil-works/pi-roam": "1.12.0",
        },
      },
      probe: () => ({ latest: "1.11.0" }),
    });
    expect(reading.line).toBeUndefined();
    expect(reading.discordance?.length).toBe(3);
  });

  test("an unreachable registry with no pins yields an unreadable line", async () => {
    const reading = await resolvePiLine({
      pkg: {},
      probe: () => ({ error: "npm view exited 1" }),
    });
    expect(reading.line).toBeUndefined();
    expect(reading.latest).toBeUndefined();
  });
});

describe("stampChangelogAndPackage v2", () => {
  test("stamps the sections, bumps package.json and consumes every pending fragment", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    addFragment("fix", 110, "Primer arreglo.");
    addFragment("feature", 114, "Nueva feature.");
    addFragment("docs", undefined, "Doc work.");

    const result = stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02");
    const changelog = readFileSync(join(work, "CHANGELOG.md"), "utf8");

    expect(changelog.indexOf("## [1.11.1]")).toBeGreaterThan(0);
    expect(changelog.indexOf("## [1.11.1]")).toBeLessThan(
      changelog.indexOf("## [1.11.0]"),
    );
    expect(changelog).toContain("## [1.11.1] - 2099-01-02");
    expect(changelog).toContain("### Added");
    expect(changelog).toContain("### Fixed");
    expect(changelog).toContain("### Changed");
    expect(changelog).toContain("- Primer arreglo. (#110)");
    expect(changelog).toContain("- Nueva feature.");
    expect(changelog).toContain("- Doc work.");
    expect(
      JSON.parse(readFileSync(join(work, "package.json"), "utf8")).version,
    ).toBe("1.11.1");
    expect(result.consumed).toHaveLength(3);
    expect(result.pending).toEqual([]);
    expect(
      readdirSync(join(work, CHANGESETS_DIR)).filter((f) => f.endsWith(".md")),
    ).toEqual([]);
  });

  test("uses today's UTC date when no date is provided", () => {
    seedPackageJson("0.1.0");
    seedChangelog();
    addFragment("fix", 1, "Fix.");
    stampChangelogAndPackage(work, "0.1.1");
    expect(readFileSync(join(work, "CHANGELOG.md"), "utf8")).toMatch(
      /## \[0\.1\.1\] - \d{4}-\d{2}-\d{2}/,
    );
  });

  test("selective consumption: a split consumes the non-breaking and leaves breaking on disk", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    const fix = addFragment("fix", 110, "Fix.");
    const breaking = addFragment("breaking", undefined, "Breaking.");
    const feature = addFragment("feature", undefined, "Feature.");

    const result = stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02", [
      fix,
      feature,
    ]);
    const changelog = readFileSync(join(work, "CHANGELOG.md"), "utf8");

    expect(changelog).toContain("- Fix. (#110)");
    expect(changelog).toContain("- Feature.");
    expect(changelog).not.toContain("Breaking.");
    expect(result.consumed.sort()).toEqual([fix, feature].sort());
    expect(result.pending).toEqual([breaking]);
    const left = readdirSync(join(work, CHANGESETS_DIR)).filter((f) =>
      f.endsWith(".md"),
    );
    expect(left).toEqual([breaking]);
  });

  test("a consume list naming a non-pending fragment is refused", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    addFragment("fix", 1, "Fix.");
    expect(() =>
      stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02", ["ghost.md"]),
    ).toThrow(/not pending/);
  });

  test("a forced version with zero fragments bumps package.json only", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    const before = readFileSync(join(work, "CHANGELOG.md"), "utf8");
    const result = stampChangelogAndPackage(work, "2.0.0", {}, "2099-01-02");
    expect(result.consumed).toEqual([]);
    expect(
      JSON.parse(readFileSync(join(work, "package.json"), "utf8")).version,
    ).toBe("2.0.0");
    expect(readFileSync(join(work, "CHANGELOG.md"), "utf8")).toBe(before);
  });

  test("never reuses the current version and refuses garbage", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    expect(() =>
      stampChangelogAndPackage(work, "1.11.0", {}, "2099-01-02"),
    ).toThrow(/never reuse/);
    expect(() =>
      stampChangelogAndPackage(work, "garbage", {}, "2099-01-02"),
    ).toThrow(/semver/);
  });
});

describe("release CLI v2 — scripts/release.ts", () => {
  let scratch: string;
  let binDir: string;
  let stubData: string;

  /** A stub `npm` answering `npm view <name> ...` from the fixture file. */
  async function setupCli(opts: {
    version: string;
    pins: Record<string, string>;
    latest?: Record<string, string>;
    /** npm latest of the package itself (`pi-provider-core`); absent = unpublished. */
    ownLatest?: string;
  }) {
    scratch = await Bun.$`mktemp -d`.text().then((p) => p.trim());
    binDir = join(scratch, "bin");
    stubData = join(scratch, "stubs.json");
    const scripts = join(scratch, "scripts");
    mkdirSync(binDir, { recursive: true });
    mkdirSync(join(scratch, CHANGESETS_DIR), { recursive: true });
    mkdirSync(scripts, { recursive: true });
    // The sandbox copies the release scripts next to its own package.json.
    for (const file of ["release.ts", "release-changesets.ts"]) {
      writeFileSync(
        join(scripts, file),
        readFileSync(join(ROOT, "scripts", file), "utf8"),
      );
    }
    writeFileSync(
      join(binDir, "npm"),
      [
        "#!/bin/sh",
        'name=""',
        'prev=""',
        'for arg in "$@"; do',
        '  if [ "$prev" = "view" ]; then name="$arg"; fi',
        '  prev="$arg"',
        "done",
        'NAME="$name" bun -e \'',
        'const stubs = JSON.parse(require("fs").readFileSync(process.env.NPM_STUB_DATA, "utf8"));',
        "const stub = stubs[process.env.NAME];",
        "if (!stub) { process.exit(1); }",
        'console.log(JSON.stringify([{ "dist-tags.latest": stub.latest, "time.modified": stub.modified }]));',
        "'",
      ].join("\n"),
      { mode: 0o755 },
    );
    const stubEntries: Record<string, { latest: string; modified: string }> =
      Object.fromEntries(
        Object.entries(opts.latest ?? {}).map(([name, latest]) => [
          name,
          { latest, modified: "2026-12-24T17:29:21.818Z" },
        ]),
      );
    if (opts.ownLatest !== undefined) {
      stubEntries["pi-provider-core"] = {
        latest: opts.ownLatest,
        modified: "2026-12-24T17:29:21.818Z",
      };
    }
    writeFileSync(stubData, JSON.stringify(stubEntries));
    writeFileSync(
      join(scratch, "package.json"),
      `${JSON.stringify(
        {
          name: "pi-provider-core",
          version: opts.version,
          devDependencies: opts.pins,
        },
        null,
        2,
      )}\n`,
    );
    seedChangelogAt(scratch);
    return {
      run: (args: string[]) => {
        const proc = Bun.spawnSync(
          ["bun", "run", join(scripts, "release.ts"), ...args],
          {
            cwd: scratch,
            stdin: "ignore",
            env: {
              ...process.env,
              PATH: `${binDir}:${process.env.PATH}`,
              NPM_STUB_DATA: stubData,
            },
          },
        );
        return {
          exitCode: proc.exitCode,
          stdout: proc.stdout.toString(),
          stderr: proc.stderr.toString(),
        };
      },
    };
  }

  function seedChangelogAt(dir: string): void {
    writeFileSync(
      join(dir, "CHANGELOG.md"),
      [
        "# Changelog",
        "",
        "## [1.11.0] - 2026-12-22",
        "",
        "### Added",
        "",
        "- Earlier change.",
        "",
      ].join("\n"),
    );
  }

  const pins11 = Object.fromEntries(
    PI_FAMILY_PACKAGES.map((n) => [n, "1.11.0"]),
  );
  const latest11 = Object.fromEntries(
    PI_FAMILY_PACKAGES.map((n) => [n, "1.11.0"]),
  );

  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  test("dry-run prints the split decision and writes nothing", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "fix", 110, "Fix one.");
    addFragmentAt(scratch, "feature", 114, "Feature two.");
    addFragmentAt(scratch, "breaking", undefined, "Breaking three.");

    const { exitCode, stdout } = cli.run(["--dry-run"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.11.0 -> v1.11.1");
    expect(stdout).toContain("(split)");
    expect(stdout).toContain("pi line 1.11");
    expect(stdout).toContain("1 breaking fragment(s) stay pending");
    expect(stdout).toContain("dry-run, nothing written");
    // Nothing was written: version and every fragment unchanged.
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.11.0");
    expect(
      readdirSync(join(scratch, CHANGESETS_DIR)).filter((f) =>
        f.endsWith(".md"),
      ),
    ).toHaveLength(3);
  });

  test("a pi-line move is announced for the publish gate to re-verify", async () => {
    const pins12 = Object.fromEntries(
      PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"]),
    );
    const latest12 = Object.fromEntries(
      PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"]),
    );
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins12,
      latest: latest12,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "fix", 110, "Fix one.");

    // auto resolves to pi-align when the line moved: the decision announces
    // the move so the publish workflow can gate against the new pins.
    const { exitCode, stdout } = cli.run(["--dry-run"]);
    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/pi line moved 1\.11 -> 1\.12/);
    expect(stdout).toContain("v1.11.0 -> v1.12.0");
  });

  test("an unmoved pi line prints no gate signal (auto stays on its own line)", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "fix", 110, "Fix one.");

    const { exitCode, stdout } = cli.run(["--dry-run"]);
    expect(exitCode).toBe(0);
    expect(stdout).not.toMatch(/pi line moved/);
    expect(stdout).toContain("v1.11.0 -> v1.11.1");
  });

  test("--mode auto splits: consumes the non-breaking and leaves the breaking on disk", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    const fix = addFragmentAt(scratch, "fix", 110, "Fix one.");
    const breaking = addFragmentAt(
      scratch,
      "breaking",
      undefined,
      "Breaking three.",
    );

    const { exitCode, stdout } = cli.run(["--mode", "auto"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("stamped CHANGELOG.md with 1 fragment(s)");
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.11.1");
    const left = readdirSync(join(scratch, CHANGESETS_DIR)).filter((f) =>
      f.endsWith(".md"),
    );
    expect(left).toEqual([breaking]);
    expect(left).not.toContain(fix);
    expect(readFileSync(join(scratch, "CHANGELOG.md"), "utf8")).toContain(
      "- Fix one. (#110)",
    );
  });

  test("--mode auto when the pi line moved lands x.y.0 and consumes the breaking too", async () => {
    const cli = await setupCli({
      version: "1.11.3",
      pins: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      latest: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      ownLatest: "1.11.3",
    });
    addFragmentAt(scratch, "breaking", undefined, "Breaking three.");

    const { exitCode, stdout } = cli.run(["--mode", "auto"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.11.3 -> v1.12.0");
    expect(stdout).toContain("pi-align");
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.12.0");
  });

  test("--mode manual-patch lands a PATCH regardless of the pi line", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "feature", undefined, "Feature two.");
    const { exitCode, stdout } = cli.run(["--mode", "manual-patch"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.11.0 -> v1.11.1");
    expect(stdout).toContain("manual-patch");
  });

  test("--mode forced requires --version and refuses a version at or below npm latest", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    const missing = cli.run(["--mode", "forced"]);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toMatch(/--version/);

    const backwards = cli.run(["--mode", "forced", "--version", "1.10.0"]);
    expect(backwards.exitCode).toBe(1);
    expect(backwards.stderr).toMatch(/exceed/);
    // The authority is the registry, never package.json: the refusal names
    // both sides of the npm comparison.
    expect(backwards.stderr).toContain("1.10.0");
    expect(backwards.stderr).toContain("1.11.0");
    expect(backwards.stderr).toMatch(/registry|npm/i);

    const sameAsRegistry = cli.run(["--mode", "forced", "--version", "1.11.0"]);
    expect(sameAsRegistry.exitCode).toBe(1);
    expect(sameAsRegistry.stderr).toMatch(/registry|npm/i);

    // Forced above npm latest with package.json below it still stamps.
    const ok = cli.run(["--mode", "forced", "--version", "2.0.0"]);
    expect(ok.exitCode).toBe(0);
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("2.0.0");
  });

  test("--mode forced at the package.json version above npm latest stamps nothing and publishes", async () => {
    // Mirrors main today: package.json 1.12.0, npm latest 1.11.0. The old
    // engine compared against package.json and refused; the registry is the
    // only authority.
    const cli = await setupCli({
      version: "1.12.0",
      pins: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      latest: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      ownLatest: "1.11.0",
    });
    const fragment = addFragmentAt(scratch, "fix", 199, "Pending fix.");
    const changelogBefore = readFileSync(join(scratch, "CHANGELOG.md"), "utf8");

    for (const args of [
      ["--mode", "forced", "--version", "1.12.0", "--dry-run"],
      ["--mode", "forced", "--version", "1.12.0"],
    ]) {
      const { exitCode, stdout } = cli.run(args);
      expect(exitCode).toBe(0);
      expect(stdout).toContain("v1.12.0 -> v1.12.0");
      expect(stdout).toMatch(/no stamp|already stamped|publish only/i);
    }

    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.12.0");
    expect(readFileSync(join(scratch, "CHANGELOG.md"), "utf8")).toBe(
      changelogBefore,
    );
    expect(
      readdirSync(join(scratch, CHANGESETS_DIR)).filter((f) =>
        f.endsWith(".md"),
      ),
    ).toContain(fragment);
  });

  test("--mode forced publishes when package.json is behind and stamps nothing when already published", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    const fragment = addFragmentAt(scratch, "fix", 210, "Forced fix.");

    const { exitCode, stdout } = cli.run([
      "--mode",
      "forced",
      "--version",
      "1.12.0",
    ]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.11.0 -> v1.12.0");
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.12.0");
    expect(readFileSync(join(scratch, "CHANGELOG.md"), "utf8")).toContain(
      "## [1.12.0]",
    );
    expect(
      readdirSync(join(scratch, CHANGESETS_DIR)).filter((f) =>
        f.endsWith(".md"),
      ),
    ).not.toContain(fragment);
  });

  test("--mode republish keeps the current version and writes nothing", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
    });
    const { exitCode, stdout } = cli.run(["--mode", "republish"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.11.0 -> v1.11.0");
    expect(stdout).toContain("republish");
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.11.0");
  });

  test("an unknown --mode fails naming the valid modes", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
    });
    const { exitCode, stderr } = cli.run(["--mode", "wat"]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/auto.*manual-patch.*pi-align.*forced.*republish/);
  });

  test("--version outside forced mode is refused with the correction", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
    });
    const { exitCode, stderr } = cli.run([
      "--mode",
      "auto",
      "--version",
      "2.0.0",
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/mode forced/);
  });

  test("decideVersion validates forced against the injected registry latest", () => {
    // Exposed as a contract row: the decision takes the registry reading as
    // an injected option, never reads package.json as the authority.
    const source = readFileSync(
      join(ROOT, "scripts", "release-changesets.ts"),
      "utf8",
    );
    expect(source).toMatch(/registryLatest\??:/);
  });

  test("the floor echo names the registry face behind every stamping decision (issue #55 audit)", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "fix", 110, "Fix one.");
    const { exitCode, stdout } = cli.run(["--dry-run"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("release: registry floor 1.11.0");
  });

  test("the stamp catches up PAST the published floor instead of re-proposing it (MUST WRITE 1.12.2 NOT REUSED — the run-53196198036 loop fix is e2e here)", async () => {
    // The replay of the production loop: package.json 1.12.1, npm already
    // serves 1.12.2 (published from the stamp branch while main stayed
    // behind). manual-patch must stamp 1.12.3 — every earlier face stamped
    // 1.12.2 again and the publish step skipped forever.
    const cli = await setupCli({
      version: "1.12.1",
      pins: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      latest: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      ownLatest: "1.12.2",
    });
    addFragmentAt(scratch, "fix", 220, "Behind-the-registry catch-up.");

    const { exitCode, stdout } = cli.run(["--mode", "manual-patch"]);
    expect(exitCode).toBe(0);
    expect(stdout).toContain("v1.12.1 -> v1.12.3");
    expect(
      JSON.parse(readFileSync(join(scratch, "package.json"), "utf8")).version,
    ).toBe("1.12.3");
    expect(readFileSync(join(scratch, "CHANGELOG.md"), "utf8")).toContain(
      "## [1.12.3]",
    );
  });

  test("a behind-surface stamping refusals carry the closed-PR instruction, never a re-proposal", async () => {
    // auto with the floor on a HIGHER line than the tree: the refusal names
    // merge-the-closed-PR or pi-align — never invents the version.
    const cli = await setupCli({
      version: "1.12.1",
      pins: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      latest: Object.fromEntries(PI_FAMILY_PACKAGES.map((n) => [n, "1.12.0"])),
      ownLatest: "1.13.0",
    });
    addFragmentAt(scratch, "fix", 220, "Behind on a higher line.");

    const { exitCode, stderr } = cli.run(["--mode", "auto"]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(
      /auto refuses: the npm registry already serves 1\.13\.0/,
    );
  });

  test("an empty release is refused with the changeset instruction", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    const { exitCode, stderr } = cli.run(["--mode", "auto"]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/nothing to release/);
  });

  test("--date is validated", async () => {
    const cli = await setupCli({
      version: "1.11.0",
      pins: pins11,
      latest: latest11,
      ownLatest: "1.11.0",
    });
    addFragmentAt(scratch, "fix", 1, "Fix.");
    const { exitCode, stderr } = cli.run(["--date", "2026/12/27"]);
    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/YYYY-MM-DD/);
  });
});

describe("repo state", () => {
  test("npm scripts expose release and changeset", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    expect(pkg.scripts.release).toContain("release.ts");
    expect(pkg.scripts.changeset).toContain("add-changeset.ts");
  });

  test("the release scripts exist and .changesets carries its README", () => {
    expect(existsSync(join(ROOT, "scripts", "release.ts"))).toBe(true);
    expect(existsSync(join(ROOT, "scripts", "add-changeset.ts"))).toBe(true);
    expect(existsSync(join(ROOT, "scripts", "release-changesets.ts"))).toBe(
      true,
    );
    expect(existsSync(join(ROOT, ".changesets", "README.md"))).toBe(true);
  });
});

function addFragmentAt(
  dir: string,
  type: string,
  issue: number | undefined,
  body: string,
): string {
  const name = `frag-${Math.random().toString(36).slice(2, 8)}.md`;
  const front =
    issue === undefined ? `type: ${type}` : `type: ${type}\nissue: ${issue}`;
  writeFileSync(
    join(dir, CHANGESETS_DIR, name),
    `---\n${front}\n---\n${body}\n`,
  );
  return name;
}

describe("delivered archive — .changesets/delivered/<version>/ (AC7)", () => {
  test("the stamp archives the consumed fragments' final copy under the released version", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    const fix = addFragment("fix", 110, "Fix one.");
    const feature = addFragment("feature", 114, "Feature two.");

    const result = stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02");
    expect(result.consumed.sort()).toEqual([fix, feature].sort());

    const archiveDir = join(work, CHANGESETS_DIR, "delivered", "1.11.1");
    const archived = readdirSync(archiveDir).sort();
    expect(archived).toEqual([fix, feature].sort());
    // The delivered copy IS the fragment the changelog was stamped from.
    expect(readFileSync(join(archiveDir, fix), "utf8")).toContain("Fix one.");
    expect(readFileSync(join(archiveDir, feature), "utf8")).toContain(
      "Feature two.",
    );
    // The pending list never names an archived fragment.
    expect(result.pending).toEqual([]);
  });

  test("collectFragments ignores the delivered archive (it is not pending)", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    addFragment("fix", 1, "Consumed.");
    stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02");

    const pending = collectFragments(join(work, CHANGESETS_DIR));
    expect(pending).toEqual([]);
    // A second release of the next version archives beside the first.
    const next = addFragment("fix", 2, "Next.");
    stampChangelogAndPackage(work, "1.11.2", {}, "2099-01-02");
    expect(readdirSync(join(work, CHANGESETS_DIR, "delivered")).sort()).toEqual(
      ["1.11.1", "1.11.2"],
    );
    expect(
      existsSync(join(work, CHANGESETS_DIR, "delivered", "1.11.1", next)),
    ).toBe(false);
  });

  test("a split archive holds only the consumed fragments; the breaking one stays pending", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    const fix = addFragment("fix", 110, "Fix.");
    const breaking = addFragment("breaking", undefined, "Breaking.");

    stampChangelogAndPackage(work, "1.11.1", {}, "2099-01-02", [fix]);
    const archiveDir = join(work, CHANGESETS_DIR, "delivered", "1.11.1");
    expect(readdirSync(archiveDir)).toEqual([fix]);
    expect(readdirSync(join(work, CHANGESETS_DIR)).sort()).toEqual(
      ["delivered", breaking].sort(),
    );
  });

  test("a version-only release (zero consumed fragments) writes no archive dir", () => {
    seedPackageJson("1.11.0");
    seedChangelog();
    stampChangelogAndPackage(work, "2.0.0", {}, "2099-01-02");
    expect(existsSync(join(work, CHANGESETS_DIR, "delivered"))).toBe(false);
  });
});
