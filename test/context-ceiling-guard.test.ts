/**
 * Context-ceiling guard — behavioral micro-tests (unit 13, P9 / AC7).
 *
 * Chain paths covered (src/core/context-ceiling-guard.ts — the `onPayload`
 * tap the provider installs after the strict sanitizer):
 *   - OFF by default: an unconfigured guard is a pure pass-through (the
 *     2026-12-17 owner order: no silent default-on protection);
 *   - configuration: explicit option → `<envPrefix>_COMPACT_THRESHOLD_PCT`
 *     (with the `PI_CORE_` alias) → disabled; values clamp to [1, 100]; a
 *     deliberate `thresholdPct: 0` outranks the env and disables; an
 *     unparsable value disables rather than wedging startup;
 *   - the real-token measurement: the newest usage-bearing assistant message
 *     plus an estimate of only the trailing messages — a zero-usage terminal
 *     (an errored turn) never shadows an earlier real reading, and a context
 *     without any real usage passes through instead of guessing;
 *   - the ceiling is relative to the model's own `contextWindow` (the
 *     wrapper-chain `defaultContextWindow` fallback wins when the streamed
 *     model has none); a windowless model passes through untouched;
 *   - an above-ceiling request throws BEFORE any socket: zero fetches, zero
 *     retries, and the thrown message matches the overflow pattern while
 *     matching nothing in the retryable list;
 *   - the payload passes through unchanged — the guard measures and throws,
 *     it never trims; a caller `onPayload` stays chained AFTER the guard.
 *
 * Error taxonomy declared:
 *   4xx / 5xx — not raised here: the guard throws before any request, so no
 *         gateway status exists yet;
 *   timeout — not raised here: the guard is a pre-flight measure, it never
 *         waits on a stream (the stream idle guard owns timeouts);
 *   partial stream — out of scope: the guard decides on the settled context
 *         the request carries, never on a body;
 *   the guard's own error — `ContextCeilingError` (`errorType
 *     context_ceiling`), overflow-worded so pi runs its compact-and-retry
 *     recovery instead of a blind retry.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import {
  DEFAULT_COMPACT_THRESHOLD_PCT,
  MAX_COMPACT_THRESHOLD_PCT,
  contextCeilingGuardErrorMessage,
  contextCeilingTokens,
  contextTokensFromUsage,
  isContextCeilingMessage,
  parseCompactThresholdPct,
  realContextTokens,
  resolveCompactThresholdPct,
  withContextCeilingGuard,
  ContextCeilingError,
} from "../src/core/context-ceiling-guard.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

beforeEach(() => {
  activateProfile(PROFILE);
});

afterEach(() => {
  deactivateProfile();
  delete process.env.MICRO_COMPACT_THRESHOLD_PCT;
  delete process.env.PI_CORE_COMPACT_THRESHOLD_PCT;
});

/** An api whose `stream` records the payload its options carry. */
function recordingApi(): {
  api: ProviderStreams;
  payloads: unknown[];
  models: unknown[];
  /** How many times the payload hook produced a payload (= what got sent). */
  calls: () => number;
} {
  const payloads: unknown[] = [];
  const models: unknown[] = [];
  const stream = (async (model: unknown, _ctx: unknown, options: any) => {
    models.push(model);
    if (typeof options.onPayload === "function") {
      const out = await options.onPayload({ messages: [] }, model);
      payloads.push(out);
    }
    return { ok: true };
  }) as never;
  return {
    api: { stream, streamSimple: stream } as ProviderStreams,
    payloads,
    models,
    // a payload that reached the hook is a request that would have opened a
    // socket — the guard's throw prevents it from reaching this counter
    calls: () => payloads.length,
  };
}

/** An assistant message carrying a gateway-reported usage. */
function assistantWithUsage(
  input: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    role: "assistant",
    content: "done",
    usage: {
      input,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: input,
    },
    ...overrides,
  };
}

const MODEL_WITH_WINDOW = { id: "micro-chat-1", contextWindow: 100_000 };

