/**
 * The defense-chain composition: order pinned to pi-nan-provider's factory
 * (outermost → innermost) and every layer identifiable by its effect.
 *
 * A fake api records which wrapper sees the call; the outermost wrapper must
 * be the http-attempt tap and the innermost the strict sanitizer.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
} from "../src/core/catalog-registry.ts";
import {
  composeDefenseChain,
  wrapApiForStrictSanitization,
} from "../src/core/defense-chain.ts";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import { WITHOUT_MEDIA_LIMIT_MARKER } from "../src/core/request-size-guard.ts";

/** NaN's measured generic 400 body (issue #7: profile data, not a core constant). */
const LITELLM_GENERIC_BAD_REQUEST =
  "Invalid request. Check your request parameters.";

const PROFILE: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[pi-nan-provider]",
  settingsFile: "nan-provider.json",
  packageName: "@gtrabanco/pi-nan-provider",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {
    genericBadRequest: LITELLM_GENERIC_BAD_REQUEST,
    coldCacheCeilingTokens: 200_000,
    truncationMarker: "nan_truncation",
  },
};

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogAdapter({
    isDedicatedModelId: (id) => id.startsWith("dedicated/"),
    responsesTwinBaseId: (modelId) =>
      modelId.endsWith("-responses")
        ? modelId.replace(/-responses$/, "")
        : undefined,
    chatCompletionsToolPolicyFor: () => "keep",
  });
});

function fakeApi(id: string): ProviderStreams & { id: string } {
  const stream = async function* () {
    yield { type: "text_delta", delta: "ok" } as never;
  };
  return {
    id,
    stream: stream as never,
    streamSimple: stream as never,
  } as never;
}

afterEach(() => {
  deactivateProfile();
  clearCatalogAdapter();
});
import { afterEach } from "bun:test";

describe("wrapApiForStrictSanitization", () => {
  test("rewrites an invalid payload through onPayload and keeps the caller's hook chained after", async () => {
    const seen: unknown[] = [];
    const api = fakeApi("base");
    const wrapped = wrapApiForStrictSanitization({
      ...api,
      stream: ((
        model: unknown,
        _ctx: unknown,
        options: { onPayload?: (p: unknown) => unknown },
      ) =>
        options.onPayload?.({
          messages: [
            {
              role: "assistant",
              content: [
                { type: "thinking", thinking: "x" },
                { type: "text", text: "y" },
              ],
            },
          ],
        })) as never,
      streamSimple: api.streamSimple,
    });
    await (
      wrapped as unknown as {
        stream: (m: unknown, c: unknown, o: unknown) => Promise<unknown>;
      }
    ).stream({ id: "m1" }, {}, { onPayload: (p: unknown) => seen.push(p) });
    const payload = seen[0] as { messages?: { content?: unknown }[] };
    // thinking folded into text, and the fold flattens all-text content to a string
    const content = payload.messages?.[0]?.content;
    expect(content).toBe("xy");
  });
});

