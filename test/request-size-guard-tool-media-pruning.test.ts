/**
 * Size guard: tool-result media pruning contract (issue #1, unit 09).
 *
 * The measured wedge of 2026-12-24: a video-QA session accumulated tool-result
 * frames until the serialized request crossed the gateway byte limit, and every
 * later turn failed identically (`RequestSizeLimitError`, terminal) because the
 * guard never changed the wire bytes. The contract pinned here is that pruning
 * is the FIRST remedy — only a still-oversize pruned request reaches the throw.
 *
 * Shapes covered: the pi transcript block (`{ type: "image", data, mimeType }`
 * on a `tool` message) and the REAL wire shape pi-ai synthesizes for a tool
 * result's images (a `user` message led by "Attached image(s) from tool
 * result:" right after the `tool` message, carrying `image_url` data URLs).
 * A user-attached image is never pruned.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  createAssistantMessageEventStream,
  isContextOverflow,
  isRetryableAssistantError,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  DEFAULT_MAX_REQUEST_BYTES,
  REQUEST_SIZE_LIMIT_ERROR_TYPE,
  RequestSizeLimitError,
  WITHOUT_MEDIA_LIMIT_MARKER,
  defaultSpillDir,
  isRequestSizeLimitMessage,
  pruneToolResultMedia,
  resolveMaxRequestBytes,
  requestSizeLimitErrorMessage,
  requestSizeLimitMarkerText,
  withRequestSizeGuard,
} from "../src/core/request-size-guard.ts";
import { composeDefenseChain } from "../src/core/defense-chain.ts";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
} from "../src/core/catalog-registry.ts";

const PROFILE: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[pruning-contract]",
  settingsFile: "nan-provider.json",
  packageName: "pi-provider-core",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {},
};

beforeEach(() => activateProfile(PROFILE));
afterEach(() => {
  deactivateProfile();
  clearCatalogAdapter();
});

// ── Fixtures ───────────────────────────────────────────────────────────────

/** The pi-ai 1.12.0 retryable-5xx alternation, verbatim (AC5). */
const BARE_5XX = /(?<![a-z0-9])(?:429|500|502|503|504|520|524|525)(?![a-z0-9])/;

const TOOL_RESULT_MEDIA_LEAD = "Attached image(s) from tool result:";

/** Padding inside a data URL: cheap, no real image bytes (AC13). */
const PAD = "A".repeat(64_000);

/** The test limit sits between the raw and the pruned serialized sizes. */
const LIMIT = 30_000;

function bytesOf(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
}

/** Transcript shape: `{ type: "image", data, mimeType }` on a `tool` message. */
function transcriptImagePart(seed = 0): Record<string, unknown> {
  return {
    type: "image",
    data: `${PAD}${String.fromCharCode(65 + seed)}`,
    mimeType: "image/png",
  };
}

/** Real wire shape: an `image_url` part carrying a base64 data URL. */
function wireImagePart(seed = 0): Record<string, unknown> {
  return {
    type: "image_url",
    image_url: {
      url: `data:image/png;base64,${PAD}${String.fromCharCode(65 + seed)}`,
    },
  };
}

/**
 * The wedge fixture: tool messages whose bulk is image media (transcript
 * shape by default), all photographed before the limit was crossed.
 */
function wedgePayload(toolCount = 1): {
  model: string;
  messages: Array<Record<string, unknown>>;
} {
  const messages: Array<Record<string, unknown>> = [
    { role: "system", content: "You are a video QA assistant." },
    { role: "user", content: "Describe what you see in each frame." },
  ];
  for (let t = 0; t < toolCount; t += 1) {
    messages.push({
      role: "tool",
      tool_call_id: `call-${t}`,
      content: [
        { type: "text", text: `Read image file frame-${t}.png [image/png]` },
        transcriptImagePart(t),
      ],
    });
    messages.push({
      role: "assistant",
      content: [{ type: "text", text: `Frame ${t} shows a red truck.` }],
    });
  }
  return { model: "glm5.3", messages };
}

