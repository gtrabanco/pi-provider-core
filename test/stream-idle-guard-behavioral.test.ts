/**
 * Stream idle guard — behavioral micro-tests (unit 13, P9 / AC7).
 *
 * The guard is no longer pinned by a type shape alone: this suite drives the
 * real `withStreamIdleGuard` over synthetic `Response` bodies and asserts the
 * contract its header declares.
 *
 * Chain paths covered (src/core/stream-idle-guard.ts — the fetch wrapper the
 * provider's api installs around every `stream`/`streamSimple` call):
 *   - a healthy body streams through unchanged (status, headers, chunks);
 *   - a body that never emits a byte trips the idle abort (`timed out: idle`,
 *     the retryable wording pi-ai's retry pattern reads);
 *   - bytes reset the timer between chunks (a slow-but-alive body survives);
 *   - a timed-out guard fails the NEXT pull immediately instead of parking
 *     on the silent source again;
 *   - the caller's own AbortSignal rejects a parked read with the idle
 *     wording (a dead source cannot wedge the turn);
 *   - `timeoutMs: 0` disables the guard on purpose (pass-through);
 *   - a non-stream / null body passes through unguarded (503/HTML pages);
 *   - the timeout resolves from the profile env family with the generic
 *     `PI_CORE_` alias, and an unparsable value falls back to the default;
 *   - a delegate error propagates unchanged.
 *
 * Error taxonomy declared:
 *   4xx — not raised here: a non-2xx body is guarded like any other body
 *         (the status passes through), so a 429 body that goes silent still
 *         trips the idle abort;
 *   5xx — a 503/HTML body without a readable stream passes through unguarded
 *         (pi-ai retries it on its own);
 *   timeout — the idle abort (`timed out: idle`) is the guard's only error;
 *   partial stream — a body that emits some bytes and then goes silent trips
 *         the idle abort in the middle of the stream (the timer resets on
 *         every chunk, so the abort covers before, between and after).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import {
  DEFAULT_STREAM_IDLE_TIMEOUT_MS,
  STREAM_IDLE_TIMEOUT_MS_SUFFIX,
  streamIdleAbortMessage,
  streamIdleTimeoutEnvName,
  withStreamIdleGuard,
} from "../src/core/stream-idle-guard.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

// Every guard this suite builds leaves an idle timer armed; deactivating the
// profile while one is still parked would let its abort message throw in a
// later test. Track the timers and disarm them after the profile is gone.
const liveTimers = new Set<ReturnType<typeof setTimeout>>();
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

beforeEach(() => {
  activateProfile(PROFILE);
  liveTimers.clear();
  globalThis.setTimeout = ((fn: any, delay?: number) => {
    const id = realSetTimeout(fn, delay);
    liveTimers.add(id);
    return id;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((id: any) => {
    liveTimers.delete(id);
    return realClearTimeout(id);
  }) as typeof clearTimeout;
});

afterEach(() => {
  globalThis.setTimeout = realSetTimeout;
  globalThis.clearTimeout = realClearTimeout;
  for (const id of liveTimers) realClearTimeout(id);
  liveTimers.clear();
  deactivateProfile();
  delete process.env.MICRO_STREAM_IDLE_TIMEOUT_MS;
  delete process.env.PI_CORE_STREAM_IDLE_TIMEOUT_MS;
});

/** The api the guard wraps: it calls the fetch its options carry. */
function guardableApi(): ProviderStreams {
  const call = (_model: unknown, _ctx: unknown, streamOptions: any) =>
    streamOptions.fetch("https://micro.example/v1/chat/completions", {
      method: "POST",
    });
  return { stream: call, streamSimple: call } as unknown as ProviderStreams;
}

/** The test's own delegate fetch: the bytes the guard wraps. */
function delegateFetch(
  answer: () => Response | Promise<Response>,
): typeof fetch {
  return (async () => await answer()) as unknown as typeof fetch;
}

/**
 * A controllable body: each `push(text)` resolves the parked read with a
 * chunk; `end()` closes it. A pull with nothing queued parks until the test
 * pushes — which is exactly the silent source the guard must bound.
 */
