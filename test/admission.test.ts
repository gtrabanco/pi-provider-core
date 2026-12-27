/**
 * Admission layer — behavioral micro-tests (unit 13, P9 / AC7).
 *
 * Chain paths covered (src/core/admission.ts, `withAdmissionLayer` on the
 * provider's `stream`/`streamSimple` entry):
 *   - config resolution: explicit env → persisted `admissionMode` → defaults;
 *     an invalid value throws `AdmissionConfigError` before a request is spent;
 *   - the sliding 60 s window per api-key fingerprint, in `shadow` (records
 *     the decision, never blocks) and `enforce` (waits or refuses);
 *   - the admission refusal path: `admission_wait_exceeded` and
 *     `admission_queue_full` are thrown before the underlying fetch runs, and
 *     the refused post still writes its `post` shadow row;
 *   - the 429 branch: a throttle blocks the gate for its Retry-After, a quota
 *     never blocks (`no_wait_correct`), the `rate_limit` row records the
 *     classification;
 *   - `resetAdmissionState` clears the process-wide windows and queue.
 *
 * Error taxonomy declared:
 *   4xx — `classifyAdmission429` throttle vs quota; the 429 `rate_limit` row
 *         (status 429, classification, uncertain, retry_after_s);
 *   5xx — not classified here (passes through untouched by design);
 *   timeout — `AdmissionWaitError` (code `admission_wait_exceeded`): a
 *         time-based refusal, no request spent;
 *   partial stream — not a post concern (the gate closes before the body is
 *         read; a stream error never re-opens a window slot).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import {
  ADMISSION_MODE_SUFFIX,
  ADMISSION_QUEUE_FULL_CODE,
  ADMISSION_WAIT_EXCEEDED_CODE,
  ADMISSION_WINDOW_MS,
  AdmissionConfigError,
  AdmissionWaitError,
  classifyAdmission429,
  fingerprintApiKey,
  readAdmissionShadow,
  resetAdmissionState,
  resolveAdmissionConfig,
  withAdmissionLayer,
  type AdmissionConfig,
  type AdmissionShadowRecord,
} from "../src/core/admission.ts";
import {
  activateProfile,
  deactivateProfile,
  envCandidates,
} from "../src/core/profile.ts";
import { envFamilyName } from "../src/core/base-url.ts";
import { dummyProfile } from "./helpers/index.ts";
import { recordDummySink } from "./dummy-provider/fixtures.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

/** A streaming api that answers through the fetch the admission layer installs. */
function gatedApi(): {
  api: ProviderStreams;
  fetches: { url: string; init?: RequestInit }[];
} {
  const fetches: { url: string; init?: RequestInit }[] = [];
  const stream = (async (model: unknown, context: unknown, options: any) => {
    const response: Response = await options.fetch(
      "https://micro.example/v1/chat/completions",
      { method: "POST", body: JSON.stringify({ model }) },
    );
    void context;
    fetches.push({ url: "injected" });
    return response;
  }) as never;
  return {
    api: { stream, streamSimple: stream } as ProviderStreams,
    fetches,
  };
}

/**
 * The suite's injected fetch: answers through `answer`, records every call
 * the admission layer let through, and never touches the network guard.
 */
export function injectedFetch(answer: () => Response | Promise<Response>): {
  fetch: typeof fetch;
  calls: () => number;
} {
  let count = 0;
  const impl = (async () => {
    count += 1;
    return await answer();
  }) as unknown as typeof fetch;
  return { fetch: impl, calls: () => count };
}

const MODEL = {
  id: "micro-chat-1",
  provider: "micro",
  contextWindow: 8_192,
};

function config(overrides: Partial<AdmissionConfig> = {}): AdmissionConfig {
  return {
    mode: "shadow",
    rpm: 60,
    maxWaitMs: 30_000,
    maxQueued: 32,
    ...overrides,
  };
}

beforeEach(() => {
  activateProfile(PROFILE);
  resetAdmissionState();
});

afterEach(() => {
  resetAdmissionState();
  deactivateProfile();
});

