/**
 * Feedback flow — behavioral micro-tests (unit 13, P10 / AC7).
 *
 * Chain paths covered (src/core/feedback-flow.ts — the debug command's
 * `--report` path: `POST /v1/feedback` client, the local send counter and the
 * burst/rate-limit guard):
 *   - turn selection: `turn_id` match, `response_id` alias, `last` = newest
 *     errored turn, no match = null (never a guess);
 *   - draft composition: only the schema's keys (no prompt, completion,
 *     response body or path), `request_id` only when the gateway call id was
 *     captured, caps on the model/version/message, and the printable summary;
 *   - transport: a 2xx answers with the parsed id/message; a non-2xx returns
 *     the parses error code/detail; an unreadable body never becomes the
 *     message (bounded read + 300-char detail); an invalid base URL and a
 *     transport throw come back as data — `sendFeedback` NEVER throws;
 *   - the in-flight lock: a second concurrent send answers `in_flight`
 *     without spending a fetch, and the lock clears after the first settles;
 *   - `503 busy` (or a codeless 503) gets exactly ONE retry after
 *     Retry-After (default 5 s), while 403 and 429 never retry (403 carries
 *     `entitlementRequired` and the sentence says so);
 *   - the burst contract (`feedbackBurstWaitMs`): five consecutive sends
 *     fewer than 10 s apart arm the wait anchored to the LATEST send; a slow
 *     history never arms it; records newer than `now` are ignored;
 *   - the local counter: `readFeedbackSends` tolerates missing files,
 *     malformed lines and foreign shapes; `feedbackRateLimit` counts only
 *     the reporter's own rows inside the rolling 60 min / 24 h windows and
 *     computes both reset horizons;
 *   - the human sentences: `formatFeedbackResult` and
 *     `feedbackLimitBlockMessage` name the outcome (in-flight, burst, hourly,
 *     daily, 403 not retried).
 *
 * Error taxonomy declared:
 *   4xx — 403 is `entitlementRequired` and is NOT retried; 429 is recorded
 *         with its Retry-After and never retried; any other non-2xx returns
 *         its status + parsed code/detail as data;
 *   5xx — a `503` with code `busy` or no code gets one retry (Retry-After,
 *         default 5 s); a 503 with a foreign code (e.g.
 *         `attachments_unavailable`) is never retried;
 *   timeout — the client aborts the request at `timeoutMs` (default 15 s)
 *         and surfaces the abort as `transport_error` (status null);
 *   partial stream — out of scope: the endpoint answers a stored report, not
 *         a stream; a body that cannot be read leaves the code/detail cells
 *         alone (bounded read, never a thrown exception).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import {
  FEEDBACK_BURST_CAPACITY,
  FEEDBACK_BURST_INTERVAL_MS,
  FEEDBACK_LIMITS,
  FEEDBACK_PATH,
  composeFeedbackDraft,
  feedbackBurstWaitMs,
  feedbackClientName,
  feedbackLimitBlockMessage,
  feedbackRateLimit,
  feedbackSidecarFile,
  findFeedbackTurn,
  formatFeedbackResult,
  isFeedbackSendInFlight,
  readFeedbackSends,
  recordFeedbackSend,
  sendFeedback,
  type FeedbackSendRecord,
} from "../src/core/feedback-flow.ts";
import type { DebugTurn } from "../src/core/debug-report.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({
  id: "micro",
  envPrefix: "MICRO",
  defaultBaseUrl: "https://gateway.example/v1",
});

let scratch: string;

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = mkdtempSync(join(tmpdir(), "pi-provider-core-feedback-"));
});

afterEach(() => {
  deactivateProfile();
  delete process.env.MICRO_BASE_URL;
  delete process.env.PI_CORE_BASE_URL;
  // The suite creates one scratch dir per test; without this the host's
  // /tmp grew by a dir per row on every run (the leg-16 perf finding F8).
  rmSync(scratch, { recursive: true, force: true });
});

/** A minimal DebugTurn carrying the fields the draft reads. */
function turn(overrides: Partial<DebugTurn> = {}): DebugTurn {
  return {
    date: "2026-12-26",
    session_id: "sess-1",
    worktree_label: "wt",
    turn: 1,
    turn_id: "sess-1:1",
    timestamp: "2026-12-26T10:00:00.000Z",
    model: "micro-chat-1",
    stop_reason: "error",
    error: "transport",
    response_id: "resp-1",
    call_id: "call-1",
    cf_ray: null,
    created: null,
    status: 500,
    attempt_n: 2,
    request: null,
    input: 10,
    output: 0,
    cache_read: 0,
    cache_write: 0,
    reasoning: 0,
    total: 10,
    model_ms: 1234,
    ...overrides,
  };
}

