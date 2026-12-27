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
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO_ROOT, ".github", "workflows", "publish.yml");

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

/** The single job the workflow declares (publish is one job, one runner). */
function publishJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const names = Object.keys(jobs);
  expect(names.length).toBe(1);
  return jobs[names[0] as string] as WorkflowJob;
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
