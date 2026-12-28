/**
 * Parity notice + poster (unit 15, P6 — AC6/AC7).
 *
 * The notice is the provider-facing message the parity pass drafts from
 * `skills/pi-parity-sync/references/ISSUE_TEMPLATE.md` and the poster is the
 * workflow step that opens it on the repo that owns the host surface
 * (`PROVIDER_REPOS.md`). This suite pins four things, all reading FILES:
 *
 *   notice-shape   → one render per host surface (pi vs pi-roam) — the
 *                    verification block verbatim, the neutral-text rule (no
 *                    core name, no core module path), the wire note, the AI
 *                    sign-off, and the dedup marker the poster keys on
 *   surface-filter → `PROVIDER_REPOS.md` parsed: repo, surface, planned flag;
 *                    a host surface gets its rows and no other surface's
 *   dedup          → the poster updates the issue that already carries the
 *                    marker and creates only when the marker is absent
 *   resume         → a failed post fails the job; the next run posts only the
 *                    rows that did not land (no duplicate issue)
 *   secret         → the workflow documents `FAMILY_TOKEN`, never interpolates
 *                    the token or the report text, and reads the artifact FILE
 *
 * Error taxonomy declared:
 *   leaky-notice      | a provider-facing body names the core or a core path
 *   stale-render      | the verification block is not the check-latest report
 *   post-duplicate    | the poster creates when a marker-matched issue exists
 *   silent-skip       | a planned repo is posted instead of skipped with a warning
 *   token-in-script   | the token or a report text is interpolated into script source
 *
 * No network in this file: the poster contract is executed by a stubbed
 * `github` REST object, and the renderer is a pure function over inputs.
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  DEFAULT_SIGN_OFF,
  filterReposForSurface,
  hasDedupMarker,
  noticeMarker,
  parseProviderRepos,
  plannedRepos,
  collectReleaseNotes,
  renderNotice,
  selectSurfaceRows,
  surfaceLines,
  buildNoticeArtifact,
  resumeReport,
  type ProviderRepoRow,
} from "../scripts/parity-notice.ts";
import { postNotices, type GithubClient } from "../scripts/parity-poster.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const WORKFLOW_PATH = join(REPO_ROOT, ".github", "workflows", "publish.yml");
const REPOS_PATH = join(
  REPO_ROOT,
  "skills",
  "pi-parity-sync",
  "references",
  "PROVIDER_REPOS.md",
);
const TEMPLATE_PATH = join(
  REPO_ROOT,
  "skills",
  "pi-parity-sync",
  "references",
  "ISSUE_TEMPLATE.md",
);

interface WorkflowStep {
  readonly name?: string;
  readonly id?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly if?: string;
  readonly env?: Record<string, unknown>;
  readonly with?: Record<string, unknown>;
  readonly "continue-on-error"?: boolean;
}

interface WorkflowJob {
  readonly name?: string;
  readonly needs?: string | string[];
  readonly if?: string;
  readonly steps?: WorkflowStep[];
}

interface Workflow {
  readonly jobs?: Record<string, WorkflowJob>;
}

function loadWorkflow(): Workflow {
  return Bun.YAML.parse(readFileSync(WORKFLOW_PATH, "utf8")) as Workflow;
}

/** All steps of every job, tagged with the job id. */
function allSteps(
  workflow: Workflow,
): Array<{ job: string; step: WorkflowStep; jobIf?: string }> {
  const out: Array<{ job: string; step: WorkflowStep; jobIf?: string }> = [];
  for (const [job, body] of Object.entries(workflow.jobs ?? {})) {
    for (const step of body.steps ?? [])
      out.push({ job, step, jobIf: body.if });
  }
  return out;
}

// ---------------------------------------------------------------------------
// fixtures — the inputs a drafted notice starts from
// ---------------------------------------------------------------------------

const VERIFICATION_BLOCK = [
  "$ npm view @earendil-works/pi-ai dist-tags.latest version time.modified",
  "-> latest=1.12.0 time.modified=2026-12-24T17:29:21.818Z",
  "$ npm view @earendil-works/pi-coding-agent dist-tags.latest version time.modified",
  "-> latest=1.12.0 time.modified=2026-12-24T17:29:21.818Z",
  "$ npm view @earendil-works/pi-roam dist-tags.latest version time.modified",
  "-> latest=1.12.0 time.modified=2026-12-24T17:30:02.100Z",
].join("\n");