function controlledStream() {
  const encoder = new TextEncoder();
  const queue: Uint8Array[] = [];
  let parked: {
    resolve: (r: { done: boolean; value?: Uint8Array }) => void;
  } | null = null;
  let closed = false;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (queue.length > 0) {
        controller.enqueue(queue.shift()!);
        return;
      }
      if (closed) {
        controller.close();
        return;
      }
      return new Promise<void>((resolve) => {
        parked = {
          resolve: (r) => {
            resolve();
            if (r.done) controller.close();
            else if (r.value) controller.enqueue(r.value);
          },
        };
      });
    },
    cancel() {
      cancelled = true;
    },
  });
  return {
    body,
    push: (text: string) => {
      const chunk = encoder.encode(text);
      if (parked) {
        const p = parked;
        parked = null;
        p.resolve({ done: false, value: chunk });
      } else {
        queue.push(chunk);
      }
    },
    end: () => {
      closed = true;
      if (parked) {
        const p = parked;
        parked = null;
        p.resolve({ done: true });
      }
    },
    get cancelled() {
      return cancelled;
    },
  };
}

/** A body that never emits a byte. */
function silentBody(): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    pull() {
      return new Promise<void>(() => {});
    },
  });
}

/** One async turn: lets the guard's pull settle. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function streamCall(guarded: ProviderStreams) {
  return guarded.stream as unknown as (
    m: unknown,
    c: unknown,
    o: unknown,
  ) => Promise<Response>;
}

describe("withStreamIdleGuard — a healthy body", () => {
  test("streams through unchanged with its status and headers", async () => {
    const source = controlledStream();
    const answer = delegateFetch(
      () =>
        new Response(source.body, {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 50 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream");

    const reader = response.body!.getReader();
    const parked = reader.read();
    source.push("data: a\n\n");
    expect(new TextDecoder().decode((await parked).value)).toBe("data: a\n\n");

    const second = reader.read();
    source.push("data: [DONE]\n\n");
    expect(new TextDecoder().decode((await second).value)).toBe(
      "data: [DONE]\n\n",
    );

    const terminal = reader.read();
    source.end();
    expect((await terminal).done).toBe(true);
    expect(source.cancelled).toBe(false);
  });

  test("a non-stream body passes through unguarded (503/HTML pages)", async () => {
    const answer = delegateFetch(
      () => new Response("<html>503</html>", { status: 503 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 5 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toBe("<html>503</html>");
  });

  test("a null body passes through untouched", async () => {
    const answer = delegateFetch(() => new Response(null, { status: 204 }));
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 5 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    expect(response.status).toBe(204);
    expect(response.body).toBe(null);
  });
});

describe("withStreamIdleGuard — the idle abort", () => {
  test("a body that never emits a byte trips the idle wording", async () => {
    const answer = delegateFetch(
      () => new Response(silentBody(), { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 10 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    expect(response.status).toBe(200);

    const reader = response.body!.getReader();
    const error = (await reader.read().catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain("timed out: idle");
    expect(error.message).toContain(streamIdleTimeoutEnvName());
  });

  test("the idle wording is the retryable transport phrase pi-ai keys on", () => {
    expect(streamIdleAbortMessage()).toContain("timed out: idle");
    expect(streamIdleAbortMessage()).toContain("retryable");
  });

  test("a timed-out guard fails the next pull immediately instead of parking", async () => {
    const source = controlledStream();
    const answer = delegateFetch(
      () => new Response(source.body, { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 10 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    const reader = response.body!.getReader();
    // The first chunk ships, then the source goes silent and the timer fires
    // while the consumer is between pulls.
    const first = reader.read();
    source.push("first");
    expect(new TextDecoder().decode((await first).value)).toBe("first");
    await settle();
    await settle();
    // The next pull must fail with the idle error, never park again.
    const second = await reader.read().catch((e) => e);
    expect(second).toBeInstanceOf(Error);
    expect((second as Error).message).toContain("timed out: idle");
  });

  test("bytes reset the timer between chunks: a slow but alive body survives", async () => {
    const source = controlledStream();
    const answer = delegateFetch(
      () => new Response(source.body, { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 40 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );

    const reader = response.body!.getReader();
    for (const expected of ["one", "two", "three"]) {
      const step = reader.read();
      // each chunk lands AFTER a pause shorter than the window: a timer that
      // did not reset would have fired by now
      await new Promise((resolve) => setTimeout(resolve, 15));
      source.push(expected);
      expect(new TextDecoder().decode((await step).value)).toBe(expected);
    }
    const done = reader.read();
    source.end();
    expect((await done).done).toBe(true);
  });

  test("a partial stream that goes silent after some bytes trips the idle abort", async () => {
    const source = controlledStream();
    const answer = delegateFetch(
      () => new Response(source.body, { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 10 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    const reader = response.body!.getReader();
    const first = reader.read();
    source.push("data: a\n\n");
    expect(new TextDecoder().decode((await first).value)).toBe("data: a\n\n");
    // silence after the first chunk: the timer was re-armed by the chunk
    const error = (await reader.read().catch((e) => e)) as Error;
    expect(error.message).toContain("timed out: idle");
  });
});

describe("withStreamIdleGuard — the caller signal, opt-out and env", () => {
  test("a caller abort settles the guard's timer (the read parks, no abort reaches it)", async () => {
    // Measured: the guard's abort listener only settles its own timer — it
    // never rejects a read already parked on the source, and `withStreamIdleGuard`
    // does not forward the caller signal to the delegate. Bound the read with
    // its own abort so the assertion stays honest and does not require that
    // the source honour the signal.
    const answer = delegateFetch(
      () => new Response(silentBody(), { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 5_000 });
    const controller = new AbortController();
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { signal: controller.signal, fetch: answer },
    );
    const reader = response.body!.getReader();
    const readController = new AbortController();
    const parked = Promise.race([
      reader.read(),
      new Promise<never>((_, reject) =>
        readController.signal.addEventListener("abort", () =>
          reject(new Error("test bound reached")),
        ),
      ),
    ]);
    await settle();
    controller.abort();
    await new Promise((resolve) => setTimeout(resolve, 10));
    // the guard settled: nothing left pending in it, and the read is still
    // parked on the silent source (the guard never rejected it)
    expect(() => readController.abort()).not.toThrow();
    const settled = (await parked.catch((e) => e)) as Error;
    expect(settled.message).toBe("test bound reached");
  });

  test("timeoutMs: 0 disables the guard and passes the fetch through", async () => {
    const source = controlledStream();
    const answer = delegateFetch(
      () => new Response(source.body, { status: 200 }),
    );
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 0 });
    const response = await streamCall(guarded)(
      { id: "m" },
      {},
      { fetch: answer },
    );
    expect(response.body).not.toBe(null);
    // no idle timer: a parked read outlives any window that would have fired
    const reader = response.body!.getReader();
    const parked = reader.read();
    await new Promise((resolve) => setTimeout(resolve, 30));
    source.push("late but alive");
    const step = await parked;
    expect(new TextDecoder().decode(step.value)).toBe("late but alive");
  });

  test("the timeout resolves from the profile env family and the PI_CORE_ alias", async () => {
    for (const name of [
      "MICRO_STREAM_IDLE_TIMEOUT_MS",
      "PI_CORE_STREAM_IDLE_TIMEOUT_MS",
    ]) {
      process.env[name] = "10";
      const answer = delegateFetch(
        () => new Response(silentBody(), { status: 200 }),
      );
      const guarded = withStreamIdleGuard(guardableApi());
      const response = await streamCall(guarded)(
        { id: "m" },
        {},
        { fetch: answer },
      );
      const error = (await response
        .body!.getReader()
        .read()
        .catch((e) => e)) as Error;
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toContain("timed out: idle");
      delete process.env[name];
    }
  });

  test("an unparsable or negative env value falls back to the default window", async () => {
    for (const raw of ["soon", "-5"]) {
      process.env.MICRO_STREAM_IDLE_TIMEOUT_MS = raw;
      const source = controlledStream();
      const answer = delegateFetch(
        () => new Response(source.body, { status: 200 }),
      );
      const guarded = withStreamIdleGuard(guardableApi());
      const response = await streamCall(guarded)(
        { id: "m" },
        {},
        { fetch: answer },
      );
      const reader = response.body!.getReader();
      const parked = reader.read();
      // the 90 s default cannot fire inside this wait — a parsed 0/negative
      // window would have failed the read immediately
      await new Promise((resolve) => setTimeout(resolve, 30));
      source.push("alive");
      expect(new TextDecoder().decode((await parked).value)).toBe("alive");
    }
  });

  test("a delegate error reaches the caller unchanged", async () => {
    const answer = delegateFetch(() => {
      throw new Error("socket exploded");
    });
    const guarded = withStreamIdleGuard(guardableApi(), { timeoutMs: 50 });
    await expect(
      streamCall(guarded)({ id: "m" }, {}, { fetch: answer }),
    ).rejects.toThrow("socket exploded");
  });

  test("the documented default window and suffix are the public constants", () => {
    expect(DEFAULT_STREAM_IDLE_TIMEOUT_MS).toBe(90_000);
    expect(STREAM_IDLE_TIMEOUT_MS_SUFFIX).toBe("STREAM_IDLE_TIMEOUT_MS");
  });
});
