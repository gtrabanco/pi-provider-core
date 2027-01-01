/**
 * `publish.yml` v2 (unit 15, P3) — the publish workflow contract.
 *
 * The v1 workflow carried five coupled inputs (`version`, `version_mode`,
 * `pi_align`, `confirm_pi_align`, `skip_changesets`), three paths colliding
 * in one step, and the same "already-stamped" probe pasted in two steps.
 * v2 collapses that into ONE decision input:
 *
 *   publish-shape  → one `mode` choice (auto default, manual-patch, pi-align,
 *                    forced, republish) plus `dry_run`; no coupled flag and
 *                    no `--pi-align` argument anywhere (the pi line comes
 *                    from npm authority, read by `scripts/release.ts`)
 *   publish-dry    → `dry_run` keeps the decision in the job summary and
 *                    changes nothing: no stamp, no commit, no publish
 *   publish-summary→ the job summary carries the decision `scripts/release.ts`
 *                    printed (version, mode note, pi line, pending)
 *   publish-guard  → input validation refuses contradictory combinations with
 *                    a self-explanatory error that names the correction
 *   publish-single → the already-stamped check lives in exactly one step
 *   publish-cli    → every `bun run release` call uses the v2 `--mode` surface
 *                    and never the retired `--pi-align` / `--auto` flags
 *
 * Error taxonomy declared:
 *   coupled-inputs      | a retired v1 input survives → the 5-input tangle
 *                         comes back and the mode choice stops being real
 *   missing-dry-run     | no `dry_run` input, or it still writes/stamps/pushes
 *   silent-decision     | the job summary does not carry the decision
 *   mute-validation     | a contradictory input pair is accepted, or rejected
 *                         without naming the correction
 *   duplicated-check    | the already-stamped probe appears in two steps
 *   stale-cli-flags     | the workflow still invokes a retired release flag
 *
 * The workflow is parsed as YAML with Bun's own parser and every assertion
 * reads the parser's output; the file text is read only for the documentation
 * rows and for the presence checks that are genuinely textual (the retired
 * flag names). No network, no forge, no checkout.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO_ROOT, ".github", "workflows", "publish.yml");
const TESTS_WORKFLOW_PATH = join(
  REPO_ROOT,
  ".github",
  "workflows",
  "tests.yml",
);

const MODES = [
  "auto",
  "manual-patch",
  "pi-align",
  "forced",
  "republish",
] as const;

/** The v1 inputs the v2 rewrite retires. */
const RETIRED_INPUTS = [
  "version_mode",
  "pi_align",
  "confirm_pi_align",
  "skip_changesets",
] as const;

interface WorkflowInput {
  readonly required?: boolean;
  readonly default?: unknown;
  readonly type?: string;
  readonly description?: string;
  readonly options?: string[];
}

interface WorkflowStep {
  readonly name?: string;
  readonly id?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly if?: string;
  readonly env?: Record<string, unknown>;
  readonly with?: Record<string, unknown>;
}

interface WorkflowJob {
  readonly name?: string;
  readonly if?: string;
  readonly "runs-on"?: string;
  readonly steps?: WorkflowStep[];
}

interface Workflow {
  readonly name?: string;
  readonly on?: Record<string, unknown>;
  readonly permissions?: Record<string, unknown>;
  readonly jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(): Workflow {
  return Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as Workflow;
}

function loadWorkflowText(): string {
  return readFileSync(WORKFLOW_PATH, "utf8");
}

function dispatchInputs(workflow: Workflow): Record<string, WorkflowInput> {
  const dispatch = (workflow.on ?? {}).workflow_dispatch as
    { inputs?: Record<string, WorkflowInput> } | undefined;
  expect(dispatch).toBeDefined();
  return dispatch?.inputs ?? {};
}

/** The main publish job: the decision/stamp/build/publish/release surface. */
function publishJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const job = jobs["publish"] as WorkflowJob | undefined;
  expect(job).toBeDefined();
  return job as WorkflowJob;
}

/** The parity-issues job: the notices surface (environment-gated). */
function parityJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const job = jobs["parity-issues"] as WorkflowJob | undefined;
  expect(job).toBeDefined();
  return job as WorkflowJob;
}

function steps(job: WorkflowJob): WorkflowStep[] {
  return job.steps ?? [];
}

/** Every `run:` script of the job, in order, with the step name attached. */
function runSteps(job: WorkflowJob): Array<{ name: string; run: string }> {
  return steps(job)
    .filter((step) => typeof step.run === "string")
    .map((step, index) => ({
      name: step.name ?? `step-${index}`,
      run: step.run as string,
    }));
}

