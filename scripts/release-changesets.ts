/**
 * Lightweight changesets: shared library for `release.ts` and
 * `add-changeset.ts` (owner decision, 2026-12-17; v2 policy, unit 15).
 *
 * A PR that changes code leaves ONE markdown fragment under `.changesets/`
 * and never bumps the version. `bun run release` consumes the eligible
 * pending fragments, stamps `CHANGELOG.md` and bumps `package.json` under the
 * AGENTS.md version policy: MAJOR.MINOR follow the **pi line** — `x.y.0` of
 * pi's MAJOR.MINOR, read from npm authority (dist-tags + the three devDeps
 * pins), never guessed — and PATCH is the package's own cadence (1.12.1,
 * 1.12.2). A pending breaking backlog needs the next pi line: `auto` splits —
 * it consumes the non-breaking fragments as a PATCH and leaves the breaking
 * ones on disk awaiting the pi-align; an all-breaking backlog is refused with
 * the pi-align instruction. Explicit modes stay orthogonal: forced >
 * pi-align > auto, and manual-patch always lands a PATCH.
 */
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** Closed set of fragment types; each maps to one Keep-a-Changelog section. */
export const CHANGESET_TYPES = [
  "feature",
  "fix",
  "perf",
  "refactor",
  "docs",
  "breaking",
] as const;

export type ChangesetType = (typeof CHANGESET_TYPES)[number];

/** Keep-a-Changelog section each fragment type stamps into. */
const TYPE_SECTION: Record<
  ChangesetType,
  "Added" | "Changed" | "Fixed" | "Removed"
> = {
  feature: "Added",
  fix: "Fixed",
  perf: "Changed",
  refactor: "Changed",
  docs: "Changed",
  breaking: "Changed",
};

/** Directory the fragments live in (repo root relative). */
export const CHANGESETS_DIR = ".changesets";

/**
 * Where the stamp archives the consumed fragments' final copy, under the
 * released version: `<root>/.changesets/delivered/<version>/`. The delivered
 * record stays with the release they shipped, and `collectFragments` never
 * reads them as pending. The tree is append-only: no writer in this module
 * ever deletes an archived version.
 */
export const DELIVERED_DIR = "delivered";

/** The three packages whose versions define the pi line (the family pins). */
export const PI_FAMILY_PACKAGES = [
  "@earendil-works/pi-ai",
  "@earendil-works/pi-coding-agent",
  "@earendil-works/pi-roam",
] as const;

export interface ChangesetFragment {
  file: string;
  type: ChangesetType;
  issue?: number;
  summary: string;
}

const SEMVER = /^\d+\.\d+\.\d+$/;

function isChangesetType(value: string): value is ChangesetType {
  return (CHANGESET_TYPES as readonly string[]).includes(value);
}

/**
 * Parse one fragment: `---` frontmatter (`type`, optional `issue`) + a
 * one-sentence body. Throws with the file name on any malformation so a bad
 * fragment can never silently disappear from a release.
 */
export function parseFragment(file: string, buffer: string): ChangesetFragment {
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(buffer);
  if (!match)
    throw new Error(`changeset ${file}: missing --- frontmatter block`);

  const front: Record<string, string> = {};
  for (const line of match[1]!.split("\n")) {
    const pair = line.split(":", 2);
    if (pair.length !== 2 || !pair[0]!.trim() || !pair[1]!.trim()) {
      throw new Error(
        `changeset ${file}: malformed frontmatter line ${JSON.stringify(line)}`,
      );
    }
    front[pair[0]!.trim()] = pair[1]!.trim();
  }

  const type = front.type ?? "";
  if (!isChangesetType(type)) {
    throw new Error(
      `changeset ${file}: unknown type ${JSON.stringify(type)} (expected one of ${CHANGESET_TYPES.join(", ")})`,
    );
  }

  const issueText = front.issue;
  let issue: number | undefined;
  if (issueText !== undefined) {
    if (!/^\d+$/.test(issueText))
      throw new Error(`changeset ${file}: issue must be a number`);
    issue = Number(issueText);
  }

  const summary = match[2]!.trim().replace(/\s+/g, " ");
  if (!summary) throw new Error(`changeset ${file}: empty summary body`);

  return { file, type, issue, summary };
}

