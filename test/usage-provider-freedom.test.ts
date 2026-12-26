/**
 * AC6 (unit 12, P11) — usage as a service, and the provider table leaves the
 * core.
 *
 * The usage machinery a pi-roam provider keeps per thing is provider-parametric:
 * the endpoint path, the timeout, the window rule and the quota table all
 * arrive injected, so `src/core/usage.ts` names no provider and ships no
 * `MODEL_QUOTAS` table of its own. Consumption crosses the wire as the
 * endpoint's snake_case `UsageReport`; the widget-facing snapshot is the
 * camelCase shape the kind keeps (`UsageSnapshot`), built by the service.
 *
 * What this suite pins:
 *   - `src/core/usage.ts` names no provider: no `MODEL_QUOTAS`, no
 *     `deepseek`, no `mimo`, no `DeepSeek`, no `MiMo` (the DoD vendor-mark
 *     bullet);
 *   - `usageWindow(days, now?)` clamps to 1..90 inclusive days, UTC, ending
 *     today — the window rule the service asks with;
 *   - `fetchUsageReport` reads `GET <baseUrl><path>?start_date&end_date&limit=1`
 *     with the Bearer key, the attribution header when the provider enables it,
 *     never throws (a 429 keeps its `retryAfterSeconds`, a non-JSON error body
 *     still reports its status), and accepts the endpoint path injected;
 *   - `usageSnapshotOf(report, days, at)` folds the endpoint's report into the
 *     widget's snapshot: totals, the credits section omitted when the account
 *     is not billed in credits, the per-model rows heaviest-credit first and
 *     capped, a model's credits defaulting when the endpoint omits them;
 *   - `quotaRows(table)` answers the static quota table an injected provider
 *     table renders, and `buildStaticUsageMessage(now)` renders it with no
 *     provider row hardcoded in the core;
 *   - the usage module is host-free: importing `./pi-roam` resolves no
 *     `@earendil-works/*` specifier at evaluation.
 *
 * RED-first: this suite fails against a tree where `src/core/usage.ts` still
 * carries `MODEL_QUOTAS` and `src/pi-roam/usage.ts` does not exist.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { activateProfile, type CoreProfile } from "../src/core/index.ts";
import { buildStaticUsageMessage } from "../src/core/usage.ts";
import {
  fetchUsageReport,
  quotaRows,
  USAGE_PATH,
  USAGE_TIMEOUT_MS,
  usageSnapshotOf,
  usageWindow,
  type QuotaRow,
  type UsageReport,
} from "../src/pi-roam/usage.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const USAGE_SOURCE = resolve(REPO_ROOT, "src", "core", "usage.ts");

const PROFILE: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  packageName: "@acme/pi-provider",
  defaultBaseUrl: "https://api.acme.test/v1",
  signals: {},
};

const QUOTAS: readonly QuotaRow[] = [
  { model: "acme-flash", label: "Acme Flash", monthlyCap: 3_000_000_000 },
  {
    model: "acme-pro",
    label: "Acme Pro",
    monthlyCap: 0,
    rollingWindowCap: 400_000_000,
    rollingWindowHours: 4,
  },
];

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

beforeEach(() => {
  activateProfile(PROFILE);
});

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** One `/usage` answer, as the endpoint writes it. */
function report(overrides: Partial<UsageReport> = {}): UsageReport {
  return {
    object: "usage.report",
    start_date: "2026-12-01",
    end_date: "2026-12-26",
    data: [],
    totals: {
      prompt_tokens: 1_000_000,
      cached_tokens: 250_000,
      completion_tokens: 100_000,
      total_tokens: 1_100_000,
      api_requests: 42,
      credits: 12.5,
      by_model: [
        {
          model: "acme-flash",
          prompt_tokens: 600_000,
          cached_tokens: 100_000,
          completion_tokens: 50_000,
          total_tokens: 650_000,
          api_requests: 30,
          credits: 2.5,
        },
        {
          model: "acme-pro",
          prompt_tokens: 400_000,
          cached_tokens: 150_000,
          completion_tokens: 50_000,
          total_tokens: 450_000,
          api_requests: 12,
          credits: 10,
        },
      ],
    },
    all_time: {
      prompt_tokens: 5_000_000,
      completion_tokens: 500_000,
      total_tokens: 5_500_000,
      api_requests: 200,
      cached_at: "2026-12-25T00:00:00Z",
    },
    has_more: false,
    next_cursor: null,
    credits: {
      period_start: "2026-12-01T00:00:00Z",
      period_end: "2027-01-01T00:00:00Z",
      allowance: 100,
      used: 25,
      remaining: 75,
      pack_credits: 0,
      pack_expires_at: null,
      frozen: false,
    },
    ...overrides,
  };
}

