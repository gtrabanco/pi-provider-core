#!/usr/bin/env bun
/**
 * The publish workflow's release-PR closure (publish-CI v3, issue #38).
 *
 * The stamp never pushes main again: main is protected by ruleset 30661379
 * (deletion + non-fast-forward + linear history, admin-only bypass; the
 * Actions app cannot be a bypass actor on a personal repo — 422), so v2's
 * `git push origin HEAD:main` died with GH013 on every stamp. v3 proposes
 * the version in ONE PR instead:
 *
 *   release/v<next>  the stamped worktree (package.json + CHANGELOG.md + the
 *                    .changesets delta the stamp step wrote and committed on
 *                    the checked-out main ref) lands as one release commit on
 *                    a branch recreated from origin/main and force-pushed, so
 *                    a re-run updates the same branch instead of tripping on
 *                    a non-fast-forward
 *   the forge PR     upserted by branch matcher — one live PR per version
 *                    (no PR storm), body = the decision log + the house
 *                    AI sign-off line
 *
 * The version decision is read back from what the stamp actually wrote
 * (`package.json`), never re-derived.
 *
 * As a module the pieces are pure and injectable (tests):
 *   classifyPublishRoute  the workflow's branch decision for a precheck
 *                         route: publish | release-pr | noop | refuse
 *   releaseBranchName     `release/v<version>`
 *   composeReleasePrBody  the PR body: decision log + the AI sign-off line
 *
 * As a CLI (the workflow's "Release PR" step):
 *   bun run scripts/release-pr.ts \
 *     --version <stamped version> --decision-log <file> [--repository <o/r>]
 *
 * The CLI never pushes a branch name other than `release/v<version>` and
 * never pushes a main ref. Failures name the correction.
 */
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The precheck routes the workflow branches on (scripts/publish-precheck.ts). */
export const PRECHECK_ROUTES = [
  "publish-only",
  "release-pr",
  "silent-noop",
  "stamp",
] as const;

export type PrecheckRoute = (typeof PRECHECK_ROUTES)[number];

/** What the workflow publishes next, per route. */
export type PublishRouteAction =
  | { action: "publish" }
  | { action: "release-pr" }
  | { action: "noop"; note: string }
  | { action: "refuse"; message: string };

/** The release branch a stamped version is proposed on. */
export function releaseBranchName(version: string): string {
  return `release/v${version}`;
}

const SEMVER = /^\d+\.\d+\.\d+$/;

/**
 * The workflow-level branch decision (pure, no I/O).
 *
 *   publish-only  local > registry — build + publish + tag + notes + notices;
 *                 no stamp, no PR, main untouched
 *   release-pr    equality with pending fragments — stamp on release/v<next>
 *                 and upsert the release PR
 *   silent-noop   equality without fragments — a summary note and nothing
 *                 created (the "nothing to publish" state, rendered silently
 *                 instead of refusing)
 *   stamp         first publish / local < registry — the release decision
 *                 itself refuses naming the correction, so the workflow
 *                 routes it through the decision step (an unpublished
 *                 package can still stamp its first release)
 */
export function classifyPublishRoute(route: string): PublishRouteAction {
  switch (route) {
    case "publish-only":
      return { action: "publish" };
    case "release-pr":
      return { action: "release-pr" };
    case "silent-noop":
      return {
        action: "noop",
        note: "no-op: package.json equals the npm registry and no pending fragments await a stamp — nothing to release",
      };
    case "stamp":
      return { action: "publish" };
    default:
      return {
        action: "refuse",
        message: `unknown precheck route ${JSON.stringify(route)} — expected one of ${PRECHECK_ROUTES.join(", ")}`,
      };
  }
}

/** The house-rule sign-off every public forge text carries. */
export const AI_SIGN_OFF =
  "Automated writed using a AI — the release-PR body is composed by the publish workflow.";

/**
 * The release-PR body: the decision log the decision step captured (verbatim,
 * fenced so markdown can never swallow it), the proposed version, and the
 * AI sign-off line the house rule requires on every public forge text.
 */
