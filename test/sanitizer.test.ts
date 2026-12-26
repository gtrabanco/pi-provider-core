/**
 * Strict OpenAI-compatible sanitizer micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/openai-compat-sanitizer.ts — the rewrite the
 * provider factory installs as the innermost `onPayload` hook, so every
 * `/chat/completions` request reaches the gateway schema-valid):
 *   - the assistant-message rewrite: a `toolCall` content block becomes a
 *     top-level `tool_calls` entry with JSON-encoded arguments, an unknown
 *     part type is dropped, thinking text folds into a text part, a
 *     `reasoning` field lands on `reasoning_content`, `reasoning_details`
 *     goes away, a string/null content stays, and the already-valid message
 *     returns by identity (the copy-on-change fast path);
 *   - the content fold: one canonical text part folds to a string, a
 *     `cache_control` label keeps the array, multiple parts rebuild;
 *   - `reconcileToolCalls`: the empty-id mint from the answering
 *     `tool_call_id` and the deterministic fallback, the empty
 *     `function.name` → `function`, an unbound result dropped, a real id
 *     untouched, a colliding mint yielding a numeric suffix, and the
 *     no-change pass;
 *   - the top-level patches: `store` always removed, `stream_options` kept
 *     only with `preserveStreamOptions`, `max_completion_tokens` renamed to
 *     `max_tokens` unless preserved, `dropTools`,
 *     `dropToolsUnlessEffortNone` at `reasoning_effort: "none"` and off it,
 *     the empty `tools: []` drop
 *   - the `/v1/responses` branch: a replayed reasoning item loses `status`
 *     while `message`/`function_call` items keep it, and a payload with no
 *     such item returns by identity;
 *   - the dedicated pass: reasoning controls removed, a remote image part
 *     dropped, a base64 data-URL part kept, an incompatible
 *     `response_format` removed and a compatible one kept;
 *   - a non-object payload and an unrecognised payload return unchanged.
 *
 * Error taxonomy declared:
 *   4xx — not applicable: this is a local payload rewrite, no request is
 *         made; each bad shape it repairs is precisely what the gateway
 *         would have rejected with a 400;
 *   5xx — not applicable, same reason;
 *   timeout — not applicable: no timer on this path;
 *   partial stream — not applicable: the rewrite touches the outgoing
 *         payload only, never a stream body.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sanitizeOpenAICompatPayload } from "../src/core/openai-compat-sanitizer.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

beforeEach(() => activateProfile(PROFILE));
afterEach(() => deactivateProfile());

type Payload = Record<string, unknown>;

function sanitize(
  payload: unknown,
  options?: Parameters<typeof sanitizeOpenAICompatPayload>[1],
) {
  return sanitizeOpenAICompatPayload(payload, options) as Payload;
}

describe("the assistant-message rewrite", () => {
  test("a toolCall content block moves to tool_calls with encoded arguments", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          content: [
            { type: "text", text: "let me look" },
            {
              type: "toolCall",
              id: "c1",
              name: "search",
              arguments: { q: "x" },
            },
          ],
        },
      ],
    });
    const message = (out.messages as Payload[])[0]!;
    expect(message.content).toBe("let me look");
    expect(message.tool_calls).toEqual([
      {
        id: "c1",
        type: "function",
        function: { name: "search", arguments: '{"q":"x"}' },
      },
    ]);
  });

  test("reasoning_details is dropped and reasoning lands on reasoning_content", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          content: "answer",
          reasoning: "chain",
          reasoning_details: [{ type: "text" }],
        },
      ],
    });
    const message = (out.messages as Payload[])[0]!;
    expect(message.reasoning_details).toBeUndefined();
    expect(message.reasoning).toBeUndefined();
    expect(message.reasoning_content).toBe("chain");
  });

  test("thinking text folds into a text part and unknown parts are dropped", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "hmm" },
            { type: "text", text: "ok" },
            { type: "weird" },
          ],
        },
      ],
    });
    const message = (out.messages as Payload[])[0]!;
    expect(message.content).toBe("hmmok");
  });

  test("an already-valid assistant message returns by identity", () => {
    const messages = [
      { role: "assistant", content: "fine" },
      { role: "user", content: "hi" },
    ];
    const payload = { messages };
    const out = sanitize(payload);
    expect(out).toBe(payload);
  });

  test("a single cache_control text part keeps its array shape", () => {
    // The cache_control label prevents the fold to a plain string, so the
    // content stays an array (a rebuilt copy, never the same object).
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          content: [
            {
              type: "text",
              text: "cached",
              cache_control: { type: "ephemeral" },
            },
          ],
        },
      ],
    });
    const message = (out.messages as Payload[])[0]!;
    expect(Array.isArray(message.content)).toBe(true);
    expect(message.content).toEqual([
      { type: "text", text: "cached", cache_control: { type: "ephemeral" } },
    ]);
  });

  test("a string or null content message passes through the rewrite", () => {
    const out = sanitize({
      messages: [
        { role: "assistant", content: null, reasoning: "x" },
        { role: "assistant", content: "plain", reasoning_details: [] },
      ],
    });
    const first = (out.messages as Payload[])[0]!;
    expect(first.reasoning_content).toBe("x");
    expect((out.messages as Payload[])[1]!.reasoning_details).toBeUndefined();
  });
});

describe("reconcileToolCalls", () => {
  test("an empty-id call takes the answering tool_call_id and an empty name becomes function", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          tool_calls: [
            {
              id: "",
              type: "function",
              function: { name: "", arguments: "{}" },
            },
          ],
        },
        { role: "tool", tool_call_id: "real-id", content: "result" },
      ],
    });
    const assistant = (out.messages as Payload[])[0]!;
    expect((assistant.tool_calls as Payload[])[0]).toMatchObject({
      id: "real-id",
      function: { name: "function" },
    });
  });

  test("an empty tool_call_id binds to the call it answers and a real id is untouched", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          tool_calls: [
            {
              id: "keep-me",
              type: "function",
              function: { name: "search", arguments: "{}" },
            },
          ],
        },
        { role: "tool", tool_call_id: "", content: "answer" },
      ],
    });
    const messages = out.messages as Payload[];
    expect(messages).toHaveLength(2);
    expect((messages[0]!.tool_calls as Payload[])[0]!.id).toBe("keep-me");
    expect(messages[1]!.tool_call_id).toBe("keep-me");
  });

  test("a phantom result with nothing to bind to is dropped", () => {
    const out = sanitize({
      messages: [
        { role: "user", content: "hi" },
        { role: "tool", tool_call_id: "", content: "orphan" },
      ],
    });
    expect(out.messages as Payload[]).toHaveLength(1);
  });

  test("a minted id colliding with a planted one yields a numeric suffix", () => {
    const out = sanitize({
      messages: [
        {
          role: "assistant",
          tool_calls: [
            {
              id: "",
              type: "function",
              function: { name: "search", arguments: "{}" },
            },
          ],
        },
        {
          role: "assistant",
          tool_calls: [
            {
              id: "call_search_0_0",
              type: "function",
              function: { name: "x", arguments: "{}" },
            },
          ],
        },
      ],
    });
    const messages = out.messages as Payload[];
    const minted = (messages[0]!.tool_calls as Payload[])[0]!.id as string;
    expect(minted).not.toBe("call_search_0_0");
    expect(minted).toMatch(/^call_search_0_0-\d+$/);
  });
});

describe("the top-level patches", () => {
  test("store is always removed and stream_options only survives when preserved", () => {
    const stripped = sanitize({
      messages: [{ role: "user", content: "hi" }],
      store: true,
      stream_options: { include_usage: true },
    });
    expect(stripped.store).toBeUndefined();
    expect(stripped.stream_options).toBeUndefined();
    const kept = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        stream_options: { include_usage: true },
      },
      { preserveStreamOptions: true },
    );
    expect(kept.stream_options).toEqual({ include_usage: true });
  });

  test("max_completion_tokens is renamed unless preserved", () => {
    const renamed = sanitize({
      messages: [{ role: "user", content: "hi" }],
      max_completion_tokens: 100,
    });
    expect(renamed.max_tokens).toBe(100);
    expect(renamed.max_completion_tokens).toBeUndefined();
    const kept = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        max_completion_tokens: 100,
      },
      { preserveMaxCompletionTokens: true },
    );
    expect(kept.max_completion_tokens).toBe(100);
    expect(kept.max_tokens).toBeUndefined();
  });

  test("an existing max_tokens stops the rename", () => {
    const out = sanitize({
      messages: [{ role: "user", content: "hi" }],
      max_tokens: 50,
      max_completion_tokens: 100,
    });
    expect(out.max_tokens).toBe(50);
    expect(out.max_completion_tokens).toBe(100);
  });

  test("dropTools removes the tool list and its choice", () => {
    const out = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [{ type: "function" }],
        tool_choice: "auto",
      },
      { dropTools: true },
    );
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
  });

  test("dropToolsUnlessEffortNone keeps the tools only at effort none", () => {
    const kept = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [{ type: "function" }],
        reasoning_effort: "none",
      },
      { dropToolsUnlessEffortNone: true },
    );
    expect(kept.tools).toEqual([{ type: "function" }]);
    const dropped = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [{ type: "function" }],
        reasoning_effort: "high",
      },
      { dropToolsUnlessEffortNone: true },
    );
    expect(dropped.tools).toBeUndefined();
    const absent = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [{ type: "function" }],
      },
      { dropToolsUnlessEffortNone: true },
    );
    expect(absent.tools).toBeUndefined();
  });

  test("an empty tools array is dropped and a non-empty one kept", () => {
    const empty = sanitize({
      messages: [{ role: "user", content: "hi" }],
      tools: [],
    });
    expect(empty.tools).toBeUndefined();
    const kept = sanitize({
      messages: [{ role: "user", content: "hi" }],
      tools: [{ type: "function" }],
    });
    expect(kept.tools).toEqual([{ type: "function" }]);
  });
});

describe("the /v1/responses branch", () => {
  test("a replayed reasoning item loses status while other items keep it", () => {
    const out = sanitize({
      input: [
        { type: "reasoning", status: "completed", summary: [] },
        { type: "message", status: "completed" },
        { type: "function_call", status: "completed" },
      ],
    });
    const input = out.input as Payload[];
    expect(input[0]!.status).toBeUndefined();
    expect(input[0]!.summary).toEqual([]);
    expect(input[1]!.status).toBe("completed");
    expect(input[2]!.status).toBe("completed");
  });

  test("a payload with no reasoning item returns by identity", () => {
    const payload = { input: [{ type: "message", status: "completed" }] };
    expect(sanitize(payload)).toBe(payload);
    const noInput = { other: true };
    expect(sanitize(noInput)).toBe(noInput);
  });
});

describe("the dedicated pass and the guards", () => {
  test("reasoning controls, remote images and an incompatible response_format are removed", () => {
    const out = sanitize(
      {
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "hi" },
              { type: "image_url", image_url: { url: "https://remote/x.png" } },
              {
                type: "image_url",
                image_url: { url: "data:image/png;base64,AAAA" },
              },
            ],
          },
        ],
        reasoning_effort: "high",
        reasoning: { effort: "high" },
        response_format: { type: "json_schema" },
      },
      { dedicated: true },
    );
    expect(out.reasoning_effort).toBeUndefined();
    expect(out.reasoning).toBeUndefined();
    expect(out.response_format).toBeUndefined();
    const content = (out.messages as Payload[])[0]!.content as Payload[];
    expect(content).toEqual([
      { type: "text", text: "hi" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ]);
  });

  test("a compatible response_format is kept", () => {
    const out = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        response_format: { type: "json_object" },
      },
      { dedicated: true },
    );
    expect(out.response_format).toEqual({ type: "json_object" });
  });

  test("a non-object payload and a payload with no messages pass through", () => {
    expect(sanitizeOpenAICompatPayload("nope")).toBe("nope");
    expect(sanitizeOpenAICompatPayload(null)).toBeNull();
    const noMessages = { other: true };
    expect(sanitize(noMessages)).toBe(noMessages);
  });
});
