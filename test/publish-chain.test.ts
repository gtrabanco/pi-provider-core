/**
 * Publish chain — the guards that keep a release from publishing half-way
 * and the parity-issue wiring (units 15/17 + run 52172433277).
 *
 * Run 52172433277 failed AFTER the unit-17 fixes: the stamp step's guard
 * compared the precheck's STRING output against a bare boolean literal —
 * `steps.precheck.outputs.already_stamped != true`. GitHub Actions performs
 * loose equality with number coercion: the string "true" parses as NaN, so
 * the guard always forgave the comparison and the stamp ran without the
 * decision file the skipped decision step never wrote. This file pins the
 * quoting rule for every step-output comparison and the full chain a
 * dispatch must walk: precheck → decision → build → publish → GitHub
 * Release → parity notice artifact → parity poster issues.
 *
 * Error taxonomy declared:
 *   unquoted-condition  | a step-output comparison against a bare true/false
 *                         literal — outputs are strings; loose equality
 *                         coerces "true" to NaN and the guard forgives
 *   unguarded-write     | a step that can push/publish/post lacks the
 *                         dry_run guard (a dry run would write something)
 *   broken-issue-chain  | the notice artifact, the upload and the poster do
 *                         not agree on one file path, or the poster runs
 *                         without both tokens it needs
 *   silent-tracking-mix | the tracking issues could travel over the provider
 *                         PAT (FAMILY_TOKEN) instead of this repo's token
 *   equality-deadlock   | local == registry aborts the job before the
 *                         decision step can consume pending fragments —
 *                         a stamping run STARTS at local == registry with
 *                         fragments on disk, so the abort deadlocks every
 *                         stamping mode (run 52216067764)
 *   opaque-route        | the precheck's stdout face stays a bare boolean so
 *                         the workflow cannot name the v3 route (release PR,
 *                         publish-only, silent no-op) from machine output
 *   archive-delete      | a stamp or script deletes a version from the
 *                         append-only delivered archive
 *   tag-only-notes      | (see test/release-notes.test.ts)
 *   pack-omit           | the npm tarball's `files` allowlist omits a shipped
 *                         record (CHANGELOG.md)
 *
 * The workflow is parsed as YAML with Bun's own parser; the parity checks
 * read the scripts directly and drive `postNotices` against a stubbed
 * client — no network, no forge, no checkout.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  DEFAULT_TRACKING_REPO,
  postNotices,
  type GithubClient as ChainGithubClient,
} from "../scripts/parity-poster.ts";
import { classifyPublishState } from "../scripts/publish-precheck.ts";
import { DELIVERED_DIR } from "../scripts/release-changesets.ts";
import {
  buildNoticeArtifact,
  parseProviderRepos,
  trackingTitle,
  type ProviderRepoRow,
} from "../scripts/parity-notice.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO_ROOT, ".github", "workflows", "publish.yml");
const POSTER_PATH = join(REPO_ROOT, "scripts", "parity-poster.ts");
const REPOS_PATH = join(
  REPO_ROOT,
  "skills",
  "pi-parity-sync",
  "references",
  "PROVIDER_REPOS.md",
);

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
  readonly needs?: string | string[];
  readonly environment?: string | Record<string, unknown>;
  readonly permissions?: Record<string, unknown>;
  readonly steps?: WorkflowStep[];
}

interface Workflow {
  readonly name?: string;
  readonly on?: Record<string, unknown>;
  readonly permissions?: Record<string, unknown>;
  readonly concurrency?: Record<string, unknown>;
  readonly jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(): Workflow {
  return Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as Workflow;
}

/** The main publish job: decision/stamp/build/publish/release. */
function publishJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const job = jobs["publish"] as WorkflowJob | undefined;
  expect(job).toBeDefined();
  return job as WorkflowJob;
}

/** The parity-issues job: notices, environment-gated. */
function parityJob(workflow: Workflow): WorkflowJob {
  const jobs = workflow.jobs ?? {};
  const job = jobs["parity-issues"] as WorkflowJob | undefined;
  expect(job).toBeDefined();
  return job as WorkflowJob;
}

function steps(job: WorkflowJob): WorkflowStep[] {
  return job.steps ?? [];
}

function findStep(job: WorkflowJob, namePattern: RegExp): WorkflowStep {
  const step = steps(job).find((candidate) =>
    namePattern.test(candidate.name ?? ""),
  );
  expect(step).toBeDefined();
  return step as WorkflowStep;
}

