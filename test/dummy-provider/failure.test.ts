/**
 * Dummy provider failure paths (unit 13, P8 / AC6).
 *
 * Chain paths covered: the same composed chain the success suite walks —
 * sanitizer → size guard → reasoning-only guard → mid-conversation repair →
 * overflow classifier → admission → cache-anomaly / HTTP-attempt tap — plus
 * the two guards the chain does not compose:
 *
 *   - `withStreamIdleGuard` (hung SSE body → the idle abort message),
 *   - `withColdJumpRetry` (capacity 400 → bounded retries, exhaustion and
 *     recovery).
 *
 * Error taxonomy exercised here, each path asserted over an injected fetch
 * (zero network — a global fetch still hits the preload guard):
 *
 *   - **4xx generic 400**: the dummy profile carries no measured
 *     `genericBadRequest` signal (`signals: {}`), so the overflow classifier
 *     stays off and the 400 lands on admission (`post` row before the
 *     request) and the policy path (`classifyAdmission429` for the 429
 *     neighbour that names quota vs throttle).
 *   - **timeout / hung stream**: a body that never emits a chunk trips the
 *     real stream idle guard (`timed out: idle`) and, for the inter-turn
 *     park, the real idle watchdog abort level.
 *   - **5xx oversize**: a payload over the size limit classifies through
 *     `request_size_limit` before any fetch (zero calls), and the cold-jump
 *     400 retry classifies through `isColdJump400Message` — exhaustion keeps
 *     the terminal error, recovery hides the retries from the caller.
 *
 * The fixture api does what pi-ai's own does — call `onPayload`, then the
 * injected `fetch`, then answer with a real `AssistantMessageEventStream` —
 * and now reads the responder's answer: a 200 SSE body becomes the stream's
 * terminal message, a non-200 status becomes the terminal `error` message
 * carrying the status + body, so the chain's classifiers see the gateway's
 * own text. A throw inside the payload hook (the size guard) surfaces as the
 * same terminal error message and never reaches the fetch.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import type {
  AssistantMessage,
  AssistantMessageEventStream,
  ProviderStreams,
} from "@earendil-works/pi-ai";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import {
  classifyAdmission429,
  resetAdmissionState,
} from "../../src/core/admission.ts";
import {
  COLD_JUMP_MAX_RETRIES,
  NO_PUBLIC_DIAGNOSTIC_SIGNAL,
  isColdJump400Message,
  withColdJumpRetry,
} from "../../src/core/cold-jump-retry.ts";
import {
  REQUEST_SIZE_LIMIT_ERROR_TYPE,
  isRequestSizeLimitMessage,
} from "../../src/core/request-size-guard.ts";
import { throwawayAgentDir, type ThrowawayAgentDir } from "../helpers/index.ts";
import {
  createDummyFetch,
  createDummyProfile,
  dummyErrorAssistant,
  dummyModel,
  dummyOkAssistant,
  recordDummySink,
} from "./fixtures.ts";
import { withDummyProvider, type DummyProvider } from "./index.ts";

/** Drain a stream and return both the events and the settled result. */
async function collect(
  stream: AssistantMessageEventStream,
): Promise<{ events: unknown[]; result: AssistantMessage }> {
  const events: unknown[] = [];
  for await (const event of stream) events.push(event);
  const result = await stream.result();
  return { events, result };
}

