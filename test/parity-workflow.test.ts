/**
 * `parity-check.yml` — the daily parity guard's artifact handoff.
 *
 * The check job writes its JSON verdict and the text report to /tmp and
 * uploads both as the `parity-report` artifact. The issue job runs on a
 * different runner, downloads that artifact and reads the two files. The
 * artifact extraction directory and the paths the github-script reads must
 * agree; reading `/tmp/...` from a default-workspace extraction fails with
 * ENOENT and loses the daily parity signal.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(
  REPO_ROOT,
  ".github",
  "workflows",
  "parity-check.yml",
);

interface WorkflowStep {
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
}

interface WorkflowJob {
  readonly needs?: string | string[];
  readonly steps?: WorkflowStep[];
}

interface Workflow {
  readonly jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(): Workflow {
  return Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as Workflow;
}

function stepWith(job: WorkflowJob, fragment: string): WorkflowStep {
  const step = (job.steps ?? []).find(
    (candidate) =>
      typeof candidate.uses === "string" && candidate.uses.includes(fragment),
  );
  expect(step).toBeDefined();
  return step as WorkflowStep;
}

describe("parity-check.yml — artifact handoff between check and issue jobs", () => {
  test("the issue job downloads the parity report into a declared directory", () => {
    const workflow = loadWorkflow();
    const issue = workflow.jobs?.issue;
    expect(issue).toBeDefined();
    expect(issue?.needs).toBe("check");

    const download = stepWith(
      issue as WorkflowJob,
      "actions/download-artifact",
    );
    expect(download.with?.name).toBe("parity-report");
    expect(typeof download.with?.path).toBe("string");
    expect(String(download.with?.path).trim().length).toBeGreaterThan(0);
  });

  test("the issue script reads the report files from the extraction directory", () => {
    const workflow = loadWorkflow();
    const issue = workflow.jobs?.issue as WorkflowJob;
    const download = stepWith(issue, "actions/download-artifact");
    const extractDir = String(download.with?.path ?? "").replace(/\/+$/, "");
    expect(extractDir.length).toBeGreaterThan(0);

    const scriptStep = (issue.steps ?? []).find(
      (candidate) =>
        typeof candidate.uses === "string" &&
        candidate.uses.includes("actions/github-script"),
    );
    expect(scriptStep).toBeDefined();
    const script = String(scriptStep?.with?.script ?? "");

    const reads = [
      ...script.matchAll(/readFileSync\(\s*['"`]([^'"`]+)['"`]/g),
    ].map((match) => match[1] ?? "");
    expect(reads.length).toBeGreaterThan(0);
    for (const read of reads) {
      expect(read.startsWith(`${extractDir}/`)).toBe(true);
    }
  });
});