/**
 * Every comparison of a STEP OUTPUT against a bare boolean literal, across
 * job and step conditions. Step outputs are ALWAYS strings, so the literal
 * must be quoted — unquoted triggers the NaN coercion that let the stamp
 * run on run 52172433277. `inputs.*` of boolean type are genuinely
 * booleans, so those comparisons are excluded on purpose.
 */
function unquotedOutputComparisons(
  workflow: Workflow,
): Array<{ where: string; condition: string }> {
  const offenders: Array<{ where: string; condition: string }> = [];
  // A bare literal on one side, a step output on the other.
  const term = "(?:steps\\.\\w+\\.outputs\\.\\w+)";
  const pattern = new RegExp(
    `${term}\\s*(?:!==|==|!=)\\s*(?:true|false)\\b|(?:true|false)\\b\\s*(?:!==|==|!=)\\s*${term}`,
  );

  for (const [jobName, job] of Object.entries(workflow.jobs ?? {})) {
    if (job?.if && pattern.test(job.if)) {
      offenders.push({ where: `job ${jobName}`, condition: job.if });
    }
    for (const step of job?.steps ?? []) {
      const where = `step ${step.name ?? step.id ?? "?"}`;
      if (step.if && pattern.test(step.if)) {
        offenders.push({ where, condition: step.if });
      }
    }
  }
  return offenders;
}

describe("publish.yml — step-output guards quote their literals", () => {
  test("no step output is ever compared against a bare true/false (run 52172433277's stamp guard)", () => {
    const workflow = loadWorkflow();
    expect(unquotedOutputComparisons(workflow)).toEqual([]);
  });

  test("the stamp step refuses to run when the precheck already stamped", () => {
    const job = publishJob(loadWorkflow());
    const stamp = findStep(job, /^Stamp release/);

    // The already-stamped term must be a STRING comparison — the precheck
    // writes "already_stamped=true" via GITHUB_OUTPUT, never a boolean.
    expect(stamp.if ?? "").toMatch(
      /steps\.precheck\.outputs\.already_stamped != 'true'/,
    );
  });

  test("the decision step and the pin gate also quote their output guards", () => {
    const job = publishJob(loadWorkflow());
    const decision = findStep(job, /Read the release decision/);
    const gate = findStep(job, /Gate the new pins/);

    expect(decision.if ?? "").toMatch(/already_stamped != 'true'/);
    expect(gate.if ?? "").toMatch(/line_moved == 'true'/);
  });
});

describe("publish.yml — every writing step carries the dry_run guard", () => {
  test("push, publish, release and poster steps never run on a dry run", () => {
    const workflow = loadWorkflow();
    const parityIf = parityJob(workflow).if ?? "";
    const guardedNames = [
      ...steps(publishJob(workflow)),
      ...steps(parityJob(workflow)),
    ]
      .map((step) => ({
        name: step.name ?? "",
        // The parity job's own if is the guard for every step it owns.
        guarded: `${parityIf} ${step.if ?? ""} ${step.run ?? step.uses ?? ""}`,
      }))
      .filter((step) => step.guarded.trim().length > 0);

    for (const writing of [
      /git commit/,
      /git push/,
      /npm[\w.@-]*\s+publish/,
      /gh release create/,
      /scripts\/parity-poster\.ts/,
      /upload-artifact/,
    ]) {
      const writers = guardedNames.filter((step) => writing.test(step.guarded));
      expect(writers.length, `steps matching ${writing}`).toBeGreaterThan(0);
      for (const step of writers) {
        expect(step.guarded).toMatch(/dry_run/i);
      }
    }
  });
});