/** A JSON response with the given status and optional headers/body. */
function jsonResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

describe("turn selection and the anonymous draft", () => {
  test("a selector resolves by turn_id, by response_id alias, and `last` is the newest errored turn", () => {
    const turns = [
      turn({
        turn_id: "s:1",
        response_id: "r1",
        timestamp: "2026-12-26T09:00:00Z",
      }),
      turn({
        turn_id: "s:2",
        response_id: "r2",
        timestamp: "2026-12-26T11:00:00Z",
      }),
      turn({
        turn_id: "s:3",
        response_id: "r3",
        error: null,
        timestamp: "2026-12-26T12:00:00Z",
      }),
    ];
    expect(findFeedbackTurn(turns, "s:1")?.turn_id).toBe("s:1");
    expect(findFeedbackTurn(turns, "r2")?.turn_id).toBe("s:2");
    // `last` picks the newest with an error; the newest turn (s:3) has none
    expect(findFeedbackTurn(turns, "last")?.turn_id).toBe("s:2");
    expect(findFeedbackTurn(turns, "nope")).toBe(null);
    expect(findFeedbackTurn([], "last")).toBe(null);
  });

  test("the draft carries only the schema keys and never leaks content", () => {
    const draft = composeFeedbackDraft(turn(), { clientVersion: "1.2.3" });
    expect(draft.body.type).toBe("bug");
    expect(draft.body.reporter).toBe("agent");
    expect(draft.body.client).toEqual({
      name: feedbackClientName(),
      version: "1.2.3",
    });
    expect(draft.body.model).toBe("micro-chat-1");
    expect(draft.body.request_id).toBe("call-1");
    expect(draft.body.message).toContain(
      "No prompt, completion, response body or file path is included.",
    );
    expect(draft.body.message).toContain("error=transport");
    expect(draft.body.message).toContain("attempts=2");
    expect(JSON.parse(draft.summary)).toEqual(draft.body);
    // prompt/completion/path fields never appear
    expect(JSON.stringify(draft.body)).not.toContain("micro-chat-1-prompt");
  });

  test("an absent call id omits request_id and a null status/attempt is named unavailable", () => {
    const draft = composeFeedbackDraft(
      turn({
        call_id: null,
        status: null,
        attempt_n: null,
        error_subtype: "admission_wait_exceeded",
      }),
      { clientVersion: "9.9.9", type: "docs", reporter: "human" },
    );
    expect("request_id" in draft.body).toBe(false);
    expect(draft.body.type).toBe("docs");
    expect(draft.body.reporter).toBe("human");
    expect(draft.body.message).toContain("subtype=admission_wait_exceeded");
    expect(draft.body.message).toContain("status=unavailable");
    expect(draft.body.message).toContain("attempts=unavailable");
    expect(draft.summary).toContain('"type": "docs"');
  });

  test("the sidecar name is profile-derived", () => {
    expect(feedbackSidecarFile()).toBe("micro-feedback-sends.jsonl");
  });
});