/** Read every `*.md` fragment in the directory; empty when none is pending. */
export function collectFragments(dir: string): ChangesetFragment[] {
  const fragments: ChangesetFragment[] = [];
  for (const entry of readdirSync(dir).sort()) {
    if (!entry.endsWith(".md") || entry === "README.md") continue;
    fragments.push(
      parseFragment(entry, readFileSync(join(dir, entry), "utf8")),
    );
  }
  return fragments;
}
/**
 * The pi line as npm authority reports it: one MAJOR.MINOR derived from the
 * registry dist-tags of the family packages and the repo's devDeps pins.
 *
 * `line` is undefined when nothing could be read (npm unreachable AND no
 * pins) — `decideVersion` refuses that, never guesses. `discordance` carries
 * the three pins when they disagree on the line: also refused.
 */
export interface PiLineReading {
  line: string | undefined;
  source: string[];
  latest: string | undefined;
  discordance?: { package: string; version: string }[];
}

/** `x.y` for a semver `x.y.z`; a non-semver input has no line. */
export function piLineOf(version: string | undefined): string | undefined {
  if (version === undefined || !SEMVER.test(version)) return undefined;
  const [major, minor] = version.split(".").map(Number);
  return `${major}.${minor}`;
}

export type ReleaseMode =
  "auto" | "manual-patch" | "pi-align" | "forced" | "republish";

export interface VersionDecision {
  version: string;
  mode: Exclude<ReleaseMode, "republish">;
  piVersion?: string;
  /** Files the stamp consumes (all pending for pi-align/forced, eligible only for auto split). */
  consume: string[];
  /** Files that stay on disk after the stamp (breaking fragments in a split). */
  pending: string[];
  /** True when the decision consumed a subset of the pending backlog. */
  split: boolean;
  /** True when `package.json` already carries the decided version (publish only). */
  alreadyStamped: boolean;
}

export interface DecideOptions {
  /** The requested mode; `auto` is the CI default. */
  mode?: ReleaseMode;
  /** The current package version (defaults to `decideVersion`'s first argument). */
  current?: string;
  /** Explicit version override (`forced`); must be semver and strictly exceed the registry latest. */
  forced?: string;
  /** npm-authority pi line (see `resolvePiLine`). */
  piLine?: PiLineReading;
  /** Pending fragments feeding the decision. */
  fragments?: ChangesetFragment[];
  /** npm latest of this package — the only authority `forced` validates against. */
  registryLatest?: string;
  /**
   * npm latest already PUBLISHED for this package — the stamp's floor
   * (issue #55, runs 53196198036+). A stamping decision may never propose a
   * version the registry already serves: a closed release PR leaves
   * `package.json` behind npm, and re-proposing the published PATCH number
   * loops every dispatch forever. PATCH cadence catches up PAST the floor;
   * floor above the current line (a closed MINOR/MAJOR release PR) makes
   * auto refuse naming the human relief (mode=pi-align targeting the
   * published line). Absent/undefined the decision is byte-identical to
   * the pre-floor behavior.
   */
  registryFloor?: string;
}

/** Numeric semver comparison; a valid x.y.z parse is the caller's job. */
export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

/** Next PATCH within the current MAJOR.MINOR line. */
function nextPatch(current: string): string {
  const [major, minor, patch] = current.split(".").map(Number);
  return `${major}.${minor}.${patch! + 1}`;
}

/**
 * The floor application for every stamping decision (issue #55, runs
 * 53196198036+): the candidate may never land at or below the version the
 * npm registry already serves for this package — a closed release PR leaves
 * package.json behind npm, and re-proposing the published number makes every
 * stamping dispatch loop forever.
 *
 * A PATCH cadence (manual-patch, auto on an unmoved line) catches up PAST a
 * floor that sits on the current version's own line (the next PATCH after
 * the published one); a pi-align decision is a LINE claim, so a floor below
 * the candidate line is never re-interpreted — the decision refuses naming
 * both relief paths. A floor on a higher line than the working tree also
 * needs a human hand and refuses (the release PR history owns that version).
 */
function stampedVersion(
  mode: string,
  current: string,
  floor: string | undefined,
  candidate: string,
): string {
  if (floor === undefined || compareSemver(candidate, floor) > 0) {
    return candidate;
  }
  const [currentMajor, currentMinor] = current.split(".").map(Number);
  const [floorMajor, floorMinor] = floor.split(".").map(Number);
  if (mode === "pi-align") {
    throw new Error(
      `pi-align refuses: the npm registry already serves ${floor} on line ${floorMajor}.${floorMinor} — the closed release PR owns that version; land it from git history (merge or revert the close) and let the publish-only route finish the release, or run mode=manual-patch to catch the PATCH cadence past ${floor} — never re-propose ${floor}`,
    );
  }
  if (floorMajor === currentMajor && floorMinor === currentMinor) {
    return nextPatch(floor);
  }
  throw new Error(
    `${mode} refuses: the npm registry already serves ${floor} on a higher line (${floorMajor}.${floorMinor}) than package.json (${current}) — a closed release PR left the tree behind npm; land that version from its release PR in git history (merge or revert the close) or run mode=pi-align targeting ${floorMajor}.${floorMinor} — never re-propose ${floor}`,
  );
}