describe("publish.yml — abuse hardening of the issues leg (anti-spam)", () => {
  test("the parity job only references the production environment, which must carry protection rules", () => {
    // The composition the secrets isolation relies on: only ONE job names
    // the environment, so only that job can touch FAMILY_TOKEN — and the
    // environment is the layer a maintainer cannot bypass without admin.
    const workflow = loadWorkflow();
    const envs = Object.values(workflow.jobs ?? {})
      .map((job) => job?.environment)
      .filter((environment) => environment !== undefined);
    expect(envs).toEqual(["parity-issues"]);
  });

  test("runs of the publish workflow never overlap (one in-flight release)", () => {
    // Two concurrent dispatches would double-post dedupable notices and
    // race the stamp; the group pins whole runs per ref, the later queues.
    const concurrency = loadWorkflow().concurrency as
      { group?: string; "cancel-in-progress"?: boolean } | undefined;
    expect(concurrency?.group).toMatch(/github\.ref/);
    expect(concurrency?.["cancel-in-progress"]).toBe(false);
  });

  test("the parity job refuses to run off protected refs (antipattern guard)", () => {
    // PROT pattern note: a pusher (non-admin) cannot dispatch into an env
    // with this guard plus deployment branch protection; the environment
    // must carry deployment_branch_policy=selected (configured owner-side).
    const parity = parityJob(loadWorkflow());
    // The repo only publishes from main: keep the notices bound to it too.
    expect(`${parity.if ?? ""}`).toMatch(/github\.ref == 'refs\/heads\/main'/);
  });

  test("a failed notice post still fails the run (no silent retries forever)", () => {
    // Spam vector the other way: a retry loop he can trigger. The poster
    // posts once per run — no workflow-level retry exists (searched).
    const parityText = JSON.stringify(parityJob(loadWorkflow()));
    expect(parityText).not.toContain("retry");
    expect(parityText).not.toContain("continue-on-error");
  });

  test("the dispatch-triggered workflow cannot run on a fork", () => {
    // Fork dispatches run with the fork's own zero secrets; the guard pins
    // the ore repo so a forged dispatch from a fork context is inert.
    const workflow = loadWorkflow();
    expect(publishJob(workflow).if).toMatch(
      /github\.repository == 'gtrabanco\/pi-provider-core'/,
    );
    expect(parityJob(workflow).if).toMatch(
      /github\.repository == 'gtrabanco\/pi-provider-core'/,
    );
  });
});