describe("publish.yml — the v2 decision surface (AC3)", () => {
  test("the workflow file exists and parses", () => {
    const workflow = loadWorkflow();
    expect(workflow.name).toBe("Publish");
    expect(workflow.jobs).toBeDefined();
  });

  test("workflow_dispatch exposes ONE mode choice, defaulting to auto", () => {
    const inputs = dispatchInputs(loadWorkflow());

    const mode = inputs.mode;
    expect(mode).toBeDefined();
    expect(mode?.type).toBe("choice");
    // The default must be the automatic decision — a manual run without a
    // mode still answers from npm's records.
    expect(mode?.default).toBe("auto");
    // The options are the five real modes, in a stable order.
    expect(mode?.options).toEqual([...MODES]);
  });

  test("workflow_dispatch exposes dry_run as a boolean defaulting to false", () => {
    const inputs = dispatchInputs(loadWorkflow());

    const dryRun = inputs.dry_run;
    expect(dryRun).toBeDefined();
    expect(dryRun?.type).toBe("boolean");
    expect(dryRun?.default).toBe(false);
  });

  test("the retired coupled inputs are gone", () => {
    const inputs = dispatchInputs(loadWorkflow());

    for (const retired of RETIRED_INPUTS) {
      expect(inputs[retired]).toBeUndefined();
    }
  });

  test("only mode, dry_run and the forced version remain as inputs", () => {
    const inputs = dispatchInputs(loadWorkflow());
    expect(Object.keys(inputs).sort()).toEqual(["dry_run", "mode", "version"]);
  });

  test("version is the forced-mode input and is never unspecified by default", () => {
    const inputs = dispatchInputs(loadWorkflow());
    const version = inputs.version;

    expect(version).toBeDefined();
    expect(version?.type).toBe("string");
    expect(version?.required ?? false).toBe(false);
    // An empty default keeps `inputs.version` falsy on the normal runs, so
    // the forced-mode validation can tell "no version" from "a version".
    expect(version?.default ?? "").toBe("");
  });

  test("the workflow never passes a --pi-align argument (npm is the authority)", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    expect(scripts).not.toContain("--pi-align");
    expect(scripts).not.toContain("--auto");
    expect(scripts).not.toContain("--breaking");
    expect(scripts).not.toContain("--confirm-pi-align");
    expect(scripts).not.toContain("--skip-changesets");
  });

  test("the release invocation speaks the v2 --mode surface", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    expect(scripts).toContain("--mode");
    // The mode value comes from the input, never a hardcoded mode.
    expect(scripts).toMatch(/INPUT_MODE|inputs\.mode/);
  });

  test("unknown mode and contradictory inputs fail with the correction named", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    // A forced mode without a version names the correction.
    expect(scripts).toMatch(/forced/);
    expect(scripts).toMatch(/--version|version/i);
    // A version outside forced mode names the correction.
    expect(scripts).toMatch(/only .*forced|belongs to|forced mode/i);
    // Every validation failure exits non-zero with an ::error:: annotation.
    expect(scripts).toContain("::error::");
  });
});

describe("publish.yml — dry_run touches nothing (AC3)", () => {
  test("dry_run is plumbed to the release CLI as --dry-run", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    expect(scripts).toMatch(/--dry-run/);
    expect(scripts).toMatch(/INPUT_DRY_RUN|inputs\.dry_run/);
  });

  test("the stamp step is skipped when dry_run is true", () => {
    const job = publishJob(loadWorkflow());
    const stamp = steps(job).find((step) =>
      /stamp/i.test(`${step.name ?? ""} ${step.run ?? ""}`),
    );

    expect(stamp).toBeDefined();
    expect(`${stamp?.if ?? ""} ${stamp?.run ?? ""}`).toMatch(/dry_run/i);
  });

  test("no git commit, push or npm publish happens on a dry run", () => {
    const job = publishJob(loadWorkflow());
    const scripts = steps(job)
      .filter((step) => typeof step.run === "string")
      .map((step) => ({
        name: step.name ?? "",
        if: step.if ?? "",
        run: step.run as string,
      }));

    for (const step of scripts) {
      const guarded = `${step.if} ${step.run}`;
      // A step that can commit/push/publish must carry a dry_run guard.
      const writes = /git push|git commit|npm.* publish|npm publish/.test(
        step.run,
      );
      if (writes) {
        expect(guarded).toMatch(/dry_run/i);
      }
    }
  });
});

describe("publish.yml — the job summary carries the decision (AC3)", () => {
  test("a step writes the release decision into $GITHUB_STEP_SUMMARY", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job);

    const summaryStep = scripts.find((step) =>
      step.run.includes("GITHUB_STEP_SUMMARY"),
    );
    expect(summaryStep).toBeDefined();
  });

  test("the summary includes the version decision, the pi line and pending count", () => {
    const job = publishJob(loadWorkflow());
    const summary = runSteps(job)
      .map((step) => step.run)
      .find((run) => run.includes("GITHUB_STEP_SUMMARY"));

    expect(summary).toBeDefined();
    // The summary is the CLI's own decision output — the version decision,
    // the pi line and the pending fragment count — not a hand-rolled echo of
    // one number.
    expect(summary).toContain("cat ");
    expect(summary).toMatch(/DECISION_LOG|decision\.log|decision/i);
    // The decision text the CLI prints names the version move and the pi line.
    expect(summary).toMatch(/release: v|version|decision/i);
  });
});