describe("resolveAdmissionConfig", () => {
  test("defaults when nothing is configured, and the persisted mode is read lazily", async () => {
    const defaults = await resolveAdmissionConfig({}, "enforce");
    expect(defaults).toEqual({
      mode: "enforce",
      rpm: 60,
      maxWaitMs: 30_000,
      maxQueued: 32,
    });
    const fallback = await resolveAdmissionConfig({});
    expect(fallback.mode).toBe("shadow");
  });

  test("env wins over the persisted mode and parses the whole family", async () => {
    const resolved = await resolveAdmissionConfig(
      {
        MICRO_ADMISSION_MODE: "enforce",
        MICRO_ADMISSION_RPM: " 7 ",
        MICRO_ADMISSION_MAX_WAIT_MS: "0",
        MICRO_ADMISSION_MAX_QUEUED: "2",
      },
      "off",
    );
    expect(resolved).toEqual({
      mode: "enforce",
      rpm: 7,
      maxWaitMs: 0,
      maxQueued: 2,
    });
  });

  test("the reader resolves the provider's family name, not the generic alias", async () => {
    // envFamilyName answers the PROVIDER's historical name, so the admission
    // family reads MICRO_ADMISSION_*; PI_CORE_ADMISSION_* is the documented
    // generic alias of the same family (README row) and stays a candidate of
    // the family — the admission reader keys on envFamilyName, so this pins
    // the name it actually reads.
    expect(envFamilyName(ADMISSION_MODE_SUFFIX)).toBe("MICRO_ADMISSION_MODE");
    expect(envCandidates(ADMISSION_MODE_SUFFIX)).toEqual([
      "MICRO_ADMISSION_MODE",
      "PI_CORE_ADMISSION_MODE",
    ]);
  });

  test("an invalid mode or count throws AdmissionConfigError naming the family", async () => {
    await expect(
      resolveAdmissionConfig({ MICRO_ADMISSION_MODE: "sometimes" }, "shadow"),
    ).rejects.toThrow(AdmissionConfigError);
    await expect(
      resolveAdmissionConfig({ MICRO_ADMISSION_RPM: "0" }, "shadow"),
    ).rejects.toThrow(/MICRO_ADMISSION_RPM must be a positive integer/);
    await expect(
      resolveAdmissionConfig({ MICRO_ADMISSION_MAX_QUEUED: "-1" }, "shadow"),
    ).rejects.toThrow(AdmissionConfigError);
    await expect(
      resolveAdmissionConfig({ MICRO_ADMISSION_MAX_WAIT_MS: "1.5" }, "shadow"),
    ).rejects.toThrow(/must be a non-negative integer/);
  });
});

describe("the 429 classifier table", () => {
  const rows: {
    name: string;
    input: Parameters<typeof classifyAdmission429>[0];
    classification: "throttle" | "quota";
    uncertain: boolean;
    reason: string;
  }[] = [
    {
      name: "quota text wins over everything",
      input: { bodyText: '{"error":{"message":"insufficient_quota"}}' },
      classification: "quota",
      uncertain: false,
      reason: "quota-signal",
    },
    {
      name: "a quota header signal is quota",
      input: { headers: { "x-quota-remaining": "0" } },
      classification: "quota",
      uncertain: false,
      reason: "quota-signal",
    },
    {
      name: "a Retry-After above the quota horizon is quota",
      input: { headers: { "retry-after": "900" } },
      classification: "quota",
      uncertain: false,
      reason: "retry-after-long",
    },
    {
      name: "throttle text is a certain throttle",
      input: { bodyText: "Rate limit reached, slow down" },
      classification: "throttle",
      uncertain: false,
      reason: "throttle-text",
    },
    {
      name: "a short Retry-After is a throttle",
      input: { headers: { "retry-after": "2" } },
      classification: "throttle",
      uncertain: false,
      reason: "retry-after",
    },
    {
      name: "rate-limit headers alone are a throttle",
      input: { headers: new Headers({ "x-ratelimit-remaining": "1" }) },
      classification: "throttle",
      uncertain: false,
      reason: "rate-limit-headers",
    },
    {
      name: "nothing recognisable defaults to an uncertain throttle",
      input: { bodyText: "bad request" },
      classification: "throttle",
      uncertain: true,
      reason: "unclassified-throttle-default",
    },
  ];

  for (const row of rows) {
    test(`table row: ${row.name}`, () => {
      const decision = classifyAdmission429(row.input, 1_000_000);
      expect(decision.classification).toBe(row.classification);
      expect(decision.uncertain).toBe(row.uncertain);
      expect(decision.reason).toBe(row.reason);
    });
  }
});

