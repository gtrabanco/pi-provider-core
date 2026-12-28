/**
 * Size guard: the chained `onPayload` hook awaits before comparing against
 * `undefined` (issue #35, unit 18).
 *
 * pi-ai 1.12.0 calls the hook as `const next = await options?.onPayload?.(…)`
 * and replaces `params` only when `next !== undefined`
 * (`node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:127-130`).
 * The receiver below is that contract verbatim: everything a layer returns is
 * awaited, and only a `!== undefined` result replaces the payload.
 *
 * RED before the fix: an async observing hook makes the guard hand a `Promise`
 * to the receiver (a `Promise !== undefined` replacement), so the request
 * leaves with the wrong body.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createAssistantMessageEventStream,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  WITHOUT_MEDIA_LIMIT_MARKER,
  withRequestSizeGuard,
} from "../src/core/request-size-guard.ts";
import { withCacheAnomalyCapture } from "../src/core/cache-anomaly.ts";

const PROFILE: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[hook-await-contract]",
  settingsFile: "nan-provider.json",
  packageName: "pi-provider-core",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {},
};

beforeEach(() => activateProfile(PROFILE));
afterEach(() => deactivateProfile());

// ── Fixtures (unit 09's wedge recipe: padded data URLs, small limit) ───────

const PAD = "A".repeat(64_000);
const LIMIT = 30_000;

function bytesOf(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
}

/** Transcript-shape wedge: tool messages whose bulk is image media. */
function wedgePayload(): {
  model: string;
  messages: Record<string, unknown>[];
} {
  return {
    model: "glm5.3",
    messages: [
      { role: "system", content: "You are a video QA assistant." },
      { role: "user", content: "Describe what you see in each frame." },
      {
        role: "tool",
        tool_call_id: "call-0",
        content: [
          { type: "text", text: "Read image file frame-0.png [image/png]" },
          { type: "image", data: `${PAD}A`, mimeType: "image/png" },
        ],
      },
      { role: "assistant", content: [{ type: "text", text: "A red truck." }] },
    ],
  };
}

// ── The pi-ai 1.12.0 receiver replica ──────────────────────────────────────

type Hook = (payload: unknown, model: unknown) => unknown;

/**
 * `const nextParams = await options?.onPayload?.(params, model); if
 * (nextParams !== undefined) params = nextParams;` with the hook's return
 * recorded raw, so a Promise reaching the receiver is visible as one.
 */
async function receive(
  hook: Hook | undefined,
  payload: unknown,
): Promise<{ sent: unknown; raw: unknown }> {
  const raw = hook?.(payload, { id: "glm5.3" });
  const nextParams = await raw;
  return {
    sent: nextParams === undefined ? payload : nextParams,
    raw,
  };
}

/** Guards a stub api and returns the payload the receiver would send. */
async function shipGuarded(
  payload: unknown,
  hook: Hook | undefined,
  options: { maxBytes?: number } = {},
): Promise<{ sent: unknown; raw: unknown; installed?: Hook }> {
  let installed: Hook | undefined;
  const api = {
    stream: (_m: unknown, _c: unknown, o: { onPayload?: Hook }) => {
      installed = o?.onPayload;
      return Promise.resolve();
    },
    streamSimple: (_m: unknown, _c: unknown, o: { onPayload?: Hook }) => {
      installed = o?.onPayload;
      return Promise.resolve();
    },
  } as unknown as ProviderStreams;

  const guarded = withRequestSizeGuard(api, {
    maxBytes: options.maxBytes ?? LIMIT,
    sessionId: "hook-await-contract",
    spillDir: "/tmp/hook-await-contract-spill",
  });
  await (
    guarded.streamSimple as unknown as (
      m: unknown,
      c: unknown,
      o: unknown,
    ) => Promise<unknown>
  )(
    { id: "glm5.3" },
    {},
    hook ? { apiKey: "sk-test", onPayload: hook } : { apiKey: "sk-test" },
  );
  const received = await receive(installed, payload);
  return { ...received, installed };
}

function assertPruned(sent: unknown, original: unknown): void {
  expect(sent).not.toBe(original);
  expect(sent).not.toBeInstanceOf(Promise);
  expect(bytesOf(sent)).toBeLessThanOrEqual(LIMIT);
  const out = sent as {
    messages: Array<{ role: string; content: Array<{ text?: string }> }>;
  };
  const tool = out.messages.find((message) => message.role === "tool")!;
  expect(tool.content.map((part) => part.text)).toContain(
    WITHOUT_MEDIA_LIMIT_MARKER,
  );
  expect(JSON.stringify(sent)).not.toContain(PAD);
}

// ── AC1–AC5 ────────────────────────────────────────────────────────────────

