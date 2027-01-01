#!/usr/bin/env bun
/**
 * The publish workflow's precheck triage and CLI face (run 52216067764 fix).
 *
 * The workflow's "Already stamped or nothing to publish" step aborted ANY
 * dispatch when `package.json` equalled the npm registry — but that is the
 * state a stamping run STARTS from: pending fragments under `.changesets/`
 * and a version already published. The abort deadlocked every stamping mode
 * (auto also refuses an empty release by design) and only `republish` stayed
 * reachable, so PR #36's fragment could never be consumed and 1.12.1 could
 * never ship.
 *
 * The triage now reads the pending fragments:
 *
 *   local >  registry            already-stamped — publish only, no stamp
 *   local == registry, pending   stamp — the decision step consumes them
 *   local == registry, none      nothing-to-publish — abort naming republish
 *   local <  registry            stamp — the release CLI owns that refusal
 *   registry "unpublished"       stamp (first publish)
 *
 * The same call carries the v3 route on the diagnostics stream
 * (`route=publish-only|release-pr|silent-noop|stamp`) so the workflow can
 * branch without changing the stdout face:
 *
 *   publish-only  local > registry — publish, never touch main
 *   release-pr    equality with pending fragments — stamp on release/v<next>
 *   silent-noop   equality without fragments — summary note, nothing created
 *   stamp         first publish or local < registry — the release CLI decides
 *
 * As a module: `classifyPublishState` is pure and injectable (tests).
 * As a CLI (the yml enables `set -euo pipefail`, so a throw exits non-zero):
 *
 *   bun run scripts/publish-precheck.ts \
 *     --local <version> --registry <version|unpublished> \
 *     --fragments-dir .changesets
 *
 * Stdout carries exactly `true` or `false` — the value of the precheck's
 * `already_stamped` GITHUB_OUTPUT key, read by the decision/stamp guards as
 * a quoted string. Stderr carries the diagnostics line ending in
 * `route=<route>`. Every refusal prints `::error::` and exits 1.
 */
import { parseArgs } from "node:util";
import { readdirSync } from "node:fs";
import { join } from "node:path";

/** The changesets directory, repo-root relative (release-changesets.ts). */
const CHANGESETS_DIR = ".changesets";

/** Fragments the release stamp consumes — the pending release surface. */
export interface PublishState {
  /** Version in the repo's package.json. */
  localVersion: string;
  /** Registry latest, or the literal "unpublished" (first publish). */
  registryVersion: string;
  /**
   * The registry floor (issue #55): the version npm already serves for this
   * package, so a behind-surface stamping decision can never re-propose the
   * published number. A semver registry value IS its own floor; the literal
   * "unpublished" (or any malformed probe) has none. One derivation — the
   * CLI derives it from the probed registry value; the classifier only
   * APPLIES it when the tree really sits behind.
   */
  registryFloor?: string;
  /** Count of pending `.changesets/*.md` fragments (the README excluded). */
  pendingFragments: number;
}

export type PublishVerdict =
  "stamp" | "already-stamped" | "nothing-to-publish" | "registry-ahead";

/**
 * The v3 route the workflow branches on, derived from the same verdict:
 * `publish-only` (local > registry), `release-pr` (equality with pending
 * fragments), `silent-noop` (equality without), `stamp` (first publish).
 */
export type PublishRoute =
  "publish-only" | "release-pr" | "silent-noop" | "stamp";

/**
 * What the classifier hands back: the verdict + route pair, and — when
 * package.json sits BEHIND the registry (issue #55) — the floor the stamp
 * decision must respect so the published number is never proposed again.
 */
export interface PublishStateResult {
  verdict: PublishVerdict;
  route: PublishRoute;
  /**
   * The registry version this package already serves while package.json is
   * behind it. The stamp floor: the PATCH cadence catches up past it.
   * Absent (undefined) on every other verdict.
   */
  floor?: string;
}

/** Numeric triplet compare; equal digits fall through to length-equality 0. */
export function compareTriplet(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const left = pa[i] ?? 0;
    const right = pb[i] ?? 0;
    if (left !== right) return left - right;
  }
  return 0;
}