describe("withAdmissionLayer — shadow mode", () => {
  test("records the post row and admits when the window has room", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config(),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-1", fetch: injected.fetch });

    const rows = sink.recorded();
    expect(rows.length).toBe(1);
    const row = rows[0] as Extract<AdmissionShadowRecord, { kind: "post" }>;
    expect(row.kind).toBe("post");
    expect(row.mode).toBe("shadow");
    expect(row.decision).toBe("admit");
    expect(row.window_posts).toBe(0);
    expect(row.rpm_limit).toBe(60);
    expect(row.key_fingerprint).toBe(fingerprintApiKey("sk-micro-1"));
    expect(row.key_fingerprint.startsWith("key_")).toBe(true);
  });

  test("over the rpm limit shadow still admits but records would_wait", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ rpm: 1 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-2", fetch: injected.fetch });
    await call(MODEL, {}, { apiKey: "sk-micro-2", fetch: injected.fetch });

    const rows = sink.recorded() as Extract<
      AdmissionShadowRecord,
      { kind: "post" }
    >[];
    expect(rows.length).toBe(2);
    expect(rows[0]!.decision).toBe("admit");
    expect(rows[1]!.decision).toBe("would_wait");
    expect(rows[1]!.would_wait_ms).toBe(ADMISSION_WINDOW_MS);
    expect(rows[1]!.waited_ms).toBe(0);
  });

  test("a non-provider model passes through without a row", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config(),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(
      { ...MODEL, provider: "another-provider" },
      {},
      { apiKey: "sk-micro-3", fetch: injected.fetch },
    );
    expect(sink.recorded().length).toBe(0);
  });
});

describe("withAdmissionLayer — enforce mode", () => {
  test("admits immediately while the window has room", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ mode: "enforce", rpm: 5 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-4", fetch: injected.fetch });
    const rows = sink.recorded() as Extract<
      AdmissionShadowRecord,
      { kind: "post" }
    >[];
    expect(rows.at(-1)!.decision).toBe("admit");
  });

  test("refuses with admission_wait_exceeded before any fetch when the wait exceeds the budget", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ mode: "enforce", rpm: 1, maxWaitMs: 500 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-5", fetch: injected.fetch });

    await expect(
      call(MODEL, {}, { apiKey: "sk-micro-5", fetch: injected.fetch }),
    ).rejects.toThrow(AdmissionWaitError);
    expect(injected.calls()).toBe(1);

    const rows = sink.recorded() as Extract<
      AdmissionShadowRecord,
      { kind: "post" }
    >[];
    const refusal = rows.at(-1)!;
    expect(refusal.decision).toBe("wait_exceeded");
    expect(refusal.error).toBe(ADMISSION_WAIT_EXCEEDED_CODE);
    expect(refusal.would_wait_ms).toBe(ADMISSION_WINDOW_MS);
    expect(refusal.waited_ms).toBe(0);
  });

  test("refuses with admission_queue_full once maxQueued waiters are parked", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({
        mode: "enforce",
        rpm: 1,
        maxQueued: 1,
        maxWaitMs: ADMISSION_WINDOW_MS,
      }),
      sink,
      now: () => 1_000,
      // never resolves: the first waiter stays parked in the queue
      sleep: () => new Promise<void>(() => {}),
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-6", fetch: injected.fetch });
    void call(MODEL, {}, { apiKey: "sk-micro-6", fetch: injected.fetch });

    await expect(
      call(MODEL, {}, { apiKey: "sk-micro-6", fetch: injected.fetch }),
    ).rejects.toThrow(AdmissionWaitError);
    const rows = sink.recorded() as Extract<
      AdmissionShadowRecord,
      { kind: "post" }
    >[];
    const refusal = rows.at(-1)!;
    expect(refusal.decision).toBe("queue_full");
    expect(refusal.error).toBe(ADMISSION_QUEUE_FULL_CODE);
    expect(injected.calls()).toBe(1);
  });
});

