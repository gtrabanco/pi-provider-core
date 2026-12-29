/**
 * Dedicated-pass composition (issue #41, deviation 1).
 *
 * The NaN vendor layer carries one repair of pi-provider-core's `dedicated`
 * sanitizer pass (`pi-nan-provider/src/nan-sanitizer.ts`, D-138-01), with a
 * self-delete clause: once the core ships the published contract the repair
 * deletes itself. This suite pins that contract.
 *
 *   AC1 — with `dedicated: true`, every request whose top-level strict patch
 *         fired still receives the dedicated deletions: a payload carrying
 *         `store`, `stream_options`, `max_completion_tokens` or an empty
 *         `tools` array plus reasoning controls / remote images / an
 *         incompatible `response_format` comes out with ALL of the dedicated
 *         deletions applied. `dedicated: true, dropTools: true` drops tools +
 *         `tool_choice` on every measured payload shape, and the dedicated
 *         pass itself drops them when the caller asked for the drop only
 *         through `dropTools` (the factory's answer from the id prefix).
 *
 * Written RED-first: at the base commit `sanitizeOpenAICompatPayload` returns
 * from its top-level patch branch before reaching the dedicated pass, so a
 * payload carrying `store` keeps `reasoning_effort`, remote images and an
 * incompatible `response_format`; and the dedicated pass itself never drops
 * function `tools`/`tool_choice`.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sanitizeOpenAICompatPayload } from "../src/core/openai-compat-sanitizer.ts";
import { modelToolDropOptions } from "../src/core/provider-factory.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, installDummyCatalog } from "./helpers/index.ts";
import {
  clearCatalogAccess,
  setCatalogAccess,
} from "../src/core/catalog-access.ts";

const PROFILE = dummyProfile({
  id: "micro",
  envPrefix: "MICRO",
  sidecarPrefix: "micro",
});
const DEDICATED_ID = "dedicated/00000000-0000-4000-8000-000000000001";

let restoreCatalog: () => void = () => {};

beforeEach(() => {
  activateProfile(PROFILE);
  restoreCatalog = installDummyCatalog().restore;
  setCatalogAccess({
    generatedModels: [],
    isDedicatedModelId: (id) => id.startsWith("dedicated/"),
    responsesTwinBaseId: (modelId) =>
      modelId.endsWith("-responses")
        ? modelId.slice(0, -"-responses".length)
        : undefined,
    chatCompletionsToolPolicyFor: () => "keep",
  });
});
afterEach(() => {
  clearCatalogAccess();
  restoreCatalog();
  deactivateProfile();
});

type Payload = Record<string, unknown>;

function sanitize(
  payload: unknown,
  options?: Parameters<typeof sanitizeOpenAICompatPayload>[1],
) {
  return sanitizeOpenAICompatPayload(payload, options) as Payload;
}

/** The deviating payload shape measured in issue #41 §1–2. */
function deviationsPayload(): Payload {
  return {
    model: DEDICATED_ID,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "look" },
          { type: "image_url", image_url: { url: "https://remote/x.png" } },
          {
            type: "image_url",
            image_url: { url: "data:image/png;base64,AAAA" },
          },
        ],
      },
    ],
    tools: [{ type: "function", function: { name: "read", parameters: {} } }],
    tool_choice: "auto",
    reasoning_effort: "high",
    reasoning: { effort: "high" },
    response_format: { type: "json_schema" },
  };
}