/** One request through a guarded api: records what onPayload returned/threw. */
async function shipThroughGuard(
  payload: unknown,
  options: { maxBytes?: number; context?: unknown } = {},
): Promise<{ shipped: unknown; calls: number; errors: unknown[] }> {
  const seen: unknown[] = [];
  const errors: unknown[] = [];
  const runHook = async (
    streamOptions: { onPayload?: (p: unknown) => unknown } | undefined,
  ) => {
    const result = await streamOptions!.onPayload!(payload);
    seen.push(result);
  };
  const api = {
    stream: (
      _m: unknown,
      _c: unknown,
      o: { onPayload?: (p: unknown) => unknown },
    ) => runHook(o),
    streamSimple: (
      _m: unknown,
      _c: unknown,
      o: { onPayload?: (p: unknown) => unknown },
    ) => runHook(o),
  } as unknown as ProviderStreams;
  const guarded = withRequestSizeGuard(api, {
    maxBytes: options.maxBytes ?? LIMIT,
    sessionId: "pruning-contract",
    spillDir: "/tmp/pruning-contract-spill",
  });
  try {
    await (
      guarded.streamSimple as unknown as (
        m: unknown,
        c: unknown,
        o: unknown,
      ) => Promise<unknown>
    )({ id: "glm5.3" }, options.context ?? {}, { apiKey: "sk-test" });
  } catch (error) {
    errors.push(error);
  }
  return { shipped: seen[0], calls: seen.length, errors };
}

/** Minimal AssistantMessage carrying the thrown error's message (AC3/AC5). */
function asAssistantError(error: Error): never {
  return {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: PROFILE.id,
    model: "glm5.3",
    usage: {},
    stopReason: "error",
    errorMessage: error.message,
    timestamp: 0,
  } as never;
}

// ── AC1, AC2: prune-and-ship + history integrity ───────────────────────────

describe("AC1 — tool-result media is pruned and the request ships", () => {
  test("every tool part becomes text carrying the marker and the payload fits", async () => {
    const payload = wedgePayload();
    expect(bytesOf(payload)).toBeGreaterThan(LIMIT);

    const { shipped, calls, errors } = await shipThroughGuard(payload);

    expect(errors).toEqual([]);
    expect(calls).toBe(1);
    const out = shipped as {
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    for (const message of out.messages) {
      if (message.role !== "tool") continue;
      expect(message.content.every((part) => part.text !== undefined)).toBe(
        true,
      );
      expect(message.content.map((part) => part.text)).toContain(
        WITHOUT_MEDIA_LIMIT_MARKER,
      );
    }
    expect(bytesOf(out)).toBeLessThanOrEqual(LIMIT);
    // No image bytes survive the pruned payload.
    expect(JSON.stringify(out)).not.toContain(PAD);
  });
});

describe("AC2 — history integrity after pruning", () => {
  test("tool text, assistant turns and user attachments survive", async () => {
    const payload = wedgePayload();
    payload.messages.push({
      role: "user",
      content: [
        { type: "text", text: "this is my own screenshot" },
        { type: "image", data: "USERATTACHMENTDATA", mimeType: "image/png" },
      ],
    } as never);

    const { shipped, errors } = await shipThroughGuard(payload);
    expect(errors).toEqual([]);
    const out = shipped as {
      messages: Array<{ role: string; content: unknown }>;
    };
    const tool = out.messages[2] as {
      content: Array<{ text?: string }>;
    };
    const texts = tool.content.map((part) => part.text ?? "");
    expect(texts.some((t) => t.includes("Read image file frame-0.png"))).toBe(
      true,
    );
    expect(texts).toContain(WITHOUT_MEDIA_LIMIT_MARKER);
    // Assistant turns unchanged.
    expect(JSON.stringify(out.messages[3])).toEqual(
      JSON.stringify(payload.messages[3]),
    );
    // The user attachment survives untouched.
    expect(JSON.stringify(out)).toContain("USERATTACHMENTDATA");
  });

  test("a caption-shaped user attachment in wire shape survives the first remedy (D8)", () => {
    // The ambiguous caption shape: pi-ai serializes a captioned transcript
    // user message to the exact wire shape of synthesized tool media (caption
    // lead + `image_url` data URL right after a `tool` message). The protected
    // set must be built from the shapes the wire prune actually compares —
    // `image_url` urls — as well as transcript `image` data, or the protection
    // is inert and the attachment is pruned.
    const attachment = {
      role: "user",
      content: [
        { type: "text", text: TOOL_RESULT_MEDIA_LEAD },
        wireImagePart(0),
      ],
    };
    const payload = {
      model: "glm5.3",
      messages: [
        { role: "user", content: "look at these" },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "t1", name: "Read", input: {} }],
        },
        { role: "tool", tool_call_id: "t1", content: "Read image file x.png" },
        attachment,
      ],
    };

    // Context evidence in transcript shape (the production mixed shape:
    // transcript `image` parts in the context, `image_url` on the wire).
    const fromTranscript = pruneToolResultMedia(payload, {
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: TOOL_RESULT_MEDIA_LEAD },
            { type: "image", data: `${PAD}A`, mimeType: "image/png" },
          ],
        },
      ],
    }) as typeof payload;
    expect(JSON.stringify(fromTranscript.messages.at(-1))).toBe(
      JSON.stringify(attachment),
    );

    // Context evidence in wire shape — the D8 reproducer: the context carries
    // the same captioned message already serialized (`image_url` parts).
    expect(pruneToolResultMedia(payload, { messages: [attachment] })).toBe(
      payload,
    );

    // Boundary: with NO context evidence the caption shape is indistinguishable
    // from synthesized tool media, so the first remedy proceeds.
    const bare = pruneToolResultMedia(payload, {}) as typeof payload;
    expect(bare).not.toBe(payload);
    expect(
      (bare.messages.at(-1)!.content as Array<Record<string, unknown>>).some(
        (p) => p.type === "image_url",
      ),
    ).toBe(false);
  });
});

