/**
 * Usage command micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/usage.ts — the `<provider>-usage` command and
 * the `GET /v1/usage` client the debug report and the command share):
 *   - `currentMonthWindow` / `rollingWindow`: the UTC month and the clamped
 *     1–90 rolling window;
 *   - `parseUsageArgs`: the help aliases, a valid day count, the current-month
 *     default and the invalid-token row;
 *   - `formatTokens` / `formatCount`: the B/M/K ladder and the thousands
 *     separator;
 *   - `buildStaticUsageMessage`: the injected quota table (capped, uncapped,
 *     rolling) and the env-family hint;
 *   - `buildGpuUsageSection`: endpoints (dated and undated), the CLI balance
 *     and the active-job count, and the undefined answer when neither is present;
 *   - `buildUsageMessage`: the credits banner (bar, packs, frozen, period),
 *     the model rows, the all-time line and the GPU section;
 *   - `formatUsageError`: the 401/404/429/409/400/5xx and transport rows;
 *   - `fetchUsageReport`: a successful answer (with and without dedicated
 *     endpoints), a non-OK answer carrying Retry-After and the gateway detail,
 *     a malformed 200 body and a transport failure — never a throw;
 *   - `registerUsageCommand`: the registered command, its argument
 *     completions, and the handler's four branches (help, invalid, no key →
 *     the static table, a successful fetch → the rendered message, the GPU CLI
 *     enrichment and the failing fetch → the warning).
 *
 * Error taxonomy declared:
 *   4xx — a 401/404/409/400 answer becomes its own sentence in
 *         `formatUsageError`, with Retry-After on the 429 row;
 *   5xx — a 5xx status names the HTTP code and asks to retry shortly;
 *   timeout — the aborted fetch (the injected fetch rejects on the abort
 *         signal) folds into `{ ok: false, error: { detail } }`;
 *   partial stream — not raised: one JSON body per call, never a stream.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { GpuExec, GpuExecResult } from "../src/core/cli.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import {
  MAX_USAGE_WINDOW_DAYS,
  buildGpuUsageSection,
  buildStaticUsageMessage,
  buildUsageMessage,
  currentMonthWindow,
  fetchUsageReport,
  formatCount,
  formatTokens,
  formatUsageError,
  parseUsageArgs,
  registerUsageCommand,
  rollingWindow,
  usageLine,
  type UsageReport,
} from "../src/core/usage.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const NOW = new Date("2026-12-26T10:00:00.000Z");

beforeEach(() => {
  activateProfile(PROFILE);
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
});

afterEach(() => {
  deactivateProfile();
});

function report(overrides: Partial<UsageReport> = {}): UsageReport {
  return {
    object: "usage.report",
    start_date: "2026-12-01",
    end_date: "2026-12-26",
    data: [],
    totals: {
      prompt_tokens: 2_001_000,
      cached_tokens: 1_000_000,
      completion_tokens: 500_500,
      total_tokens: 3_000_000,
      api_requests: 11,
      credits: 120,
      by_model: [
        {
          model: "micro-chat-1",
          prompt_tokens: 2_000_000,
          completion_tokens: 500_000,
          cached_tokens: 1_000_000,
          total_tokens: 2_500_000,
          api_requests: 10,
          credits: 100,
        },
        {
          model: "micro-chat-2",
          prompt_tokens: 1_000,
          completion_tokens: 500,
          cached_tokens: 0,
          total_tokens: 0,
          api_requests: 1,
          credits: 20,
        },
      ],
    },
    all_time: {
      prompt_tokens: 6_000_000,
      completion_tokens: 3_000_000,
      total_tokens: 9_000_000,
      api_requests: 12_345,
      cached_at: "2026-12-25T00:00:00.000Z",
    },
    has_more: false,
    next_cursor: null,
    credits: {
      period_start: "2026-12-01T00:00:00.000Z",
      period_end: "2027-01-01T00:00:00.000Z",
      allowance: 1_000,
      used: 400,
      remaining: 600,
      pack_credits: 50,
      pack_expires_at: "2027-02-01T00:00:00.000Z",
      frozen: false,
    },
    ...overrides,
  };
}

function jsonResponse(payload: unknown, status = 200, headers = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function fetchReturning(
  handler: (url: string) => Response | Promise<Response>,
): typeof fetch {
  return ((url: string) => handler(url)) as unknown as typeof fetch;
}

describe("usage windows and args", () => {
  test("the current month window spans from the 1st to today", () => {
    expect(currentMonthWindow(NOW)).toEqual({
      start: "2026-12-01",
      end: "2026-12-26",
      days: 26,
    });
  });

  test("rolling windows clamp to 1-90 days", () => {
    expect(rollingWindow(7, NOW)).toEqual({
      start: "2026-12-20",
      end: "2026-12-26",
      days: 7,
    });
    expect(rollingWindow(0, NOW).days).toBe(1);
    expect(rollingWindow(500, NOW).days).toBe(MAX_USAGE_WINDOW_DAYS);
  });

  test("parseUsageArgs answers the four shapes", () => {
    expect(parseUsageArgs([], NOW)).toMatchObject({
      kind: "window",
      window: { days: 26 },
    });
    expect(parseUsageArgs(["help"], NOW)).toEqual({ kind: "help" });
    expect(parseUsageArgs(["-h"], NOW)).toEqual({ kind: "help" });
    expect(parseUsageArgs(["7"], NOW)).toMatchObject({
      kind: "window",
      window: { days: 7 },
    });
    expect(parseUsageArgs(["0"], NOW)).toMatchObject({ kind: "invalid" });
    expect(parseUsageArgs(["91"], NOW)).toMatchObject({ kind: "invalid" });
    expect(parseUsageArgs(["a", "b"], NOW)).toMatchObject({
      kind: "invalid",
      message: expect.stringContaining("Unknown argument"),
    });
  });

  test("the formatters cover the ladder", () => {
    expect(formatTokens(999)).toBe("999");
    expect(formatTokens(1_500)).toBe("1.5K");
    expect(formatTokens(2_000_000)).toBe("2.0M");
    expect(formatTokens(3_000_000_000)).toBe("3.0B");
    expect(formatCount(12_345.9)).toBe("12,345");
  });
});

describe("message builders", () => {
  test("the static quota table renders capped, uncapped and rolling rows", () => {
    const message = buildStaticUsageMessage(
      [
        { model: "micro-chat-1", label: "Micro Chat 1", monthlyCap: 2_000_000 },
        {
          model: "micro-chat-2",
          label: "Micro Chat 2",
          monthlyCap: 0,
          rollingWindowCap: 500_000,
          rollingWindowHours: 5,
        },
      ],
      NOW,
    );
    expect(message).toContain("micro Quota Status (static limits)");
    expect(message).toContain("2.0M");
    expect(message).toContain("uncapped");
    expect(message).toContain("rolling 500.0K/5h");
    expect(message).toContain("Next billing reset: 2026-12-31 UTC");
  });

  test("the GPU section covers endpoints, balance, jobs and the empty answer", () => {
    const endpoints = [
      { id: "d-1", base_model: "owner/model", created: 1_700_000_000 },
      { id: "d-2" },
    ];
    const section = buildGpuUsageSection(endpoints, {
      available_micros: 4_000_000,
      currency: "eur",
      active_jobs: [{ id: "j-1" }],
    });
    expect(section).toContain("Dedicated GPU");
    expect(section).toContain("d-1 · owner/model");
    expect(section).toContain("d-2 · legacy key");
    expect(section).toContain("Balance:");
    expect(section).toContain("active jobs: 1");
    expect(buildGpuUsageSection()).toBeUndefined();
    expect(buildGpuUsageSection([])).toBeUndefined();
  });

  test("the usage message carries the credits banner, model rows and all-time line", () => {
    const message = buildUsageMessage(report(), {
      now: NOW,
      dedicatedEndpoints: [{ id: "d-1", base_model: "owner/model" }],
      gpuStatus: { available_micros: 4_000_000 },
    });
    expect(message).toContain("Credits");
    expect(message).toContain("40.0% used");
    expect(message).toContain("packs: 50 cr (exp 2027-02-01)");
    expect(message).toContain("Period: 2026-12-01 → 2027-01-01 UTC");
    expect(message).toContain("micro-chat-1 · 2.0M in");
    expect(message).toContain("Total credits consumed: 120 (cr)");
    expect(message).toContain("All time: 9.0M tokens · 12,345 requests");
    expect(message).toContain("Dedicated GPU");
    expect(message).toContain("Source: GET /v1/usage");
  });

  test("a frozen account and a missing credits block are answered honestly", () => {
    const frozen = buildUsageMessage(
      report({
        credits: {
          ...report().credits!,
          frozen: true,
          pack_credits: 0,
          pack_expires_at: null,
        },
      }),
      NOW,
    );
    expect(frozen).toContain("Account frozen");
    const noCredits = buildUsageMessage(report({ credits: null }), NOW);
    expect(noCredits).toContain("Credits not available for this account");
  });
});

describe("formatUsageError — the error table", () => {
  test("each status maps to its own sentence", () => {
    expect(formatUsageError({ status: 401 })).toContain("rejected the API key");
    expect(formatUsageError({ status: 404 })).toContain("no usage identity");
    expect(formatUsageError({ status: 429, retryAfterSeconds: 30 })).toContain(
      "retry in 30s",
    );
    expect(formatUsageError({ status: 409 })).toContain(
      "reserved for a service key",
    );
    expect(formatUsageError({ status: 400 })).toContain(
      "rejected the /usage parameters",
    );
    expect(formatUsageError({ status: 503 })).toContain("HTTP 503");
    expect(formatUsageError({ detail: "boom" })).toContain("(boom)");
  });
});

describe("fetchUsageReport — the endpoint client", () => {
  test("a successful answer returns the report and any dedicated endpoints", async () => {
    const result = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning((url) => {
        if (url.includes("/dedicated/v1/models")) {
          return jsonResponse({
            object: "list",
            data: [{ id: "dedicated/gpu-1" }],
          });
        }
        return jsonResponse(report());
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.report.totals.credits).toBe(120);
      expect(result.dedicated).toEqual([{ id: "dedicated/gpu-1" }]);
    }
  });

  test("a non-OK answer carries the status, Retry-After and the gateway detail", async () => {
    const result = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning(() =>
        jsonResponse({ error: { message: "slow down" } }, 429, {
          "retry-after": "30",
        }),
      ),
    });
    expect(result).toEqual({
      ok: false,
      error: { status: 429, retryAfterSeconds: 30, detail: "slow down" },
    });
  });

  test("a non-JSON error body keeps the status alone", async () => {
    const result = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning(
        () => new Response("<html>bad gateway</html>", { status: 502 }),
      ),
    });
    expect(result).toEqual({ ok: false, error: { status: 502 } });
  });

  test("a malformed 200 body and a transport failure never throw", async () => {
    const malformed = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning(() => jsonResponse({ nope: true })),
    });
    expect(malformed).toEqual({
      ok: false,
      error: { detail: "unexpected payload from /v1/usage (no totals)" },
    });
    const broken = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      fetchImpl: fetchReturning(() => {
        throw new Error("socket hang up");
      }),
    });
    expect(broken).toEqual({
      ok: false,
      error: { detail: "socket hang up" },
    });
  });

  test("the timeout aborts the fetch and answers the transport error", async () => {
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new Error("aborted")),
        );
      })) as unknown as typeof fetch;
    const result = await fetchUsageReport({
      apiKey: "key-1",
      window: { start: "2026-12-01", end: "2026-12-26", days: 26 },
      baseUrl: "https://gateway.example/v1",
      timeoutMs: 5,
      fetchImpl: hanging,
    });
    expect(result).toEqual({ ok: false, error: { detail: "aborted" } });
  });
});

describe("registerUsageCommand — the command surface", () => {
  type Notify = { message: string; level: string };

  function harness(overrides: {
    fetchImpl?: typeof fetch;
    resolveApiKey?: () => Promise<string | undefined>;
    gpuExec?: GpuExec;
    quotas?: NonNullable<Parameters<typeof registerUsageCommand>[1]>["quotas"];
  }) {
    const notifications: Notify[] = [];
    let registered:
      | {
          name: string;
          description: string;
          getArgumentCompletions: (prefix: string) => unknown;
          handler: (args: string, ctx: unknown) => Promise<void>;
        }
      | undefined;
    registerUsageCommand(
      {
        registerCommand: (name: string, definition: never) => {
          registered = { name, ...(definition as object) } as never;
        },
      } as never,
      {
        ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
        ...(overrides.resolveApiKey
          ? { resolveApiKey: overrides.resolveApiKey }
          : {}),
        ...(overrides.gpuExec ? { gpuExec: overrides.gpuExec } : {}),
        ...(overrides.quotas ? { quotas: overrides.quotas } : {}),
      },
    );
    const ctx = {
      ui: {
        notify: (message: string, level: string) =>
          notifications.push({ message, level }),
      },
      modelRegistry: undefined,
    };
    return { registered: registered!, ctx, notifications };
  }

  test("the command registers with argument completions", () => {
    const { registered } = harness({});
    expect(registered.name).toBe("micro-usage");
    expect(registered.description).toContain("micro token usage");
    const completions = registered.getArgumentCompletions("") as Array<{
      value: string;
    }>;
    expect(completions.map((c) => c.value)).toContain("7");
    expect(registered.getArgumentCompletions("9")).toHaveLength(1);
    expect(registered.getArgumentCompletions("zzz")).toBeNull();
  });

  test("help and invalid args answer through the ui", async () => {
    const { registered, ctx, notifications } = harness({});
    await registered.handler("help", ctx);
    expect(notifications[0]).toEqual({
      message: usageLine(),
      level: "info",
    });
    await registered.handler("bogus", ctx);
    expect(notifications[1]?.level).toBe("warning");
    expect(notifications[1]?.message).toContain("Unknown argument");
  });

  test("no key shows the static quota table", async () => {
    const { registered, ctx, notifications } = harness({
      resolveApiKey: async () => undefined,
      quotas: [
        { model: "micro-chat-1", label: "Micro Chat 1", monthlyCap: 2_000_000 },
      ],
    });
    await registered.handler("", ctx);
    expect(notifications[0]?.message).toContain("Quota Status (static limits)");
  });

  test("a resolved key fetches and renders the report, with the GPU enrichment", async () => {
    const gpuExec: GpuExec = async (args): Promise<GpuExecResult> => {
      if (args.length === 1 && args[0] === "--version") {
        return { exitCode: 0, stdout: "micro 0.2.14\n", stderr: "" };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          available_micros: 4_000_000,
          currency: "eur",
          active_jobs: [],
        }),
        stderr: "",
      };
    };
    const { registered, ctx, notifications } = harness({
      resolveApiKey: async () => "key-1",
      fetchImpl: fetchReturning((url) =>
        url.includes("/dedicated/v1/models")
          ? jsonResponse({ object: "list", data: [] })
          : jsonResponse(report()),
      ),
      gpuExec,
    });
    await registered.handler("7", ctx);
    expect(notifications[0]?.message).toContain("Fetching usage");
    expect(notifications[1]?.message).toContain("Credits");
    expect(notifications[1]?.message).toContain("Balance:");
    expect(notifications[1]?.level).toBe("info");
  });

  test("a failing fetch answers the warning sentence", async () => {
    const { registered, ctx, notifications } = harness({
      resolveApiKey: async () => "key-1",
      fetchImpl: fetchReturning(() => jsonResponse({ error: {} }, 401)),
    });
    await registered.handler("", ctx);
    expect(notifications[1]?.level).toBe("warning");
    expect(notifications[1]?.message).toContain("rejected the API key");
  });
});