describe("AC1 — dedicated deletions compose after a strict patch", () => {
  test("a strict patch that fires (store) does not skip the dedicated pass", () => {
    const out = sanitize(
      { ...deviationsPayload(), store: true },
      { dedicated: true, dropTools: true },
    );
    expect(out.store).toBeUndefined();
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
    expect(out.reasoning_effort).toBeUndefined();
    expect(out.reasoning).toBeUndefined();
    expect(out.response_format).toBeUndefined();
    const content = (out.messages as Payload[])[0]!.content as Payload[];
    expect(
      content.some((part) => JSON.stringify(part).includes("remote")),
    ).toBe(false);
    expect(
      content.some((part) => JSON.stringify(part).includes("data:image/png")),
    ).toBe(true);
  });

  test("stream_options, max_completion_tokens and an empty tools array each still reach the dedicated pass", () => {
    for (const strictField of [
      { stream_options: { include_usage: true } },
      { max_completion_tokens: 100 },
      { tools: [] },
    ]) {
      const out = sanitize(
        { ...deviationsPayload(), ...strictField },
        { dedicated: true, dropTools: true },
      );
      expect(out.reasoning_effort).toBeUndefined();
      expect(out.reasoning).toBeUndefined();
      expect(out.response_format).toBeUndefined();
      expect(out.tools).toBeUndefined();
      expect(out.tool_choice).toBeUndefined();
      const content = (out.messages as Payload[])[0]!.content as Payload[];
      expect(
        content.some((part) => JSON.stringify(part).includes("remote")),
      ).toBe(false);
      expect(
        content.some((part) => JSON.stringify(part).includes("data:image/png")),
      ).toBe(true);
    }
  });

  test("a dedicated payload with no strict patch still gets every dedicated deletion", () => {
    const out = sanitize(deviationsPayload(), {
      dedicated: true,
      dropTools: true,
    });
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
    expect(out.reasoning_effort).toBeUndefined();
    expect(out.reasoning).toBeUndefined();
    expect(out.response_format).toBeUndefined();
    const content = (out.messages as Payload[])[0]!.content as Payload[];
    expect(
      content.some((part) => JSON.stringify(part).includes("remote")),
    ).toBe(false);
    expect(
      content.some((part) => JSON.stringify(part).includes("data:image/png")),
    ).toBe(true);
  });

  test("a message-shape rewrite (toolCall block) still reaches the dedicated pass", () => {
    const out = sanitize(
      {
        ...deviationsPayload(),
        messages: [
          {
            role: "assistant",
            content: [
              { type: "toolCall", id: "call_1", name: "read", arguments: "{}" },
              { type: "text", text: "x" },
            ],
          },
        ],
      },
      { dedicated: true, dropTools: true },
    );
    expect(out.reasoning_effort).toBeUndefined();
    expect(out.response_format).toBeUndefined();
    expect(out.tools).toBeUndefined();
  });

  test("the factory's own dedicated options drop tools on every measured payload shape", () => {
    const options = {
      ...modelToolDropOptions({ id: DEDICATED_ID }),
      dedicated: true,
    };
    expect(options.dropTools).toBe(true);
    for (const shape of [
      deviationsPayload(),
      { ...deviationsPayload(), store: true },
      { ...deviationsPayload(), stream_options: { include_usage: true } },
      { ...deviationsPayload(), max_completion_tokens: 100 },
      { ...deviationsPayload(), tools: [] },
    ]) {
      const out = sanitize(shape, options);
      expect(out.tools).toBeUndefined();
      expect(out.tool_choice).toBeUndefined();
      expect(out.reasoning_effort).toBeUndefined();
      expect(out.response_format).toBeUndefined();
    }
  });
});

describe("AC1 — the dedicated pass itself drops function tools", () => {
  test("dedicated: true alone drops tools and tool_choice", () => {
    const out = sanitize(deviationsPayload(), { dedicated: true });
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
    expect(out.reasoning_effort).toBeUndefined();
  });

  test("dedicated: true, dropTools: true drops tools on a payload no strict patch touches", () => {
    const out = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        tools: [
          { type: "function", function: { name: "read", parameters: {} } },
        ],
        tool_choice: "auto",
      },
      { dedicated: true, dropTools: true },
    );
    expect(out.tools).toBeUndefined();
    expect(out.tool_choice).toBeUndefined();
  });

  test("a shared id without dedicated mode is untouched (no dedicated deletions)", () => {
    const payload = deviationsPayload();
    const out = sanitize(payload, modelToolDropOptions({ id: "qwen3.6" }));
    expect(out.tools).toBeDefined();
    expect(out.tool_choice).toBe("auto");
    expect(out.reasoning_effort).toBe("high");
    expect(out.response_format).toEqual({ type: "json_schema" });
  });

  test("a compatible response_format survives the dedicated pass on a strict-patched payload", () => {
    const out = sanitize(
      {
        messages: [{ role: "user", content: "hi" }],
        response_format: { type: "json_object" },
        store: true,
      },
      { dedicated: true, dropTools: true },
    );
    expect(out.response_format).toEqual({ type: "json_object" });
    expect(out.store).toBeUndefined();
  });
});