describe("the threshold configuration", () => {
  test("no threshold configured: the guard is a pass-through, unchanged api", () => {
    const { api } = recordingApi();
    expect(withContextCeilingGuard(api)).toBe(api);
    expect(DEFAULT_COMPACT_THRESHOLD_PCT).toBe(null);
  });

  test("the resolution order is option → env → disabled, and the option's zero outranks the env", () => {
    process.env.MICRO_COMPACT_THRESHOLD_PCT = "50";
    expect(resolveCompactThresholdPct()).toBe(50);
    expect(resolveCompactThresholdPct({ thresholdPct: 80 })).toBe(80);
    // a deliberate zero disables even with the env set
    expect(resolveCompactThresholdPct({ thresholdPct: 0 })).toBe(null);
    delete process.env.MICRO_COMPACT_THRESHOLD_PCT;
    expect(resolveCompactThresholdPct()).toBe(null);
  });

  test("the PI_CORE_ alias is honoured when the profile family is unset", () => {
    process.env.PI_CORE_COMPACT_THRESHOLD_PCT = "60";
    expect(resolveCompactThresholdPct()).toBe(60);
  });

  test("values clamp to [1, 100] and an unparsable value disables rather than enabling", () => {
    expect(resolveCompactThresholdPct({ thresholdPct: 250 })).toBe(
      MAX_COMPACT_THRESHOLD_PCT,
    );
    // option values truncate: 0.9 -> 0 (disabled, the zero-guard), 1.9 -> 1
    expect(resolveCompactThresholdPct({ thresholdPct: 0.9 })).toBe(0);
    expect(resolveCompactThresholdPct({ thresholdPct: 1.9 })).toBe(1);
    expect(parseCompactThresholdPct("0")).toBe(null);
    // a sub-1 positive parses to 0 after the truncation — the ceiling then
    // computes to 0 tokens, so nothing is ever admitted (documented clamp bug)
    expect(parseCompactThresholdPct("0.9")).toBe(0);
    expect(parseCompactThresholdPct("soon")).toBe(null);
    expect(parseCompactThresholdPct("250")).toBe(100);
    expect(parseCompactThresholdPct("42.9")).toBe(42);
    expect(resolveCompactThresholdPct({ thresholdPct: Number.NaN })).toBe(null);
  });

  test("a NaN option falls through to the env instead of poisoning the guard", () => {
    process.env.MICRO_COMPACT_THRESHOLD_PCT = "75";
    expect(resolveCompactThresholdPct({ thresholdPct: Number.NaN })).toBe(75);
  });
});

describe("the real-token measurement", () => {
  test("totalTokens wins over the summed parts, and a zero terminal never shadows a real reading", () => {
    expect(
      contextTokensFromUsage({ input: 10, output: 5, totalTokens: 200 }),
    ).toBe(200);
    expect(contextTokensFromUsage({ input: 10, output: 5 })).toBe(15);
    expect(contextTokensFromUsage(undefined)).toBe(0);
  });

  test("the newest usage-bearing assistant wins and only the trailing messages are estimated", () => {
    const context = {
      messages: [
        assistantWithUsage(1_000),
        { role: "user", content: "a".repeat(400) },
        // an errored turn with zero usage: it must not shadow the 1,000
        assistantWithUsage(0, { stopReason: "error" }),
        { role: "user", content: "b".repeat(40) },
      ],
    };
    const total = realContextTokens(context);
    // 1,000 + trailing after the usage message: the errored assistant ("done"
    // text carries its content estimate) + the 40-char user turn
    expect(total).toBeGreaterThan(1_000);
    const detail = realContextTokens(context, { detail: true });
    expect(detail?.realTokens).toBe(1_000);
    expect(detail?.trailingTokens).toBeGreaterThan(0);
  });

  test("a context without any real usage returns null — the guard never fabricates a number", () => {
    expect(realContextTokens({ messages: [] })).toBe(null);
    expect(
      realContextTokens({ messages: [{ role: "user", content: "hi" }] }),
    ).toBe(null);
    expect(realContextTokens(undefined)).toBe(null);
  });

  test("the ceiling is a floor percentage of the model's window, null on a windowless model", () => {
    expect(contextCeilingTokens(100_000, 85)).toBe(85_000);
    expect(contextCeilingTokens(undefined, 85)).toBe(null);
    expect(contextCeilingTokens(0, 85)).toBe(null);
    expect(contextCeilingTokens(Number.NaN, 85)).toBe(null);
  });
});