/**
 * The equality state is a stamping run when fragments await the stamp: the
 * decision step consumes them and the PATCH moves the version past the
 * registry. Pure, injectable, no I/O.
 */
export function classifyPublishState(state: PublishState): PublishStateResult {
  const { localVersion, registryVersion, registryFloor, pendingFragments } =
    state;
  const unpublished = registryVersion === "unpublished";

  if (unpublished) {
    return { verdict: "stamp", route: "stamp" };
  }
  if (localVersion === registryVersion) {
    return pendingFragments > 0
      ? { verdict: "stamp", route: "release-pr" }
      : { verdict: "nothing-to-publish", route: "silent-noop" };
  }
  if (compareTriplet(localVersion, registryVersion) > 0) {
    return { verdict: "already-stamped", route: "publish-only" };
  }
  // Issue #55 (runs 53196198036+): package.json sits BEHIND the registry —
  // the release PR loop's stamp published its version while main's tree
  // never moved (the closed release PR is the only carrier). The v3 read —
  // a plain stamping run — made every dispatch re-stamp the PUBLISHED
  // version and loop forever.Named triage: with pending fragments the
  // stamping run proceeds carrying the floor (route release-pr); without
  // them there is nothing to release (route silent-noop — behind-equality
  // without fragments has nothing it can stamp that would publish).
  return {
    verdict: "registry-ahead",
    route: pendingFragments > 0 ? "release-pr" : "silent-noop",
    floor: registryFloor ?? registryVersion,
  };
}

/** Count the pending fragments exactly as `collectFragments` reads them. */
function countPendingFragments(dir: string): number {
  try {
    return readdirSync(dir).filter(
      (entry) => entry.endsWith(".md") && entry !== "README.md",
    ).length;
  } catch {
    // A missing directory carries no fragments rather than a hard error:
    // the release CLI names the real release state, not the precheck.
    return 0;
  }
}

const SEMVER = /^\d+\.\d+\.\d+$/;

/** The CLI face — never runs on import (the test suite imports the module). */
if (import.meta.main) {
  const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: {
      local: { type: "string" },
      registry: { type: "string" },
      "fragments-dir": { type: "string", default: CHANGESETS_DIR },
    },
    strict: true,
  });

  function refuse(message: string): never {
    console.error(`::error::${message}`);
    process.exit(1);
  }

  const local = values.local ?? "";
  if (!SEMVER.test(local)) {
    refuse(`--local ${JSON.stringify(local)} is not x.y.z semver`);
  }

  const registry = values.registry ?? "";
  const unpublished = registry === "unpublished";
  if (!unpublished && !SEMVER.test(registry)) {
    refuse(
      `--registry ${JSON.stringify(registry)} is not x.y.z semver (or the literal "unpublished")`,
    );
  }

  try {
    const pendingFragments = countPendingFragments(values["fragments-dir"]);
    // The floor the stamp decision reads rides in the classifier call: the
    // registry value itself, so a behind-surface decision can never re-propose
    // the published number (issue #55). One derivation site — the classifier
    // owns when it applies (BEHIND-equality only).
    const verdict = classifyPublishState({
      localVersion: local,
      registryVersion: registry,
      registryFloor: SEMVER.test(registry) ? registry : undefined,
      pendingFragments,
    });

    if (verdict.verdict === "nothing-to-publish") {
      refuse(
        `package.json (${local}) equals the registry version and no pending fragments await the stamp — nothing to publish; pick mode=republish to re-run the publish, or leave a fragment with \`bun run changeset\` for a stamping run`,
      );
    }

    // Diagnostics ride on stderr; stdout is the machine face only.
    console.error(
      `precheck: package.json ${local}, registry ${unpublished ? "unpublished" : registry}, ${pendingFragments} pending fragment(s) — ${verdict.verdict} route=${verdict.route}`,
    );
    console.log(verdict.verdict === "already-stamped" ? "true" : "false");
  } catch (error) {
    refuse(error instanceof Error ? error.message : String(error));
  }
}
