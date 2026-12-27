/**
 * Cold-jump retry — behavioral micro-tests (unit 13, P10 / AC7).
 *
 * Chain paths covered (src/core/cold-jump-retry.ts — the stream-layer wrapper
 * `withColdJumpRetry` the provider installs around its `stream` and
 * `streamSimple` entries):
 *   - the predicate `isColdJump400Message`: the gateway's measured
 *     "no public diagnostic" 400 is the cold signature ONLY when the message
 *     is a terminal `error` with zero counted tokens — a token-bearing
 *     message is a real inference (never a cold jump), an absent/foreign
 *     error is not classified, and a non-finite/negative usage value counts
 *     as zero;
 *   - exhaustion: the guard re-invokes the inner stream up to
 *     `COLD_JUMP_MAX_RETRIES` times (maxRetries override honoured) and keeps
 *     the LAST attempt's terminal message — the caller observes the final
 *     attempt's `result()` and event stream, never an intermediate error;
 *   - recovery: a cold 400 followed by a served attempt resolves with the
 *     recovered message (the retries are hidden from the caller);
 *   - the backoff schedule: explicit `retryDelayMs`, the documented default
 *     (15 s then 45 s then 90 s · attempt 1 = 15 s, attempt 2 = 45 s, attempt
 *     3 = 90 s), and the injected `sleep` receives exactly those delays;
 *   - a non-cold terminal error (validation 400, 429, timeout wording) passes
 *     through on the FIRST attempt with zero sleeps and zero re-invocations;
 *   - a non-error terminal (a served message) passes through untouched;
 *   - `streamSimple` is guarded identically to `stream`, and the re-invocation
 *     receives the identical model/context/options.
 *
 * Error taxonomy declared:
 *   4xx — the cold-jump capacity 400 is the ONLY 4xx the guard retries; every
 *         other 4xx (validation 400, 401, 429) returns on the first attempt;
 *   5xx — never retried here: a 5xx terminal is not the cold signature and
 *         passes through (pi-ai's own retry policy owns it);
 *   timeout — never retried here: a timeout terminal carries no cold wording
 *         and passes through;
 *   partial stream — out of scope: the guard inspects the settled terminal
 *         `AssistantMessage` only, never an in-flight event stream; the
 *         proxy forwards the latest attempt's event iteration for consumers.
 */

import { describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import {
  COLD_JUMP_MAX_RETRIES,
  NO_PUBLIC_DIAGNOSTIC_SIGNAL,
  isColdJump400Message,
  withColdJumpRetry,
} from "../src/core/cold-jump-retry.ts";
import {
  dummyErrorAssistant,
  dummyOkAssistant,
} from "./dummy-provider/fixtures.ts";

const COLD_ERROR = `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`;

/** A single-attempt stream that pushes one delta and ends with a terminal message. */
function ended(message: ReturnType<typeof dummyErrorAssistant>) {
  const open = createAssistantMessageEventStream();
  open.push({ type: "text_delta", delta: "attempt", contentIndex: 0 } as never);
  open.end(message);
  return open;
}

/** An api whose stream answers from a script of terminal messages (last one repeats). */
function scriptedApi(messages: Array<ReturnType<typeof dummyErrorAssistant>>): {
  api: ProviderStreams;
  calls: Array<{ model: unknown; context: unknown; options: unknown }>;
} {
  const calls: Array<{
    model: unknown;
    context: unknown;
    options: unknown;
  }> = [];
  const stream = (model: unknown, context: unknown, options: unknown) => {
    calls.push({ model, context, options });
    const message = messages[Math.min(calls.length - 1, messages.length - 1)]!;
    return ended(message);
  };
  return {
    api: { stream, streamSimple: stream } as unknown as ProviderStreams,
    calls,
  };
}

describe("the cold-jump signature", () => {
  test("a terminal error with the no-public-diagnostic body and zero tokens is the cold signature", () => {
    expect(isColdJump400Message(dummyErrorAssistant(COLD_ERROR))).toBe(true);
  });

  test("token usage anywhere in the reading disqualifies the cold signature", () => {
    const input = dummyErrorAssistant(COLD_ERROR);
    expect(
      isColdJump400Message({ ...input, usage: { ...input.usage, input: 12 } }),
    ).toBe(false);
    const output = dummyErrorAssistant(COLD_ERROR);
    expect(
      isColdJump400Message({
        ...output,
        usage: { ...output.usage, output: 1 },
      }),
    ).toBe(false);
    const reasoning = dummyErrorAssistant(COLD_ERROR);
    expect(
      isColdJump400Message({
        ...reasoning,
        usage: { ...reasoning.usage, reasoning: 1 },
      }),
    ).toBe(false);
  });

  test("a served message or a foreign error is never classified as cold", () => {
    expect(isColdJump400Message(dummyOkAssistant("served"))).toBe(false);
    expect(isColdJump400Message(dummyErrorAssistant("400: bad request"))).toBe(
      false,
    );
    expect(isColdJump400Message(dummyErrorAssistant("timed out: idle"))).toBe(
      false,
    );
    expect(isColdJump400Message(undefined)).toBe(false);
  });

  test("a non-finite or negative usage value counts as zero, not as a real inference", () => {
    const nan = dummyErrorAssistant(COLD_ERROR);
    expect(
      isColdJump400Message({
        ...nan,
        usage: { ...nan.usage, input: Number.NaN },
      }),
    ).toBe(true);
    const negative = dummyErrorAssistant(COLD_ERROR);
    expect(
      isColdJump400Message({
        ...negative,
        usage: { ...negative.usage, input: -5 },
      }),
    ).toBe(true);
  });
});

describe("withColdJumpRetry — exhaustion and recovery", () => {
  test("exhaustion re-invokes up to COLD_JUMP_MAX_RETRIES and keeps the last terminal error", async () => {
    const { api, calls } = scriptedApi([dummyErrorAssistant(COLD_ERROR)]);
    const sleeps: number[] = [];
    const guarded = withColdJumpRetry(api, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      retryDelayMs: () => 7,
    });
    const stream = guarded.stream({} as never, { messages: [] } as never);
    const result = await stream.result();
    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toContain(NO_PUBLIC_DIAGNOSTIC_SIGNAL);
    expect(calls.length).toBe(COLD_JUMP_MAX_RETRIES + 1);
    expect(sleeps).toEqual([7, 7, 7]);
  });

  test("a maxRetries override bounds the total attempts", async () => {
    const { api, calls } = scriptedApi([dummyErrorAssistant(COLD_ERROR)]);
    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
      maxRetries: 1,
    });
    const result = await guarded
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(result.stopReason).toBe("error");
    expect(calls.length).toBe(2);
  });

  test("recovery hides the retries: the caller only observes the served attempt", async () => {
    const { api, calls } = scriptedApi([
      dummyErrorAssistant(COLD_ERROR),
      dummyOkAssistant("recovered"),
    ]);
    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
    });
    const result = await guarded
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(calls.length).toBe(2);
    expect(result.stopReason).toBe("stop");
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: "recovered",
    });
  });

  test("the documented default backoff spans ~2.5 min: 15 s, 45 s, 90 s", async () => {
    const { api } = scriptedApi([dummyErrorAssistant(COLD_ERROR)]);
    const sleeps: number[] = [];
    const guarded = withColdJumpRetry(api, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    await guarded.stream({} as never, { messages: [] } as never).result();
    expect(sleeps).toEqual([15_000, 45_000, 90_000]);
  });

  test("a non-cold terminal error passes through on the first attempt with zero sleeps", async () => {
    const { api, calls } = scriptedApi([
      dummyErrorAssistant("400: bad request"),
    ]);
    const sleeps: number[] = [];
    const guarded = withColdJumpRetry(api, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      retryDelayMs: () => 1,
    });
    const result = await guarded
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toContain("400: bad request");
    expect(calls.length).toBe(1);
    expect(sleeps.length).toBe(0);
  });

  test("a served terminal passes through untouched", async () => {
    const { api, calls } = scriptedApi([dummyOkAssistant("first try")]);
    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
    });
    const result = await guarded
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(calls.length).toBe(1);
    expect(result.stopReason).toBe("stop");
  });

  test("streamSimple is guarded the same way and the re-invocation sees the identical arguments", async () => {
    const { api, calls } = scriptedApi([
      dummyErrorAssistant(COLD_ERROR),
      dummyOkAssistant("simple recovered"),
    ]);
    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
    });
    const model = { id: "micro-chat-1" };
    const context = { messages: [{ role: "user", content: "hi" }] };
    const options = { maxTokens: 32 };
    const result = await guarded
      .streamSimple(model as never, context as never, options as never)
      .result();
    expect(calls.length).toBe(2);
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: "simple recovered",
    });
    for (const call of calls) {
      expect(call.model).toBe(model);
      expect(call.context).toBe(context);
      expect(call.options).toBe(options);
    }
  });

  test("the proxy exposes the recovered attempt's result and event iteration after settlement", async () => {
    const { api, calls } = scriptedApi([
      dummyErrorAssistant(COLD_ERROR),
      dummyOkAssistant("later attempt"),
    ]);
    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
    });
    const stream = guarded.stream({} as never, { messages: [] } as never);
    // settle first so the latest attempt is the one iteration reads
    const result = await stream.result();
    const events: unknown[] = [];
    for await (const event of stream) events.push(event);
    expect(calls.length).toBe(2);
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: "later attempt",
    });
    // a stream that pushes its delta before ending delivers that delta
    expect(events.length).toBeGreaterThan(0);
  });
});
