#!/usr/bin/env bun
/**
 * Release stamp — lightweight changesets v2 (unit 15, policy: AGENTS.md).
 *
 * Consumes the eligible pending `.changesets/*.md` fragments, stamps
 * `CHANGELOG.md` and bumps `package.json`. CI publishes only when the version
 * differs from npm, so this is the only command that ever moves the version.
 *
 * The pi line is read from npm authority — `npm view` dist-tags over the three
 * family packages plus the devDeps pins in `package.json` — never from a
 * `--pi-align` argument in CI. Modes (`--mode <mode>`, default `auto`):
 *   auto           pi-align when the line moved, otherwise a split PATCH
 *   manual-patch   always a PATCH (orthogonal to the pi line)
 *   pi-align       lands x.y.0 of the pi line (next PATCH when already there)
 *   forced         explicit version (`--version x.y.z`), validated against the
 *                  npm registry latest of this package (never package.json);
 *                  already stamped + above registry = publish only
 *   republish      dry decision only: keep the current version for a re-run
 * `--dry-run` prints the decision + the changelog body and writes nothing.
 *
 * Pending breaking fragments are reported on every run: in auto they stay on
 * disk awaiting the next pi line (split), never silently dropped. Consumed
 * fragments are archived to `.changesets/delivered/<version>/` by the stamp
 * before they are deleted — the delivered record of the release.
 */
import { parseArgs } from "node:util";
import { join } from "node:path";
import {
  collectFragments,
  decideVersion,
  resolvePiLine,
  stampChangelogAndPackage,
  type VersionDecision,
} from "./release-changesets.ts";
import { readFileSync } from "node:fs";

const MODES = [
  "auto",
  "manual-patch",
  "pi-align",
  "forced",
  "republish",
] as const;
type Mode = (typeof MODES)[number];

const { values } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    mode: { type: "string" },
    version: { type: "string" },
    date: { type: "string" },
    "dry-run": { type: "boolean", default: false },
  },
  strict: true,
});

function fail(message: string): never {
  console.error(`release: ${message}`);
  process.exit(1);
}

const requestedMode = (values.mode ?? "auto") as Mode;
if (!MODES.includes(requestedMode)) {
  fail(
    `unknown --mode ${JSON.stringify(values.mode)} (expected one of ${MODES.join(", ")})`,
  );
}
if (requestedMode === "forced" && values.version === undefined) {
  fail("forced mode requires --version x.y.z (the explicit version to stamp)");
}
if (requestedMode !== "forced" && values.version !== undefined) {
  fail(
    `--version ${values.version} only belongs to --mode forced; pick --mode forced or drop the flag`,
  );
}

const root = join(import.meta.dir, "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  name?: string;
  version: string;
  devDependencies?: Record<string, string>;
  dependencies?: Record<string, string>;
};
const fragments = collectFragments(join(root, ".changesets"));