describe("the core usage module names no provider (AC6)", () => {
  test("MODEL_QUOTAS and every provider row leave src/core/usage.ts", () => {
    const source = readFileSync(USAGE_SOURCE, "utf-8");
    expect(source).not.toMatch(/MODEL_QUOTAS/);
    expect(source).not.toMatch(/deepseek|DeepSeek|mimo|MiMo/);
  });
});

describe("the usage window is the endpoint's own rule (AC6)", () => {
  test("usageWindow clamps to 1..90 inclusive days ending today (UTC)", () => {
    const now = new Date("2026-12-26T12:00:00Z");
    const week = usageWindow(7, now);
    expect(week.days).toBe(7);
    expect(week.end).toBe("2026-12-26");
    expect(week.start).toBe("2026-12-20");
    // The endpoint rejects wider windows with 400: the rule clamps, never asks.
    expect(usageWindow(400, now).days).toBe(90);
    expect(usageWindow(0, now).days).toBe(1);
    expect(usageWindow(-3, now).days).toBe(1);
  });
});

describe("the endpoint client never throws and keeps the endpoint's error shape (AC6)", () => {
  test("fetchUsageReport asks the injected path with the window and a Bearer key", async () => {
    const seen: { url?: string; auth?: string } = {};
    const fetchImpl = (async (
      url: string | URL | Request,
      init?: RequestInit,
    ) => {
      seen.url = String(url);
      const headers = init?.headers as Record<string, string> | undefined;
      seen.auth = headers?.Authorization;
      return new Response(JSON.stringify(report()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const result = await fetchUsageReport({
      apiKey: "sk-acme-test",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://api.acme.test/v1",
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(seen.url).toBe(
      "https://api.acme.test/v1/usage?start_date=2026-12-01&end_date=2026-12-26&limit=1",
    );
    expect(seen.auth).toBe("Bearer sk-acme-test");
    // The window is the whole request: no daily rows are read.
    expect(result.ok && result.report.totals.total_tokens).toBe(1_100_000);
  });

  test("fetchUsageReport reports a 429 with its Retry-After and never throws", async () => {
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ error: { message: "slow down" } }), {
        status: 429,
        headers: { "content-type": "application/json", "retry-after": "12" },
      })) as unknown as typeof fetch;

    const result = await fetchUsageReport({
      apiKey: "sk-acme-test",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://api.acme.test/v1",
      fetchImpl,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.status).toBe(429);
      expect(result.error.retryAfterSeconds).toBe(12);
      expect(result.error.detail).toBe("slow down");
    }
  });

  test("a non-JSON error body still reports its status; a transport failure a detail", async () => {
    const htmlFailure = (async () =>
      new Response("<html>502</html>", {
        status: 502,
      })) as unknown as typeof fetch;
    const refused = await fetchUsageReport({
      apiKey: "sk-acme-test",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://api.acme.test/v1",
      fetchImpl: htmlFailure,
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.status).toBe(502);

    const broken = (async () => {
      throw new Error("connection refused");
    }) as unknown as typeof fetch;
    const down = await fetchUsageReport({
      apiKey: "sk-acme-test",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://api.acme.test/v1",
      fetchImpl: broken,
    });
    expect(down.ok).toBe(false);
    if (!down.ok) expect(down.error.detail).toBe("connection refused");
  });

  test("the endpoint path is injectable and the constants are the documented ones", async () => {
    expect(USAGE_PATH).toBe("/usage");
    expect(USAGE_TIMEOUT_MS).toBe(10_000);
    const seen: string[] = [];
    const fetchImpl = (async (url: string | URL | Request) => {
      seen.push(String(url));
      return new Response(JSON.stringify(report()), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as unknown as typeof fetch;
    await fetchUsageReport({
      apiKey: "sk-acme-test",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://api.acme.test/v1",
      path: "/v2/quota/usage",
      fetchImpl,
    });
    expect(seen[0]).toContain("/v2/quota/usage?start_date=");
  });
});

describe("the snapshot the kind keeps is built from the endpoint's report (AC6)", () => {
  test("usageSnapshotOf folds totals, credits and the per-model rows", () => {
    const snapshot = usageSnapshotOf(report(), 30, 1_700_000_000_000);
    expect(snapshot.status).toBe("ok");
    expect(snapshot.at).toBe(1_700_000_000_000);
    expect(snapshot.days).toBe(30);
    expect(snapshot.totals).toEqual({
      promptTokens: 1_000_000,
      cachedTokens: 250_000,
      completionTokens: 100_000,
      apiRequests: 42,
      credits: 12.5,
    });
    expect(snapshot.credits).toEqual({
      allowance: 100,
      used: 25,
      remaining: 75,
      packCredits: 0,
      frozen: false,
      periodStart: "2026-12-01T00:00:00Z",
      periodEnd: "2027-01-01T00:00:00Z",
    });
    // Heaviest credit row first, each with its model name.
    expect(snapshot.byModel?.map((m) => m.model)).toEqual([
      "acme-pro",
      "acme-flash",
    ]);
    expect(snapshot.byModel?.[0]).toMatchObject({
      model: "acme-pro",
      promptTokens: 400_000,
      cachedTokens: 150_000,
      completionTokens: 50_000,
      apiRequests: 12,
      credits: 10,
    });
  });

  test("an account not billed in credits keeps the credits section out", () => {
    const snapshot = usageSnapshotOf(report({ credits: null }), 30, 1);
    expect(snapshot.credits).toBeUndefined();
    expect(snapshot.status).toBe("ok");
  });

  test("the per-model breakdown is capped and a missing credit value defaults", () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({
      model: `acme-m${index}`,
      prompt_tokens: 1000 + index,
      cached_tokens: 100,
      completion_tokens: 50,
      total_tokens: 1050 + index,
      api_requests: 1,
      credits: index,
    }));
    const snapshot = usageSnapshotOf(
      report({
        totals: {
          prompt_tokens: 30_000,
          cached_tokens: 3_000,
          completion_tokens: 1_500,
          total_tokens: 31_500,
          api_requests: 30,
          credits: 435,
          by_model: rows,
        },
      }),
      30,
      1,
    );
    expect(snapshot.byModel?.length).toBe(24);
    expect(snapshot.byModel?.[0]!.credits).toBe(29);
    // A row the endpoint reports without credits still lands a number.
    const noCredits = usageSnapshotOf(
      report({
        totals: {
          prompt_tokens: 1,
          cached_tokens: 0,
          completion_tokens: 0,
          total_tokens: 1,
          api_requests: 1,
          credits: 0,
          by_model: [
            {
              model: "acme-flash",
              prompt_tokens: 1,
              cached_tokens: 0,
              completion_tokens: 0,
              total_tokens: 1,
              api_requests: 1,
              credits: undefined as never,
            },
          ],
        },
      }),
      30,
      1,
    );
    expect(noCredits.byModel?.[0]!.credits).toBe(0);
  });
});

describe("the static quota table is the provider's injected data (AC6)", () => {
  test("quotaRows answers the rows the provider declared, in order", () => {
    const rows = quotaRows(QUOTAS);
    expect(rows.map((row) => row.model)).toEqual(["acme-flash", "acme-pro"]);
    expect(rows[0]!.monthlyCap).toBe(3_000_000_000);
    expect(rows[1]!.rollingWindowCap).toBe(400_000_000);
  });

  test("buildStaticUsageMessage renders the injected table and names no provider", () => {
    const message = buildStaticUsageMessage(
      QUOTAS,
      new Date("2026-12-26T12:00:00Z"),
    );
    expect(message).toContain("Acme Quota Status (static limits)");
    expect(message).toContain("Acme Flash");
    expect(message).toContain("3.0B");
    expect(message).toContain("uncapped");
    expect(message).toContain("rolling 400.0M/4h");
    expect(message).toContain("ACME_API_KEY");
    // The core carries no provider row of its own.
    expect(message).not.toMatch(/deepseek|DeepSeek|mimo|MiMo/i);
  });

  test("an empty table still renders the header and the key hint", () => {
    const message = buildStaticUsageMessage(
      [],
      new Date("2026-12-26T12:00:00Z"),
    );
    expect(message).toContain("Acme Quota Status (static limits)");
    expect(message).toContain("ACME_API_KEY");
  });
});

describe("the usage service stays server-safe (AC6)", () => {
  test("importing the pi-roam namespace resolves no @earendil-works specifier", async () => {
    const dir = tempDir("pi-provider-core-usage-");
    try {
      const probe = join(dir, "probe.mjs");
      const entry = resolve(REPO_ROOT, "src", "pi-roam", "index.ts");
      writeFileSync(
        probe,
        `await import(${JSON.stringify(pathToFileURL(entry).href)});\n` +
          `process.stdout.write("ok");\n`,
      );
      const proc = Bun.spawnSync([process.execPath, probe], { cwd: REPO_ROOT });
      expect(proc.stderr.toString()).not.toContain("@earendil-works");
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toContain("ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the pi-roam usage module names no single provider", () => {
    const source = readFileSync(
      resolve(REPO_ROOT, "src", "pi-roam", "usage.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/nan-provider|qdiv0|deepseek|mimo/i);
  });
});