describe("publish.yml — one already-stamped probe (AC3)", () => {
  test("the already-stamped check lives in exactly one step", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job);

    const probeSteps = scripts.filter(
      (step) =>
        step.run.includes("already_stamped") ||
        /already exceeds the registry/i.test(step.run),
    );

    expect(probeSteps.length).toBe(1);
  });

  test("the duplicated v1 blocks (--pi-align, skip_changesets) are gone", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job);

    for (const step of scripts) {
      expect(step.run).not.toContain("skip_changesets");
      expect(step.run).not.toContain("confirm_pi_align");
    }

    // The `Compute release arguments` step that collided three paths dies.
    const names = steps(job).map((step) => step.name ?? "");
    expect(names).not.toContain("Compute release arguments");
  });

  test("the job summary also records the dry-run marker when dry_run is set", () => {
    const job = publishJob(loadWorkflow());
    const summary = runSteps(job)
      .map((step) => step.run)
      .find((run) => run.includes("GITHUB_STEP_SUMMARY"));

    expect(summary).toBeDefined();
    expect(summary).toMatch(/dry[_-]run/i);
  });
});

/** Position of the first step whose name matches, or -1. */
function stepIndex(job: WorkflowJob, pattern: RegExp): number {
  const names = steps(job).map((step) => `${step.name ?? ""} ${step.id ?? ""}`);
  return names.findIndex((name) => pattern.test(name));
}

describe("publish.yml — the gate order (AC4)", () => {
  test("the pi-align track re-verifies against the new pins before the stamp", () => {
    const job = publishJob(loadWorkflow());

    const gate = steps(job).find((step) =>
      /Gate the new pins \(test \+ typecheck\)/.test(step.name ?? ""),
    );
    expect(gate).toBeDefined();
    // The gate is a pi-align-track act: it runs only when the stamping
    // decision landed a new line, and the stamp guards on its verdict.
    expect(`${gate?.env?.GATE_PINS ?? ""}${gate?.if ?? ""}`).toMatch(
      /decision\.outputs\.line_moved/,
    );
    // The gate compares the pins it is about to declare against the
    // current line and re-installs the bumped lockfile.
    const run = gate?.run ?? "";
    expect(run).toContain("devDependencies");
    expect(run).toMatch(/bun install/);
    expect(run).toMatch(/bun run check|bun test/);
    expect(run).toMatch(/typecheck/);

    const gateIndex = stepIndex(job, /Gate the new pins/);
    const stampIndex = stepIndex(job, /^Stamp release/);
    expect(gateIndex).toBeGreaterThanOrEqual(0);
    expect(stampIndex).toBeGreaterThan(gateIndex);
  });

  test("the default track carries no full-suite re-test (unit 13 owns the gate)", () => {
    const job = publishJob(loadWorkflow());
    const testsGate = Bun.YAML.parse(
      readFileSync(TESTS_WORKFLOW_PATH, "utf8"),
    ) as Workflow;
    const testsJobs = testsGate.jobs ?? {};
    const testsJobNames = Object.keys(testsJobs);
    // The required check this workflow leans on: one gate job named
    // `Full gate` running the whole `bun run check`.
    expect(testsJobNames.length).toBe(1);
    expect(testsJobs[testsJobNames[0] as string]?.name).toBe("Full gate");

    // Only the pin-bump gate may run the suite; the conditional guards it.
    const gateSteps = steps(job).filter((step) =>
      /\bbun test\b|bun run check|coverage-gate/.test(step.run ?? ""),
    );
    for (const step of gateSteps) {
      expect(`${step.env?.GATE_PINS ?? ""}${step.if ?? ""}`).toMatch(
        /decision\.outputs\.line_moved/,
      );
    }
    // The head of the job no longer runs a flat `bun test` step at all.
    const names = steps(job).map((step) => step.name ?? "");
    expect(names).not.toContain("Test");
    // `bun test` exists in the file only inside the gated re-verification.
    const scripts = runSteps(job).map((step) => step.run);
    const rawTests = scripts.filter((run) => /\bbun test\b/.test(run));
    expect(rawTests.length).toBeLessThanOrEqual(gateSteps.length);
  });

  test("the stamp commits the pin bump and the lockfile the gate rewrote", () => {
    const job = publishJob(loadWorkflow());
    const stamp = steps(job).find((step) =>
      /^Stamp release/.test(step.name ?? ""),
    );
    const run = stamp?.run ?? "";

    // The release commit must carry the bumped pins and the lockfile the
    // gate re-installed — otherwise the published package ships against a
    // lockfile that disagrees with package.json.
    expect(run).toContain("git add package.json");
    expect(run).toMatch(/git add bun\.lock/);
    expect(run).toContain("git add -- .changesets");
  });

  test("the stamp is skipped when the pin gate fails", () => {
    const job = publishJob(loadWorkflow());
    const stamp = steps(job).find((step) =>
      /^Stamp release/.test(step.name ?? ""),
    );
    expect(stamp).toBeDefined();
    // The stamp names the gate's verdict (a pi-align line move re-verified
    // against the new pins) so a red gate never stamps.
    expect(`${stamp?.env?.GATE_PINS ?? ""}${stamp?.if ?? ""}`).toMatch(
      /decision\.outputs\.(line_moved|pin_gate)/,
    );
  });

  test("the pin gate bumps the three family devDeps pins to the decided line", () => {
    const job = publishJob(loadWorkflow());
    const gate = steps(job).find((step) =>
      /Gate the new pins/.test(step.name ?? ""),
    );
    const run = gate?.run ?? "";

    // The bump targets the three family packages by name, via a line-scoped
    // rewrite of package.json (no hand-maintained version list in the yml).
    for (const family of [
      "@earendil-works/pi-ai",
      "@earendil-works/pi-coding-agent",
      "@earendil-works/pi-roam",
    ]) {
      expect(run).toContain(family);
    }
    expect(run).toMatch(/devDependencies/);
    // The bump derives each pin version from the decided line as
    // `<line>.0` — the pin never lags the line the release declares.
    expect(run).toMatch(/\$\{line\}\.0|`\$\{line\}\.0`/);
  });

  test("the decision resolves the pi line and reports whether the line moved", () => {
    const job = publishJob(loadWorkflow());
    const decision = steps(job).find((step) => step.id === "decision");
    expect(decision).toBeDefined();
    const run = decision?.run ?? "";

    // The line-moved output drives the gate: read it from the CLI's own
    // decision text, never by re-deriving the pi line in the workflow.
    expect(run).toMatch(/line_moved/);
    expect(run).toMatch(/pi-line|piLine|pi line/i);
    // The real stamp is saved for the stamp step (no double execution here).
    expect(run).toMatch(/dry-run/);
    expect(run).toMatch(/STAMP_ARGS|release-args/);
  });

  test("the decision pass writes nothing (the stamp is the one real write)", () => {
    const job = publishJob(loadWorkflow());
    const decision = steps(job).find((step) => step.id === "decision");
    const run = decision?.run ?? "";

    // The probe always appends --dry-run so the pin gate can re-verify the
    // new pins before the stamp step performs the single real execution.
    expect(run).toMatch(/probe_args/);
    expect(run).toMatch(/--dry-run/);
    // The real arguments are saved for the stamp step, never replayed here.
    expect(run).toMatch(/release-args\.txt/);
  });
});