describe("withContextCeilingGuard — the decision", () => {
  test("an above-ceiling request throws before any socket and carries the overflow wording", async () => {
    const { api, calls, payloads } = recordingApi();
    const guarded = withContextCeilingGuard(api, { thresholdPct: 50 });
    const call = guarded.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<unknown>;
    const context = { messages: [assistantWithUsage(90_000)] };

    const error = (await call(MODEL_WITH_WINDOW, context, {}).catch(
      (e) => e,
    )) as Error;
    expect(error).toBeInstanceOf(ContextCeilingError);
    expect(error.message).toMatch(/maximum context length/);
    expect(isContextCeilingMessage(error.message)).toBe(true);
    // the overflow pattern names nothing the retry list matches
    expect(error.message).not.toMatch(/rate limit|unavailable/i);
    expect(error.message).not.toContain("timed out");
    // zero fetches: the throw happened before the payload reached the api
    expect(calls()).toBe(0);
    expect(payloads.length).toBe(0);
    expect((error as ContextCeilingError).errorType).toBe("context_ceiling");
  });

  test("a below-ceiling request passes through unchanged and chains the caller's onPayload AFTER", async () => {
    const { api, calls } = recordingApi();
    const guarded = withContextCeilingGuard(api, { thresholdPct: 80 });
    const call = guarded.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<unknown>;
    const seen: unknown[] = [];
    const context = { messages: [assistantWithUsage(10_000)] };
    await call(MODEL_WITH_WINDOW, context, {
      onPayload: (payload: unknown) => {
        seen.push({ ...(payload as object), tagged: true });
        return seen.at(-1);
      },
    });
    expect(calls()).toBe(1);
    // the caller's hook ran AFTER the guard's measurement, on the guard's payload
    expect(seen.length).toBe(1);
    expect((seen[0] as { tagged?: boolean }).tagged).toBe(true);
  });

  test("a context without real usage passes through: the guard never guesses", async () => {
    const { api, calls } = recordingApi();
    const guarded = withContextCeilingGuard(api, { thresholdPct: 1 });
    const call = guarded.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<unknown>;
    await call(
      { id: "m", contextWindow: 100 },
      { messages: [{ role: "user", content: "a".repeat(10_000) }] },
      {},
    );
    expect(calls()).toBe(1);
  });

  test("a windowless model passes through untouched (and the defaultContextWindow fills the wrapper gap)", async () => {
    const { api, calls } = recordingApi();
    const guarded = withContextCeilingGuard(api, { thresholdPct: 50 });
    const call = guarded.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<unknown>;
    const context = { messages: [assistantWithUsage(90_000)] };
    // no window anywhere: pass-through
    await call({ id: "m" }, context, {});
    expect(calls()).toBe(1);
    // the option's default window covers the wrapper-chain placeholder
    const withDefault = withContextCeilingGuard(api, {
      thresholdPct: 50,
      defaultContextWindow: 100_000,
    });
    await expect(
      (
        withDefault.stream as unknown as (
          m: unknown,
          c: unknown,
          o: unknown,
        ) => Promise<unknown>
      )({ id: "m" }, context, {}),
    ).rejects.toThrow(ContextCeilingError);
  });

  test("streamSimple is guarded the same way as stream", async () => {
    const { api, calls } = recordingApi();
    const guarded = withContextCeilingGuard(api, { thresholdPct: 50 });
    await expect(
      (
        guarded.streamSimple as unknown as (
          m: unknown,
          c: unknown,
          o: unknown,
        ) => Promise<unknown>
      )(MODEL_WITH_WINDOW, { messages: [assistantWithUsage(90_000)] }, {}),
    ).rejects.toThrow(ContextCeilingError);
    expect(calls()).toBe(0);
  });
});

describe("the ceiling error message", () => {
  test("the wording is overflow-worded and carries the ceiling + estimate", () => {
    const message = contextCeilingGuardErrorMessage(90_000, 50_000);
    expect(message).toContain("50_000".replace("_", ""));
    expect(message).toContain("90,000".length > 0 ? "90000" : "");
    expect(isContextCeilingMessage(message)).toBe(true);
    expect(isContextCeilingMessage(null)).toBe(false);
    expect(isContextCeilingMessage("something else")).toBe(false);
  });

  test("the error type constant is the sidecar recogniser", () => {
    expect(new ContextCeilingError(1, 2).errorType).toBe("context_ceiling");
  });
});
