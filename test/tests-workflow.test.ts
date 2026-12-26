/**
 * The on-demand full gate workflow (unit 13, P14 / AC10) — the two-speed
 * policy's CI half: `.github/workflows/tests.yml` runs the whole gate
 * (`bun run check` + the documentary sweeps) ONLY when asked, never on the
 * ordinary push/pull_request automation, so a pull request costs zero CI
 * minutes until someone labels it `ci:full` or dispatches it by hand.
 *
 * Chain paths this suite covers:
 *   ci.trigger     → the `on:` block — `pull_request` with `labeled` as the
 *                    only type, `workflow_dispatch` with a `pr` input; there
 *                    is no `push` trigger and no unattended `synchronize`
 *   ci.guard       → the job-level `if:` — a labelled run only proceeds when
 *                    the applied label is the activation label, and a
 *                    dispatch run only when the `pr` input is non-empty
 *   ci.gate        → the full gate steps — checkout, bun setup, frozen
 *                    install, `bun run check`, `bun run tools/doc-sweeps.ts`
 *   ci.concurrency → per-PR concurrency group with `cancel-in-progress: true`
 *                    — the refresh path: a re-label or re-dispatch cancels the
 *                    in-flight run for the same PR
 *   ci.docs        → the workflow file documents its own refresh semantics and
 *                    new-push behavior (the AC10 clause that keeps the
 *                    on-demand design from being a silent no-run policy)
 *
 * Error taxonomy declared:
 *   missing-trigger      | no pull_request `labeled` event, or no
 *                          workflow_dispatch `pr` input → the gate cannot be
 *                          asked for at all
 *   unattended-run       | a `push` trigger or an unrestrained `pull_request`
 *                          type would run the full gate on every push
 *   unguarded-job        | the job runs on any labelled event regardless of
 *                          which label was applied
 *   missing-gate-step    | the full gate is not `bun run check` plus the
 *                          documentary sweeps script
 *   missing-concurrency  | no per-PR group, or `cancel-in-progress` off → a
 *                          refresh stacks runs instead of cancelling the old
 *   undocumented-semantics | the file does not state the refresh path and the
 *                          new-push behavior
 *
 * The workflow is parsed as YAML with Bun's own parser and every assertion
 * reads the parser's output, not the file's text (the text is read only for
 * the documentation rows). No network, no forge, no checkout: the contract is
 * the file the repository ships.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO_ROOT, ".github", "workflows", "tests.yml");
const ACTIVATION_LABEL = "ci:full";

interface WorkflowInput {
  readonly required?: boolean;
  readonly type?: string;
  readonly description?: string;
}

interface WorkflowStep {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, unknown>;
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
  readonly concurrency?: string | Record<string, unknown>;
  readonly jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(): Workflow {
  return Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as Workflow;
}

function loadWorkflowText(): string {
  return readFileSync(WORKFLOW_PATH, "utf8");
}

/** The single job the workflow declares (the gate is one job, one runner). */
function gateJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const names = Object.keys(jobs);
  expect(names.length).toBe(1);
  return jobs[names[0] as string] as WorkflowJob;
}

/** `uses:` of every step, flattened — the actions the job calls. */
function usesList(job: WorkflowJob): string[] {
  return (job.steps ?? [])
    .map((step) => step.uses)
    .filter((use): use is string => typeof use === "string");
}

/** The `run:` scripts of every step, joined — the commands the job runs. */
function runScripts(job: WorkflowJob): string[] {
  return (job.steps ?? [])
    .map((step) => step.run)
    .filter((script): script is string => typeof script === "string");
}

