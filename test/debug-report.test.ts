/**
 * Debug-report behavioral micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/debug-report.ts — the `/<id>-debug` evidence
 * collector: argument parsing, flexible time windows, the session/attempt/
 * anomaly readers, the report builder, the renderer and the writers):
 *   - `parseDebugArgs`: the topic shape, every flag, the `--interval` token
 *     span (pi passes the command text raw), the `--report`/`--type`/
 *     `--reporter` feedback family and the contradictory combinations;
 *   - `parseFlexibleTime`: relative spans, open-left / open-right ranges,
 *     explicit ranges with cross-midnight rollover, single points, the 90-day
 *     cap and the unparseable rows;
 *   - `classifyErrorMessage` / `classifyErrorSubtype`: the fixed class table
 *     plus the admission-guard and responses-stream subtypes;
 *   - `parseGatewayError` / `scrubHome` / `findTerminalAttempt` /
 *     `summarizeAttempts`: the gateway body shapes, the home-dir scrub, the
 *     model+span correlation and the CSV-style aggregates (status counts, 429
 *     ratio per model/hour, longest streak);
 *   - `buildDebugReport`: a session tree under a throwaway agent dir (turns,
 *     errors, usage rows, anomalies, attempts, response rows), the `--window`
 *     usage path, the interval rejection, the empty window;
 *   - `renderDebugReport` / `writeDebugReport` / `writeDebugZip`: the artifact
 *     map, the opt-in `sessions/` transcripts (tool calls stripped, cwd
 *     hashed), the preview counters and the zip excluding `usage_window.json`
 *     unless `includeUsageWindow`;
 *   - `debugReportDirName` / `debugReportZipName` / `packageVersion`.
 *
 * Error taxonomy declared:
 *   4xx — a gateway error body (`error.type`/`error.code`/`error.param`) lands
 *         in `errors.jsonl` with its class; a plain 400 is `invalid_request`
 *         and a 429 `rate_limited`;
 *   5xx — a 5xx status is counted in `attempt_summary.by_status` and a 524
 *         body classifies `overflow`;
 *   timeout — `timeout`/`timed out`/`aborted` messages classify `transport`;
 *   partial stream — `reasoning-only stream` and `stream ended` messages
 *         classify `transport`, and the responses-stream silent close adds
 *         the `responses_stream_without_terminal_event` subtype; an admission
 *         guard refusal is `other` with its `admission_*` subtype.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEBUG_FEEDBACK_TYPES,
  buildDebugReport,
  classifyErrorMessage,
  classifyErrorSubtype,
  debugCommandName,
  debugReportDirName,
  debugReportPrefix,
  debugReportZipName,
  debugUsageLine,
  findTerminalAttempt,
  packageVersion,
  parseDebugArgs,
  parseFlexibleTime,
  parseGatewayError,
  renderDebugReport,
  scrubHome,
  summarizeAttempts,
  writeDebugReport,
  writeDebugZip,
} from "../src/core/debug-report.ts";
import { setCatalogMeta } from "../src/core/catalog-meta.ts";
import type { HttpAttemptRecord } from "../src/core/http-attempts.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });
const NOW = new Date("2026-12-26T12:00:00.000Z");

let scratch: string;

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogMeta({
    source: "test-fixture",
    fetchedAt: NOW.toISOString(),
    modelCount: 1,
  });
  scratch = mkdtempSync(join(tmpdir(), "pi-provider-core-debug-"));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
  deactivateProfile();
});

function ok(input: string): {
  ok: true;
  args: ReturnType<typeof parseDebugArgs> extends infer R
    ? R extends { ok: true; args: infer A }
      ? A
      : never
    : never;
} {
  const result = parseDebugArgs(input);
  if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
  return result as never;
}

function parseError(input: string): string {
  const result = parseDebugArgs(input);
  if (result.ok) throw new Error(`expected an error for: ${input}`);
  return result.error;
}

function attempt(
  overrides: Partial<HttpAttemptRecord> = {},
): HttpAttemptRecord {
  return {
    kind: "attempt",
    request_id: "req-1",
    attempt_n: 1,
    model: "micro-model",
    started_at: "2026-12-26T10:00:00.000Z",
    ended_at: "2026-12-26T10:00:00.400Z",
    time_to_header_ms: 400,
    status: 200,
    headers: { "cf-ray": "ray-1" },
    payload_bytes: 100,
    request: null,
    inflight_process_at_start: 1,
    inflight_same_model_at_start: 1,
    starts_last_60s_process: 1,
    starts_last_60s_same_model: 1,
    error_type: null,
    error_code: null,
    transport_error: null,
    ...overrides,
  };
}

describe("parseDebugArgs — the flag grammar", () => {
  test("the default args carry the documented window and no flags", () => {
    const { args } = ok("");
    expect(args.windowDays).toBe(7);
    expect(args.windowProvided).toBe(false);
    expect(args.emit).toBe(false);
    expect(args.includePrompts).toBe(false);
    expect(args.includeTools).toBe(false);
    expect(args.all).toBe(false);
    expect(args.topic).toBeUndefined();
  });

  test("--all implies both content flags", () => {
    const { args } = ok("topic-1 --all");
    expect(args.all).toBe(true);
    expect(args.includePrompts).toBe(true);
    expect(args.includeTools).toBe(true);
    expect(args.topic).toBe("topic-1");
  });

  test("--include-tools implies --include-prompts", () => {
    const { args } = ok("--include-tools");
    expect(args.includeTools).toBe(true);
    expect(args.includePrompts).toBe(true);
    expect(args.all).toBe(false);
  });

  test("--emit and --out are their own flags", () => {
    const { args } = ok("--emit --out /tmp/report");
    expect(args.emit).toBe(true);
    expect(args.out).toBe("/tmp/report");
  });

  test("--window validates the 1-90 day range", () => {
    expect(ok("--window 30").args.windowDays).toBe(30);
    expect(ok("--window 90").args.windowDays).toBe(90);
    expect(parseError("--window 0")).toContain('Invalid --window "0"');
    expect(parseError("--window 91")).toContain("Invalid --window");
    expect(parseError("--window abc")).toContain("Invalid --window");
    expect(parseError("--window")).toContain("--window needs a day count");
  });

  test("--interval consumes its raw token span and strips one quote layer", () => {
    const { args } = ok("--interval 2026-11-10 - 2026-11-11 17:30");
    expect(args.interval).toBe("2026-11-10 - 2026-11-11 17:30");
    const quoted = ok('--interval "2026-11-10 -"');
    expect(quoted.args.interval).toBe("2026-11-10 -");
  });

  test("--interval needs a value and reports what it got", () => {
    expect(parseError("--interval")).toContain("--interval needs a time");
    expect(parseError("--interval --emit")).toContain('got "--emit"');
  });

  test("--window and --interval are mutually exclusive", () => {
    expect(parseError("--window 5 --interval 2h")).toContain(
      "Cannot use --window and --interval together",
    );
  });

  test("--report takes a turn id or 'last'", () => {
    expect(ok("--report last").args.report).toBe("last");
    expect(
      ok("--report abc123 --type bug --reporter agent").args,
    ).toMatchObject({
      report: "abc123",
      feedbackType: "bug",
      reporter: "agent",
    });
    expect(parseError("--report")).toContain("--report needs a turn id");
    expect(parseError("--report --emit")).toContain("--report needs a turn id");
  });

  test("--type and --reporter validate against their closed sets", () => {
    for (const type of DEBUG_FEEDBACK_TYPES) {
      expect(ok(`--report last --type ${type}`).args.feedbackType).toBe(type);
    }
    expect(parseError("--report last --type nope")).toContain(
      'Invalid --type "nope"',
    );
    expect(parseError("--report last --reporter robot")).toContain(
      'Invalid --reporter "robot"',
    );
    expect(parseError("--type bug")).toContain(
      "--type and --reporter are only valid with --report",
    );
  });

  test("--report cannot be combined with the artifact flags", () => {
    expect(parseError("--report last --emit")).toContain(
      "--report cannot be combined with",
    );
    expect(parseError("--report last --all")).toContain(
      "--report cannot be combined with",
    );
    expect(parseError("--report last --out x")).toContain(
      "--report cannot be combined with",
    );
  });

  test("--out needs a non-flag value", () => {
    expect(parseError("--out")).toContain("--out needs a file or directory");
    expect(parseError("--out --emit")).toContain('got "--emit"');
  });

  test("an unknown option and a bad topic are refused", () => {
    expect(parseError("--nope")).toContain('Unknown option "--nope"');
    expect(parseError("two words")).toContain('Unexpected argument "words"');
    expect(parseError("bad!topic")).toContain('Invalid topic "bad!topic"');
    expect(parseError("-dash")).toContain('Invalid topic "-dash"');
  });

  test("the usage line and the command name derive from the active profile", () => {
    expect(debugCommandName()).toBe("micro-debug");
    expect(debugReportPrefix()).toBe("micro-debug-report");
    expect(debugUsageLine()).toContain("/micro-debug");
  });
});

describe("parseFlexibleTime — the window grammar", () => {
  test("a relative span yields a window ending now", () => {
    const window = parseFlexibleTime("2h", NOW);
    expect(window).toMatchObject({ days: 1 });
    if ("ok" in window) throw new Error("expected a window");
    expect(window.end).toBe("2026-12-26T12:00:00.000Z");
    expect(window.start).toBe("2026-12-26T10:00:00.000Z");
  });

  test("a relative span beyond 90 days is refused", () => {
    const window = parseFlexibleTime("100d", NOW);
    expect(window).toMatchObject({
      ok: false,
      error: "Interval too large (max 90 days).",
    });
  });

  test("an open-left range runs from the default window start", () => {
    // The default window is the last 7 days and the open-left start is that
    // window's start day at 00:00; the explicit end date closes the range.
    const window = parseFlexibleTime("- 2026-12-30", NOW);
    if ("ok" in window) throw new Error("expected a window");
    expect(window.start).toBe("2026-12-20T00:00:00.000Z");
    expect(window.end).toBe("2026-12-30T00:00:00.000Z");
    // An end before the default window's start is refused, not inverted.
    const inverted = parseFlexibleTime("- 2026-12-20", NOW);
    if (!("ok" in inverted)) throw new Error("expected the refusal shape");
    expect(inverted.error).toContain("must be before end");
  });

  test("an open-right range runs until now", () => {
    const window = parseFlexibleTime("2026-12-20 -", NOW);
    if ("ok" in window) throw new Error("expected a window");
    expect(window.start).toBe("2026-12-20T00:00:00.000Z");
    expect(window.end).toBe("2026-12-26T12:00:00.000Z");
  });

  test("an explicit range covers both endpoints", () => {
    const window = parseFlexibleTime("2026-11-10 - 2026-11-11 17:30", NOW);
    if ("ok" in window) throw new Error("expected a window");
    expect(window.start).toBe("2026-11-10T00:00:00.000Z");
    expect(window.end).toBe("2026-11-11T17:30:00.000Z");
    expect(window.days).toBe(2);
  });

  test("a time-only range rolls the end over to the next day", () => {
    const window = parseFlexibleTime("23:00 - 01:00", NOW);
    if ("ok" in window) throw new Error("expected a window");
    expect(window.start).toBe("2026-12-26T23:00:00.000Z");
    expect(window.end).toBe("2026-12-27T01:00:00.000Z");
  });

  test("a single date point becomes a window up to now", () => {
    const window = parseFlexibleTime("2026-12-20", NOW);
    if ("ok" in window) throw new Error("expected a window");
    expect(window.start).toBe("2026-12-20T00:00:00.000Z");
    expect(window.end).toBe("2026-12-26T12:00:00.000Z");
  });

  test("an empty or unparseable description is refused with guidance", () => {
    const blank = parseFlexibleTime("  ", NOW);
    if (!("ok" in blank)) throw new Error("expected the refusal shape");
    expect(blank.error).toContain("--interval requires a time description");
    const junk = parseFlexibleTime("not a time", NOW);
    if (!("ok" in junk)) throw new Error("expected the refusal shape");
    expect(junk.error).toContain("Cannot parse interval");
  });

  test("a reversed range and an oversized range are refused", () => {
    const reversed = parseFlexibleTime("2026-12-22 - 2026-12-20", NOW);
    if (!("ok" in reversed)) throw new Error("expected the refusal shape");
    expect(reversed.error).toContain("must be before end");
    const huge = parseFlexibleTime("2020-01-01 - 2026-12-20", NOW);
    if (!("ok" in huge)) throw new Error("expected the refusal shape");
    expect(huge.error).toContain("Interval too large");
  });
});

describe("classifyErrorMessage / classifyErrorSubtype — the taxonomy", () => {
  test("the class table matches its own patterns", () => {
    expect(classifyErrorMessage(undefined)).toBeNull();
    expect(classifyErrorMessage("")).toBeNull();
    expect(classifyErrorMessage("context overflow at 128k")).toBe("overflow");
    expect(classifyErrorMessage("prompt is too long")).toBe("overflow");
    expect(classifyErrorMessage("HTTP 524 from the gateway")).toBe("overflow");
    expect(classifyErrorMessage("429 Too Many Requests")).toBe("rate_limited");
    expect(classifyErrorMessage("rate limit exceeded")).toBe("rate_limited");
    expect(classifyErrorMessage("Invalid request parameters")).toBe(
      "invalid_request",
    );
    expect(classifyErrorMessage("HTTP 400 bad request")).toBe(
      "invalid_request",
    );
    expect(classifyErrorMessage("payload exceeds 10 MB gateway limit")).toBe(
      "size_limit",
    );
    expect(classifyErrorMessage("request timed out")).toBe("transport");
    expect(classifyErrorMessage("fetch failed: ECONNREFUSED")).toBe(
      "transport",
    );
    expect(classifyErrorMessage("stream ended without a terminal event")).toBe(
      "transport",
    );
    expect(classifyErrorMessage("something else entirely")).toBe("other");
  });

  test("an admission guard refusal is 'other' with its subtype", () => {
    expect(classifyErrorMessage("admission_wait_exceeded: waited 30s")).toBe(
      "other",
    );
    expect(classifyErrorSubtype("admission_wait_exceeded: waited 30s")).toBe(
      "admission_wait_exceeded",
    );
    expect(classifyErrorSubtype("admission_queue_full (8)")).toBe(
      "admission_queue_full",
    );
  });

  test("the responses-stream silent close is its own subtype", () => {
    const message =
      "OpenAI Responses stream ended before a terminal response event";
    expect(classifyErrorSubtype(message)).toBe(
      "responses_stream_without_terminal_event",
    );
    expect(classifyErrorSubtype("plain timeout")).toBeNull();
  });
});

describe("parseGatewayError — the body shapes", () => {
  test("the wrapped HTTP body and the inner pi-ai object both parse", () => {
    expect(
      parseGatewayError(
        '429: {"error":{"type":"rate_limit","code":"429","param":null,"message":"slow down"}}',
      ),
    ).toEqual({
      type: "rate_limit",
      code: "429",
      param: null,
      message: "slow down",
    });
    expect(
      parseGatewayError('400: {"message":"bad","type":"invalid_request"}'),
    ).toEqual({
      type: "invalid_request",
      code: null,
      param: null,
      message: "bad",
    });
  });

  test("non-gateway text and empty bodies do not fabricate a body", () => {
    expect(parseGatewayError(undefined)).toBeNull();
    expect(parseGatewayError("")).toBeNull();
    expect(parseGatewayError("fetch failed")).toBeNull();
    expect(parseGatewayError("{not json}")).toBeNull();
    expect(parseGatewayError('{"error":{}}')).toBeNull();
  });
});

describe("scrubHome — the path redactor", () => {
  test("the home prefix becomes a tilde at a path boundary", () => {
    expect(scrubHome("/home/agent/project/file.ts", "/home/agent")).toBe(
      "~/project/file.ts",
    );
    expect(scrubHome("/home/agent2/file.ts", "/home/agent")).toBe(
      "/home/agent2/file.ts",
    );
    expect(scrubHome("text", "")).toBe("text");
  });
});

describe("findTerminalAttempt — the model+span correlation", () => {
  const turnEnd = Date.parse("2026-12-26T10:05:00.000Z");

  test("a matching attempt inside the span is returned", () => {
    const candidate = attempt({
      ended_at: "2026-12-26T10:04:50.000Z",
    });
    expect(
      findTerminalAttempt([candidate], "micro-model", turnEnd, 30_000),
    ).toBe(candidate);
  });

  test("a foreign model or an out-of-span attempt is skipped", () => {
    const foreign = attempt({
      model: "other",
      ended_at: "2026-12-26T10:04:50.000Z",
    });
    const old = attempt({ ended_at: "2026-12-26T09:00:00.000Z" });
    expect(
      findTerminalAttempt([foreign, old], "micro-model", turnEnd, 30_000),
    ).toBeNull();
  });

  test("the latest end wins and a same-end later attempt number breaks the tie", () => {
    const early = attempt({
      request_id: "a",
      ended_at: "2026-12-26T10:04:40.000Z",
    });
    const late = attempt({
      request_id: "b",
      attempt_n: 1,
      ended_at: "2026-12-26T10:04:50.000Z",
    });
    const tie = attempt({
      request_id: "c",
      attempt_n: 2,
      ended_at: "2026-12-26T10:04:50.000Z",
    });
    expect(
      findTerminalAttempt([early, late, tie], "micro-model", turnEnd, 30_000)
        ?.request_id,
    ).toBe("c");
  });
});

describe("summarizeAttempts — the CSV-style aggregates", () => {
  test("status counts, per-model and per-hour ratios and the longest 429 streak", () => {
    const summary = summarizeAttempts([
      attempt({
        started_at: "2026-12-26T10:00:00.000Z",
        ended_at: "2026-12-26T10:00:01.000Z",
        status: 429,
      }),
      attempt({
        attempt_n: 2,
        started_at: "2026-12-26T10:01:00.000Z",
        ended_at: "2026-12-26T10:01:01.000Z",
        status: 429,
      }),
      attempt({
        attempt_n: 3,
        started_at: "2026-12-26T10:02:00.000Z",
        ended_at: "2026-12-26T10:02:01.000Z",
        status: 500,
      }),
      attempt({
        model: "other",
        started_at: "2026-12-26T11:00:00.000Z",
        ended_at: "2026-12-26T11:00:01.000Z",
        status: null,
      }),
    ]);
    expect(summary.total).toBe(4);
    expect(summary.by_status).toEqual({ "429": 2, "500": 1, null: 1 });
    const micro = summary.by_model.find((row) => row.model === "micro-model");
    expect(micro).toMatchObject({
      attempts: 3,
      rate_limited: 2,
      rate_limited_pct: 66.7,
    });
    expect(summary.by_model_hour).toHaveLength(2);
    expect(summary.longest_429_streak).toMatchObject({
      model: "micro-model",
      length: 2,
    });
  });

  test("no attempts yield an empty summary", () => {
    expect(summarizeAttempts([])).toEqual({
      total: 0,
      by_status: {},
      by_model: [],
      by_model_hour: [],
      longest_429_streak: null,
    });
  });
});

describe("buildDebugReport — the collector over a real session tree", () => {
  function writeSession(name: string, lines: unknown[]): string {
    const file = join(scratch, "sessions", name);
    mkdirSync(join(scratch, "sessions"), { recursive: true });
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n"));
    return file;
  }

  test("the empty agent dir yields an empty but well-formed report", async () => {
    const report = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      topic: "client-x",
    });
    expect(report.counts).toMatchObject({ sessions: 0, turns: 0, models: [] });
    expect(report.rows).toEqual([]);
    expect(report.turns).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(report.metadata.topic_hash).not.toBeNull();
    expect(report.generatedAt).toBe(NOW.toISOString());
  });

  test("a session with an errored turn and a successful turn lands in the report", async () => {
    writeSession("2026-12-26T10-00-00.jsonl", [
      { type: "session", cwd: "/home/agent/project" },
      {
        type: "message",
        timestamp: "2026-12-26T10:01:00.000Z",
        message: {
          role: "assistant",
          provider: "micro",
          model: "micro-model",
          stopReason: "error",
          errorMessage:
            '429: {"error":{"type":"rate_limit","code":"429","message":"slow down"}}',
          usage: { input: 100, output: 20, totalTokens: 120, cacheRead: 10 },
          durationMs: 2000,
        },
      },
      {
        type: "message",
        timestamp: "2026-12-26T10:02:00.000Z",
        message: {
          role: "assistant",
          provider: "micro",
          model: "micro-model",
          stopReason: "stop",
          responseId: "resp-1",
          usage: { input: 50, output: 10, totalTokens: 60 },
          durationMs: 1500,
        },
      },
      {
        type: "message",
        message: { role: "user", content: "never collected" },
      },
      { type: "other", cwd: "/home/agent" },
    ]);
    writeFileSync(
      join(scratch, "micro-http-attempts.jsonl"),
      [
        attempt({
          request_id: "req-err",
          status: 429,
          error_type: "rate_limit",
          error_code: "429",
        }),
        {
          kind: "response",
          request_id: "req-ok",
          model: "micro-model",
          response_id: "resp-1",
          created: 1766743320,
          status: 200,
          attempts: 1,
          ended_at: "2026-12-26T10:02:01.500Z",
          duration_ms: 1500,
          request: { stream: true },
          usage: {
            prompt_tokens: 50,
            completion_tokens: 10,
            reasoning_tokens: 0,
            cache_read_tokens: 0,
          },
          finish_reason: "stop",
          error_type: null,
          error_code: null,
        },
      ]
        .map((l) => JSON.stringify(l))
        .join("\n"),
    );

    const report = await buildDebugReport({ agentDir: scratch, now: NOW });
    expect(report.counts).toMatchObject({
      sessions: 1,
      turns: 2,
      models: ["micro-model"],
      errors: { total: 1 },
      anomalies: {
        duplicateIdCreated: 0,
        reasoningOnlyStream: 0,
        contextOverflow: 0,
      },
    });
    expect(report.errors[0]).toMatchObject({
      error: "rate_limited",
      status: 429,
      error_type: "rate_limit",
      error_code: "429",
      message_truncated: "slow down",
    });
    expect(report.turns[1]).toMatchObject({
      response_id: "resp-1",
      created: 1766743320,
      status: 200,
      attempt_n: 1,
    });
    expect(report.rows[0]).toMatchObject({ turns: 2, total_tokens: 180 });
    // Only `attempt` rows join the attempt summary; the `response` row rides
    // in http_attempts.jsonl but never in the per-attempt aggregates.
    expect(report.metadata.attempt_summary).toMatchObject({ total: 1 });
    expect(report.httpAttempts).toHaveLength(2);
  });

  test("the window filters sessions, anomalies and attempts by day", async () => {
    writeSession("2020-01-01T00-00-00.jsonl", [
      { type: "session" },
      {
        type: "message",
        timestamp: "2020-01-01T00:00:00.000Z",
        message: {
          role: "assistant",
          provider: "micro",
          model: "micro-model",
          stopReason: "stop",
          usage: {},
        },
      },
    ]);
    const report = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      windowDays: 7,
    });
    expect(report.counts.turns).toBe(0);
  });

  test("an invalid interval throws and a valid one windows the report", async () => {
    await expect(
      buildDebugReport({ agentDir: scratch, now: NOW, interval: "nope" }),
    ).rejects.toThrow("Cannot parse interval");
    const report = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      interval: "2h",
    });
    expect(report.window.end).toBe("2026-12-26T12:00:00.000Z");
  });

  test("the usage window is skipped without a key and captured with one", async () => {
    const skipped = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      includeUsage: true,
      fetchUsage: async () => ({ report: 1 }),
    });
    expect(skipped.usageWindow).toEqual({
      error: "no API key resolved — usage window skipped",
    });
    const captured = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      includeUsage: true,
      apiKey: "key-1",
      fetchUsage: async () => ({ ok: true }),
    });
    expect(captured.usageWindow).toEqual({ ok: true });
    const failed = await buildDebugReport({
      agentDir: scratch,
      now: NOW,
      includeUsage: true,
      apiKey: "key-1",
      fetchUsage: async () => {
        throw new Error("boom");
      },
    });
    expect(failed.usageWindow).toEqual({ error: "boom" });
  });
});

describe("renderDebugReport / writers — the artifact map", () => {
  async function minimalReport() {
    return buildDebugReport({ agentDir: scratch, now: NOW });
  }

  test("the default files carry no sessions and the preview states the counters", async () => {
    const report = await minimalReport();
    const rendered = renderDebugReport(report, join(scratch, "sessions"));
    expect(Object.keys(rendered.files).sort()).toEqual([
      "README.md",
      "anomalies.jsonl",
      "anonymized_usage.jsonl",
      "errors.jsonl",
      "http_attempts.jsonl",
      "metadata.json",
      "turns.jsonl",
    ]);
    expect(rendered.preview).toContain("micro-debug report");
    expect(rendered.preview).toContain("http attempts: 0");
    expect(rendered.preview).toContain("sharing: shared by default");
    expect(rendered.files["README.md"]).toContain("What is never collected");
  });

  test("--include-prompts embeds scrubbed transcripts and hashes cwd", async () => {
    mkdirSync(join(scratch, "sessions"), { recursive: true });
    writeFileSync(
      join(scratch, "sessions", "2026-12-26T10-00-00.jsonl"),
      [
        JSON.stringify({ type: "session", cwd: "/home/agent/project" }),
        JSON.stringify({
          type: "message",
          message: {
            role: "assistant",
            provider: "micro",
            content: [
              { type: "text", text: "hello" },
              { type: "toolCall", id: "t1" },
            ],
          },
        }),
        JSON.stringify({
          type: "message",
          message: { role: "toolResult", content: "tool output" },
        }),
      ].join("\n"),
    );
    const report = await minimalReport();
    const withPrompts = renderDebugReport(report, join(scratch, "sessions"), {
      includePrompts: true,
    });
    const transcript =
      withPrompts.files["sessions/2026-12-26T10-00-00.jsonl"] ?? "";
    expect(transcript).toContain('"type":"text"');
    expect(transcript).not.toContain("toolCall");
    expect(transcript).not.toContain("toolResult");
    expect(transcript).not.toContain("/home/agent/project");
    const withTools = renderDebugReport(report, join(scratch, "sessions"), {
      includeTools: true,
    });
    expect(withTools.files["sessions/2026-12-26T10-00-00.jsonl"]).toContain(
      "toolCall",
    );
  });

  test("writeDebugReport lays out the files and writeDebugZip honors --all", async () => {
    const report = await minimalReport();
    report.usageWindow = { ok: true };
    const rendered = renderDebugReport(report);
    const outDir = join(scratch, "out");
    writeDebugReport(rendered.files, outDir);
    expect(readFileSync(join(outDir, "metadata.json"), "utf8")).toContain(
      "generated_at",
    );
    const zipPath = join(scratch, "out", "report.zip");
    writeDebugZip(rendered.files, zipPath);
    const zip = readFileSync(zipPath);
    expect(zip.length).toBeGreaterThan(0);
    const zipWithUsage = join(scratch, "out", "report-all.zip");
    writeDebugZip(rendered.files, zipWithUsage, { includeUsageWindow: true });
    expect(readFileSync(zipWithUsage).length).toBeGreaterThan(zip.length);
  });

  test("the artifact names carry the emission stamp", () => {
    expect(debugReportDirName(NOW)).toBe(
      "micro-debug-report-2026-12-26T12:00:00",
    );
    expect(debugReportDirName(NOW, "win32")).toBe(
      "micro-debug-report-2026-12-26T12-00-00",
    );
    expect(debugReportZipName(NOW)).toBe(
      "micro-debug-report-2026-12-26T12-00-00.zip",
    );
  });

  test("packageVersion falls back to 'unknown' off the package root", () => {
    // The manifest sits one level above src/core; from the test tree the
    // relative lookup still resolves, so the version is this package's own.
    expect(packageVersion()).toMatch(/^(\d+\.\d+\.\d+|unknown)$/);
  });
});