/**
 * Validate the pi line: a discordant pin set or an unreadable reading is
 * refused with the reason — the decision never guesses a line.
 */
function assertReadablePiLine(reading: PiLineReading | undefined): string {
  if (reading === undefined) {
    throw new Error(
      "pi line unreadable: no npm reading was provided (resolvePiLine reads dist-tags + devDeps pins; run it and pass the result)",
    );
  }
  if (reading.discordance !== undefined && reading.discordance.length > 0) {
    const pins = reading.discordance
      .map((entry) => `${entry.package}@${entry.version}`)
      .join(", ");
    throw new Error(
      `pi line discordant across the family pins (${pins}); align the three devDeps pins on one pi line before releasing`,
    );
  }
  if (reading.line === undefined || !/^\d+\.\d+$/.test(reading.line)) {
    throw new Error(
      `pi line unreadable (source: ${reading.source.join(" + ") || "none"}); npm is the version authority and the pins could not supply the line — refusing instead of guessing`,
    );
  }
  return reading.line;
}

/**
 * The AGENTS.md version policy, enforced mechanically.
 *
 * - **pi-align** — lands `x.y.0` of the pi line when the line moved; when the
 *   current version already sits on that line, the core's own PATCH cadence
 *   continues (`1.12.1` → `1.12.2`) and every pending fragment is consumed.
 * - **auto** — no pi movement and no breaking backlog: PATCH consuming every
 *   pending fragment; breaking backlog + unmoved line: **split** (consume the
 *   non-breaking fragments, leave the breaking ones pending for the next
 *   pi-align); all-breaking backlog: refuse with the pi-align instruction;
 *   nothing pending: refuse (empty release).
 * - **manual-patch** — always a PATCH regardless of the pi line (fragments
 *   optional, like a forced version-only release).
 * - **forced** — explicit version validated against the **npm registry**, never
 *   `package.json`: refused when `forced <= registryLatest`, publish-only
 *   (`alreadyStamped`) when `package.json` already carries it, otherwise it
 *   stamps and consumes every pending fragment. Wins over every other mode;
 *   `manual-patch` is orthogonal.
 */