// ── AC3: non-prunable oversize fails fast ──────────────────────────────────

describe("AC3 — non-prunable oversize still fails fast", () => {
  test("a text-only oversize throws a terminal, non-retryable size error", async () => {
    const payload = {
      model: "glm5.3",
      messages: [{ role: "user", content: "X".repeat(LIMIT * 2) }],
    };
    const { calls, errors } = await shipThroughGuard(payload);
    expect(calls).toBe(0);
    expect(errors).toHaveLength(1);
    const error = errors[0] as RequestSizeLimitError;
    expect(error).toBeInstanceOf(RequestSizeLimitError);
    expect(error.payloadBytes).toBeGreaterThan(LIMIT);
    expect(error.errorType).toBe(REQUEST_SIZE_LIMIT_ERROR_TYPE);
    const message = asAssistantError(error);
    expect(isRetryableAssistantError(message)).toBe(false);
    expect(isContextOverflow(message)).toBe(false);
  });
});

// ── AC4: under-limit pass-through is byte-identical and reference-stable ──

describe("AC4 — under-limit pass-through never prunes", () => {
  test("a fitting payload ships as the SAME reference, byte-identical", async () => {
    const payload = {
      model: "glm5.3",
      messages: [{ role: "user", content: "short request" }],
    };
    expect(bytesOf(payload)).toBeLessThanOrEqual(LIMIT);
    const { shipped, errors } = await shipThroughGuard(payload);
    expect(errors).toEqual([]);
    expect(shipped).toBe(payload);
    expect(bytesOf(shipped)).toBe(bytesOf(payload));
  });
});

// ── AC5: marker and error text carry no bare-5xx digit run ────────────────

describe("AC5 — no bare-5xx digit run in the marker or the error text", () => {
  test("pi-ai's retryable 5xx regex matches neither", () => {
    expect(BARE_5XX.test(WITHOUT_MEDIA_LIMIT_MARKER)).toBe(false);
    const error = new RequestSizeLimitError(LIMIT + 1, LIMIT, null);
    expect(BARE_5XX.test(String(error))).toBe(false);
    expect(BARE_5XX.test(error.message)).toBe(false);
  });
});

// ── AC6: repeated pruning across several tool messages in ONE request ─────