describe("publish.yml — the parity issue chain is wired to one artifact", () => {
  test("notice/upload (publish job) and poster (parity job) agree on THE artifact", () => {
    const workflow = loadWorkflow();
    const publish = publishJob(workflow);
    const parity = parityJob(workflow);
    const notice = findStep(publish, /Draft the parity notice artifact/);
    const upload = steps(publish).find(
      (step) => step.uses?.includes("upload-artifact") ?? false,
    );
    const download = steps(parity).find(
      (step) => step.uses?.includes("download-artifact") ?? false,
    );
    const poster = findStep(parity, /Post the parity notices/);

    // One artifact name end to end; upload and download attach '/tmp' so
    // the poster reads the same file path the draft wrote.
    expect(notice.run ?? "").toMatch(/--out\s+\/tmp\/parity-notice\.json/);
    expect((upload?.with?.path as string | undefined) ?? "").toBe(
      "/tmp/parity-notice.json",
    );
    expect((upload?.with?.name as string | undefined) ?? "").toBe(
      "parity-notice",
    );
    expect((download?.with?.name as string | undefined) ?? "").toBe(
      "parity-notice",
    );
    expect((download?.with?.path as string | undefined) ?? "").toBe("/tmp");
    expect(poster.run ?? "").toMatch(/--artifact\s+\/tmp\/parity-notice\.json/);
  });

  test("the parity-issues job is the only one that can open issues", () => {
    const workflow = loadWorkflow();
    // Workflow floor is deny-all; the publish job does NOT get issues; the
    // parity job is the single issue writer (tracking issues live here).
    expect(workflow.permissions?.issues).toBeUndefined();
    expect(publishJob(workflow).permissions?.issues).toBeUndefined();
    expect(parityJob(workflow).permissions?.issues).toBe("write");
  });

  test("FAMILY_TOKEN only reaches the environment-gated parity-issues job", () => {
    const workflow = loadWorkflow();
    const parity = parityJob(workflow);
    // The environment carries the secret; no other job references it.
    expect(parity.environment).toBe("parity-issues");
    expect(parity.needs).toBe("publish");
    const poster = findStep(parity, /Post the parity notices/);
    expect(poster.env?.FAMILY_TOKEN ?? "").toContain("secrets.FAMILY_TOKEN");
    // The publish job never sees the PAT: no FAMILY_TOKEN env anywhere in it.
    const publishEnv = JSON.stringify(publishJob(workflow) ?? {});
    expect(publishEnv).not.toContain("FAMILY_TOKEN");
  });

  test("republish re-runs the parity issues for an already-published version (run 52178350592)", () => {
    // The owner's re-check route: dispatch mode=republish dry_run=false to
    // re-run ONLY the notices for the version already on npm. The notice
    // steps must NOT exclude republish; the precheck must (local ==
    // registry on a republished version would abort the job there) and the
    // stamp must (republish never stamps). needs: publish is satisfied by a
    // skipped job, so the notices job still runs on the re-check route.
    const workflow = loadWorkflow();
    const publish = publishJob(workflow);
    const parity = parityJob(workflow);
    const notice = findStep(publish, /Draft the parity notice artifact/);
    const upload = steps(publish).find(
      (step) => step.uses?.includes("upload-artifact") ?? false,
    );
    const poster = findStep(parity, /Post the parity notices/);
    const precheck = findStep(publish, /Already stamped or nothing to publish/);
    const stamp = findStep(publish, /^Stamp release/);

    for (const [name, cond] of [
      ["notice", notice.if ?? ""],
      ["upload", upload?.if ?? ""],
      // The poster step itself has no if: its dry_run guard lives on the
      // parity-issues job (the unit of execution for its writes).
      ["poster (job-level guard)", parity.if ?? ""],
    ] as const) {
      expect(cond, `${name} must not exclude republish`).not.toContain(
        "republish",
      );
      expect(cond, `${name} must keep the dry_run guard`).toMatch(
        /dry_run != true/,
      );
    }
    expect(precheck.if ?? "").toContain("republish");
    expect(stamp.if ?? "").toContain("republish");
    // The parity job itself must not exclude republish either.
    expect(parity.if ?? "").not.toContain("republish");
  });

  test("the poster runs over the provider PAT and this repo's token separately", () => {
    const parity = parityJob(loadWorkflow());
    const poster = findStep(parity, /Post the parity notices/);

    // Two clients, two tokens: the provider PAT posts the notices; the
    // default token owns the tracking issues in THIS repo.
    expect(poster.env?.FAMILY_TOKEN ?? "").toContain("secrets.FAMILY_TOKEN");
    expect(poster.env?.GITHUB_TOKEN ?? "").toContain("secrets.GITHUB_TOKEN");
    expect(poster.env?.TRACKING_REPO ?? "").toBe("${{ github.repository }}");
    expect(poster.run ?? "").toMatch(/--tracking-repo "\$\{TRACKING_REPO\}"/);
  });

  test("the poster fails closed when the provider PAT is missing", () => {
    const poster = readFileSync(POSTER_PATH, "utf8");
    expect(poster).toMatch(/FAMILY_TOKEN is not configured/);
    expect(poster).toMatch(/process\.exit\(1\)/);
  });

  test("tracking issues travel over GITHUB_TOKEN, never over FAMILY_TOKEN", () => {
    const poster = readFileSync(POSTER_PATH, "utf8");

    // The entrypoint wires the tracking client from the default token; the
    // provider token only ever reaches the notice client.
    expect(poster).toMatch(/trackingToken = process\.env\.GITHUB_TOKEN/);
    expect(poster).toMatch(/token: process\.env\.FAMILY_TOKEN \?\? ""/);
  });

  test("a failed notice post fails the run (issues never silently missing)", () => {
    const poster = readFileSync(POSTER_PATH, "utf8");
    // runPoster reports ok=false and the entrypoint exits 1 — one run, one
    // verdict; the re-run resumes the missing rows via the dedup marker.
    expect(poster).toMatch(/result\.ok \? 0 : 1/);
    expect(DEFAULT_TRACKING_REPO).toBe("gtrabanco/pi-provider-core");
  });
});