/** npm probe: the same `npm view` invocation `check-latest.ts` uses. */
function npmProbe(name: string): {
  latest?: string;
  modified?: string;
  error?: string;
} {
  try {
    const proc = Bun.spawnSync([
      "npm",
      "view",
      name,
      "dist-tags.latest",
      "version",
      "time.modified",
      "--json",
    ]);
    if (proc.exitCode !== 0) {
      return { error: `npm view exited ${proc.exitCode}` };
    }
    const parsed = JSON.parse(proc.stdout.toString().trim()) as
      | { "dist-tags.latest": string; "time.modified": string }
      | Array<{ "dist-tags.latest": string; "time.modified": string }>;
    const entry = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!entry || typeof entry["dist-tags.latest"] !== "string") {
      return { error: "unexpected npm view shape" };
    }
    return {
      latest: entry["dist-tags.latest"],
      modified: entry["time.modified"],
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

const piLine = await resolvePiLine({ pkg, probe: npmProbe });

// The package's own registry face (the same `npm view` probe the pi line
// uses): `registryLatest` is forced's validation authority, `registryFloor`
// is the stamp floor (issue #55) every stamping decision reads — the
// published number is never proposed again.
let registryLatest: string | undefined;
let registryFloor: string | undefined;
{
  const own = npmProbe(pkg.name ?? "");
  if (own.error === undefined) {
    registryLatest = own.latest;
    registryFloor = own.latest;
  }
}
// Every stamping mode (auto, manual-patch, pi-align) needs a readable floor:
// npm is the version authority and a decision without it is refused, never
// guessed. republish and forced keep the old authorities (own version; the
// registry latest for validation).
if (
  requestedMode !== "forced" &&
  requestedMode !== "republish" &&
  registryFloor === undefined
) {
  fail(
    `npm probe error reading the registry floor for ${pkg.name ?? ""}: npm is the version authority and a stamping decision without a readable floor is refused, never guessed`,
  );
}

let decision: VersionDecision;
try {
  decision =
    requestedMode === "republish"
      ? {
          version: pkg.version,
          mode: "auto",
          consume: [],
          pending: fragments.map((f) => f.file),
          split: false,
          alreadyStamped: false,
        }
      : decideVersion(pkg.version, {
          mode: requestedMode,
          current: pkg.version,
          forced: values.version,
          piLine,
          fragments,
          registryLatest,
          registryFloor,
        });
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const breakingPending = decision.pending.filter((file) =>
  fragments.some((f) => f.file === file && f.type === "breaking"),
);

const modeNote =
  requestedMode === "republish"
    ? "republish: keep the current version (re-run publish)"
    : decision.mode === "pi-align"
      ? `pi-align: MAJOR.MINOR follow pi ${decision.piVersion}; re-verify against that release BEFORE publishing`
      : decision.mode === "forced"
        ? decision.alreadyStamped
          ? `forced by --version: already stamped at v${decision.version} and above the npm registry latest ${registryLatest} — publish only, no stamp`
          : "forced by --version (owner override)"
        : decision.mode === "auto"
          ? decision.split
            ? `auto (split): PATCH +${decision.consume.length} fragment(s), ${decision.pending.length} pending for the next pi-align`
            : `auto: PATCH +${decision.consume.length} fragment(s)`
          : "manual-patch: PATCH cadence";

/** True when the decision lands a NEW pi line (the publish gate's condition). */
const currentLine = pkg.version.split(".").slice(0, 2).join(".");
const lineMoved = piLine.line !== undefined && piLine.line !== currentLine;

console.log(`release: ${fragments.length} pending fragment(s)`);
console.log(
  `release: pi line ${piLine.line ?? "UNREADABLE"} (${piLine.source.join(" + ") || "none"})`,
);
// The stamp floor audit line (issue #55): the CI's release-PR tester greps
// the floor into the stamped decision's audit trail, and a human reading a
// dry run sees the published number the stamp may never re-propose.
console.log(`release: registry floor ${registryFloor ?? "UNREADABLE"}`);
// The publish gate re-verifies against the new line's pins: this fires for
// a pi-align decision AND for a forced version that lands a new line — the
// same hazard, the same gate. A split PATCH never moves the line.
if (lineMoved) {
  console.log(
    `release: pi line moved ${currentLine} -> ${piLine.line}; the publish gate re-verifies against ${piLine.line}.0 BEFORE the stamp`,
  );
}
console.log(`release: v${pkg.version} -> v${decision.version} (${modeNote})`);
for (const fragment of fragments) {
  const mark = decision.consume.includes(fragment.file) ? "consume" : "pending";
  console.log(`  - [${fragment.type}] (${mark}) ${fragment.summary}`);
}
if (breakingPending.length > 0) {
  console.log(
    `release: ${breakingPending.length} breaking fragment(s) stay pending awaiting the next pi line: ${breakingPending.join(", ")}`,
  );
}

if (values["dry-run"]) {
  console.log("release: dry-run, nothing written");
  process.exit(0);
}

if (requestedMode === "republish") {
  console.log(
    "release: republish, nothing stamped — the publish step republishes the current version",
  );
  process.exit(0);
}

if (decision.alreadyStamped) {
  console.log(
    "release: already stamped, nothing written — the publish step publishes the current version",
  );
  process.exit(0);
}

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
if (values.date !== undefined && !dateRe.test(values.date)) {
  fail(`--date ${values.date} is not YYYY-MM-DD`);
}

const { consumed, pending } = stampChangelogAndPackage(
  root,
  decision.version,
  {},
  values.date ?? new Date().toISOString().slice(0, 10),
  decision.consume,
);

console.log(
  `release: stamped CHANGELOG.md with ${consumed.length} fragment(s)`,
);
console.log(`release: package.json -> ${decision.version}`);
if (pending.length > 0) {
  console.log(
    `release: ${pending.length} fragment(s) left on disk (pending pi-align): ${pending.join(", ")}`,
  );
}
console.log(
  "release: next steps — run `bun run fmt`, commit, push (pre-push gate) and let CI publish.",
);