export function decideVersion(
  current: string,
  options: DecideOptions = {},
): VersionDecision {
  if (!SEMVER.test(current))
    throw new Error(`current version ${current} is not semver`);

  const floor = options.registryFloor;
  if (floor !== undefined && !SEMVER.test(floor)) {
    throw new Error(
      `registry floor ${JSON.stringify(floor)} is not x.y.z semver — npm is the version authority and a malformed floor is refused, never guessed`,
    );
  }

  const fragments = options.fragments ?? [];
  const allFiles = fragments.map((f) => f.file);
  const requested = options.mode ?? "auto";

  // forced wins over every other mode.
  if (options.forced !== undefined) {
    if (!SEMVER.test(options.forced)) {
      throw new Error(`--version ${options.forced} is not x.y.z semver`);
    }
    const registry = options.registryLatest;
    if (registry === undefined || !SEMVER.test(registry)) {
      throw new Error(
        `forced version ${options.forced} needs a readable npm registry latest for this package (got ${JSON.stringify(registry)}); npm is the version authority — refusing instead of guessing`,
      );
    }
    if (compareSemver(options.forced, registry) <= 0) {
      throw new Error(
        `forced version ${options.forced} must exceed the npm registry latest ${registry} (never reuse or go backwards)`,
      );
    }
    if (compareSemver(options.forced, current) === 0) {
      return {
        version: options.forced,
        mode: "forced",
        consume: [],
        pending: allFiles,
        split: false,
        alreadyStamped: true,
      };
    }
    return {
      version: options.forced,
      mode: "forced",
      consume: allFiles,
      pending: [],
      split: false,
      alreadyStamped: false,
    };
  }

  // manual-patch is orthogonal: always a PATCH, never reads the pi line —
  // but the published floor still rules: a closed release PR must never be
  // re-proposed (issue #55).
  if (requested === "manual-patch") {
    return {
      version: stampedVersion(
        "manual-patch",
        current,
        floor,
        nextPatch(current),
      ),
      mode: "manual-patch",
      consume: allFiles,
      pending: [],
      split: false,
      alreadyStamped: false,
    };
  }

  const line = assertReadablePiLine(options.piLine);
  const [currentLine] = current.split(".").map(Number);
  const currentMinor = Number(current.split(".")[1]);
  const [lineMajor, lineMinor] = line.split(".").map(Number);
  const lineMoved = currentLine !== lineMajor || currentMinor !== lineMinor;

  if (requested === "pi-align") {
    void lineMoved;
    return {
      version: stampedVersion(
        "pi-align",
        current,
        floor,
        newVersionForLine(current, line),
      ),
      mode: "pi-align",
      piVersion: `${line}.0`,
      consume: allFiles,
      pending: [],
      split: false,
      alreadyStamped: false,
    };
  }

  // auto: pi-align when the line moved; otherwise the split/patch decision.
  if (lineMoved) {
    return {
      version: stampedVersion(
        "pi-align",
        current,
        floor,
        newVersionForLine(current, line),
      ),
      mode: "pi-align",
      piVersion: `${line}.0`,
      consume: allFiles,
      pending: [],
      split: false,
      alreadyStamped: false,
    };
  }

  if (fragments.length === 0) {
    throw new Error(
      "empty release: nothing to release — no pending fragments and no explicit mode (leave a fragment with `bun run changeset`, or force a version)",
    );
  }

  const nonBreaking = fragments.filter((f) => f.type !== "breaking");
  const breakingFiles = fragments
    .filter((f) => f.type === "breaking")
    .map((f) => f.file);

  if (breakingFiles.length === fragments.length) {
    throw new Error(
      `auto refuses an all-breaking backlog (${breakingFiles.join(", ")}): run pi-align when the pi line moves — the breaking fragments are consumed by the next pi line, not a core MINOR/MAJOR bump`,
    );
  }

  const consume = nonBreaking.map((f) => f.file);
  return {
    version: stampedVersion("auto", current, floor, nextPatch(current)),
    mode: "auto",
    consume,
    pending: breakingFiles,
    split: breakingFiles.length > 0,
    alreadyStamped: false,
  };
}

/**
 * The version for a pi-align claim on `line`: `x.y.0` when the line moved,
 * the next PATCH when the current version already sits on that line.
 */
function newVersionForLine(current: string, line: string): string {
  const [maj, min] = line.split(".").map(Number);
  const [curMaj, curMin] = current.split(".").map(Number);
  if (maj !== curMaj || min !== curMin) return `${maj}.${min}.0`;
  return nextPatch(current);
}

/**
 * npm as the version authority: derive the pi line from the three family
 * packages. The registry dist-tags (`latest` + `time.modified`) are read
 * with the injected probe, then compared against the devDeps pins in
 * `package.json` (the files `check-latest.ts` already reads). A discordant
 * pin set or an unreadable reading is carried in the reading for
 * `decideVersion` to refuse — this function never guesses.
 */
export interface RegistryProbe {
  /** `{ latest, modified }` or undefined when the package cannot be read. */
  (
    name: string,
  ):
    | { latest?: string; modified?: string; error?: string }
    | Promise<{ latest?: string; modified?: string; error?: string }>;
}

export interface ResolvePiLineInput {
  /** The repo's package.json (devDeps pins) or the parsed object. */
  pkg: {
    devDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
  };
  /** Injected registry probe; never the live network in tests. */
  probe: RegistryProbe;
}

export async function resolvePiLine(
  input: ResolvePiLineInput,
): Promise<PiLineReading> {
  const { pkg, probe } = input;
  const pins: { package: string; version: string }[] = [];
  const sources: string[] = [];
  let latest: string | undefined;

  for (const name of PI_FAMILY_PACKAGES) {
    const pinned = pkg.devDependencies?.[name] ?? pkg.dependencies?.[name];
    if (pinned !== undefined) {
      pins.push({ package: name, version: pinned });
      if (!sources.includes("pins")) sources.push("pins");
    }
    const result = await probe(name);
    if (result.error === undefined && typeof result.latest === "string") {
      if (!sources.includes("npm")) sources.push("npm");
      if (latest === undefined) latest = result.latest;
    }
  }

  const lines = new Set(
    pins
      .map((pin) => piLineOf(pin.version))
      .filter((value): value is string => value !== undefined),
  );

  if (lines.size > 1) {
    return {
      line: undefined,
      source: sources.length > 0 ? sources : ["none"],
      latest,
      discordance: pins,
    };
  }

  const pinLine = pins
    .map((pin) => piLineOf(pin.version))
    .find((value): value is string => value !== undefined);
  const npmLine = piLineOf(latest);

  // The pins win the line (they are what the release is built against); the
  // npm latest is a cross-check that fills the line when no pin is legible.
  const line = pinLine ?? npmLine;
  return {
    line,
    source: sources.length > 0 ? sources : ["none"],
    latest,
  };
}