describe("AC1 — async observing hook ships the guard's pruned payload", () => {
  test("the receiver awaits the guard's hook and sends the pruned object", async () => {
    const payload = wedgePayload();
    expect(bytesOf(payload)).toBeGreaterThan(LIMIT);
    let observed = 0;
    const { sent, raw } = await shipGuarded(payload, async () => {
      observed += 1;
      await Promise.resolve();
      return undefined;
    });

    expect(observed).toBe(1);
    expect(raw).not.toBeInstanceOf(Promise);
    assertPruned(sent, payload);
  });
});

describe("AC2 — sync observing hook ships the guard's pruned payload", () => {
  test("a sync observer returning undefined leaves the pruned payload on the wire", async () => {
    const payload = wedgePayload();
    let observed = 0;
    const { sent, raw } = await shipGuarded(payload, () => {
      observed += 1;
      return undefined;
    });

    expect(observed).toBe(1);
    expect(raw).not.toBeInstanceOf(Promise);
    assertPruned(sent, payload);
  });
});

describe("AC3 — replacement hooks are respected verbatim", () => {
  test("a sync hook's replacement is the payload the receiver sends", async () => {
    const payload = wedgePayload();
    const replacement = {
      model: "glm5.3",
      messages: [
        { role: "user", content: "replaced synchronously" },
        { role: "assistant", content: "ok" },
      ],
    };
    const { sent } = await shipGuarded(payload, () => replacement);

    expect(sent).toBe(replacement);
    expect(Object.keys(sent as object)).toEqual(Object.keys(replacement));
  });

  test("an async hook's replacement is the payload the receiver sends", async () => {
    const payload = wedgePayload();
    const replacement = {
      model: "glm5.3",
      messages: [
        { role: "user", content: "replaced asynchronously" },
        { role: "assistant", content: "ok" },
      ],
    };
    const { sent } = await shipGuarded(payload, async () => {
      await Promise.resolve();
      return replacement;
    });

    expect(sent).toBe(replacement);
  });

  test("a replacement is returned as-is, never merged with the guard's working copy", async () => {
    const payload = wedgePayload();
    const replacement = {
      model: "glm5.3",
      messages: [{ role: "user", content: "Y".repeat(LIMIT * 2) }],
    };
    // The guard measures the payload it ships, decides, then hands the hook's
    // replacement through untouched — the receiver is the one that decides what
    // to send, and it must see the hook's object, not the guard's pruning.
    const { sent, raw } = await shipGuarded(payload, () => replacement);
    expect(raw).not.toBeInstanceOf(Promise);
    expect(sent).toBe(replacement);
  });
});

describe("AC4 — the composed chain delivers the pruned payload to pi-ai", () => {
  test("sanitizer → guard → cache-anomaly + receiver: no Promise reaches the receiver", async () => {
    const payload = wedgePayload();
    let observed = 0;
    const sink = {
      record: () => undefined,
    } as never;

    // The chain current main composes: guard wraps the provider, cache-anomaly
    // sits outside it and forwards the hook's return raw — the guard is the
    // layer that must hand a settled payload down. The inner api is a real
    // pi-ai stream (cache-anomaly observes `stream.result()`).
    const guardOptions = {
      maxBytes: LIMIT,
      sessionId: "hook-await-contract",
      spillDir: "/tmp/hook-await-contract-spill",
    };
    let installed: Hook | undefined;
    const openStream = (o: { onPayload?: Hook } | undefined) => {
      installed = o?.onPayload;
      const stream = createAssistantMessageEventStream();
      stream.end({
        stopReason: "stop",
        usage: { input: 0, output: 0 },
      } as never);
      return stream;
    };
    const inner = {
      stream: (_m: unknown, _c: unknown, o: { onPayload?: Hook }) =>
        openStream(o),
      streamSimple: (_m: unknown, _c: unknown, o: { onPayload?: Hook }) =>
        openStream(o),
    } as unknown as ProviderStreams;
    const chain = withCacheAnomalyCapture(
      withRequestSizeGuard(inner, guardOptions),
      { sink },
    );
    const stream = chain.streamSimple(
      { id: "glm5.3" } as never,
      {} as never,
      {
        apiKey: "sk-test",
        onPayload: async () => {
          observed += 1;
          await Promise.resolve();
          return undefined;
        },
      } as never,
    );
    for await (const _chunk of stream) {
      // drain the stream so the chain's observers settle
    }
    await stream.result();

    const { sent, raw } = await receive(installed, payload);
    expect(observed).toBe(1);
    expect(raw).not.toBeInstanceOf(Promise);
    assertPruned(sent, payload);
  });
});

describe("AC5 — under-limit pass-through stays reference-identical", () => {
  test("an observing hook does not prune and the original reference ships", async () => {
    const payload = {
      model: "glm5.3",
      messages: [{ role: "user", content: "a short prompt" }],
    };
    expect(bytesOf(payload)).toBeLessThan(LIMIT);
    let observed = 0;
    const { sent } = await shipGuarded(payload, async () => {
      observed += 1;
      return undefined;
    });

    expect(observed).toBe(1);
    expect(sent).toBe(payload);
  });
});