describe("AC6 — three tool messages each carrying images all prune in one request", () => {
  test("all three lose their media and the request ships", async () => {
    const payload = wedgePayload(3);
    expect(bytesOf(payload)).toBeGreaterThan(LIMIT);
    const { shipped, errors, calls } = await shipThroughGuard(payload);
    expect(errors).toEqual([]);
    expect(calls).toBe(1);
    const out = shipped as {
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    const tools = out.messages.filter((message) => message.role === "tool");
    expect(tools).toHaveLength(3);
    for (const message of tools) {
      expect(message.content.map((p) => p.text)).toContain(
        WITHOUT_MEDIA_LIMIT_MARKER,
      );
    }
    expect(bytesOf(out)).toBeLessThanOrEqual(LIMIT);
  });
});

// ── AC7: both media shapes prune; the input payload is NOT mutated ────────

describe("AC7 — both media shapes prune and the input payload is never mutated", () => {
  test("transcript shape and image_url wire shape both prune; input untouched", () => {
    const transcript = wedgePayload();
    const transcriptBefore = JSON.stringify(transcript);
    const prunedTranscript = pruneToolResultMedia(transcript) as {
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    expect(prunedTranscript).not.toBe(transcript);
    expect(JSON.stringify(transcript)).toBe(transcriptBefore);
    expect(prunedTranscript.messages[2]!.content.map((p) => p.text)).toContain(
      WITHOUT_MEDIA_LIMIT_MARKER,
    );

    // Real wire shape: a synthesized `user` message after a tool message.
    const wire = {
      model: "glm5.3",
      messages: [
        { role: "user", content: "look at these" },
        {
          role: "assistant",
          content: [{ type: "tool_use", id: "t1", name: "Read", input: {} }],
        },
        { role: "tool", tool_call_id: "t1", content: "Read image file x.png" },
        {
          role: "user",
          content: [
            { type: "text", text: TOOL_RESULT_MEDIA_LEAD },
            wireImagePart(0),
          ],
        },
      ],
    };
    const wireBefore = JSON.stringify(wire);
    const prunedWire = pruneToolResultMedia(wire) as {
      messages: Array<{ content: Array<Record<string, unknown>> }>;
    };
    expect(prunedWire).not.toBe(wire);
    expect(JSON.stringify(wire)).toBe(wireBefore);
    const synthesized = prunedWire.messages.at(-1)!;
    expect(synthesized.content.some((p) => p.type === "image_url")).toBe(false);
    expect(synthesized.content.map((p) => p.text)).toContain(
      WITHOUT_MEDIA_LIMIT_MARKER,
    );

    // Nothing to prune → the original reference passes through untouched.
    const fitting = { messages: [{ role: "user", content: "hi" }] };
    expect(pruneToolResultMedia(fitting)).toBe(fitting);
  });
});

// ── AC8: the marker is exported and stable ───────────────────────────────

describe("AC8 — the marker is exported and pin-matched verbatim", () => {
  test("WITHOUT_MEDIA_LIMIT_MARKER is the pinned contract string", () => {
    expect(WITHOUT_MEDIA_LIMIT_MARKER).toBe(
      "[image removed from this tool result: the media was already delivered in the turn that read it and the request size limit requires pruning old media from history]",
    );
  });
});

// ── AC10: non-prunable oversize measured on the PRUNED bytes ─────────────

describe("AC10 — terminal errors measure the pruned bytes", () => {
  test("a pruned-then-still-oversize payload reports the pruned byte count", async () => {
    const payload = wedgePayload();
    payload.messages.push({
      role: "user",
      content: "Y".repeat(LIMIT * 2),
    } as never);
    const pruned = pruneToolResultMedia(payload);
    expect(pruned).not.toBe(payload);
    const prunedBytes = bytesOf(pruned);
    expect(prunedBytes).toBeGreaterThan(LIMIT);
    expect(prunedBytes).toBeLessThan(bytesOf(payload));

    const { calls, errors } = await shipThroughGuard(payload);
    expect(calls).toBe(0);
    expect(errors).toHaveLength(1);
    const error = errors[0] as RequestSizeLimitError;
    expect(error).toBeInstanceOf(RequestSizeLimitError);
    expect(error.payloadBytes).toBe(prunedBytes);
  });
});

// ── AC12: the guard stays provider-neutral under the active profile ──────

describe("AC12 — provider neutrality under the active profile", () => {
  test("spill dir and marker derive from the active profile", () => {
    expect(defaultSpillDir()).toBe(
      `${process.cwd()}/.${PROFILE.id.toLowerCase()}/spill`,
    );
    expect(requestSizeLimitMarkerText()).toBe(
      `exceeds ${PROFILE.name} gateway limit`,
    );
    expect(requestSizeLimitMarkerText()).not.toContain("QDivZero");
    expect(
      isRequestSizeLimitMessage(`request ${requestSizeLimitMarkerText()}`),
    ).toBe(true);
  });

  test("the resolved limit follows the env family and the explicit option", () => {
    const message = requestSizeLimitErrorMessage(5, LIMIT, null);
    expect(message).toContain(`exceeds ${PROFILE.name} gateway limit`);
    expect(resolveMaxRequestBytes()).toBe(DEFAULT_MAX_REQUEST_BYTES);
    process.env.NAN_MAX_REQUEST_BYTES = "12345";
    try {
      expect(resolveMaxRequestBytes()).toBe(12_345);
    } finally {
      delete process.env.NAN_MAX_REQUEST_BYTES;
    }
    expect(resolveMaxRequestBytes({ maxBytes: 99 })).toBe(99);
  });

  test("the old qdiv0 phrase still recognizes (compatibility constant)", () => {
    expect(
      isRequestSizeLimitMessage(
        "request exceeds QDivZero gateway limit (4964768 bytes > 4500000)",
      ),
    ).toBe(true);
  });
});

// ── AC9: the guard ships inside the composed chain ───────────────────────

describe("AC9 — the composed defense chain ships a pruned payload", () => {
  test("a payload that prunes ships through composeDefenseChain", async () => {
    setCatalogAdapter({
      isDedicatedModelId: (id) => id.startsWith("dedicated/"),
      responsesTwinBaseId: (modelId) =>
        modelId.endsWith("-responses")
          ? modelId.replace(/-responses$/, "")
          : undefined,
      chatCompletionsToolPolicyFor: () => "keep",
    });
    const shipped: unknown[] = [];
    const payload = wedgePayload();
    payload.messages.push({
      role: "user",
      content: [
        { type: "text", text: "my own attachment" },
        { type: "image", data: "USERIMG", mimeType: "image/png" },
      ],
    } as never);
    // The chain wraps a real AssistantMessageEventStream (pi-ai's contract).
    const openStream = (
      o: { onPayload?: (p: unknown) => unknown } | undefined,
    ) => {
      // onPayload is awaited by pi-ai; the hook returns the shipped payload.
      shipped.push(Promise.resolve(o?.onPayload?.(payload)));
      const stream = createAssistantMessageEventStream();
      stream.end({
        stopReason: "stop",
        usage: { input: 0, output: 0 },
      } as never);
      return stream;
    };
    const api = {
      stream: (
        _m: unknown,
        _c: unknown,
        o: { onPayload?: (p: unknown) => unknown },
      ) => openStream(o),
      streamSimple: (
        _m: unknown,
        _c: unknown,
        o: { onPayload?: (p: unknown) => unknown },
      ) => openStream(o),
    } as unknown as ProviderStreams;

    const composed = composeDefenseChain(api, {
      cacheAnomalySink: { record: () => undefined } as never,
      responseRaySink: { record: () => undefined } as never,
      httpAttemptSink: { record: () => undefined } as never,
      midConvoSink: { record: () => undefined } as never,
      admissionShadowSink: { record: () => undefined } as never,
      admissionConfig: {
        mode: "shadow",
        rpm: 60,
        maxWaitMs: 30_000,
        maxQueued: 32,
      },
      // P2 wires the guard's options into the chain (D5).
      maxRequestBytes: LIMIT,
    } as never);

    const stream = composed.streamSimple(
      { id: "glm5.3", provider: "nan", contextWindow: 200_000 } as never,
      { messages: payload.messages } as never,
      { apiKey: "sk-test", sessionId: "chain-pruning" } as never,
    );
    for await (const _chunk of stream) {
      // drain: the reasoning-only guard observes every chunk
    }
    await stream.result();

    expect(shipped).toHaveLength(1);
    const out = (await shipped[0]) as {
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    const tool = out.messages.find((message) => message.role === "tool")!;
    expect(tool.content.map((part) => part.text)).toContain(
      WITHOUT_MEDIA_LIMIT_MARKER,
    );
    expect(JSON.stringify(out)).toContain("USERIMG");
    expect(bytesOf(out)).toBeLessThanOrEqual(LIMIT);
  });
});