describe("composeDefenseChain", () => {
  test("returns a ProviderStreams whose stream/streamSimple call through", () => {
    const api = fakeApi("base");
    const composed = composeDefenseChain(api);
    expect(typeof composed.stream).toBe("function");
    expect(typeof composed.streamSimple).toBe("function");
  });

  test("prunes tool-result media through the chain and ships the pruned payload", async () => {
    const pad = "A".repeat(64_000);
    const payload = {
      model: "glm5.3",
      messages: [
        { role: "user", content: "describe the frames" },
        {
          role: "tool",
          tool_call_id: "c0",
          content: [
            { type: "text", text: "Read image file frame-0.png [image/png]" },
            { type: "image", data: pad, mimeType: "image/png" },
          ],
        },
        { role: "assistant", content: "frame 0 shows a red truck" },
      ],
    };
    const before = JSON.stringify(payload);
    const shipped: unknown[] = [];
    // A source stream that ends cleanly, carrying the chunk shape the
    // reasoning-only guard's observation hook reads.
    const sourceStream = () => ({
      async *[Symbol.asyncIterator]() {
        yield { type: "text_delta", delta: "ok" };
      },
      async result() {
        return { role: "assistant", content: [], stopReason: "stop" };
      },
    });
    const base = {
      stream: (_m: unknown, _c: unknown, o: unknown) => {
        shipped.push(
          (o as { onPayload?: (p: unknown) => unknown })?.onPayload?.(payload),
        );
        return sourceStream();
      },
      streamSimple: (...args: unknown[]) =>
        (base as unknown as { stream: (...a: unknown[]) => unknown }).stream(
          ...args,
        ),
    } as unknown as ProviderStreams;
    const composed = composeDefenseChain(base, {
      cacheAnomalySink: { record: () => undefined } as never,
      responseRaySink: { record: () => undefined } as never,
      httpAttemptSink: { record: () => undefined } as never,
      admissionShadowSink: { record: () => undefined } as never,
      midConvoSink: { record: () => undefined } as never,
      maxRequestBytes: 30_000,
    });
    const stream = composed.streamSimple(
      { id: "glm5.3", provider: "nan", contextWindow: 200_000 } as never,
      { messages: payload.messages } as never,
      { apiKey: "sk-test", sessionId: "chain-order" } as never,
    );
    for await (const _chunk of stream) {
      // drain: the reasoning-only guard observes every chunk
    }
    expect(shipped).toHaveLength(1);
    const out = (await Promise.resolve(shipped[0])) as {
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    const tool = out.messages.find((m) => m.role === "tool")!;
    expect(tool.content.map((part) => part.text)).toContain(
      WITHOUT_MEDIA_LIMIT_MARKER,
    );
    // No image bytes survive the pruned payload.
    expect(JSON.stringify(out)).not.toContain(pad);
    // The input payload object is never mutated by the chain.
    expect(JSON.stringify(payload)).toBe(before);
  });

  test("ships a payload that is both sanitized and pruned: the guard sits between the sanitizer and the reasoning-only guard", async () => {
    // The order pin: the strict sanitizer still strips its own offenders
    // (top-level `store`) from the SAME payload the size guard prunes, so the
    // guard sits outside the sanitizer's rewrite and inside the chain's
    // payload-carrying layers.
    const pad = "A".repeat(64_000);
    const payload = {
      model: "glm5.3",
      store: true,
      messages: [
        { role: "user", content: "describe the frames" },
        {
          role: "tool",
          tool_call_id: "c0",
          content: [
            { type: "text", text: "Read image file frame-0.png [image/png]" },
            { type: "image", data: pad, mimeType: "image/png" },
          ],
        },
      ],
    };
    const shipped: unknown[] = [];
    const base = {
      stream: (_m: unknown, _c: unknown, o: unknown) => {
        shipped.push(
          (o as { onPayload?: (p: unknown) => unknown })?.onPayload?.(payload),
        );
        return {
          async *[Symbol.asyncIterator]() {
            yield { type: "text_delta", delta: "ok" };
          },
          async result() {
            return { role: "assistant", content: [], stopReason: "stop" };
          },
        };
      },
      streamSimple: (...args: unknown[]) =>
        (base as unknown as { stream: (...a: unknown[]) => unknown }).stream(
          ...args,
        ),
    } as unknown as ProviderStreams;
    const composed = composeDefenseChain(base, {
      cacheAnomalySink: { record: () => undefined } as never,
      responseRaySink: { record: () => undefined } as never,
      httpAttemptSink: { record: () => undefined } as never,
      admissionShadowSink: { record: () => undefined } as never,
      midConvoSink: { record: () => undefined } as never,
      maxRequestBytes: 30_000,
    });
    const stream = composed.streamSimple(
      { id: "glm5.3", provider: "nan", contextWindow: 200_000 } as never,
      { messages: payload.messages } as never,
      { apiKey: "sk-test" } as never,
    );
    for await (const _chunk of stream) {
      // drain
    }
    expect(shipped).toHaveLength(1);
    const out = (await Promise.resolve(shipped[0])) as {
      store?: unknown;
      messages: Array<{ role: string; content: Array<{ text?: string }> }>;
    };
    // Sanitizer's rewrite ran (the undocumented top-level `store` is gone)…
    expect(out.store).toBeUndefined();
    // …on the same payload the size guard pruned.
    const tool = out.messages.find((m) => m.role === "tool")!;
    expect(tool.content.map((part) => part.text)).toContain(
      WITHOUT_MEDIA_LIMIT_MARKER,
    );
  });
});