export function composeReleasePrBody(
  decisionLog: string,
  version: string,
): string {
  const log = decisionLog.trim();
  return [
    `## Release v${version}`,
    "",
    `Proposed version bump for v${version}. Merging this PR moves \`package.json\``,
    "past the npm registry so the next Publish run publishes, tags and releases.",
    "",
    "### Decision log",
    "",
    "```text",
    log,
    "```",
    "",
    "---",
    "",
    AI_SIGN_OFF,
    "",
  ].join("\n");
}

/** Run a command and return stdout; throws with stderr on failure. */
function run(bin: string, args: string[]): string {
  try {
    return execFileSync(bin, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    const stderr =
      (error as { stderr?: string }).stderr ??
      (error instanceof Error ? error.message : String(error));
    throw new Error(`${bin} ${args.join(" ")} failed: ${stderr.trim()}`);
  }
}

const git = (args: string[]) => run("git", args);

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
      "decision-log": { type: "string" },
      repository: { type: "string" },
      "body-file": { type: "string" },
      "body-only": { type: "boolean" },
    },
    strict: true,
  });

  const version = values.version ?? "";
  if (!SEMVER.test(version)) {
    fail(`--version ${JSON.stringify(version)} is not x.y.z semver`);
  }
  const decisionLogPath = values["decision-log"] ?? "";
  if (!decisionLogPath || !existsSync(decisionLogPath)) {
    fail(
      `--decision-log ${JSON.stringify(decisionLogPath)} does not exist — the release PR body needs the decision log the decision step captured`,
    );
  }
  const decisionLog = readFileSync(decisionLogPath, "utf8");
  const repository = values.repository ?? process.env.GITHUB_REPOSITORY ?? "";
  if (!repository) {
    fail(
      "no repository known — pass --repository owner/name or set GITHUB_REPOSITORY",
    );
  }

  const bodyFile = values["body-file"];
  const bodyOnly = values["body-only"] === true;
  const branch = releaseBranchName(version);

  // The body file is ALWAYS written: the release-PR step reads it after this
  // invocation returns, and a body-only invocation (no stamp commit checked
  // out) still needs it.
  if (bodyFile) {
    writeFileSync(bodyFile, composeReleasePrBody(decisionLog, version));
    console.log(`release-pr: body written to ${bodyFile}`);
  }

  // The branch half: the release commit (release: v<version>) is the stamped
  // worktree the stamp step committed on the checked-out main ref — one
  // commit whose parent is origin/main. The branch carries that same commit,
  // recreated from main and force-pushed so a re-run updates the same branch.
  // The guard is mandatory: a checkout that is not the stamp commit refuses
  // loudly instead of preparing a PR body for a branch never pushed.
  // `--body-only` opts out of BOTH halves: body composition alone, and a
  // test/CLI invocation from an arbitrary checkout must never checkout -B or
  // force-push a release branch to the forge (issue #55 follow-up: every
  // --body-only probe from a main-parent HEAD resurrected ghost
  // release/v<vNext> branches on origin — the 5 s timeout in the test
  // suite was actually a live `git push`, not slowness).
  let mismatch: string | undefined;
  if (bodyOnly) {
    mismatch = undefined;
  } else {
    try {
      const stampCommit = git(["rev-parse", "--verify", "HEAD"]).trim();
      const parent = git(["rev-parse", "--verify", "HEAD^"]).trim();
      const mainRef = git(["rev-parse", "--verify", "origin/main"]).trim();
      if (parent !== mainRef) {
        mismatch = `HEAD ${stampCommit.slice(0, 12)} is not the release commit on top of origin/main (parent ${parent.slice(0, 12)} !== origin/main ${mainRef.slice(0, 12)}) — the release-PR closure needs the stamp step's commit (package.json/CHANGELOG.md/.changesets) as HEAD`;
      } else {
        git(["checkout", "-B", branch, stampCommit]);
        git(["push", "--force", "origin", `HEAD:refs/heads/${branch}`]);
        console.log(
          `release-pr: ${branch} pushed from ${stampCommit.slice(0, 12)}`,
        );
      }
    } catch (error) {
      mismatch = error instanceof Error ? error.message : String(error);
    }
  }

  if (mismatch && !bodyOnly) {
    fail(mismatch);
  }
}