describe("withAdmissionLayer — the 429 branch", () => {
  test("a throttle 429 blocks the gate for its Retry-After and records the rate_limit row", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(
      () =>
        new Response('{"error":{"message":"Rate limit exceeded"}}', {
          status: 429,
          headers: { "retry-after": "3" },
        }),
    );
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ mode: "enforce", rpm: 1, maxWaitMs: 500 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    const response = await call(
      MODEL,
      {},
      { apiKey: "sk-micro-7", fetch: injected.fetch },
    );
    expect(response.status).toBe(429);

    const rows = (sink.recorded() as AdmissionShadowRecord[]).filter(
      (row) => row.kind === "rate_limit",
    ) as Extract<AdmissionShadowRecord, { kind: "rate_limit" }>[];
    expect(rows.length).toBe(1);
    const rate = rows[0]!;
    expect(rate.kind).toBe("rate_limit");
    expect(rate.status).toBe(429);
    expect(rate.classification).toBe("throttle");
    expect(rate.retry_after_s).toBe(3);
    expect(rate.no_wait_correct).toBe(false);

    // the block from the Retry-After makes the next call refuse: 3000 ms > 500 ms budget
    await expect(
      call(MODEL, {}, { apiKey: "sk-micro-7", fetch: injected.fetch }),
    ).rejects.toThrow(/admission_wait_exceeded/);
  });

  test("a quota 429 never blocks and records no_wait_correct true", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(
      () =>
        new Response('{"error":{"message":"insufficient_quota"}}', {
          status: 429,
        }),
    );
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ mode: "enforce", rpm: 1, maxWaitMs: 500 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-8", fetch: injected.fetch });

    const rate = (sink.recorded() as AdmissionShadowRecord[]).filter(
      (row) => row.kind === "rate_limit",
    )[0] as Extract<AdmissionShadowRecord, { kind: "rate_limit" }>;
    expect(rate.classification).toBe("quota");
    expect(rate.no_wait_correct).toBe(true);
    expect(rate.retry_after_s).toBe(null);
  });
});

describe("resetAdmissionState", () => {
  test("clears the window so a fresh enforce call admits again", async () => {
    const sink = recordDummySink<AdmissionShadowRecord>();
    const injected = injectedFetch(() => new Response("ok", { status: 200 }));
    const { api } = gatedApi();
    const wrapped = withAdmissionLayer(api, {
      providerId: "micro",
      config: config({ mode: "enforce", rpm: 1, maxWaitMs: 500 }),
      sink,
      now: () => 1_000,
    });
    const call = wrapped.stream as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<Response>;
    await call(MODEL, {}, { apiKey: "sk-micro-9", fetch: injected.fetch });
    await expect(
      call(MODEL, {}, { apiKey: "sk-micro-9", fetch: injected.fetch }),
    ).rejects.toThrow(AdmissionWaitError);
    resetAdmissionState();
    await call(MODEL, {}, { apiKey: "sk-micro-9", fetch: injected.fetch });
    const rows = sink.recorded() as Extract<
      AdmissionShadowRecord,
      { kind: "post" }
    >[];
    expect(rows.at(-1)!.decision).toBe("admit");
  });
});

describe("the shadow sidecar reader", () => {
  test("reads post and rate_limit rows and skips malformed lines", async () => {
    const { writeFileSync } = await import("node:fs");
    const { throwawayAgentDir } = await import("./helpers/index.ts");
    const scratch = throwawayAgentDir("admission-shadow-");
    try {
      const file = `${scratch.dir}/admission-shadow.jsonl`;
      writeFileSync(
        file,
        [
          JSON.stringify({
            kind: "post",
            decision: "admit",
            key_fingerprint: "key_abc",
          }),
          "not json at all",
          JSON.stringify({
            kind: "rate_limit",
            classification: "quota",
            key_fingerprint: "key_def",
          }),
          JSON.stringify({ kind: "other", decision: "admit" }),
          "",
        ].join("\n"),
      );
      const rows = await readAdmissionShadow(file);
      expect(rows.length).toBe(2);
      expect(rows[0]!.kind).toBe("post");
      expect(rows[1]!.kind).toBe("rate_limit");
    } finally {
      scratch.cleanup();
    }
  });
});