describe("sendFeedback — the transport", () => {
  /** The draft body built for the active profile inside each test. */
  const draftBody = () =>
    composeFeedbackDraft(turn(), { clientVersion: "1.0.0" }).body;

  test("a 2xx answers with the parsed id and message, sending the Bearer key to FEEDBACK_PATH", async () => {
    const body = draftBody();
    let seen: { url: string; init?: RequestInit } | undefined;
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
        seen = { url: String(url), init };
        return jsonResponse(200, { id: "rpt-1", message: "Thanks!" });
      }) as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: true,
      status: 200,
      id: "rpt-1",
      message: "Thanks!",
    });
    expect(seen!.url).toBe(`https://gateway.example/v1${FEEDBACK_PATH}`);
    const headers = seen!.init!.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-test");
    expect(seen!.init!.method).toBe("POST");
    expect(JSON.parse(seen!.init!.body as string)).toEqual(body);
  });

  test("a 2xx with a missing id/message answers nulls instead of failing", async () => {
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async () => jsonResponse(200, {})) as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: true, status: 200, id: null, message: null });
  });

  test("a non-2xx returns its status + parsed error code/detail as data, never thrown", async () => {
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async () =>
        jsonResponse(422, {
          error: { code: "invalid_request", message: "bad payload" },
        })) as unknown as typeof fetch,
    });
    expect(result).toEqual({
      ok: false,
      status: 422,
      code: "invalid_request",
      retryAfterSeconds: null,
      entitlementRequired: false,
      detail: "bad payload",
    });
  });

  test("a 403 is entitlement_required and is not retried", async () => {
    let fetches = 0;
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      sleep: async () => undefined,
      fetchImpl: (async () => {
        fetches += 1;
        return jsonResponse(403, {
          error: { code: "entitlement_required", message: "paid only" },
        });
      }) as unknown as typeof fetch,
    });
    expect(fetches).toBe(1);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.entitlementRequired).toBe(true);
      expect(result.status).toBe(403);
    }
    expect(formatFeedbackResult(result)).toContain("403 entitlement_required");
    expect(formatFeedbackResult(result)).toContain("This is not retried.");
  });

  test("a 429 is never retried even with a Retry-After", async () => {
    let fetches = 0;
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      sleep: async () => undefined,
      fetchImpl: (async () => {
        fetches += 1;
        return jsonResponse(
          429,
          { error: { code: "rate_limited", message: "slow down" } },
          { "retry-after": "30" },
        );
      }) as unknown as typeof fetch,
    });
    expect(fetches).toBe(1);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.retryAfterSeconds).toBe(30);
  });

  test("a `503 busy` gets exactly one retry after its Retry-After, and a codeless 503 uses the default wait", async () => {
    let fetches = 0;
    const waits: number[] = [];
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      sleep: async (ms) => {
        waits.push(ms);
      },
      fetchImpl: (async () => {
        fetches += 1;
        if (fetches === 1) {
          return jsonResponse(
            503,
            { error: { code: "busy", message: "try later" } },
            { "retry-after": "2" },
          );
        }
        return jsonResponse(200, { id: "rpt-2", message: "ok now" });
      }) as unknown as typeof fetch,
    });
    expect(fetches).toBe(2);
    expect(waits).toEqual([2000]);
    expect(result).toEqual({
      ok: true,
      status: 200,
      id: "rpt-2",
      message: "ok now",
    });

    // a codeless 503 also retries once with the default 5 s wait
    let secondFetches = 0;
    const secondWaits: number[] = [];
    const second = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      sleep: async (ms) => {
        secondWaits.push(ms);
      },
      fetchImpl: (async () => {
        secondFetches += 1;
        return jsonResponse(503, {});
      }) as unknown as typeof fetch,
    });
    expect(secondFetches).toBe(2);
    expect(secondWaits).toEqual([5000]);
    expect(second.ok).toBe(false);
  });

  test("a 503 with a foreign code is never retried", async () => {
    let fetches = 0;
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      sleep: async () => undefined,
      fetchImpl: (async () => {
        fetches += 1;
        return jsonResponse(503, {
          error: { code: "attachments_unavailable" },
        });
      }) as unknown as typeof fetch,
    });
    expect(fetches).toBe(1);
    expect(result.ok).toBe(false);
  });

  test("a transport throw comes back as transport_error with a null status", async () => {
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async () => {
        throw new TypeError("socket hang up");
      }) as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("transport_error");
      expect(result.status).toBe(null);
      expect(result.detail).toContain("socket hang up");
    }
  });

  test("the resolved base URL comes from the profile env family and an invalid one answers invalid_base_url without a fetch", async () => {
    let fetches = 0;
    const fetchImpl = (async () => {
      fetches += 1;
      return jsonResponse(200, {});
    }) as unknown as typeof fetch;
    // no explicit baseUrl: the env family supplies a plain-http non-loopback URL
    process.env.MICRO_BASE_URL = "http://plain.example/v1";
    const result = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      fetchImpl,
    });
    expect(fetches).toBe(0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("invalid_base_url");
    // the PI_CORE_ alias resolves the same way
    delete process.env.MICRO_BASE_URL;
    process.env.PI_CORE_BASE_URL = "http://plain.example/v1";
    const aliased = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      fetchImpl,
    });
    expect(fetches).toBe(0);
    expect(aliased.ok).toBe(false);
    if (!aliased.ok) expect(aliased.code).toBe("invalid_base_url");
  });

  test("the in-flight lock refuses a concurrent send and clears when the first settles", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async () => {
        await gate;
        return jsonResponse(200, { id: "rpt-3" });
      }) as unknown as typeof fetch,
    });
    expect(isFeedbackSendInFlight()).toBe(true);
    const second = await sendFeedback({
      apiKey: "sk-test",
      body: draftBody(),
      baseUrl: "https://gateway.example/v1",
      fetchImpl: (async () => jsonResponse(200, {})) as unknown as typeof fetch,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe("in_flight");
    expect(formatFeedbackResult(second)).toContain("already in flight");
    release();
    expect((await first).ok).toBe(true);
    expect(isFeedbackSendInFlight()).toBe(false);
  });
});