/** The fixture responder: a 200 SSE body carrying one text delta per chunk. */
function okFetch(deltas: readonly string[] = ["ok"]) {
  return createDummyFetch(async () => {
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const delta of deltas) {
            controller.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({ delta })}\n\n`,
              ),
            );
          }
          controller.close();
        },
      }),
      { status: 200, headers: { "content-type": "text/event-stream" } },
    );
  });
}

/** A never-emitting body: the hung-stream failure. */
function hungFetch(): ReturnType<typeof createDummyFetch> {
  return createDummyFetch(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start() {
            // A 200 SSE body that never emits a byte and never closes.
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
  );
}

let provider: DummyProvider | undefined;

afterEach(() => {
  provider?.dispose();
  provider = undefined;
  resetAdmissionState();
});

describe("dummy provider failure — generic 400 on the admission + policy path", () => {
  test("the fixture profile carries no measured signal, so the 400 is not rewritten as an overflow", async () => {
    provider = withDummyProvider({ continueOnError: true });
    const profile = createDummyProfile();
    expect(profile.signals).toEqual({});

    const fetchImpl = createDummyFetch(
      () =>
        new Response("Invalid request. Check your request parameters.", {
          status: 400,
        }),
    );
    const result = await provider.runStream(
      { messages: [{ role: "user", content: "hello" }] },
      { fetch: fetchImpl },
    );

    expect(fetchImpl.calls.length).toBe(1);
    expect(result.result.stopReason).toBe("error");
    // No overflow rewrite: the profile never measured a generic-400 body.
    expect(result.result.errorMessage).toContain("400");
    expect(result.result.errorMessage).not.toContain(
      "exceeds the model's maximum context length",
    );
    // The admission layer recorded its shadow post row for the attempt.
    expect(provider.admissionRows().length).toBeGreaterThan(0);
    expect(provider.admissionRows()[0]?.decision).toBeDefined();
  });

  test("a 429 names quota vs throttle through the admission policy classifier", () => {
    const quota = classifyAdmission429({
      headers: new Headers({ "retry-after": "5" }),
      bodyText: JSON.stringify({
        error: { message: "insufficient_quota", type: "billing_error" },
      }),
    });
    expect(quota.classification).toBe("quota");
    expect(quota.uncertain).toBe(false);
    expect(quota.reason).toBe("quota-signal");
    expect(quota.retryAfterSeconds).toBe(5);

    const throttle = classifyAdmission429({
      headers: new Headers({ "x-ratelimit-remaining": "0" }),
      bodyText: JSON.stringify({
        error: { message: "Rate limit reached for requests per minute" },
      }),
    });
    expect(throttle.classification).toBe("throttle");
    expect(throttle.uncertain).toBe(false);

    const unclassified = classifyAdmission429({});
    expect(unclassified.classification).toBe("throttle");
    expect(unclassified.uncertain).toBe(true);
    expect(unclassified.reason).toBe("unclassified-throttle-default");
  });

  test("a 429 reaches the admission policy seam and records a rate_limit row", async () => {
    const admissionShadow = recordDummySink();
    provider = withDummyProvider({
      sinks: { admissionShadow: admissionShadow as never },
      admission: { mode: "shadow", rpm: 60, maxWaitMs: 1_000, maxQueued: 10 },
      continueOnError: true,
    });
    const fetchImpl = createDummyFetch(
      () =>
        new Response(
          JSON.stringify({ error: { message: "Rate limit exceeded" } }),
          {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "2" },
          },
        ),
    );
    const { result } = await provider.runStream(
      { messages: [{ role: "user", content: "hello" }] },
      { fetch: fetchImpl },
    );
    expect(result.stopReason).toBe("error");
    const rows = admissionShadow.recorded() as Array<{
      kind?: string;
      classification?: string;
      status?: number;
    }>;
    const rateLimit = rows.find((row) => row.kind === "rate_limit");
    expect(rateLimit?.status).toBe(429);
    expect(rateLimit?.classification).toBe("throttle");
  });

  test("enforce mode refuses without calling fetch once the window is full", async () => {
    provider = withDummyProvider({
      admission: { mode: "enforce", rpm: 1, maxWaitMs: 1, maxQueued: 8 },
      continueOnError: true,
    });
    const fetchImpl = okFetch();
    // First POST fills the 1-request window; the second cannot wait 60 s out.
    const first = await provider.runStream(
      { messages: [{ role: "user", content: "one" }] },
      { fetch: fetchImpl },
    );
    expect(first.result.stopReason).toBe("stop");

    const second = await provider.runStream(
      { messages: [{ role: "user", content: "two" }] },
      { fetch: fetchImpl },
    );
    expect(second.result.stopReason).toBe("error");
    expect(second.result.errorMessage).toContain("admission_wait_exceeded");
    expect(fetchImpl.calls.length).toBe(1);
    const decisions = provider.admissionRows().map((row) => row.decision);
    expect(decisions).toContain("wait_exceeded");
  });
});

describe("dummy provider failure — hung stream and the idle ladder", () => {
  test("a body that never emits a byte trips the stream idle guard", async () => {
    provider = withDummyProvider({ idleTimeoutMs: 10 });
    const hung = hungFetch();
    let thrown: unknown;
    try {
      await provider.runStream(
        { messages: [{ role: "user", content: "hello" }] },
        { fetch: hung },
      );
    } catch (error) {
      thrown = error;
    }
    expect(String(thrown)).toContain("timed out: idle");
    expect(String(thrown)).toContain("Dummy");
  });

  test("the idle watchdog's abort level fires on a silent active run after the hung stream", () => {
    provider = withDummyProvider();
    let now = 0;
    const aborted: string[] = [];
    const watchdog = provider.watchdog({
      now: () => now,
      abort: () => aborted.push("abort"),
      windowMs: 100,
      abortAfterMs: 100,
    });
    watchdog.events.record("agent_start", undefined);
    now = 150;
    watchdog.tick();
    expect(aborted).toEqual(["abort"]);
    expect(watchdog.control.firedLevels()).toContain("abort");
    // A second tick inside the same silence window does not re-fire.
    watchdog.tick();
    expect(aborted).toEqual(["abort"]);
    watchdog.dispose();
  });
});

describe("dummy provider failure — oversize payload and cold-jump retry", () => {
  let spillDir: ThrowawayAgentDir | undefined;

  afterEach(() => {
    spillDir?.cleanup();
    spillDir = undefined;
  });

  test("an oversize payload is refused by the request-size guard with zero fetch calls", async () => {
    spillDir = throwawayAgentDir();
    provider = withDummyProvider({
      maxRequestBytes: 256,
      spillDir: spillDir.dir,
      continueOnError: true,
    });
    const fetchImpl = okFetch();
    const messages = [{ role: "user", content: "A".repeat(1_024) }];
    const streamed = await provider.runStream(
      { messages },
      { fetch: fetchImpl },
    );

    expect(streamed.result.stopReason).toBe("error");
    const message = streamed.result.errorMessage ?? "";
    expect(isRequestSizeLimitMessage(message)).toBe(true);
    expect(message).toContain("exceeds Dummy gateway limit");
    // Zero fetch calls: the guard fires before the wire.
    expect(fetchImpl.calls.length).toBe(0);
    // The oversize user text is spilled, never lost.
    const spilled = readdirSync(spillDir.dir);
    expect(spilled.length).toBe(1);
    expect(message).toContain(spillDir.dir);
  });

  test("the guard's classes name the same limit and error type the chain records", () => {
    provider = withDummyProvider();
    expect(isRequestSizeLimitMessage("random failure")).toBe(false);
    expect(
      isRequestSizeLimitMessage(
        "request exceeds Dummy gateway limit (9 bytes > 1). Compact.",
      ),
    ).toBe(true);
    expect(REQUEST_SIZE_LIMIT_ERROR_TYPE).toBe("request_size_limit");
  });

  test("a cold-jump capacity 400 is classified by the retry guard's own predicate", () => {
    const coldMessage = dummyErrorAssistant(
      `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`,
    );
    expect(isColdJump400Message(coldMessage)).toBe(true);

    // Token usage means a real inference ran: not a cold jump.
    const served = dummyErrorAssistant(
      `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`,
    );
    served.usage = { ...served.usage, input: 12 };
    expect(isColdJump400Message(served)).toBe(false);

    // A plain validation 400 passes through untouched.
    expect(isColdJump400Message(dummyErrorAssistant("400: bad request"))).toBe(
      false,
    );
    expect(isColdJump400Message(undefined)).toBe(false);
  });

  test("cold-jump retry exhausts its budget and keeps the terminal error", async () => {
    let attempts = 0;
    const api = {
      stream: () => {
        attempts += 1;
        const open = createAssistantMessageEventStream();
        const message = dummyErrorAssistant(
          `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`,
        );
        open.end(message);
        return open;
      },
      streamSimple: () => {
        throw new Error("not used");
      },
    } as unknown as ProviderStreams;

    const sleeps: number[] = [];
    const guarded = withColdJumpRetry(api, {
      sleep: async (ms) => {
        sleeps.push(ms);
        await Promise.resolve();
      },
      retryDelayMs: () => 1,
    });

    const { result } = await collect(
      guarded.stream(dummyModel() as never, { messages: [] } as never),
    );
    expect(result.stopReason).toBe("error");
    expect(result.errorMessage).toContain(NO_PUBLIC_DIAGNOSTIC_SIGNAL);
    expect(attempts).toBe(COLD_JUMP_MAX_RETRIES + 1);
    expect(sleeps.length).toBe(COLD_JUMP_MAX_RETRIES);
  });

  test("cold-jump retry recovers: the caller only observes the successful attempt", async () => {
    let attempts = 0;
    const api = {
      stream: () => {
        attempts += 1;
        const open = createAssistantMessageEventStream();
        if (attempts === 1) {
          open.end(
            dummyErrorAssistant(
              `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`,
            ),
          );
        } else {
          open.end(dummyOkAssistant("recovered"));
        }
        return open;
      },
      streamSimple: () => {
        throw new Error("not used");
      },
    } as unknown as ProviderStreams;

    const guarded = withColdJumpRetry(api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
    });
    const { result } = await collect(
      guarded.stream(dummyModel() as never, { messages: [] } as never),
    );
    expect(attempts).toBe(2);
    expect(result.stopReason).toBe("stop");
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: "recovered",
    });
  });
});