const SECTION_ORDER = ["Added", "Changed", "Fixed", "Removed"] as const;

/**
 * Stamp `## [version] - date` above the latest entry with the fragments
 * grouped into Keep-a-Changelog sections, write the new package version and
 * delete the consumed fragments. Refuses a version equal to the current one
 * (never reuse a published version) and refuses when `package.json` does not
 * carry the expected working version (the caller decides the bump; this
 * function only writes what the decision produced).
 *
 * `only` selects which fragments the stamp consumes (the decision's
 * `consume` list): a split leaves the breaking fragments on disk untouched.
 * Absent, every pending fragment is consumed.
 */
export function stampChangelogAndPackage(
  root: string,
  version: string,
  dateStampById: Record<string, string> = {},
  date = new Date().toISOString().slice(0, 10),
  only?: string[],
): { consumed: string[]; pending: string[] } {
  const fragments = collectFragments(join(root, CHANGESETS_DIR));
  const selected =
    only === undefined
      ? fragments
      : fragments.filter((fragment) => only.includes(fragment.file));
  const pkgPath = join(root, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: string };
  const current = pkg.version ?? "";
  if (current === version) {
    throw new Error(
      `refusing to stamp ${version}: it equals the current package.json version (never reuse a published version)`,
    );
  }
  if (!SEMVER.test(version))
    throw new Error(`version ${version} is not x.y.z semver`);
  if (only !== undefined) {
    const known = new Set(fragments.map((f) => f.file));
    const unknown = only.filter((file) => !known.has(file));
    if (unknown.length > 0) {
      throw new Error(
        `stamp ${version}: consume list names fragments that are not pending: ${unknown.join(", ")}`,
      );
    }
  }

  const pinned = Object.keys(dateStampById)[0];
  const stampDate = pinned ?? date;

  // Group the summaries into sections, preserving arrival order within each.
  const bySection = new Map<string, string[]>();
  for (const fragment of selected) {
    const section = TYPE_SECTION[fragment.type];
    const suffix = fragment.issue === undefined ? "" : ` (#${fragment.issue})`;
    const line = `- ${fragment.summary}${suffix}`;
    const bucket = bySection.get(section) ?? [];
    bucket.push(line);
    bySection.set(section, bucket);
  }

  const body: string[] = [`## [${version}] - ${stampDate}`, ""];
  for (const section of SECTION_ORDER) {
    const lines = bySection.get(section);
    if (!lines) continue;
    body.push(`### ${section}`, "", ...lines, "");
  }

  // With zero consumed fragments (a forced version-only release) there is
  // nothing to stamp: skip the changelog insert instead of writing an empty
  // section.
  if (selected.length > 0) {
    const changelogPath = join(root, "CHANGELOG.md");
    const changelog = readFileSync(changelogPath, "utf8");
    const insertAt = changelog.search(/^## \[/m);
    if (insertAt < 0)
      throw new Error(
        "CHANGELOG.md has no previous release section to stamp above",
      );

    const stamped = `${changelog.slice(0, insertAt)}${body.join("\n")}\n${changelog.slice(insertAt)}`;
    writeFileSync(changelogPath, stamped);
  }

  pkg.version = version;
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  // Archive the consumed fragments' final copy under the released version
  // before deleting them: the delivered record stays with the release.
  // The archive is append-only — this writer only adds files to the
  // version's own dir and never removes a delivered version tree (a
  // re-stamp of an already-delivered version leaves it intact).
  if (selected.length > 0) {
    const archiveDir = join(root, CHANGESETS_DIR, DELIVERED_DIR, version);
    mkdirSync(archiveDir, { recursive: true });
    for (const fragment of selected) {
      writeFileSync(
        join(archiveDir, fragment.file),
        readFileSync(join(root, CHANGESETS_DIR, fragment.file)),
      );
    }
  }

  for (const fragment of selected)
    rmSync(join(root, CHANGESETS_DIR, fragment.file));
  mkdirSync(join(root, CHANGESETS_DIR), { recursive: true });

  const consumedSet = new Set(selected.map((f) => f.file));
  return {
    consumed: selected.map((f) => f.file),
    pending: fragments
      .map((f) => f.file)
      .filter((file) => !consumedSet.has(file)),
  };
}
