/**
 * Contract test for the mid-convo repair path's stream handle (issue #40).
 *
 * The guard returns a buffered `lazyStream()` handle while the lazy pi-ai
 * import resolves. Every wrapper downstream of it resolves the terminal
 * message with `stream.result()`, so the handle must expose that method and
 * resolve it to the message the stream ends with — on the repair-success path
 * and on the no-repair passthrough of a terminal error alike.
 *
 * Written RED-first: at the reviewed head `lazyStream()` builds push/end/
 * iterator only, so `result` is undefined and every assertion below fails.
 *
 * Lives in its own file because Bun's `mock.module` is file-isolated: the
 * mocked pi-ai namespace carries a minimal real event-stream shape (its
 * `result()` resolves from the final `done`/`error` event), which the
 * `mid-convo-lazy-*` suites do not provide.
 */

import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
} from "../src/core/catalog-registry.ts";
import { withMidConvoSystemGuard } from "../src/core/mid-convo-system.ts";
import type { AssistantMessageEvent } from "@earendil-works/pi-ai";

/** NaN's measured generic 400 body (issue #7: profile data, not a core constant). */
const LITELLM_GENERIC_BAD_REQUEST =
  "Invalid request. Check your request parameters.";

const PROFILE: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[contract-test]",
  settingsFile: "nan-provider.json",
  packageName: "pi-provider-core",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {
    genericBadRequest: LITELLM_GENERIC_BAD_REQUEST,
    coldCacheCeilingTokens: 200_000,
    truncationMarker: "nan_truncation",
  },
};

const MID_CONVO_CONTEXT = {
  messages: [
    { role: "system", content: "head" },
    { role: "user", content: "hi" },
    { role: "system", content: "tool redefinition" },
  ],
} as never;

const MODEL = {
  id: "m",
  compat: { supportsMidConvoSystemMessages: true },
  contextWindow: 200_000,
} as never;

/**
 * Minimal stand-in for pi-ai's event stream: `result()` resolves from the
 * terminal `done`/`error` event (or a non-undefined `end(result)`), exactly
 * the contract `createAssistantMessageEventStream` implements.
 */
function fakeEventStream() {
  let resolveResult!: (message: unknown) => void;
  const result = new Promise<unknown>((resolve) => {
    resolveResult = resolve;
  });
  const events: AssistantMessageEvent[] = [];
  return {
    push(event: AssistantMessageEvent) {
      events.push(event);
      if (event.type === "done") resolveResult(event.message);
      if (event.type === "error") resolveResult(event.error);
    },
    end(final?: unknown) {
      if (final !== undefined) resolveResult(final);
    },
    result: () => result as Promise<never>,
    [Symbol.asyncIterator]: async function* () {
      for (const event of events) yield event;
    },
  };
}

const REPAIRED_MESSAGE = {
  role: "assistant",
  content: [{ type: "text", text: "repaired" }],
  api: "openai-completions",
  provider: "nan",
  model: "m",
  usage: {},
  stopReason: "stop",
  timestamp: 2,
} as never;

const GATEWAY_ERROR = {
  role: "assistant",
  content: [],
  api: "openai-completions",
  provider: "nan",
  model: "m",
  usage: {},
  stopReason: "error",
  errorMessage: LITELLM_GENERIC_BAD_REQUEST,
  timestamp: 1,
} as never;

const NON_REPAIRABLE_ERROR = {
  ...(GATEWAY_ERROR as Record<string, unknown>),
  errorMessage: "some other upstream 400",
} as never;

/** The stream that yields exactly one terminal `error` event. */
function errorOnlyStream(error: unknown) {
  return (async function* () {
    yield {
      type: "error",
      reason: "error",
      error,
    } as AssistantMessageEvent;
  })();
}

/** The stream that yields the repaired response: one `done` event. */
function repairedStream() {
  return (async function* () {
    yield {
      type: "done",
      reason: "stop",
      message: REPAIRED_MESSAGE,
    } as AssistantMessageEvent;
  })();
}

function guardedApi(streamImpl: (model: never, context: never) => never) {
  return withMidConvoSystemGuard(
    {
      id: "inner",
      stream: streamImpl,
      streamSimple: () => {
        throw new Error("not used in this test");
      },
    } as never,
    { sink: { record: () => {} } },
  );
}

function resultOf(stream: unknown): Promise<unknown> {
  return (stream as { result: () => Promise<unknown> }).result();
}

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogAdapter({
    isDedicatedModelId: () => false,
    responsesTwinBaseId: () => undefined,
    chatCompletionsToolPolicyFor: () => "keep",
  });
  mock.module("@earendil-works/pi-ai", () => ({
    createAssistantMessageEventStream: () => fakeEventStream(),
    collapseSystemMessages: (context: unknown) => context,
  }));
});

afterEach(() => {
  deactivateProfile();
  clearCatalogAdapter();
});

describe("mid-convo repair stream result()", () => {
  test("AC1: the stream exposes result() and it resolves to the repaired terminal message", async () => {
    let calls = 0;
    const api = guardedApi((model, context) => {
      calls += 1;
      return (
        calls === 1 ? errorOnlyStream(GATEWAY_ERROR) : repairedStream()
      ) as never;
    });

    const stream = api.stream(MODEL, MID_CONVO_CONTEXT);
    expect(typeof (stream as unknown as { result?: unknown }).result).toBe(
      "function",
    );
    expect(await resultOf(stream)).toEqual(REPAIRED_MESSAGE);
  }, 5_000);

  test("AC2a: a result()-only consumer observes the repair-success terminal message", async () => {
    let calls = 0;
    const api = guardedApi((model, context) => {
      calls += 1;
      return (
        calls === 1 ? errorOnlyStream(GATEWAY_ERROR) : repairedStream()
      ) as never;
    });

    // No `for await`: the consumer only awaits result(), like the wrappers.
    const stream = api.stream(MODEL, MID_CONVO_CONTEXT);
    expect(await resultOf(stream)).toEqual(REPAIRED_MESSAGE);
  }, 5_000);

  test("AC2b: a result()-only consumer observes the no-repair passthrough error", async () => {
    // A candidate context whose 400 is not the opaque repair trigger: the
    // gateway error is forwarded through the buffered handle untouched.
    const api = guardedApi(
      () => errorOnlyStream(NON_REPAIRABLE_ERROR) as never,
    );

    const stream = api.stream(MODEL, MID_CONVO_CONTEXT);
    expect(await resultOf(stream)).toEqual(NON_REPAIRABLE_ERROR);
  }, 5_000);
});