const CORE_NAME = "pi-provider-core";

/** The core release the notice announces (npm is the version authority). */
const CORE_VERSION = "1.12.0";

const BASE_INPUT = {
  coreVersion: CORE_VERSION,
  verifiedAt: "2026-12-27",
  verificationBlock: VERIFICATION_BLOCK,
  piLine: "1.12",
  summary:
    "pi-ai 1.12 adds two compat keys and normalizes the tool-mode reply.",
  adoptNow: [
    {
      surface: "compat key `supportsToolMode`",
      what: "enables named tool modes on the OpenAI-completions catalog entries.",
      how: "set it on the catalog entries this repo owns",
      measurement: "no probe needed — the schema ships in the release",
    },
  ],
  adoptLater: [
    {
      item: "measured quota approval for the new provider family",
      waitingOn: "owner quota budget",
    },
  ],
  notApplicable: [
    {
      item: "pi-roam worker facet",
      reason: "this repo runs on the pi host only",
    },
  ],
  workaroundsObsolete: [
    {
      symptom: "the tool-mode reply rewrite",
      behavior: "pi-ai now normalizes the tool-mode reply",
      verifyWith: "the local test pinning the rewrite",
    },
  ],
  wireBehavior: "No request payloads change in this migration.",
  signOff: "Automatically written using AI",
} as const;

function noticeFor(
  surface: string,
  repo: string,
  extra: Record<string, unknown> = {},
) {
  return renderNotice({
    ...BASE_INPUT,
    surface,
    repo,
    ...extra,
  });
}

// ---------------------------------------------------------------------------
// notice-shape — the template instantiation per surface
// ---------------------------------------------------------------------------

describe("notice — the ISSUE_TEMPLATE instantiation (AC6)", () => {
  test("the template the renderer instantiates still carries every block", () => {
    const template = readFileSync(TEMPLATE_PATH, "utf8");

    for (const block of [
      "Verified latest at posting",
      "### Adopt now",
      "### Adopt later",
      "### Not applicable",
      "### Workarounds likely obsolete",
      "### Adoption checklist",
      "### Wire behavior",
      "### Not applicable",
    ]) {
      expect(template).toContain(block);
    }
  });

  test("the notice opens with the core release and the repo it is addressed to", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");

    expect(body).toContain(
      "## pi-provider-core 1.12.0 release — updates for gtrabanco/pi-nan-provider",
    );
  });

  test("the notice names the pi line it was verified against, as metadata", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");

    expect(body).toContain(
      "Verified against pi 1.12 (the sdk line this release was built for)",
    );
  });

  test("the verification block is the check-latest report verbatim", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");

    expect(body).toContain("**Verified latest at posting** (2026-12-27, UTC)");
    expect(body).toContain("```text");
    expect(body).toContain(VERIFICATION_BLOCK);
    // Every version named in the block is the pi line the notice cites.
    expect(body).toContain("latest=1.12.0");
  });

  test("the neutral-text rule: no module path, leakage of internals or pi-release framing", () => {
    const bodies = [
      noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider"),
      noticeFor("pi-roam", "gtrabanco/pi-roam-nan-harness"),
    ];

    for (const body of bodies) {
      // The notice IS about the core, so the core name is allowed; what stays
      // forbidden is any internal module path or TypeScript file name.
      expect(body).toContain(CORE_NAME);
      expect(body).not.toMatch(/scripts\//);
      expect(body).not.toMatch(/\w+\.ts\b/);
      // The notice never frames itself as a pi release.
      expect(body).not.toMatch(/## pi \d/);
    }
  });

  test("a leak in an input item is refused, not silently rendered", () => {
    expect(() =>
      renderNotice({
        ...BASE_INPUT,
        surface: "pi coding-agent",
        repo: "gtrabanco/pi-nan-provider",
        adoptNow: [
          {
            surface: "composeDefenseChain (src/core/defense-chain.ts)",
            what: "x",
            how: "y",
            measurement: "z",
          },
        ],
      }),
    ).toThrow(/neutral|src\/|module path/i);
  });

  test("the checklist names the exact verification command and the gate", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");

    expect(body).toContain("### Adoption checklist");
    expect(body).toContain(
      "re-run the verification block above right before applying",
    );
    expect(body).toContain("`bun install` then the repo's gate");
    // The migration object is the core release, never the pi sdk pins.
    expect(body).toContain("bump `pi-provider-core` to 1.12.0");
    expect(body).not.toMatch(/bump `@earendil-works\/pi-ai`/);
  });

  test("the wire note is explicit and the sign-off closes the body", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");

    expect(body).toContain("### Wire behavior");
    expect(body).toContain("No request payloads change in this migration.");
    expect(body).toContain("_Automatically written using AI_");
    // Sign-off is the last non-empty line of the rendered body.
    const tail = body
      .trim()
      .split("\n")
      .filter((line) => line.trim());
    expect(tail[tail.length - 1]).toBe("_Automatically written using AI_");
  });

  test("every surface renders its own body and the pi/pi-roam bodies differ", () => {
    const pi = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider");
    const roamed = noticeFor("pi-roam", "gtrabanco/pi-roam-nan-harness");

    expect(pi).toContain(
      "## pi-provider-core 1.12.0 release — updates for gtrabanco/pi-nan-provider",
    );
    expect(roamed).toContain(
      "## pi-provider-core 1.12.0 release — updates for gtrabanco/pi-roam-nan-harness",
    );
    expect(pi).not.toBe(roamed);
  });

  test("the default sign-off is the family AI line", () => {
    expect(DEFAULT_SIGN_OFF).toBe("Automatically written using AI");
  });

  test("an E404 or a named version that is not latest is called out in the body", () => {
    const body = noticeFor("pi coding-agent", "gtrabanco/pi-nan-provider", {
      registryNote:
        "the registry returns 1.12.1 as latest — this report targets 1.12.0",
    });

    expect(body).toContain("registry returns 1.12.1 as latest");
  });
});