describe("publish.yml — the equality state is a stamping run, not a no-op (run 52216067764)", () => {
  /** Run 52216067764 aborted a legitimate stamping run: package.json equalled
   * the registry (1.12.0) while the issue-35 fix fragment awaited the stamp —
   * exactly the state a stamping dispatch starts from. The old probe treated
   * local == registry as "nothing to publish" before the decision step could
   * consume the fragments, so every stamping mode was unreachable and only
   * republish stayed alive. The triage lives in scripts/publish-precheck.ts. */
  const classify = (local: string, registry: string, pending: number) =>
    classifyPublishState({
      localVersion: local,
      registryVersion: registry,
      pendingFragments: pending,
    });

  // P3: the classifier carries the v3 route beside each verdict — the
  // verdict rows keep their assertion, now pinned to the route they map to.
  test("equal versions WITH pending fragments classify as stamp — the CI consumes them", () => {
    expect(classify("1.12.0", "1.12.0", 1)).toEqual({
      verdict: "stamp",
      route: "release-pr",
    });
  });

  test("equal versions WITHOUT pending fragments classify as nothing-to-publish", () => {
    expect(classify("1.12.0", "1.12.0", 0)).toEqual({
      verdict: "nothing-to-publish",
      route: "silent-noop",
    });
  });

  test("local above registry stays already-stamped: publish only, no stamp", () => {
    expect(classify("1.12.1", "1.12.0", 0)).toEqual({
      verdict: "already-stamped",
      route: "publish-only",
    });
  });

  test("an unpublished registry is always stampable (first publish)", () => {
    expect(classify("1.0.0", "unpublished", 0)).toEqual({
      verdict: "stamp",
      route: "stamp",
    });
  });

  test("local below registry proceeds to the decision while the surface has real work — the release CLI cannot fix a behind-tree by itself", () => {
    // v3 read this state as "the release CLI owns that refusal"; run
    // 53196198036 falsified that ownership: the CLI has no move that makes
    // a behind-surface publishable (any stamp re-proposes the published
    // version or feeds the patch loop), so the precheck names it
    // (registry-ahead) and carries the floor — with pending fragments the
    // run still proceeds to the decision, which stamps PAST the floor or
    // refuses with the release-PR/merge instruction.
    expect(classify("1.11.0", "1.12.0", 2)).toEqual({
      verdict: "registry-ahead",
      route: "release-pr",
      floor: "1.12.0",
    });
  });

  /*
   * The registry-ahead triage (issue #55, runs 53196198036+): npm published
   * 1.12.2 from the stamp's own release branch while main still read 1.12.1 —
   * the release PR loop closed and main stayed behind the registry forever.
   * The v3 classifier read that behind-surface as a plain stamping run, so
   * every dispatch re-stamped the PUBLISHED version and the publish step
   * skipped on equality: an infinite loop with green runs. The precheck now
   * names the state (registry-ahead), carries the floor it read, routes
   * behind-equality-with-fragments through release-pr and behind-equality-
   * without-fragments through silent-noop.
   */
  test("local below registry with NO pending fragments classifies as registry-ahead — a silent no-op", () => {
    // A behind-surface without pending fragments has nothing it can stamp
    // that would ever publish: the stamp would propose the published number
    // again (or refuse on the cross-line floor). Nothing to release, said
    // in the summary instead of a red run. The floor rides along: the
    // behind-state itself is the fact.
    expect(classify("1.12.1", "1.12.2", 0)).toEqual({
      verdict: "registry-ahead",
      route: "silent-noop",
      floor: "1.12.2",
    });
  });

  test("local below registry WITH pending fragments is a release-pr stamping run carrying the floor", () => {
    // The exact run-53196198036 precheck face: 1.12.1 on disk, 1.12.2 in
    // npm, 7 fragments pending. The run PROCEEDS (the pending surface is
    // real work) — but the classification carries the registry floor so the
    // decision stamps PAST the published version, never the published one.
    expect(classify("1.12.1", "1.12.2", 7)).toEqual({
      verdict: "registry-ahead",
      route: "release-pr",
      floor: "1.12.2",
    });
  });

  test("the CLI feeds classifyPublishState the registry value it probed — the floor is never re-derived", () => {
    const source = readFileSync(
      join(REPO_ROOT, "scripts", "publish-precheck.ts"),
      "utf8",
    );
    const call = source.match(
      /classifyPublishState\(\s*\{[\s\S]*?\}\s*\)/,
    )?.[0];
    expect(call).toBeDefined();
    expect(call).toContain("registryVersion");
    expect(call).toContain("registryFloor");
  });

  test("the precheck step delegates the triage to the module and still emits already_stamped", () => {
    const job = publishJob(loadWorkflow());
    const precheck = findStep(job, /Already stamped or nothing to publish/);
    const run = precheck.run ?? "";

    expect(run).toContain("publish-precheck.ts");
    // The probe contract survives: ONE step writes the GITHUB_OUTPUT key the
    // decision/stamp guards read (string literal, quoted comparisons).
    expect(run).toContain("already_stamped=");
    expect(precheck.if ?? "").toContain("republish");
  });

  test("the CLI prints exactly true|false on stdout and refuses the empty state with ::error:: + exit 1", () => {
    const filesDir = mkdtempSync(join(tmpdir(), "precheck-files-"));
    const emptyDir = mkdtempSync(join(tmpdir(), "precheck-empty-"));
    try {
      writeFileSync(
        join(filesDir, "2026-12-28-fix-a.md"),
        "---\ntype: fix\nissue: 35\n---\n\nOne sentence.\n",
      );

      const stampRoute = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12.0",
        "--registry",
        "1.12.0",
        "--fragments-dir",
        filesDir,
      ]);
      expect(stampRoute.exitCode).toBe(0);
      // Stdout carries ONLY the key value (the yml captures it); diagnostics
      // ride on stderr.
      expect(stampRoute.stdout.toString().trim()).toBe("false");

      const unpublished = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.0.0",
        "--registry",
        "unpublished",
        "--fragments-dir",
        emptyDir,
      ]);
      expect(unpublished.exitCode).toBe(0);
      expect(unpublished.stdout.toString().trim()).toBe("false");

      const alreadyStamped = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12.1",
        "--registry",
        "1.12.0",
        "--fragments-dir",
        filesDir,
      ]);
      expect(alreadyStamped.exitCode).toBe(0);
      expect(alreadyStamped.stdout.toString().trim()).toBe("true");

      const refuse = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12.0",
        "--registry",
        "1.12.0",
        "--fragments-dir",
        emptyDir,
      ]);
      expect(refuse.exitCode).toBe(1);
      expect(refuse.stderr.toString()).toContain("::error::");
      expect(refuse.stderr.toString()).toContain("mode=republish");
      expect(refuse.stdout.toString().trim()).toBe("");

      const malformed = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12",
        "--registry",
        "1.13.0",
        "--fragments-dir",
        filesDir,
      ]);
      expect(malformed.exitCode).toBe(1);
      expect(malformed.stderr.toString()).toContain("::error::");
    } finally {
      rmSync(filesDir, { recursive: true, force: true });
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});

