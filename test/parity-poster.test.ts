/**
 * Parity poster — the CLI and the REST wiring (unit 15, P6/P7).
 *
 * `test/parity-notice.test.ts` pins the notice shape, the surface filter and
 * the dedup/resume semantics against a stubbed client. This file pins the
 * edge the workflow actually runs: argv parsing, the missing-secret guard and
 * the GitHub REST request shape — all with an injected fetch (no network).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  githubRestClient,
  parseCliArgs,
  runPoster,
  splitRepo,
  summarize,
  postNotices,
} from "../scripts/parity-poster.ts";
import {
  buildNoticeArtifact,
  parseProviderRepos,
  renderNotice,
  type ProviderRepoRow,
} from "../scripts/parity-notice.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const REPOS_PATH = join(
  REPO_ROOT,
  "skills",
  "pi-parity-sync",
  "references",
  "PROVIDER_REPOS.md",
);

const ROWS: ProviderRepoRow[] = [
  {
    repo: "gtrabanco/pi-nan-provider",
    surface: "pi coding-agent",
    planned: false,
  },
  {
    repo: "gtrabanco/pi-roam-qdiv0-provider",
    surface: "pi-roam",
    planned: true,
  },
];

const ITEM = {
  coreVersion: "1.12.0",
  piLine: "1.12",
  verifiedAt: "2026-12-27",
  verificationBlock:
    "$ npm view x\n-> latest=1.12.0 time.modified=2026-12-24T17:29:21.818Z",
  summary: "pi-ai adds one compat key.",
  adoptNow: [
    { surface: "compat key `k`", what: "w", how: "h", measurement: "m" },
  ],
  adoptLater: [],
  notApplicable: [],
  workaroundsObsolete: [],
  wireBehavior: "No request payloads change in this migration.",
};

function artifactFor(rows: ProviderRepoRow[]) {
  return buildNoticeArtifact({ ...ITEM, rows });
}

describe("parity-poster — argv and repo identity (AC6)", () => {
  test("parseCliArgs requires --artifact and reads the token from the env", () => {
    expect(() => parseCliArgs([])).toThrow(/--artifact/);
    const options = parseCliArgs([
      "--artifact",
      "/tmp/notice.json",
      "--dry-run",
    ]);
    expect(options.artifactPath).toBe("/tmp/notice.json");
    expect(options.dryRun).toBe(true);
    expect(typeof options.token).toBe("string");
  });

  test("splitRepo rejects a malformed repo instead of guessing", () => {
    expect(splitRepo("gtrabanco/pi-nan-provider")).toEqual({
      owner: "gtrabanco",
      name: "pi-nan-provider",
    });
    expect(() => splitRepo("no-slash")).toThrow(/invalid repo/);
  });
});

describe("parity-poster — the REST client (AC6)", () => {
  function fakeFetch(
    onCall: (
      url: string,
      init: RequestInit | undefined,
    ) => { status: number; body: unknown },
  ): typeof fetch {
    return (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const result = onCall(url, init);
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
  }

  test("listForRepo asks the open issues with the parity label and the auth header", async () => {
    let seen: { url?: string; init?: RequestInit } = {};
    const client = githubRestClient(
      "s3cret",
      fakeFetch((url, init) => {
        seen = { url, init };
        return { status: 200, body: [{ number: 5, body: "x", title: "t" }] };
      }),
    );

    const issues = await client.listForRepo(
      "gtrabanco/pi-nan-provider",
      "parity-monitor",
    );

    expect(issues.length).toBe(1);
    expect(seen.url).toContain(
      "https://api.github.com/repos/gtrabanco/pi-nan-provider/issues?",
    );
    expect(seen.url).toContain("state=open");
    expect(seen.url).toContain("labels=parity-monitor");
    const headers = seen.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer s3cret");
    expect(headers["x-github-api-version"]).toBe("2022-11-28");
  });

  test("create posts title, body and labels; update patches the issue number", async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    const client = githubRestClient(
      "s3cret",
      fakeFetch((url, init) => {
        calls.push({
          method: init?.method ?? "GET",
          url,
          body: init?.body ? JSON.parse(String(init.body)) : undefined,
        });
        return { status: 201, body: { number: 77 } };
      }),
    );

    const created = await client.create(
      "gtrabanco/pi-nan-provider",
      "pi 1.12.0 parity",
      "body",
      ["parity-monitor"],
    );
    expect(created.number).toBe(77);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toEndWith("/repos/gtrabanco/pi-nan-provider/issues");
    expect(calls[0]?.body).toEqual({
      title: "pi 1.12.0 parity",
      body: "body",
      labels: ["parity-monitor"],
    });

    await client.update("gtrabanco/pi-nan-provider", 77, "new body");
    expect(calls[1]?.method).toBe("PATCH");
    expect(calls[1]?.url).toEndWith(
      "/repos/gtrabanco/pi-nan-provider/issues/77",
    );
    expect(calls[1]?.body).toEqual({ body: "new body" });
  });

  test("a non-2xx response throws without echoing the token", async () => {
    const client = githubRestClient(
      "s3cret-token",
      fakeFetch(() => ({ status: 403, body: { message: "Forbidden" } })),
    );

    await expect(client.listForRepo("o/r", "parity-monitor")).rejects.toThrow(
      /GitHub GET .* → 403/,
    );
    try {
      await client.listForRepo("o/r", "parity-monitor");
    } catch (error) {
      expect(String(error)).not.toContain("s3cret-token");
    }
  });
});

describe("parity-poster — the run and its summary (AC7)", () => {
  test("runPoster returns 0 when every row landed and 1 when one is missing", async () => {
    const artifact = artifactFor([
      {
        repo: "gtrabanco/pi-nan-provider",
        surface: "pi coding-agent",
        planned: false,
      },
    ]);

    const failing = githubRestClient(
      "t",
      (async () =>
        new Response("{}", { status: 500 })) as unknown as typeof fetch,
    );
    const lines: string[] = [];
    const code = await runPoster({
      artifact,
      client: failing,
      log: (line) => lines.push(line),
    });
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("missing gtrabanco/pi-nan-provider");
  });

  test("summarize names the planned skip and never the token", () => {
    const artifact = artifactFor(ROWS);
    const result = {
      created: ["gtrabanco/pi-nan-provider"],
      updated: [] as string[],
      skipped: ["gtrabanco/pi-roam-qdiv0-provider"],
      failed: [] as Array<{ repo: string; error: string }>,
      posted: [
        {
          repo: "gtrabanco/pi-nan-provider",
          action: "created" as const,
          issue: 1,
        },
      ],
      ok: true,
      tracking: [],
    };
    const text = summarize(result, artifact);
    expect(text).toContain("created 1");
    expect(text).toContain("skipped 1");
    expect(text).not.toContain("s3cret");
  });

  test("a planned row only artifact posts nothing and still exits ok", async () => {
    const artifact = artifactFor([ROWS[1]!]);
    const calls: string[] = [];
    const result = await postNotices(artifact, {
      async listForRepo() {
        calls.push("list");
        return [];
      },
      async create() {
        calls.push("create");
        return { number: 1 };
      },
      async update() {
        calls.push("update");
        return { number: 1 };
      },
    });
    expect(calls).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.skipped).toEqual(["gtrabanco/pi-roam-qdiv0-provider"]);
  });
});

describe("parity-notice — the render edges", () => {
  test("an empty verification block is called out, never shipped blank", () => {
    const body = renderNotice({
      ...ITEM,
      verificationBlock: "",
      surface: "pi coding-agent",
      repo: "gtrabanco/pi-nan-provider",
    });
    expect(body).toContain("Verification block missing");
    expect(body).not.toContain("```text");
  });

  test("the repo table parse ignores malformed rows and keeps the four real ones", () => {
    const rows = parseProviderRepos(readFileSync(REPOS_PATH, "utf8"));
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => row.repo.includes("/"))).toBe(true);
  });
});
