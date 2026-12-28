#!/usr/bin/env bun
/**
 * Parity poster (unit 15, P6/P7 — AC6/AC7): the poster step's logic, run as
 * a plain Bun module so the contract suite exercises it against a stubbed
 * GitHub REST client instead of the network.
 *
 *   bun run scripts/parity-poster.ts --artifact parity-notice.json
 *
 * `FAMILY_TOKEN` (fine-grained PAT, issues:write on the provider repos) is
 * read from the environment and never printed. The artifact is read from a
 * FILE — no report text crosses into script source. A row is UPDATED when an
 * open issue in the target repo already carries its marker and CREATED when
 * it does not (the parity-monitor dedup pattern); a planned row is skipped
 * with a warning. One row failing does not stop the others; the run exits
 * non-zero when any row is still missing, and the next run posts only the
 * rows that did not land (resume, no duplicates).
 */
import { readFileSync } from "node:fs";
import {
  hasDedupMarker,
  resumeReport,
  trackingBody,
  trackingTitle,
  type NoticeArtifact,
  type PostedRow,
  type PostedTrackingRow,
} from "./parity-notice.ts";

export interface IssueRef {
  number: number;
  body?: string | null;
  title?: string;
}

export interface GithubClient {
  listForRepo(repo: string, labels: string): Promise<IssueRef[]>;
  create(
    repo: string,
    title: string,
    body: string,
    labels: string[],
  ): Promise<{ number: number }>;
  update(
    repo: string,
    number: number,
    body: string,
  ): Promise<{ number: number }>;
}

export interface PostOptions {
  /** Warning sink; defaults to stderr. */
  warn?: (message: string) => void;
  /**
   * The client for the universalize tracking issues — this repo, default
   * token. Absent, no tracking issue is opened and every universalize item is
   * reported missing (a writer of this repo's issues is never guessed).
   */
  trackingGithub?: GithubClient;
  /** Repo that owns the tracking issues (this core repo). */
  trackingRepo?: string;
  /** Label applied to the tracking issues (default `parity-monitor`). */
  label?: string;
}

export interface PostResult {
  created: string[];
  updated: string[];
  skipped: string[];
  failed: Array<{ repo: string; error: string }>;
  posted: PostedRow[];
  /** The universalize tracking rows that landed in this repo. */
  tracking: PostedTrackingRow[];
  /** True when every non-planned row landed. */
  ok: boolean;
}

const LABELS = ["parity-monitor"];

/** Repo that owns the universalize tracking issues when none is injected. */
export const DEFAULT_TRACKING_REPO = "gtrabanco/pi-provider-core";

/** `owner/name` from the family table, or an error naming the bad value. */
export function splitRepo(repo: string): { owner: string; name: string } {
  const [owner, name] = repo.split("/");
  if (!owner || !name) throw new Error(`invalid repo ${JSON.stringify(repo)}`);
  return { owner, name };
}

/**
 * Post every row of the artifact in order. A failure is recorded and the
 * loop continues so the remaining repos still get their notice; the caller
 * turns `ok === false` into a non-zero exit (the job fails loudly).
 */
