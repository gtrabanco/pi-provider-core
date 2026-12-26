/**
 * Golden-output snapshot corpus (issue #26, P1-P6).
 *
 * The corpus runs the sanitizer, the marker detector, the admission
 * classifier and the bounded JSONL sink over a fixed input set and returns
 * the JSON results. The same corpus is used twice:
 *
 *   - bench/snapshot.ts      — imports the source tree (bun) and writes
 *                              bench/snapshot.json (the committed baseline);
 *   - bench/snapshot-bundle.ts — receives an already-built bundle entry
 *                              (dist/ under node, dist-bun/ under bun) and
 *                              proves both targets produce identical bytes.
 *
 * Everything here is injected through `api` so the corpus itself imports no
 * runtime module; the types come from the source tree and are erased.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { classifyAdmission429 } from "../src/core/admission.ts";
import type { setCatalogAccess } from "../src/core/catalog-access.ts";
import type { setCatalogAdapter } from "../src/core/catalog-registry.ts";
import type { createBoundedJsonlSink } from "../src/core/jsonl-sink.ts";
import type { sanitizeOpenAICompatPayload } from "../src/core/openai-compat-sanitizer.ts";
import type { activateProfile, CoreProfile } from "../src/core/profile.ts";
import { makeSnapshotTranscript } from "./fixture.ts";

/**
 * The slice of the public surface the corpus consumes. The source tree and
 * the built bundles expose exactly these names from their root (./ or
 * ./core) entry, so the same corpus runs over both.
 */
export interface SnapshotApi {
  activateProfile: typeof activateProfile;
  setCatalogAdapter: typeof setCatalogAdapter;
  setCatalogAccess: typeof setCatalogAccess;
  sanitizeOpenAICompatPayload: typeof sanitizeOpenAICompatPayload;
  isReasoningOnlyStreamChunk: (chunk: unknown) => boolean;
  REASONING_ONLY_STREAM_REASON: string;
  classifyAdmission429: typeof classifyAdmission429;
  createBoundedJsonlSink: typeof createBoundedJsonlSink;
}