// ---------------------------------------------------------------------------
// surface-filter — PROVIDER_REPOS.md is the family authority
// ---------------------------------------------------------------------------

describe("poster — the host-surface filter from PROVIDER_REPOS.md (AC6)", () => {
  test("the table parses into repo, surface and planned rows", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));

    expect(rows.length).toBe(4);
    const byRepo = new Map(rows.map((row) => [row.repo, row]));
    expect(byRepo.get("gtrabanco/pi-nan-provider")?.surface).toBe(
      "pi coding-agent",
    );
    expect(byRepo.get("gtrabanco/pi-roam-nan-harness")?.surface).toBe(
      "pi-roam",
    );
    expect(byRepo.get("gtrabanco/pi-roam-qdiv0-provider")?.planned).toBe(true);
    expect(byRepo.get("gtrabanco/pi-nan-provider")?.planned).toBe(false);
  });

  test("a host surface selects exactly the non-planned rows that serve it", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));

    const pi = selectSurfaceRows(rows, "pi coding-agent");
    const roam = selectSurfaceRows(rows, "pi-roam");

    expect(pi.map((row) => row.repo)).toEqual([
      "gtrabanco/pi-nan-provider",
      "gtrabanco/pi-qdiv0-unlimited",
    ]);
    expect(roam.map((row) => row.repo)).toEqual([
      "gtrabanco/pi-roam-nan-harness",
    ]);
    // Every row belongs to exactly one surface; no cross-surface leak.
    for (const row of pi) expect(row.surface).toBe("pi coding-agent");
    for (const row of roam) expect(row.surface).toBe("pi-roam");
  });

  test("planned repos are skipped and reported, never posted", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));

    const planned = plannedRepos(rows);
    expect(planned.map((row) => row.repo)).toEqual([
      "gtrabanco/pi-roam-qdiv0-provider",
    ]);
    expect(
      filterReposForSurface(rows, "pi-roam").map((r) => r.repo),
    ).not.toContain("gtrabanco/pi-roam-qdiv0-provider");
  });

  test("a surface with no rows yields an empty selection (caller decides)", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));
    expect(selectSurfaceRows(rows, "unknown")).toEqual([]);
  });

  test("the surface list is derived from the table, not hardcoded", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));
    expect(surfaceLines(rows).sort()).toEqual(["pi coding-agent", "pi-roam"]);
  });
});

// ---------------------------------------------------------------------------
// dedup — the poster updates the issue that already carries the marker
// ---------------------------------------------------------------------------