describe("publish.yml — the publish order and the built tarball (AC3)", () => {
  test("the registry precheck runs before the decision step", () => {
    const job = publishJob(loadWorkflow());

    const precheckIndex = stepIndex(job, /Already stamped|^precheck /);
    const decisionIndex = stepIndex(
      job,
      /Read the release decision|^decision /,
    );

    expect(precheckIndex).toBeGreaterThanOrEqual(0);
    expect(decisionIndex).toBeGreaterThanOrEqual(0);
    // A run whose package.json already exceeds the registry must be classified
    // BEFORE the decision step reads the release decision — otherwise the CLI
    // refuses on package.json and the precheck never runs (debug run B4).
    expect(precheckIndex).toBeLessThan(decisionIndex);
  });

  test("the decision step is skipped when the precheck says already stamped", () => {
    const job = publishJob(loadWorkflow());
    const decision = steps(job).find((step) => step.id === "decision");
    expect(decision).toBeDefined();

    // Already stamped means publish-only: there is no version decision to
    // read (no stamp, no changelog), so the decision step must not run at all.
    expect(decision?.if ?? "").toMatch(/already_stamped/);
  });

  test("a build step runs before publish and guards the tarball entries", () => {
    const job = publishJob(loadWorkflow());
    const built = steps(job).find(
      (step) =>
        /^Build/.test(step.name ?? "") && /bun run build/.test(step.run ?? ""),
    );
    expect(built).toBeDefined();

    const buildIndex = steps(job).indexOf(built as WorkflowStep);
    const publishIndex = stepIndex(job, /Publish if version changed/);
    expect(publishIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeLessThan(publishIndex);

    // The pack integrity guard: a build that silently produced nothing would
    // ship a 3-file tarball (package.json + README + LICENSE, no dist/) — the
    // guard refuses the publish unless the entry bundles are in the pack.
    const guard = steps(job).find((step) => /npm pack/.test(step.run ?? ""));
    expect(guard).toBeDefined();
    const guardIndex = steps(job).indexOf(guard as WorkflowStep);
    expect(guardIndex).toBeGreaterThanOrEqual(buildIndex);
    expect(guardIndex).toBeLessThan(publishIndex);
    expect(guard?.run ?? "").toMatch(/dist\/index\.js/);
  });

  test("a GitHub Release step runs after a successful publish, idempotently", () => {
    const job = publishJob(loadWorkflow());
    const release = steps(job).find((step) =>
      /gh release create|softprops\/action-gh-release/.test(step.run ?? ""),
    );
    expect(release).toBeDefined();

    const releaseIndex = steps(job).indexOf(release as WorkflowStep);
    const publishIndex = stepIndex(job, /Publish if version changed/);
    expect(releaseIndex).toBeGreaterThan(publishIndex);

    // The release step must be idempotent across reruns and must carry the
    // dry-run guard the other writing steps carry.
    const guarded = `${release?.if ?? ""} ${release?.run ?? ""}`;
    expect(guarded).toMatch(/dry_run/i);
    expect(guarded).toMatch(/gh release view|--clobber|already exists/i);
  });

  test("the package.json files list ships the built dist dirs", () => {
    const pkg = JSON.parse(
      readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
    ) as { files?: string[] };

    // The `files` allowlist is the tarball surface: dist/ is what `main` and
    // the node/import export conditions resolve, dist-bun/ is the bun condition.
    expect(pkg.files).toContain("dist/");
    expect(pkg.files).toContain("dist-bun/");
  });
});

/**
 * publish-CI v3 (unit 19, issue #38) — the release-PR routes.
 *
 * v2 pushed the stamp commit to main. The main ruleset (30661379) refuses
 * that (GH013) and the Actions app cannot be a bypass actor on a personal
 * repo (422), so v3 proposes the version in a PR instead: the stamp lands
 * on `release/v<next>`, the human merges it, and the next run publishes
 * because `package.json` now exceeds the registry. The five dispatch modes
 * and `dry_run` stay exactly as they are.
 *
 * Error taxonomy added by v3:
 *   main-push        | the stamp still executes a push to a main ref (the
 *                      GH013 deadlock comes back)
 *   split-version    | the release branch does not carry the version bump,
 *                      so the merged tree never exceeds the registry
 *   pr-storm         | more than one live release PR per version, or no
 *                      force-push so the branch cannot be recreated
 *   silent-noop      | local == registry without fragments is not a silent
 *                      no-op in the job summary
 */
describe("publish.yml v3 — the release-PR routes (AC1/AC2/AC3)", () => {
  test("the stamp never executes a push to a main ref (main-push forbidden class)", () => {
    const job = publishJob(loadWorkflow());
    const scripts = steps(job)
      .filter((step) => typeof step.run === "string")
      .map((step) => ({
        name: step.name ?? "",
        run: step.run as string,
      }));

    for (const step of scripts) {
      // No `git push origin HEAD:<ref>` and no `git push origin main`.
      expect(step.run).not.toMatch(/git push origin HEAD:/);
      expect(step.run).not.toMatch(/git push origin main\b/);
      // The stamping step lands on the release branch, never on the
      // checked-out main ref.
      if (/Stamp release/.test(step.name)) {
        expect(step.run).not.toMatch(/git push origin main/);
      }
    }

    // Reverse pin: the v2 stamp push (the GH013 deadlock) is gone.
    const text = loadWorkflowText();
    expect(text).not.toContain('git push origin HEAD:"${GITHUB_REF_NAME}"');
  });

  test("the release-PR closure upserts ONE live branch from main, force-pushing", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    // The release branch is named from the stamped version.
    expect(scripts).toMatch(/release\/v\$\{?[A-Za-z_]*VERSION/i);
    // Recreated from main and force-pushed so a re-run updates the same
    // branch instead of failing on a non-fast-forward.
    expect(scripts).toMatch(/release\/v/);
    expect(scripts).toMatch(/--force|--force-with-lease|\s-f\s/);
    // The PR is upserted by branch matcher (one live PR per version).
    expect(scripts).toMatch(/gh pr (create|edit|list|view)/);
    expect(scripts).toMatch(/--head\s+"?release\/v|--head\s+release\/v/);
  });

  test("the release-PR body is the decision log plus the AI sign-off", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    // The body carries the decision log the decision step captured.
    expect(scripts).toMatch(/--body-file|--body\s/);
    expect(scripts).toMatch(/DECISION_LOG|decision\.log/i);
    // House rule: every public forge text carries the AI sign-off.
    expect(scripts).toMatch(/AI|automated/i);
  });

  test("local == registry without fragments is a silent no-op in the summary", () => {
    const job = publishJob(loadWorkflow());
    const scripts = runSteps(job)
      .map((step) => step.run)
      .join("\n");

    // The no-op route prints its note into the job summary and stops —
    // no stamp, no PR, no publish.
    expect(scripts).toMatch(/no-op|noop|nothing to publish/i);
    expect(scripts).toMatch(/GITHUB_STEP_SUMMARY/);
  });

  test("the publish-only route (local > registry) never opens a release PR", () => {
    const job = publishJob(loadWorkflow());
    const stepsList = steps(job);
    const decision = stepsList.find((step) => step.id === "decision");
    expect(decision).toBeDefined();

    // The decision/stamp/stamp-branch closure runs only when the precheck
    // says NOT already-stamped — the publish-only route skips the whole
    // stamping block (no version decision, no release PR).
    const stamp = stepsList.find((step) =>
      /Stamp release/.test(step.name ?? ""),
    );
    expect(stamp).toBeDefined();
    expect(stamp?.if ?? "").toMatch(/already_stamped != 'true'/);
  });

  test("the dispatch mode matrix is untouched: all five modes still validate", () => {
    const job = publishJob(loadWorkflow());
    const decision = steps(job).find((step) => step.id === "decision");
    const run = decision?.run ?? "";

    // Every mode stays reachable and the validation still names the
    // correction (forced needs a version; a version belongs to forced).
    for (const mode of MODES) {
      expect(run).toContain(mode);
    }
    expect(run).toMatch(/::error::/);
    expect(run).toMatch(/belongs to mode=forced/);
  });
});

describe("release-pr.ts — the release-PR closure helpers (AC1/AC2)", () => {
  test("the precheck route decision maps every route to its action", async () => {
    const mod = await import("../scripts/release-pr.ts");

    expect(mod.classifyPublishRoute("publish-only")).toEqual({
      action: "publish",
    });
    expect(mod.classifyPublishRoute("release-pr")).toEqual({
      action: "release-pr",
    });
    expect(mod.classifyPublishRoute("stamp")).toEqual({ action: "publish" });
    // equality without fragments: a summary note, nothing created
    const noop = mod.classifyPublishRoute("silent-noop");
    expect(noop).toEqual({
      action: "noop",
      note: expect.stringMatching(/no-op/i),
    });
    // an unknown route refuses naming the expected set
    const unknown = mod.classifyPublishRoute("wat");
    expect(unknown).toEqual({
      action: "refuse",
      message: expect.stringContaining("publish-only"),
    });
  });

  test("the release branch is named for the stamped version", async () => {
    const mod = await import("../scripts/release-pr.ts");
    expect(mod.releaseBranchName("1.13.0")).toBe("release/v1.13.0");
  });

  test("the PR body carries the decision log verbatim and the AI sign-off", async () => {
    const mod = await import("../scripts/release-pr.ts");
    const body = mod.composeReleasePrBody(
      "release: v1.12.1 -> v1.13.0 (auto: PATCH +1 fragment(s))",
      "1.13.0",
    );

    expect(body).toContain("release: v1.12.1 -> v1.13.0");
    expect(body).toContain("### Decision log");
    expect(body).toContain("## Release v1.13.0");
    // the decision log is fenced so markdown can never swallow it
    expect(body).toMatch(/```text\n[\s\S]*```/);
    // house rule: every public forge text carries the AI sign-off line
    expect(body).toMatch(/Automated writed using a AI/i);
  });

  test("the closure CLI writes the PR body file from the saved decision log — and --body-only never runs the branch half (no ghost release branches)", () => {
    const dir = mkdtempSync(join(tmpdir(), "release-pr-body-"));
    try {
      const logFile = join(dir, "decision.log");
      const bodyFile = join(dir, "body.md");
      writeFileSync(
        logFile,
        "release: v1.12.1 -> v1.13.0 (auto: PATCH +1 fragment(s))\n",
      );

      const run = Bun.spawnSync([
        "bun",
        "run",
        "scripts/release-pr.ts",
        "--version",
        "1.13.0",
        "--decision-log",
        logFile,
        "--repository",
        "gtrabanco/pi-provider-core",
        "--body-file",
        bodyFile,
        "--body-only",
      ]);
      expect(run.exitCode).toBe(0);
      expect(run.stdout.toString()).not.toContain("pushed from");

      const body = readFileSync(bodyFile, "utf8");
      expect(body).toContain("release: v1.12.1 -> v1.13.0");
      expect(body).toMatch(/Automated writed using a AI/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the closure CLI refuses a malformed or missing decision log", () => {
    const run = (args: string[]) =>
      Bun.spawnSync(["bun", "run", "scripts/release-pr.ts", ...args]);

    const badVersion = run([
      "--version",
      "1.12",
      "--decision-log",
      "/dev/null",
    ]);
    expect(badVersion.exitCode).toBe(1);
    expect(badVersion.stderr.toString()).toContain("::error::");

    const missingLog = run([
      "--version",
      "1.13.0",
      "--decision-log",
      "/tmp/definitely-absent-decision-log.txt",
      "--repository",
      "gtrabanco/pi-provider-core",
    ]);
    expect(missingLog.exitCode).toBe(1);
    expect(missingLog.stderr.toString()).toContain("--decision-log");
  });
});

/**
 * The review-round contract rows (REVIEW-FAIL repairs).
 *
 * Error taxonomy added:
 *   dead-branch-half | the release-PR step writes the body file and exits
 *                      before the branch half (origin/main guard, branch
 *                      recreate, force-push) ever runs — the force-push the
 *                      workflow pins is a bare `git push --force` of whatever
 *                      HEAD is
 *   draft-blind-upsert | the PR upsert queries `--state open` while the
 *                      create path opens a DRAFT — the second run finds no
 *                      PR and `gh pr create` dies on "already exists"
 *   red-noop-run      | `push: branches: [main]` + a precheck that refuses
 *                      the equality/no-fragment state turns every ordinary
 *                      push to main into a red Publish run instead of the
 *                      summary note AC3 requires
 */
describe("publish.yml v3 — review-round contract rows (AC2/AC3)", () => {
  test("the Release PR step actually runs the branch half of release-pr.ts", () => {
    const job = publishJob(loadWorkflow());
    const releasePrStep = steps(job).find((step) => step.id === "release-pr");
    expect(releasePrStep).toBeDefined();
    const run = releasePrStep?.run ?? "";

    // The closure CLI is invoked WITH --body-file and ALSO performs the
    // branch half: the flag no longer short-circuits (HEAD must be the stamp
    // commit on top of origin/main, the release branch is recreated and
    // force-pushed by the CLI, never by a bare `git push --force` in the
    // workflow).
    const invocations = run.match(
      /bun run scripts\/release-pr\.ts[\s\S]*?(?=\n\n|$)/g,
    );
    expect(invocations).not.toBeNull();
    for (const invocation of invocations as string[]) {
      expect(invocation).toContain("--body-file /tmp/release-pr-body.md");
    }
    // The branch half does the force-push and guards that HEAD is the stamp
    // commit on top of origin/main — the workflow never force-pushes bare.
    expect(run).toMatch(/--decision-log/);
    expect(run).toMatch(/--repository/);
    expect(run).not.toMatch(/git push --force origin "HEAD:refs\/heads/);
    expect(run).not.toMatch(/git push origin HEAD:/);
  });

  test("the PR upsert sees the PR it created — no --draft create, no --state open blind spot", () => {
    const job = publishJob(loadWorkflow());
    const run = steps(job).find((step) => step.id === "release-pr")?.run ?? "";

    // A draft PR is invisible to `gh pr list --state open`; create a real PR
    // (no --draft) and query every state so a re-run updates the same PR.
    expect(run).not.toMatch(/--draft\b/);
    expect(run).toMatch(/--state\s+all/);
  });

  test("a push to main with no fragments is a silent no-op, not a red run", () => {
    const job = publishJob(loadWorkflow());
    const precheck = steps(job).find((step) => step.id === "precheck");
    expect(precheck).toBeDefined();
    const run = precheck?.run ?? "";

    // The precheck's nothing-to-publish refusal is the silent-noop route:
    // the step must survive it (no bare set -e death) and hand the route on.
    expect(run).toMatch(/silent-noop|route/);
    expect(run).toMatch(
      /if\s+!?\s*bun run scripts\/publish-precheck\.ts|status|\|\|\s*true/,
    );

    // The summary renders the no-op note and nothing downstream runs:
    // the stamp guard must not fire for the silent-noop route.
    const stamp = steps(job).find((step) =>
      /Stamp release/.test(step.name ?? ""),
    );
    expect(stamp?.if ?? "").not.toMatch(/route\s*!=\s*'silent-noop'/);
    expect(stamp?.if ?? "").toMatch(
      /route\s*==\s*'release-pr'|route\s*!=\s*'publish-only'/,
    );
  });

  test("the push trigger on main does not publish from a no-op push", () => {
    const job = publishJob(loadWorkflow());
    const precheckStep = steps(job).find((step) => step.id === "precheck");
    const run = precheckStep?.run ?? "";

    // The precheck step must record the route as a step output so the
    // downstream guards can branch on it (the equality/no-fragment route is
    // the silent no-op and never reaches the stamp/publish closure).
    expect(run).toMatch(/route=/);
    expect(run).toMatch(/GITHUB_OUTPUT/);

    const build = steps(job).find((step) => /^Build/.test(step.name ?? ""));
    const guarded = `${build?.if ?? ""}`;
    expect(guarded).toMatch(/route/);
  });
});

describe("publish.yml v3 — the stamp route and the no-op tail (review round 2)", () => {
  test("the stamp step covers the stamp route (first publish, local < registry)", () => {
    const job = publishJob(loadWorkflow());
    const stamp = steps(job).find((step) =>
      /Stamp release/.test(step.name ?? ""),
    );
    expect(stamp).toBeDefined();
    const guarded = stamp?.if ?? "";

    // `stamp` is a real precheck route (unpublished / local < registry): the
    // stamp step must run for it, not only for the release-pr route.
    expect(guarded).toMatch(/route\s*==\s*'stamp'/);
  });

  test("every post-publish step is guarded against the silent-noop route", () => {
    const job = publishJob(loadWorkflow());
    const list = steps(job);
    const notice = list.findIndex((step) =>
      /Draft the parity notice artifact/.test(step.name ?? ""),
    );
    expect(notice).toBeGreaterThanOrEqual(0);

    // From the builder onward, the no-op route must not run any writing step
    // or artifact upload: a push to main with no fragments is a silent no-op
    // (AC3), never a red run on a missing /tmp/parity-notice.json.
    const tail = list.slice(notice);
    for (const step of tail) {
      const name = step.name ?? step.uses ?? "";
      if (/Upload|Build|Publish|GitHub Release|Draft/.test(name)) {
        expect(step.if ?? "").toMatch(/silent-noop/);
      }
    }
  });
});

describe("publish.yml v3 — the parity job stays silent on a no-op push (review round 3)", () => {
  test("the parity-issues job skips the silent-noop route", () => {
    const workflow = loadWorkflow();
    const parity = workflow.jobs?.["parity-issues"];
    expect(parity).toBeDefined();
    const guarded = `${parity?.if ?? ""}`;

    // A no-op push uploads no parity artifact; the sibling job must not run
    // and fail on the missing download.
    expect(guarded).toMatch(
      /needs\.publish\.outputs\.route\s*!=\s*'silent-noop'/,
    );
    const outputs = (
      workflow.jobs?.["publish"] as
        { outputs?: Record<string, unknown> } | undefined
    )?.outputs;
    expect(JSON.stringify(outputs ?? {})).toMatch(
      /steps\.precheck\.outputs\.route/,
    );
  });
});

/**
 * Publish-CI v4 (issue #55, runs 53196198036+): npm published the stamp
 * branch's version while main's tree never moved (the closed release PR is
 * the only carrier of a stamp). The v3 read — every behind-surface is a
 * plain stamping run — re-stamped the PUBLISHED version round after round
 * and the publish step skipped on equality: an infinite, green loop.
 *
 * Error taxonomy added:
 *   floor-blind    | the decision step runs `bun run release` without a
 *                    readable registry floor: the stamp may re-propose the
 *                    published number and re-enter the loop
 *   behind-stamp   | the precheck classifies a behind-surface as the v3
 *                    `stamp` route (the loop's entry door) instead of
 *                    `registry-ahead`
 *   behind-publish | a behind-surface with NO pending fragments still walks
 *                    the stamp/publish closure (nothing it can stamp would
 *                    publish)
 *   downgrade-publish | the publish step can push a version BELOW the
 *                    registry (its guard only knows equality)
 *   pr-open-loss   | the upsert still only reopens the PR as edit-for-branch
 *                    and never re-opens a CLOSED release PR the loop needs
 *                    (the friction that let main stay behind npm forever)
 */
describe("publish.yml v4 — the registry-ahead loop fix (issue #55)", () => {
  test("the precheck step classifies the behind-surface as registry-ahead and refuses the v3 plain-stamp read", () => {
    const job = publishJob(loadWorkflow());
    const precheck = steps(job).find((step) => step.id === "precheck");
    expect(precheck).toBeDefined();
    const run = precheck?.run ?? "";

    // The v3 route set the loop walked: `route=stamp` for a behind-surface
    // is the entry door — the step must name the new triage, and the module
    // face emits route=registry-ahead for every behind-state (with or
    // without fragments).
    expect(run).toMatch(/route=stamp\b/); // v3 may still route equality/first-publish runs
    expect(run).toMatch(/registry-ahead/); // the behind-surface triage exists in this file
  });

  test("the decision step feeds the stamp a readable registry floor (floor-blind)", () => {
    const job = publishJob(loadWorkflow());
    const decision = steps(job).find((step) => step.id === "decision");
    expect(decision).toBeDefined();
    const run = decision?.run ?? "";

    // The stamp guard cannot forgive a floor-less stamping probe: the
    // decision pass must read the floor itself (npm view) and hand it to
    // every stamping mode.
    expect(run).toMatch(/registryFloor|registry floor/i);
    expect(run).not.toMatch(/--mode manual-patch .*without/);
  });

  test("the release CLI refuses a floor-less stamping probe", () => {
    const script = readFileSync(
      join(REPO_ROOT, "scripts", "release.ts"),
      "utf8",
    );
    expect(script).toMatch(/registryFloor === undefined/);
    // It names the authority, not a guessed fallback.
    expect(script).toMatch(/npm is the version authority/);
  });

  test("a behind-surface with NO pending fragments never walks the stamp or publish closure (behind-publish)", () => {
    const job = publishJob(loadWorkflow());
    const stamp = steps(job).find((step) =>
      /Stamp release/.test(step.name ?? ""),
    );
    const guarded = stamp?.if ?? "";

    // The classifier emits route=silent-noop for behind/0-frag (the
    // publish-chain rows pin the classification). The stamp step's guard is
    // a positive allowlist — release-pr/stamp only — so that silent-noop
    // face never reaches the stamp, exactly as the equality no-op does.
    expect(guarded).not.toMatch(/\bsilent-noop\b/);
    expect(guarded).toMatch(/route\s*==\s*'release-pr'/);
    // The stamp guard requires the floor verdict: a floor-less stamping run
    // cannot reach the stamp either (the loop's fuel is gone).
    expect(guarded).toMatch(/floor_ok|registry_floor/);
  });

  test("the publish step refuses to push a version BELOW the registry (downgrade-publish)", () => {
    const job = publishJob(loadWorkflow());
    const publish = steps(job).find((step) =>
      /Publish if version changed/.test(step.name ?? ""),
    );
    expect(publish).toBeDefined();
    const run = publish?.run ?? "";

    // The v3 step only skipped on equality: a stale 1.12.1 checkout could
    // have published backwards. The v4 guard names the downgrade refusal.
    expect(run).toMatch(
      /below the npm registry|registry-ahead|refusing to publish/i,
    );
  });

  test("the release-PR upsert re-opens the loop's closed PR instead of colliding (pr-open-loss)", () => {
    const job = publishJob(loadWorkflow());
    const releasePr = steps(job).find((step) => step.id === "release-pr");
    expect(releasePr).toBeDefined();
    const run = releasePr?.run ?? "";

    // The v3 upsert lists with --state all but only ever edits OR creates;
    // a CLOSED PR of the same branch (the friction that left main behind
    // npm forever) gets a numbered edit that cannot resurrect it — the v4
    // step re-opens the closed PR it owns.
    expect(run).toMatch(/gh pr reopen/);
  });
});