export function buildSnapshot(api: SnapshotApi): string {
  /** NaN's measured generic 400 body (issue #7: profile data, not a core constant). */
  const LITELLM_GENERIC_BAD_REQUEST =
    "Invalid request. Check your request parameters.";

  const PROFILE: CoreProfile = {
    id: "nan",
    name: "NaN",
    envPrefix: "NAN",
    sidecarPrefix: "nan",
    logTag: "[snapshot]",
    settingsFile: "nan-provider.json",
    packageName: "pi-provider-core",
    defaultBaseUrl: "https://api.nan.builders/v1",
    signals: {
      genericBadRequest: LITELLM_GENERIC_BAD_REQUEST,
      coldCacheCeilingTokens: 200_000,
      truncationMarker: "nan_truncation",
    },
  };
  api.activateProfile(PROFILE);
  api.setCatalogAdapter({
    isDedicatedModelId: (id) => id.startsWith("dedicated/"),
    responsesTwinBaseId: (id) =>
      id.endsWith("-responses") ? id.replace(/-responses$/, "") : undefined,
    chatCompletionsToolPolicyFor: () => "keep",
    nonChatModelIds: () => ({
      kokoro: "tts",
      whisper: "stt",
      "rerank-v2": "rerank",
    }),
  });
  api.setCatalogAccess({
    generatedModels: [],
    liveCapabilities: new Map(),
    measuredPins: new Map(),
  } as never);

  const transcripts = [2, 8, 40, 120].map((turns) =>
    makeSnapshotTranscript(turns),
  );

  // Edge messages the clean corpus never covers: every field-repair branch of
  // the sanitizer, verified against the pre-optimization snapshot.
  const edgeMessages: unknown[] = [
    // reasoning + reasoning_content both present: `reasoning` must be deleted.
    {
      role: "assistant",
      content: "plain",
      reasoning: "generic",
      reasoning_content: "kept",
    },
    // reasoning without reasoning_content: translated to reasoning_content.
    { role: "assistant", content: "plain", reasoning: "translated" },
    // reasoning_details stripped.
    {
      role: "assistant",
      content: "plain",
      reasoning_details: [{ type: "text" }],
    },
    // single text part (folds to string), multi text parts, empty array,
    // unknown part type, empty thinking, thinking fold, toolCall blocks,
    // cache_control survival, non-string arguments normalization.
    {
      role: "assistant",
      content: [{ type: "text", text: "one" }],
    },
    {
      role: "assistant",
      content: [
        { type: "text", text: "a" },
        { type: "text", text: "b" },
      ],
    },
    { role: "assistant", content: [] },
    {
      role: "assistant",
      content: [
        { type: "mystery", data: 1 },
        { type: "text", text: "keep" },
      ],
    },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "   " },
        { type: "text", text: "keep" },
      ],
    },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "reasoned" },
        { type: "text", text: "answered" },
      ],
    },
    {
      role: "assistant",
      content: [
        { type: "text", text: "labeled", cache_control: { type: "ephemeral" } },
      ],
    },
    {
      role: "assistant",
      content: [
        {
          type: "toolCall",
          id: "call_x",
          name: "read",
          arguments: { path: "a" },
        },
      ],
      tool_calls: [
        {
          id: "call_x",
          type: "function",
          function: { name: "read", arguments: '{"path":"a"}' },
        },
      ],
    },
    {
      role: "assistant",
      content: [{ type: "toolCall", id: "", name: "", arguments: { q: 1 } }],
    },
    {
      role: "assistant",
      content: null,
      tool_calls: [],
    },
    {
      role: "assistant",
      content: [{ type: "image_url", image_url: { url: "https://x/y.png" } }],
    },
    // tool-call repair family: empty id, planted collision with the mint,
    // orphan empty results, grammar (non-function) call untouched.
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "",
          type: "function",
          function: { name: "bash", arguments: "{}" },
        },
      ],
    },
    { role: "tool", tool_call_id: "call_real_1", content: "result" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call_read_2_0",
          type: "function",
          function: { name: "read", arguments: "{}" },
        },
        {
          id: "",
          type: "function",
          function: { name: "read", arguments: "{}" },
        },
      ],
    },
    { role: "tool", tool_call_id: "", content: "orphan" },
    { role: "tool", tool_call_id: "", content: "orphan two" },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "g1", type: "custom", custom: { name: "grep" } }],
    },
  ];

  function payloadWithEdge(roleMessages: unknown[]): Record<string, unknown> {
    return {
      model: "glm5.3",
      messages: roleMessages,
      stream: true,
    };
  }

  const sanitizer: unknown[] = [];
  for (const payload of transcripts) {
    sanitizer.push(api.sanitizeOpenAICompatPayload(structuredClone(payload)));
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(structuredClone(payload), {
        dedicated: true,
      }),
    );
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(structuredClone(payload), {
        dropTools: true,
      }),
    );
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(structuredClone(payload), {
        preserveStreamOptions: true,
      }),
    );
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(structuredClone(payload), {
        preserveMaxCompletionTokens: true,
      }),
    );
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(structuredClone(payload), {
        dropToolsUnlessEffortNone: true,
      }),
    );
    // /v1/responses payload family: repeated reasoning items with status.
    sanitizer.push({
      input: [
        { type: "reasoning", status: "completed", id: "r1", summary: [] },
        { type: "message", status: "completed", role: "user", content: "hi" },
        { type: "function_call", status: "completed", id: "f1" },
      ],
    });
  }

  // Edge-message batches, whole-corpus and per-message, with the interacting
  // field-drop options.
  const edgeBatches: unknown[][] = [
    edgeMessages,
    ...edgeMessages.map((message) => [message]),
  ];
  for (const batch of edgeBatches) {
    sanitizer.push(api.sanitizeOpenAICompatPayload(payloadWithEdge(batch)));
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(payloadWithEdge(batch), {
        dropTools: true,
      }),
    );
    sanitizer.push(
      api.sanitizeOpenAICompatPayload(payloadWithEdge(batch), {
        preserveStreamOptions: true,
      }),
    );
  }
  // Dedicated-mode edge run (reasoning controls, remote images, response_format).
  sanitizer.push(
    api.sanitizeOpenAICompatPayload(
      payloadWithEdge([
        ...edgeMessages,
        {
          role: "user",
          content: [
            { type: "text", text: "look" },
            {
              type: "image_url",
              image_url: { url: "https://remote.example/x.png" },
            },
            {
              type: "image_url",
              image_url: { url: "data:image/png;base64,AAA" },
            },
          ],
        },
      ]),
      { dedicated: true },
    ),
  );
  // Top-level field drops: store/stream_options/max_completion_tokens/empty tools.
  sanitizer.push(
    api.sanitizeOpenAICompatPayload({
      ...payloadWithEdge(edgeMessages.slice(0, 4)),
      store: true,
      stream_options: { include_usage: true },
      max_completion_tokens: 4096,
      tools: [],
      tool_choice: "auto",
    }),
  );

  const chunkMarkers = [
    { nan_truncation: { reason: api.REASONING_ONLY_STREAM_REASON } },
    {
      response: {
        nan_truncation: { reason: api.REASONING_ONLY_STREAM_REASON },
      },
    },
    { nan_truncation: { reason: "other" } },
    { id: "chatcmpl-1", created: 1, choices: [] },
    null,
    "string",
    { response: { response_id: "x" } },
  ].map((chunk) => api.isReasoningOnlyStreamChunk(chunk));

  const admissions = [
    {
      input: {
        headers: new Headers({ "retry-after": "1" }),
        bodyText: "Rate limit exceeded",
      },
    },
    { input: { headers: { "retry-after": "600" }, bodyText: "{}" } },
    { input: { headers: {}, bodyText: "insufficient_quota: monthly limit" } },
    { input: { headers: new Headers({ "x-ratelimit-remaining": "3" }) } },
    { input: { headers: null, bodyText: "weird ✉ text" } },
  ].map(({ input }) => api.classifyAdmission429(input as never, 1_000_000));

  const jsonlSink = (() => {
    // Deterministic sidecar text: append records past a cap of six so both the
    // append path and the compaction rewrite are part of the golden output.
    const dir = mkdtempSync(join(tmpdir(), "snapshot-sink-"));
    try {
      const path = join(dir, "side.jsonl");
      const sink = api.createBoundedJsonlSink({
        resolvePath: () => path,
        maxLines: 6,
        warn: () => undefined,
      });
      for (let i = 0; i < 9; i += 1) {
        sink.record({
          i,
          kind: i % 3 === 0 ? "attempt" : "ray",
          note: i % 2 === 0 ? "x".repeat(24) : "y",
        });
      }
      return readFileSync(path, "utf8");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  })();

  return JSON.stringify(
    { sanitizer, chunkMarkers, admissions, jsonlSink },
    null,
    1,
  );
}