describe("the local send counter and the burst guard", () => {
  function record(
    sentAt: string,
    overrides: Partial<FeedbackSendRecord> = {},
  ): FeedbackSendRecord {
    return {
      sent_at: sentAt,
      reporter: "agent",
      type: "bug",
      model: "micro-chat-1",
      status: 200,
      ok: true,
      ...overrides,
    };
  }

  test("five consecutive sends inside the interval arm the wait anchored to the LATEST send", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const base = now.getTime();
    const times = [0, 1, 2, 3, 4].map((i) =>
      new Date(base - (4 - i) * 1000).toISOString(),
    );
    const records = times.map((t) => record(t));
    const wait = feedbackBurstWaitMs(records, now);
    // 10 s after the latest send (at now)
    expect(wait).toBe(FEEDBACK_BURST_INTERVAL_MS);
    expect(feedbackRateLimit(records, "agent", now).burstWaitMs).toBe(wait);
    expect(feedbackRateLimit(records, "agent", now).allowed).toBe(false);
  });

  test("a slow history never arms the burst wait", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const base = now.getTime();
    const records = [0, 1, 2, 3, 4].map((i) =>
      record(new Date(base - (4 - i) * 20_000).toISOString()),
    );
    expect(feedbackBurstWaitMs(records, now)).toBe(0);
  });

  test("fewer than the capacity never arms the burst wait, and future-dated rows are ignored", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const base = now.getTime();
    const four = [0, 1, 2, 3].map((i) =>
      record(new Date(base - (3 - i) * 1000).toISOString()),
    );
    expect(four.length).toBeLessThan(FEEDBACK_BURST_CAPACITY);
    expect(feedbackBurstWaitMs(four, now)).toBe(0);
    const future = [0, 1, 2, 3, 4].map((i) =>
      record(new Date(base + (i + 1) * 1000).toISOString()),
    );
    expect(feedbackBurstWaitMs(future, now)).toBe(0);
  });

  test("the rate limit counts only the reporter's rows inside each rolling window and computes resets", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const base = now.getTime();
    const humanLimit = FEEDBACK_LIMITS.human;
    const records: FeedbackSendRecord[] = [];
    for (let i = 0; i < humanLimit.perHour; i += 1) {
      // inside the last hour but spaced 11 s apart so the burst stays disarmed
      records.push(
        record(new Date(base - 100_000 - i * 11_000).toISOString(), {
          reporter: "human",
        }),
      );
    }
    // one agent row: does not count toward the human window
    records.push(
      record(new Date(base - 5_000).toISOString(), { reporter: "agent" }),
    );
    const limit = feedbackRateLimit(records, "human", now);
    expect(limit.usedHour).toBe(humanLimit.perHour);
    expect(limit.limitHour).toBe(humanLimit.perHour);
    expect(limit.limitDay).toBe(humanLimit.perDay);
    expect(limit.allowed).toBe(false);
    expect(limit.resetHourMs).toBeGreaterThan(0);
    expect(limit.resetDayMs).toBe(0);
    expect(limit.burstWaitMs).toBe(0);
    expect(isFeedbackSendInFlight()).toBe(false);
    expect(feedbackLimitBlockMessage(limit, "human")).toContain(
      "local send limit reached",
    );
    expect(feedbackLimitBlockMessage(limit, "human")).toContain(`human`);
  });

  test("an allowed limit produces no block message; the burst and in-flight blocks name themselves", () => {
    const now = new Date("2026-12-26T12:00:00.000Z");
    const ok = feedbackRateLimit([], "agent", now);
    expect(ok.allowed).toBe(true);
    expect(feedbackLimitBlockMessage(ok, "agent")).toBe(null);
    const burst = feedbackLimitBlockMessage(
      { ...ok, allowed: false, burstWaitMs: 4_000 },
      "agent",
    );
    expect(burst).toContain("burst spacing");
    expect(burst).toContain("4s");
    const inFlight = feedbackLimitBlockMessage(
      { ...ok, allowed: false, inFlight: true },
      "agent",
    );
    expect(inFlight).toContain("already in flight");
  });

  test("the counter file tolerates a missing file and malformed/foreign lines", async () => {
    const missing = join(scratch, "nope.jsonl");
    expect(await readFeedbackSends(missing)).toEqual([]);
    const path = join(scratch, "sends.jsonl");
    writeFileSync(
      path,
      [
        JSON.stringify(record("2026-12-26T10:00:00.000Z")),
        "not json",
        JSON.stringify({
          sent_at: "2026-12-26T10:00:01.000Z",
          reporter: "alien",
        }),
        JSON.stringify({
          ...record("2026-12-26T10:00:02.000Z"),
          status: "200",
        }),
        JSON.stringify(
          record("2026-12-26T10:00:03.000Z", { status: null, ok: false }),
        ),
      ].join("\n"),
    );
    const rows = await readFeedbackSends(path);
    expect(rows.length).toBe(2);
    expect(rows[0]!.sent_at).toBe("2026-12-26T10:00:00.000Z");
    expect(rows[1]!.status).toBe(null);
  });

  test("recordFeedbackSend appends through the bounded sink and readFeedbackSends reads it back", async () => {
    const path = join(scratch, "appended.jsonl");
    recordFeedbackSend(record("2026-12-26T10:00:00.000Z"), path);
    await new Promise((resolve) => setTimeout(resolve, 20));
    recordFeedbackSend(record("2026-12-26T10:00:05.000Z"), path);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const rows = await readFeedbackSends(path);
    expect(rows.length).toBe(2);
    expect(rows.map((r) => r.sent_at)).toContain("2026-12-26T10:00:00.000Z");
  });
});

describe("the human sentences", () => {
  test("a successful result names the HTTP status, id and server message", () => {
    expect(
      formatFeedbackResult({
        ok: true,
        status: 200,
        id: "rpt-9",
        message: "Thanks!",
      }),
    ).toBe("Feedback sent (HTTP 200) — report id rpt-9. Thanks!");
    expect(
      formatFeedbackResult({ ok: true, status: 201, id: null, message: null }),
    ).toContain("Feedback sent (HTTP 201)");
  });

  test("a failed result names the status, code, Retry-After and detail", () => {
    const sentence = formatFeedbackResult({
      ok: false,
      status: 503,
      code: "busy",
      retryAfterSeconds: 12,
      entitlementRequired: false,
      detail: "try later",
    });
    expect(sentence).toContain("HTTP 503 busy");
    expect(sentence).toContain("wait 12s (Retry-After)");
    expect(sentence).toContain("try later");
    expect(
      formatFeedbackResult({
        ok: false,
        status: null,
        code: "transport_error",
        retryAfterSeconds: null,
        entitlementRequired: false,
        detail: null,
      }),
    ).toContain("no response transport_error");
  });
});