describe("poster — dedup marker, update-not-duplicate (AC6)", () => {
  test("the marker is keyed on the repo, the version and the surface", () => {
    const marker = noticeMarker(
      "gtrabanco/pi-nan-provider",
      "1.12.0",
      "pi coding-agent",
    );
    expect(marker).toBe(
      "<!-- parity-dedup: gtrabanco/pi-nan-provider:1.12.0:pi coding-agent -->",
    );
    // Same inputs → same marker; different version → different marker.
    expect(marker).toBe(
      noticeMarker("gtrabanco/pi-nan-provider", "1.12.0", "pi coding-agent"),
    );
    expect(marker).not.toBe(
      noticeMarker("gtrabanco/pi-nan-provider", "1.13.0", "pi coding-agent"),
    );
  });

  test("hasDedupMarker finds the marker inside a body and rejects an absent one", () => {
    const marker = noticeMarker(
      "gtrabanco/pi-nan-provider",
      "1.12.0",
      "pi coding-agent",
    );
    expect(hasDedupMarker(`${marker}\n\ntext`, marker)).toBe(true);
    expect(hasDedupMarker("text only", marker)).toBe(false);
  });

  test("the artifact is the machine input the poster reads (one row per repo)", () => {
    const rows: ProviderRepoRow[] = [
      {
        repo: "gtrabanco/pi-nan-provider",
        surface: "pi coding-agent",
        planned: false,
      },
      {
        repo: "gtrabanco/pi-qdiv0-unlimited",
        surface: "pi coding-agent",
        planned: false,
      },
    ];
    const artifact = buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows,
    });

    expect(artifact.rows.length).toBe(2);
    for (const row of artifact.rows) {
      expect(row.marker).toBe(
        noticeMarker(row.repo, "1.12.0", "pi coding-agent"),
      );
      expect(row.body).toContain(row.marker);
    }
  });

  test("postNotices creates issues for a dry repository and records the result", async () => {
    const rows: ProviderRepoRow[] = [
      {
        repo: "gtrabanco/pi-nan-provider",
        surface: "pi coding-agent",
        planned: false,
      },
    ];
    const artifact = buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows,
    });

    const client = createFakeGithub();
    const result = await postNotices(artifact, client);

    expect(result.created).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(result.updated).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(client.calls().filter((c) => c.method === "create")).toHaveLength(1);
  });

  test("an existing marker-matched issue is UPDATED, never duplicated", async () => {
    const rows: ProviderRepoRow[] = [
      {
        repo: "gtrabanco/pi-nan-provider",
        surface: "pi coding-agent",
        planned: false,
      },
    ];
    const artifact = buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows,
    });
    const existing = {
      number: 41,
      body: `${artifact.rows[0]!.marker}\n\nold body`,
      title: "old title",
    };
    const client = createFakeGithub({
      existing: { "gtrabanco/pi-nan-provider": [existing] },
    });

    const result = await postNotices(artifact, client);

    expect(result.updated).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(result.created).toEqual([]);
    expect(client.calls().filter((c) => c.method === "create")).toHaveLength(0);
    const update = client.calls().find((c) => c.method === "update");
    expect(update?.repo).toBe("gtrabanco/pi-nan-provider");
  });

  test("an issue on the repo that lacks the marker does not suppress the create", async () => {
    const rows: ProviderRepoRow[] = [
      {
        repo: "gtrabanco/pi-nan-provider",
        surface: "pi coding-agent",
        planned: false,
      },
    ];
    const artifact = buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows,
    });
    const client = createFakeGithub({
      existing: {
        "gtrabanco/pi-nan-provider": [
          { number: 7, body: "unrelated issue", title: "unrelated" },
        ],
      },
    });

    const result = await postNotices(artifact, client);

    expect(result.created).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(result.updated).toEqual([]);
  });

  test("a planned repo in the artifact is skipped with a warning, never posted", async () => {
    const artifact = buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows: [
        {
          repo: "gtrabanco/pi-roam-qdiv0-provider",
          surface: "pi-roam",
          planned: true,
        },
      ],
    });
    const client = createFakeGithub();
    const warnings: string[] = [];

    const result = await postNotices(artifact, client, {
      warn: (message) => warnings.push(message),
    });

    expect(result.skipped).toEqual(["gtrabanco/pi-roam-qdiv0-provider"]);
    expect(client.calls()).toHaveLength(0);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toContain("gtrabanco/pi-roam-qdiv0-provider");
  });
});