export async function postNotices(
  artifact: NoticeArtifact,
  github: GithubClient,
  options: PostOptions = {},
): Promise<PostResult> {
  const warn = options.warn ?? ((message: string) => console.error(message));
  const result: PostResult = {
    created: [],
    updated: [],
    skipped: [],
    failed: [],
    posted: [],
    tracking: [],
    ok: true,
  };

  for (const row of artifact.rows) {
    if (row.planned) {
      result.skipped.push(row.repo);
      warn(
        `parity-poster: ${row.repo} is planned — skipping the ${row.surface} notice`,
      );
      continue;
    }
    try {
      const existing = await github.listForRepo(row.repo, LABELS.join(","));
      const match = existing.find(
        (issue) =>
          typeof issue.body === "string" &&
          hasDedupMarker(issue.body, row.marker),
      );
      if (match !== undefined) {
        await github.update(row.repo, match.number, row.body);
        result.updated.push(row.repo);
        result.posted.push({
          repo: row.repo,
          action: "updated",
          issue: match.number,
        });
      } else {
        const created = await github.create(
          row.repo,
          row.title,
          row.body,
          LABELS,
        );
        result.created.push(row.repo);
        result.posted.push({
          repo: row.repo,
          action: "created",
          issue: created.number,
        });
      }
    } catch (error) {
      result.failed.push({
        repo: row.repo,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  // Universalize rows: one tracking issue in THIS repo per item, deduped by
  // title (the title carries the item and the release line). The provider
  // repos never receive a tracking issue — it is this repo's own backlog.
  const trackingGithub = options.trackingGithub;
  const trackingRepo = options.trackingRepo ?? DEFAULT_TRACKING_REPO;
  const trackingLabel = options.label ?? LABELS[0]!;
  if (trackingGithub !== undefined) {
    for (const item of artifact.universalize ?? []) {
      const title = trackingTitle(artifact.coreVersion, item.item);
      try {
        const existing = await trackingGithub.listForRepo(
          trackingRepo,
          trackingLabel,
        );
        const match = existing.find((issue) => issue.title === title);
        const body = trackingBody(artifact.coreVersion, item);
        if (match !== undefined) {
          await trackingGithub.update(trackingRepo, match.number, body);
          result.tracking.push({
            repo: trackingRepo,
            title,
            action: "updated",
            issue: match.number,
          });
        } else {
          const created = await trackingGithub.create(
            trackingRepo,
            title,
            body,
            [trackingLabel],
          );
          result.tracking.push({
            repo: trackingRepo,
            title,
            action: "created",
            issue: created.number,
          });
        }
      } catch (error) {
        result.failed.push({
          repo: trackingRepo,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  result.ok =
    resumeReport(artifact, result.posted, result.tracking).exitCode === 0;
  return result;
}

/** The REST client the workflow step builds over fetch + FAMILY_TOKEN. */
export function githubRestClient(
  token: string,
  fetchImpl: typeof fetch = fetch,
): GithubClient {
  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "x-github-api-version": "2022-11-28",
  };
  const call = async (
    method: string,
    url: string,
    body?: Record<string, unknown>,
  ): Promise<unknown> => {
    const response = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      // Never echo the request headers — the token would land in the log.
      const text = await response.text().catch(() => "");
      throw new Error(
        `GitHub ${method} ${url} → ${response.status} ${text.slice(0, 200)}`,
      );
    }
    return response.json();
  };

  return {
    async listForRepo(repo, labels) {
      const { owner, name } = splitRepo(repo);
      const query = new URLSearchParams({
        state: "open",
        labels,
        per_page: "50",
      });
      const data = (await call(
        "GET",
        `https://api.github.com/repos/${owner}/${name}/issues?${query}`,
      )) as IssueRef[];
      return Array.isArray(data) ? data : [];
    },
    async create(repo, title, body, labels) {
      const { owner, name } = splitRepo(repo);
      const data = (await call(
        "POST",
        `https://api.github.com/repos/${owner}/${name}/issues`,
        { title, body, labels },
      )) as { number: number };
      return data;
    },
    async update(repo, number, body) {
      const { owner, name } = splitRepo(repo);
      const data = (await call(
        "PATCH",
        `https://api.github.com/repos/${owner}/${name}/issues/${number}`,
        { body },
      )) as { number: number };
      return data;
    },
  };
}

export interface CliOptions {
  artifactPath: string;
  token: string;
  dryRun: boolean;
  /** Repo that owns the universalize tracking issues (this repo). */
  trackingRepo: string;
}

export function parseCliArgs(argv: readonly string[]): CliOptions {
  let artifactPath: string | undefined;
  let dryRun = false;
  let trackingRepo = DEFAULT_TRACKING_REPO;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--artifact" && next !== undefined) {
      artifactPath = next;
      i += 1;
    } else if (arg === "--tracking-repo" && next !== undefined) {
      trackingRepo = next;
      i += 1;
    } else if (arg === "--dry-run") {
      dryRun = true;
    }
  }
  if (artifactPath === undefined) {
    throw new Error(
      "parity-poster: --artifact <path> is required (the attached parity-notice.json)",
    );
  }
  return {
    artifactPath,
    token: process.env.FAMILY_TOKEN ?? "",
    dryRun,
    trackingRepo,
  };
}

/** One summary block for the job log; names the missing rows, never secrets. */
export function summarize(
  result: PostResult,
  artifact: NoticeArtifact,
): string {
  const report = resumeReport(artifact, result.posted, result.tracking);
  return [
    `parity-poster: created ${result.created.length}, updated ${result.updated.length}, skipped ${result.skipped.length}, failed ${result.failed.length}, tracking ${result.tracking.length}`,
    report.missing.length > 0
      ? `parity-poster: missing ${report.missing.join(", ")} — the next run posts only these`
      : "parity-poster: every surface row landed",
  ].join("\n");
}

export interface MainDeps {
  artifact: NoticeArtifact;
  client: GithubClient;
  /** Client for the universalize tracking issues (this repo, default token). */
  trackingClient?: GithubClient;
  /** Repo that owns the tracking issues (defaults to this core repo). */
  trackingRepo?: string;
  log?: (line: string) => void;
}

/** The poster entry point, injectable so the workflow-path stays testable. */
export async function runPoster(deps: MainDeps): Promise<number> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const result = await postNotices(deps.artifact, deps.client, {
    warn: (message) => console.error(message),
    trackingGithub: deps.trackingClient,
    trackingRepo: deps.trackingRepo,
  });
  log(summarize(result, deps.artifact));
  return result.ok ? 0 : 1;
}

if (import.meta.main) {
  let options: CliOptions;
  try {
    options = parseCliArgs(Bun.argv.slice(2));
  } catch (error) {
    console.error(
      `::error::${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(2);
  }
  if (!options.token) {
    console.error(
      "::error::FAMILY_TOKEN is not configured — add the fine-grained PAT (issues:write on the provider repos) as a repository secret and re-run",
    );
    process.exit(1);
  }
  const artifact = JSON.parse(
    readFileSync(options.artifactPath, "utf8"),
  ) as NoticeArtifact;

  if (options.dryRun) {
    const target = artifact.rows.filter((row) => !row.planned).length;
    const planned = artifact.rows.filter((row) => row.planned).length;
    const tracking = (artifact.universalize ?? []).length;
    console.log(
      `parity-poster: dry-run — would post ${target} row(s), skip ${planned} planned, open ${tracking} tracking issue(s)`,
    );
    process.exit(0);
  }

  const client = githubRestClient(options.token);
  // The tracking issues live in THIS repo and use the default token: the
  // provider PAT has issues:write on the provider repos only, never here.
  const trackingToken = process.env.GITHUB_TOKEN ?? "";
  const trackingClient =
    trackingToken.length > 0 ? githubRestClient(trackingToken) : undefined;
  const code = await runPoster({
    artifact,
    client,
    trackingClient,
    trackingRepo: options.trackingRepo,
  });
  process.exit(code);
}