describe("tests.yml — the on-demand full gate (AC10)", () => {
  test("the workflow file exists and parses", () => {
    const workflow = loadWorkflow();
    expect(workflow.name).toBe("Tests");
    expect(workflow.jobs).toBeDefined();
  });

  test("the gate job carries the `Full gate` name the branch protection selects", () => {
    // The owner's branch-protection rule (SPEC adoption checklist step 2)
    // selects the check by this name: renaming the job silently drops the
    // required check, so the contract pins both the key and the name.
    const workflow = loadWorkflow();
    const jobs = workflow.jobs ?? {};
    expect(Object.keys(jobs)).toEqual(["gate"]);
    expect(jobs.gate?.name).toBe("Full gate");
  });

  test("pull_request fires on the `labeled` type only — no push trigger", () => {
    const workflow = loadWorkflow();
    const on = workflow.on ?? {};

    expect(on.push).toBeUndefined();
    expect(on.pull_request).toBeDefined();

    const pullRequest = on.pull_request as {
      types?: string[];
      branches?: string[];
    };
    expect(pullRequest.types).toEqual(["labeled"]);
  });

  test("workflow_dispatch takes a `pr` input (manual trigger, pr-scoped)", () => {
    const workflow = loadWorkflow();
    const dispatch = (workflow.on ?? {}).workflow_dispatch as
      { inputs?: Record<string, WorkflowInput> } | undefined;

    expect(dispatch).toBeDefined();
    const pr = dispatch?.inputs?.pr;
    expect(pr).toBeDefined();
    expect(pr?.required).toBe(true);
    expect(pr?.type).toBe("string");
  });

  test("the job is gated on the activation label or a dispatch pr input", () => {
    const workflow = loadWorkflow();
    const job = gateJob(workflow);
    const condition = job.if ?? "";

    // A labelled run proceeds only when the applied label is ci:full.
    expect(condition).toContain("github.event.label.name");
    expect(condition).toContain(ACTIVATION_LABEL);
    // A dispatch run proceeds only when a pr input was supplied.
    expect(condition).toContain("github.event_name == 'workflow_dispatch'");
    expect(condition).toContain("inputs.pr != ''");
    // The two branches are an OR: either trigger asks for the gate.
    expect(condition).toContain("||");
  });

  test("the label condition names the event it reads, never a bare label test", () => {
    const workflow = loadWorkflow();
    const condition = gateJob(workflow).if ?? "";
    // `labels` is an array on the event; the guard reads the applied label.
    expect(condition).toContain("github.event.action == 'labeled'");
  });

  test("the job runs the full gate — check + documentary sweeps, no --changed", () => {
    const workflow = loadWorkflow();
    const job = gateJob(workflow);
    const scripts = runScripts(job).join("\n");

    expect(scripts).toContain("bun run check");
    expect(scripts).toContain("bun run tools/doc-sweeps.ts");
    // The full gate never narrows to changed files: that is the hook's job.
    expect(scripts).not.toContain("--changed");
    // Coverage rides inside `bun run check` (bun test + coverage-gate + typecheck).
    expect(scripts).not.toContain("bun test --coverage");
  });

  test("the environment is installed frozen and pinned to the repo's bun", () => {
    const workflow = loadWorkflow();
    const uses = usesList(gateJob(workflow));

    expect(uses.some((use) => use.startsWith("actions/checkout@"))).toBe(true);
    expect(uses.some((use) => use.startsWith("oven-sh/setup-bun@"))).toBe(true);

    const scripts = runScripts(gateJob(workflow)).join("\n");
    expect(scripts).toContain("bun install --frozen-lockfile");
  });

  test("concurrency is per-PR and cancels the in-flight run on refresh", () => {
    const workflow = loadWorkflow();
    const concurrency = workflow.concurrency;
    expect(concurrency).toBeDefined();

    const group =
      typeof concurrency === "string"
        ? concurrency
        : String((concurrency as Record<string, unknown>).group ?? "");
    const cancel =
      typeof concurrency === "string"
        ? "false"
        : String(
            (concurrency as Record<string, unknown>)["cancel-in-progress"],
          );

    expect(group).toContain("inputs.pr");
    expect(group).toContain("pull_request.number");
    expect(cancel).toBe("true");
  });

  test("the workflow documents its refresh semantics and new-push behavior", () => {
    const text = loadWorkflowText();

    expect(text).toContain(ACTIVATION_LABEL);
    expect(text).toContain("workflow_dispatch");
    // Refresh semantics: remove and re-add the label, or re-run/re-dispatch.
    expect(text.toLowerCase()).toContain("re-add");
    expect(text.toLowerCase()).toContain("re-run");
    // New-push behavior: a later push does not re-trigger the gate.
    expect(text.toLowerCase()).toContain("new push");
  });

  test("the gate never fires on an ordinary labelled event with another label", () => {
    const workflow = loadWorkflow();
    const job = gateJob(workflow);
    const condition = job.if ?? "";
    // The label test is an equality on the activation label, not `contains`.
    expect(condition).not.toContain("contains(github.event.label.name");
    expect(condition).toMatch(
      /github\.event\.label\.name\s*==\s*['"]ci:full['"]/,
    );
  });

  test("the workflow declares read-only permissions (no write surface)", () => {
    const workflow = loadWorkflow();
    const permissions = workflow.permissions as
      { contents?: string } | undefined;
    expect(permissions?.contents).toBe("read");
  });
});