// ---------------------------------------------------------------------------
// resume — a failed post fails the job and the next run posts only what is missing
// ---------------------------------------------------------------------------

describe("poster — failed post fails the job; the next run resumes missing (AC7)", () => {
  const rows: ProviderRepoRow[] = [
    {
      repo: "gtrabanco/pi-nan-provider",
      surface: "pi coding-agent",
      planned: false,
    },
    {
      repo: "gtrabanco/pi-qdiv0-unlimited",
      surface: "pi coding-agent",
      planned: false,
    },
  ];

  function artifactFor() {
    return buildNoticeArtifact({
      coreVersion: "1.12.0",
      piLine: "1.12",
      verifiedAt: "2026-12-27",
      verificationBlock: VERIFICATION_BLOCK,
      summary: BASE_INPUT.summary,
      adoptNow: BASE_INPUT.adoptNow,
      adoptLater: BASE_INPUT.adoptLater,
      notApplicable: BASE_INPUT.notApplicable,
      workaroundsObsolete: BASE_INPUT.workaroundsObsolete,
      wireBehavior: BASE_INPUT.wireBehavior,
      rows,
    });
  }

  test("a post failure is reported and does not stop the remaining rows", async () => {
    const artifact = artifactFor();
    const client = createFakeGithub({
      failCreateFor: ["gtrabanco/pi-qdiv0-unlimited"],
    });

    const result = await postNotices(artifact, client);

    expect(result.created).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(result.failed).toEqual([
      { repo: "gtrabanco/pi-qdiv0-unlimited", error: expect.any(String) },
    ]);
    expect(result.ok).toBe(false);
  });

  test("the resume report names only the missing rows and the exit code is non-zero", () => {
    const artifact = artifactFor();
    const report = resumeReport(artifact, [
      { repo: "gtrabanco/pi-nan-provider", action: "created", issue: 1 },
    ]);

    expect(report.missing).toEqual(["gtrabanco/pi-qdiv0-unlimited"]);
    expect(report.done).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(report.exitCode).toBe(1);
  });

  test("a second run with the first row already posted creates only the missing one", async () => {
    const artifact = artifactFor();
    // Run 1: qdiv0 fails after its neighbor was created.
    const run1 = createFakeGithub({
      failCreateFor: ["gtrabanco/pi-qdiv0-unlimited"],
    });
    const first = await postNotices(artifact, run1);
    expect(first.failed.map((f) => f.repo)).toEqual([
      "gtrabanco/pi-qdiv0-unlimited",
    ]);

    // Run 2: the created issue now exists; only qdiv0 should be created.
    const run2 = createFakeGithub({
      existing: {
        "gtrabanco/pi-nan-provider": [
          {
            number: 1,
            body: artifact.rows[0]!.marker,
            title: "parity pi 1.12.0",
          },
        ],
      },
    });
    const second = await postNotices(artifact, run2);

    expect(second.created).toEqual(["gtrabanco/pi-qdiv0-unlimited"]);
    expect(second.updated).toEqual(["gtrabanco/pi-nan-provider"]);
    expect(second.failed).toEqual([]);
    expect(second.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// workflow — the FAMILY_TOKEN step and the injection-safe poster
// ---------------------------------------------------------------------------

describe("publish.yml — the poster step (AC6/AC7)", () => {
  test("the workflow documents FAMILY_TOKEN and reads it from secrets", () => {
    const text = readFileSync(WORKFLOW_PATH, "utf8");
    expect(text).toContain("FAMILY_TOKEN");
    expect(text).toMatch(/secrets\.FAMILY_TOKEN/);
  });

  test("the poster step fails closed when the secret is absent", () => {
    const steps = allSteps(loadWorkflow());
    const poster = steps.find(({ step }) =>
      /post/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    expect(poster).toBeDefined();
    const script = poster?.step.run ?? "";
    // The guard reads the env var and exits non-zero naming the missing secret.
    expect(script).toMatch(/FAMILY_TOKEN/);
    expect(script).toMatch(/::error::|exit 1/);
  });

  test("the poster reads the report from an artifact FILE, never a step output", () => {
    const steps = allSteps(loadWorkflow());
    const poster = steps.find(({ step }) =>
      /post/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    const script = poster?.step.run ?? "";
    expect(script).toMatch(/artifact|parity-notice\.json/);
    expect(script).toMatch(/readFileSync|bun run/);
  });

  test("no report text or token is interpolated into the poster script source", () => {
    const steps = allSteps(loadWorkflow());
    const poster = steps.find(({ step }) =>
      /post/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    const script = poster?.step.run ?? "";
    // A `${{ ... }}` expression inside the run body would print the secret in
    // the logs and let report text break the script source. Every expression
    // lives on the step's `env:` map, the script reads the environment.
    expect(script).not.toMatch(/\$\{\{/);
    // The token is mapped on `env:` and read from the environment.
    expect(String(poster?.step.env?.FAMILY_TOKEN ?? "")).toBe(
      "${{ secrets.FAMILY_TOKEN }}",
    );
    expect(script).toMatch(/FAMILY_TOKEN/);
  });

  test("a failed poster fails the job (no continue-on-error on the poster step)", () => {
    const all = allSteps(loadWorkflow());
    const poster = all.find(({ step }) =>
      /post/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    expect(poster?.step["continue-on-error"] ?? false).toBe(false);
    // The poster runs only on a real publish (not a dry run): the dry_run
    // guard lives on the parity-issues JOB that owns the step.
    expect(poster?.jobIf ?? "").toMatch(/dry_run/);
  });

  test("the notice step selects the surface filter from PROVIDER_REPOS.md", () => {
    const steps = allSteps(loadWorkflow());
    const notice = steps.find(({ step }) =>
      /notice/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    expect(notice).toBeDefined();
    const script = notice?.step.run ?? "";
    expect(script).toMatch(/parity-notice|PROVIDER_REPOS|surface/i);
  });
});

describe("poster — universalize tracking rows in this repo (AC7)", () => {
  const TRACKING_REPO = "gtrabanco/pi-provider-core";
  const ROWS_WITH_UNIVERSALIZE: ProviderRepoRow[] = [
    {
      repo: "gtrabanco/pi-nan-provider",
      surface: "pi coding-agent",
      planned: false,
    },
  ];

  test("a universalize row renders the tracking section with pi surfaces only", () => {
    const artifact = buildNoticeArtifact({
      ...BASE_INPUT,
      universalize: [
        {
          item: "`/debug-provider` universalization",
          detail: "one shared debug command every provider surfaces",
          gate: "open a tracking issue here; adopt per repo after the pi surface lands",
        },
      ],
      rows: ROWS_WITH_UNIVERSALIZE,
    });
    expect(artifact.universalize).toHaveLength(1);
    const body = artifact.rows[0]!.body;
    expect(body).toContain("### Universalize (tracked in this core repo)");
    expect(body).toContain("`/debug-provider` universalization");
    expect(body).toContain("tracking issue");
    // No item → no section, no tracking rows.
    const bare = buildNoticeArtifact({
      ...BASE_INPUT,
      rows: ROWS_WITH_UNIVERSALIZE,
    });
    expect(bare.universalize).toEqual([]);
    expect(bare.rows[0]!.body).not.toContain("Universalize");
  });

  test("a universalize item naming a module path is refused at render time", () => {
    expect(() =>
      buildNoticeArtifact({
        ...BASE_INPUT,
        universalize: [
          { item: "debug command (src/core/debug.ts)", detail: "d", gate: "g" },
        ],
        rows: ROWS_WITH_UNIVERSALIZE,
      }),
    ).toThrow(/leaks|src\//i);
  });

  test("the poster opens a tracking issue in this repo, deduped by title, with the default token", async () => {
    const github = createFakeGithub();
    const trackingGithub = createFakeGithub();
    const artifact = buildNoticeArtifact({
      ...BASE_INPUT,
      universalize: [
        { item: "`/debug-provider` universalization", detail: "d", gate: "g" },
      ],
      rows: ROWS_WITH_UNIVERSALIZE,
    });

    const result = await postNotices(artifact, github, {
      trackingGithub,
      trackingRepo: TRACKING_REPO,
      label: "parity-notice",
    });

    expect(result.tracking).toHaveLength(1);
    expect(result.tracking[0]!.repo).toBe(TRACKING_REPO);
    expect(result.tracking[0]!.title).toBe(
      "pi-provider-core 1.12.0 universalize: `/debug-provider` universalization",
    );
    expect(result.tracking[0]!.action).toBe("created");
    // The tracking issue lives in this repo, never in a provider repo.
    expect(trackingGithub.calls()).toContainEqual({
      method: "list",
      repo: TRACKING_REPO,
    });
  });

  test("the tracking issue is UPDATED when its title is already open (dedup by title)", async () => {
    const trackingGithub = createFakeGithub({
      existing: {
        [TRACKING_REPO]: [
          {
            number: 42,
            title:
              "pi-provider-core 1.12.0 universalize: `/debug-provider` universalization",
            body: "old body",
          },
        ],
      },
    });
    const artifact = buildNoticeArtifact({
      ...BASE_INPUT,
      universalize: [
        { item: "`/debug-provider` universalization", detail: "d", gate: "g" },
      ],
      rows: ROWS_WITH_UNIVERSALIZE,
    });

    const result = await postNotices(artifact, createFakeGithub(), {
      trackingGithub,
      trackingRepo: TRACKING_REPO,
      label: "parity-notice",
    });

    expect(result.tracking[0]!.action).toBe("updated");
    expect(result.tracking[0]!.issue).toBe(42);
    expect(trackingGithub.calls().filter((c) => c.method === "create")).toEqual(
      [],
    );
  });

  test("a failed tracking post fails the run and names the tracking row as missing", async () => {
    const trackingGithub = createFakeGithub({
      failCreateFor: [TRACKING_REPO],
    });
    const artifact = buildNoticeArtifact({
      ...BASE_INPUT,
      universalize: [
        { item: "`/debug-provider` universalization", detail: "d", gate: "g" },
      ],
      rows: ROWS_WITH_UNIVERSALIZE,
    });

    const result = await postNotices(artifact, createFakeGithub(), {
      trackingGithub,
      trackingRepo: TRACKING_REPO,
      label: "parity-notice",
    });

    expect(result.ok).toBe(false);
    expect(result.failed.map((f) => f.repo)).toContain(TRACKING_REPO);
    const report = resumeReport(artifact, result.posted, result.tracking);
    expect(report.missing).toContain(
      "tracking:pi-provider-core 1.12.0 universalize: `/debug-provider` universalization",
    );
    expect(report.exitCode).toBe(1);
  });

  test("the workflow posts tracking issues from the notice step with the default token", () => {
    const steps = allSteps(loadWorkflow());
    const poster = steps.find(({ step }) =>
      /post/i.test(`${step.name ?? ""} ${step.id ?? ""}`),
    );
    const script = poster?.step.run ?? "";
    expect(script).toMatch(/parity-poster/);
    // The tracking repo is this repo; the default token, not FAMILY_TOKEN.
    expect(script).toMatch(/tracking/i);
  });
});

// ---------------------------------------------------------------------------
// fake GitHub — the poster talks to this in the suite, never the network
// ---------------------------------------------------------------------------

interface FakeCall {
  method: "list" | "create" | "update";
  repo?: string;
  number?: number;
}

interface FakeOptions {
  existing?: Record<
    string,
    Array<{ number: number; body: string; title: string }>
  >;
  failCreateFor?: string[];
}

function createFakeGithub(options: FakeOptions = {}): GithubClient & {
  calls: () => FakeCall[];
} {
  const calls: FakeCall[] = [];
  const existing = options.existing ?? {};
  const failCreateFor = new Set(options.failCreateFor ?? []);
  let nextNumber = 100;

  return {
    calls: () => calls,
    async listForRepo(repo, labels) {
      calls.push({ method: "list", repo });
      void labels;
      return existing[repo] ?? [];
    },
    async create(repo, title, body, labels) {
      calls.push({ method: "create", repo });
      void title;
      void body;
      void labels;
      if (failCreateFor.has(repo)) {
        throw new Error(`simulated 403 for ${repo}`);
      }
      nextNumber += 1;
      return { number: nextNumber };
    },
    async update(repo, number, body) {
      calls.push({ method: "update", repo, number });
      void body;
      return { number };
    },
  };
}

// ---------------------------------------------------------------------------
// core update notices — the delivered fragments of the release become the
// per-surface "what changed for you" section of the provider notice
// (2026-12-28 owner decision, ported from feat/parity-notice-core-adoption).
// ---------------------------------------------------------------------------

describe("core update notices — delivered fragments per host surface", () => {
  const mkDelivered = (files: Record<string, string>) => {
    const dir = mkdtempSync(join(tmpdir(), "parity-delivered-"));
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(dir, name), text);
    return dir;
  };

  const FRAG_SHARED =
    "---\ntype: feature\n---\n\nShared core feature for every provider.\n";
  const FRAG_ROAM =
    "---\ntype: fix\nsurface: pi-roam\n---\n\npi-roam-only fix.\n";

  test("collectReleaseNotes reads delivered fragments with type + surface", () => {
    const dir = mkDelivered({
      "2026-12-26-feature-shared.md": FRAG_SHARED,
      "2026-12-26-fix-roam.md": FRAG_ROAM,
      "not-a-fragment.txt": "ignored",
    });
    const notes = collectReleaseNotes(dir);

    expect(notes.length).toBe(2);
    expect(notes).toContainEqual({
      type: "feature",
      surface: undefined,
      summary: "Shared core feature for every provider.",
    });
    expect(notes).toContainEqual({
      type: "fix",
      surface: "pi-roam",
      summary: "pi-roam-only fix.",
    });
  });

  test("a fragment without type: is refused, not silently skipped", () => {
    const dir = mkDelivered({
      "broken.md": "---\nissue: 3\n---\n\nno type.\n",
    });
    expect(() => collectReleaseNotes(dir)).toThrow(/no type/);
  });

  test("the notice renders only the fragments that touch its surface", () => {
    const dir = mkDelivered({
      "2026-12-26-feature-shared.md": FRAG_SHARED,
      "2026-12-26-fix-roam.md": FRAG_ROAM,
    });
    const notes = collectReleaseNotes(dir);

    const body = renderNotice({
      ...BASE_INPUT,
      releaseNotes: notes,
      surface: "pi coding-agent",
      repo: "gtrabanco/pi-nan-provider",
    });
    expect(body).toContain("### What changed for you");
    expect(body).toContain("Shared core feature for every provider.");
    expect(body).not.toContain("pi-roam-only fix.");

    const roamBody = renderNotice({
      ...BASE_INPUT,
      releaseNotes: notes,
      surface: "pi-roam",
      repo: "gtrabanco/pi-roam-nan-harness",
    });
    expect(roamBody).toContain("pi-roam-only fix.");
  });

  test("a release with no fragments for the surface says so, inventing nothing", () => {
    const body = renderNotice({
      ...BASE_INPUT,
      releaseNotes: [
        { type: "feature", surface: "pi-roam", summary: "roam only" },
      ],
      surface: "pi coding-agent",
      repo: "gtrabanco/pi-nan-provider",
    });

    expect(body).toContain(
      "No changes in this release touch your host surface",
    );
  });

  test("grouped by changeset type", () => {
    const body = renderNotice({
      ...BASE_INPUT,
      releaseNotes: [
        { type: "fix", surface: undefined, summary: "a fix" },
        { type: "feature", surface: undefined, summary: "a feature" },
      ],
      surface: "pi coding-agent",
      repo: "gtrabanco/pi-nan-provider",
    });

    expect(body).toContain("**Fixed**");
    expect(body).toContain("**Added**");
  });

  test("delivered summaries travel verbatim — the release record is the content", () => {
    // The fragment summary is the narrative already reviewed in the release
    // PR; the neutral-path rule guards the drafted fields, not this record.
    const body = renderNotice({
      ...BASE_INPUT,
      releaseNotes: [
        {
          type: "fix",
          surface: undefined,
          summary: "the guard publishes dist/ output",
        },
      ],
      surface: "pi coding-agent",
      repo: "gtrabanco/pi-nan-provider",
    });

    expect(body).toContain("the guard publishes dist/ output");
  });

  test("the neutral-path rule refuses module paths AND file names", () => {
    // The stricter rule: a drafted field never names the core's tree — a
    // module path (dist/) or a TypeScript file name both throw.
    expect(() =>
      renderNotice({
        ...BASE_INPUT,
        surface: "pi coding-agent",
        repo: "gtrabanco/pi-nan-provider",
        adoptNow: [
          {
            surface: "the guard in request-size-guard.ts",
            what: "x",
            how: "y",
            measurement: "z",
          },
        ],
      }),
    ).toThrow(/leaks an internal path/);

    expect(() =>
      renderNotice({
        ...BASE_INPUT,
        surface: "pi coding-agent",
        repo: "gtrabanco/pi-nan-provider",
        summary: "main/exports publish dist/ compiled output",
      }),
    ).toThrow(/leaks an internal path/);
  });
});