describe("publish chain — the v3 routes, the durable archive and the tarball (AC1/AC3/AC5/AC7)", () => {
  interface RouteVerdict {
    readonly alreadyStamped: "true" | "false";
    readonly route: "publish-only" | "release-pr" | "silent-noop" | "stamp";
  }

  interface RouteClassification {
    readonly verdict: string;
    readonly route: RouteVerdict["route"];
  }

  const precheck = Bun.file(join(REPO_ROOT, "scripts", "publish-precheck.ts"));

  test("the classifier exposes the v3 route beside its verdict (no I/O)", () => {
    const classify = classifyPublishState as unknown as (state: {
      localVersion: string;
      registryVersion: string;
      pendingFragments: number;
    }) => RouteClassification;

    // local > registry → publish-only, already stamped; equality with
    // fragments → release-pr; equality without → silent-noop; lower or
    // unpublished → stamp (the release CLI owns that refusal).
    const publishedAbove = classify({
      localVersion: "1.12.1",
      registryVersion: "1.12.0",
      pendingFragments: 0,
    });
    expect(publishedAbove.verdict).toBe("already-stamped");
    expect(publishedAbove.route).toBe("publish-only");

    const equalityWithFragments = classify({
      localVersion: "1.12.0",
      registryVersion: "1.12.0",
      pendingFragments: 2,
    });
    expect(equalityWithFragments.verdict).toBe("stamp");
    expect(equalityWithFragments.route).toBe("release-pr");

    const equalitySilent = classify({
      localVersion: "1.12.0",
      registryVersion: "1.12.0",
      pendingFragments: 0,
    });
    expect(equalitySilent.verdict).toBe("nothing-to-publish");
    expect(equalitySilent.route).toBe("silent-noop");

    const unpublished = classify({
      localVersion: "1.0.0",
      registryVersion: "unpublished",
      pendingFragments: 0,
    });
    expect(unpublished.verdict).toBe("stamp");
    expect(unpublished.route).toBe("stamp");
  });

  test("the CLI keeps its exact true|false stdout face AND emits the route on stderr", () => {
    const filesDir = mkdtempSync(join(tmpdir(), "precheck-route-files-"));
    const emptyDir = mkdtempSync(join(tmpdir(), "precheck-route-empty-"));
    try {
      writeFileSync(
        join(filesDir, "2026-12-28-fix-a.md"),
        "---\ntype: fix\nissue: 38\n---\n\nOne sentence.\n",
      );

      const stamped = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12.1",
        "--registry",
        "1.12.0",
        "--fragments-dir",
        emptyDir,
      ]);
      expect(stamped.exitCode).toBe(0);
      // The stdout face is still exactly the already_stamped key value.
      expect(stamped.stdout.toString()).toBe("true\n");
      // The machine-readable route rides on the diagnostics stream.
      expect(stamped.stderr.toString()).toMatch(/route=publish-only/);

      const releasePr = Bun.spawnSync([
        "bun",
        "run",
        "scripts/publish-precheck.ts",
        "--local",
        "1.12.0",
        "--registry",
        "1.12.0",
        "--fragments-dir",
        filesDir,
      ]);
      expect(releasePr.exitCode).toBe(0);
      expect(releasePr.stdout.toString()).toBe("false\n");
      expect(releasePr.stderr.toString()).toMatch(/route=release-pr/);
      // The named-correction refusal keeps its own face (nothing-to-publish
      // is the silent-noop route, refused on the CLI).
      expect(releasePr.stderr.toString()).not.toMatch(/route=silent-noop/);
    } finally {
      rmSync(filesDir, { recursive: true, force: true });
      rmSync(emptyDir, { recursive: true, force: true });
    }

    // The module source must carry the route face (the workflow reads it).
    const source = readFileSync(
      join(REPO_ROOT, "scripts", "publish-precheck.ts"),
      "utf8",
    );
    expect(source).toMatch(/route/);
  });

  test("the archive root is the delivered dir and the writer never deletes other versions", () => {
    expect(DELIVERED_DIR).toBe("delivered");
    const writer = readFileSync(
      join(REPO_ROOT, "scripts", "release-changesets.ts"),
      "utf8",
    );

    // archive-delete: the stamp archives the consumed fragments into the
    // version's own dir; it must never rm a delivered/<other> tree.
    expect(writer).not.toMatch(/\bDELIVERED_DIR\b[^\n]*rmSync/);
    expect(writer).not.toMatch(/rmSync\(\s*archiveDir/);
    expect(writer).not.toMatch(/rmSync\([^\n]*delivered/);
  });

  test("the delivered 1.12.0 archive is on disk with its 29 fragments", () => {
    const dir = join(REPO_ROOT, ".changesets", DELIVERED_DIR, "1.12.0");
    const entries = [...new Bun.Glob("*.md").scanSync({ cwd: dir })];
    expect(entries.length).toBe(29);
  });

  test("the archive README documents the append-only rule", () => {
    const readme = readFileSync(
      join(REPO_ROOT, ".changesets", "README.md"),
      "utf8",
    );
    expect(readme).toMatch(/append-only/i);
    expect(readme).toMatch(/delivered/);
  });

  test("the stamp refuses to delete an archived version (archive-delete forbidden)", () => {
    // A script must not remove a delivered version tree even when asked to
    // re-stamp the same version: the archive grows monotonically.
    const writer = readFileSync(
      join(REPO_ROOT, "scripts", "release-changesets.ts"),
      "utf8",
    );
    expect(writer).toMatch(/append-only/i);
    expect(writer).not.toMatch(/rmSync\([^\n]*\.changesets[^\n]*delivered/);
  });

  test("the npm tarball's files allowlist carries CHANGELOG.md (pack-omit)", () => {
    const pkg = JSON.parse(
      readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
    ) as { files?: string[] };
    expect(pkg.files).toContain("CHANGELOG.md");
  });
});

describe("parity poster — the chain the release dispatch actually walks", () => {
  const tableRows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));
  const ITEM = {
    coreVersion: "1.12.0",
    piLine: "1.12",
    verifiedAt: "2026-12-27",
    verificationBlock: "$ bun run check-latest --report\nAll clear.",
    summary:
      "pi-provider-core 1.12.0: the defensive chain surface for the family.",
    adoptNow: [],
    adoptLater: [],
    notApplicable: [],
    workaroundsObsolete: [],
    wireBehavior: "No request payloads change in this migration.",
  };

  type Recorder = {
    created: Array<{ repo: string; title: string; labels: string[] }>;
    updated: Array<{ repo: string; number: number }>;
  };

  function recorder(): { client: ChainGithubClient; log: Recorder } {
    const log: Recorder = { created: [], updated: [] };
    const client: ChainGithubClient = {
      async listForRepo() {
        return [];
      },
      async create(repo, title, _body, labels) {
        log.created.push({ repo, title, labels });
        return { number: 100 + log.created.length };
      },
      async update(repo, number) {
        log.updated.push({ repo, number });
        return { number };
      },
    };
    return { client, log };
  }

  test("the shipped table drives exactly the three real repos, issues created for each", async () => {
    const artifact = buildNoticeArtifact({
      ...ITEM,
      rows: tableRows,
      universalize: [
        {
          item: "one debug provider command",
          detail: "one command for every provider",
          gate: "pi 1.12.0",
        },
      ],
    });
    const targets = artifact.rows.filter((row) => !row.planned);
    expect(targets.map((row) => row.repo).sort()).toEqual([
      "gtrabanco/pi-nan-provider",
      "gtrabanco/pi-qdiv0-unlimited",
      "gtrabanco/pi-roam-nan-harness",
    ]);
    // The planned repo is marked, never targeted (it does not exist yet).
    const planned = artifact.rows.find((row) => row.planned);
    expect(planned?.repo).toBe("gtrabanco/pi-roam-qdiv0-provider");

    const { client, log } = recorder();
    const result = await postNotices(artifact, client, {
      trackingGithub: client,
      trackingRepo: DEFAULT_TRACKING_REPO,
    });

    // One issue per real repo + one tracking issue for the universalize
    // item — created in this run, nothing skipped, nothing failed.
    expect(
      log.created
        .filter((row) => row.repo !== DEFAULT_TRACKING_REPO)
        .map((row) => row.repo)
        .sort(),
    ).toEqual([
      "gtrabanco/pi-nan-provider",
      "gtrabanco/pi-qdiv0-unlimited",
      "gtrabanco/pi-roam-nan-harness",
    ]);
    expect(
      log.created.filter((row) => row.repo === DEFAULT_TRACKING_REPO),
    ).toHaveLength(1);
    expect(result.ok).toBe(true);
    expect(result.failed).toEqual([]);
  });

  test("a re-run updates the deduped issues instead of duplicating them", async () => {
    const artifact = buildNoticeArtifact({ ...ITEM, rows: tableRows });
    const row = artifact.rows.find(
      (candidate) => candidate.repo === "gtrabanco/pi-nan-provider",
    );
    expect(row).toBeDefined();

    let created = 0;
    const updated: string[] = [];
    const client: ChainGithubClient = {
      async listForRepo(repo) {
        // The first run's issue is open in this repo and carries the
        // marker: the dedup must hit for nan-provider only.
        if (repo !== "gtrabanco/pi-nan-provider") return [];
        return [
          {
            number: 55,
            title: row?.title,
            body: row?.body,
          },
        ];
      },
      async create() {
        created += 1;
        return { number: created };
      },
      async update(repo, number) {
        updated.push(repo);
        return { number };
      },
    };

    const result = await postNotices(artifact, client);
    // nan-provider's issue is updated, never duplicated; the other two
    // real repos get their first issue (created), the planned one is
    // skipped, and the run is green.
    expect(created).toBe(2);
    expect(updated).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(result.updated).toContain("gtrabanco/pi-nan-provider");
    expect(result.created).toEqual([
      "gtrabanco/pi-qdiv0-unlimited",
      "gtrabanco/pi-roam-nan-harness",
    ]);
    expect(result.ok).toBe(true);
  });

  test("the tracking issue title is deterministic so a resume dedupes by title", () => {
    // The same item under the same version renders the same title — the
    // poster's title-dedup needs that for the next-run resume.
    expect(trackingTitle("1.12.0", "one debug provider command")).toBe(
      trackingTitle("1.12.0", "one debug provider command"),
    );
    expect(trackingTitle("1.12.0", "one debug provider command")).toMatch(
      /1\.12\.0/,
    );
  });

  test("a mid-run failure marks the run not-ok so the posting is retried", async () => {
    const artifact = buildNoticeArtifact({ ...ITEM, rows: tableRows });
    const failing: ChainGithubClient = {
      async listForRepo() {
        return [];
      },
      async create(repo) {
        if (repo === "gtrabanco/pi-qdiv0-unlimited") {
          throw new Error("GitHub POST … → 403 Issues disabled");
        }
        return { number: 7 };
      },
      async update(_repo, number) {
        return { number };
      },
    };

    const result = await postNotices(artifact, failing);
    // The other repos still got their notice; the failed one is recorded
    // and the run is red — the resume run opens only what is missing.
    expect(result.created).toContain("gtrabanco/pi-nan-provider");
    expect(result.failed.map((row) => row.repo)).toContain(
      "gtrabanco/pi-qdiv0-unlimited",
    );
    expect(result.ok).toBe(false);
  });
});
