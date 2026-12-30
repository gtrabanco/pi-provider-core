/**
 * Integration contract pins for the System One decider hooks (issue #42).
 *
 * Every integration point keeps its existing heuristic as the silent fallback:
 * when no classifier resolves (or the helper returns `undefined`), overflow
 * rewriting, cold-jump retries, the shell guard, the compaction boundary and
 * the mid-conversation guard behave exactly as before.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import { createAssistantMessageEventStream } from "@earendil-works/pi-ai";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import {
  activeDeciderRuntime,
  clearDeciderCache,
  registerDeciderHooks,
  setDeciderRuntime,
  type DeciderRegistry,
} from "../src/core/decider.ts";
import { withContextOverflowClassification } from "../src/core/context-overflow-classifier.ts";
import {
  NO_PUBLIC_DIAGNOSTIC_SIGNAL,
  withColdJumpRetry,
} from "../src/core/cold-jump-retry.ts";
import {
  registerGpuShellGuard,
  gpuShellBlockReason,
} from "../src/core/shell-guard.ts";
import { writeGpuShellBlocked } from "../src/core/provider-state.ts";
import { withMidConvoSystemGuard } from "../src/core/mid-convo-system.ts";
import { dummyErrorAssistant } from "./dummy-provider/fixtures.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({
  id: "micro",
  signals: {
    genericBadRequest: "Invalid request. Check your request parameters.",
  },
});

const MODEL = { id: "chat-1", contextWindow: 1_000 } as never;
const BIG_CONTEXT = {
  messages: [{ role: "user", content: "x".repeat(10_000) }],
} as never;

function classifierModel(provider = "micro") {
  return {
    id: "public:clef-2",
    api: "typesafe-system-one",
    type: "classifier",
    provider,
  };
}

function answerRegistry(
  handler: (
    model: unknown,
    context: {
      state: Record<string, unknown>;
      questions: Record<string, unknown>;
    },
  ) => unknown,
): { registry: DeciderRegistry; calls: number[] } {
  const calls: number[] = [];
  const registry: DeciderRegistry = {
    findOfType: () => classifierModel(),
    getProviderAuthStatus: () => ({ configured: true }),
    classify: async (model, context) => {
      calls.push(calls.length + 1);
      const answer = handler(model, context as never);
      return {
        stopReason: "stop",
        answers:
          answer === undefined
            ? {}
            : { ...(answer as Record<string, unknown>) },
      } as never;
    },
  };
  return { registry, calls };
}

function choiceAnswer(
  key: string,
  choice: string,
  probabilities: Record<string, number>,
) {
  return {
    [key]: { type: "choice", choice, probabilities },
  };
}

function errorStream(message: ReturnType<typeof dummyErrorAssistant>) {
  const stream = createAssistantMessageEventStream();
  stream.push({ type: "error", reason: "error", error: message } as never);
  stream.end(message);
  return stream;
}

function scriptedApi(messages: Array<ReturnType<typeof dummyErrorAssistant>>) {
  const calls: unknown[] = [];
  const stream = (model: unknown, context: unknown, options: unknown) => {
    calls.push({ model, context, options });
    return errorStream(
      messages[Math.min(calls.length - 1, messages.length - 1)]!,
    );
  };
  return {
    api: { stream, streamSimple: stream } as unknown as ProviderStreams,
    calls,
  };
}

let scratch: ReturnType<typeof throwawayAgentDir>;

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-decider-");
  process.env.PI_CODING_AGENT_DIR = scratch.dir;
  setDeciderRuntime(undefined);
  clearDeciderCache();
});

afterEach(() => {
  delete process.env.PI_CODING_AGENT_DIR;
  scratch.cleanup();
  setDeciderRuntime(undefined);
  clearDeciderCache();
  deactivateProfile();
});

describe("overflow recovery consults decideRetry", () => {
  const errorMessage = "400: Invalid request. Check your request parameters.";

  test("without a decider the existing overflow rewrite runs unchanged", async () => {
    const { api } = scriptedApi([dummyErrorAssistant(errorMessage)]);
    const stream = withContextOverflowClassification(api).stream(
      MODEL,
      BIG_CONTEXT,
    );
    const result = await stream.result();
    expect(result.errorMessage).toContain("Requested token count exceeds");
  });

  test("retry keeps the rewrite; abort keeps the gateway error verbatim", async () => {
    const retry = answerRegistry(() =>
      choiceAnswer("retry", "retry", { retry: 0.9, abort: 0.1 }),
    );
    setDeciderRuntime({ registry: retry.registry });
    const { api } = scriptedApi([dummyErrorAssistant(errorMessage)]);
    const retried = await withContextOverflowClassification(api)
      .stream(MODEL, BIG_CONTEXT)
      .result();
    expect(retried.errorMessage).toContain("Requested token count exceeds");

    const abort = answerRegistry(() =>
      choiceAnswer("retry", "abort", { retry: 0.1, abort: 0.9 }),
    );
    setDeciderRuntime({ registry: abort.registry });
    const { api: api2 } = scriptedApi([dummyErrorAssistant(errorMessage)]);
    const aborted = await withContextOverflowClassification(api2)
      .stream(MODEL, BIG_CONTEXT)
      .result();
    expect(aborted.errorMessage).toBe(errorMessage);
  });

  test("an explicit decideRetry option wins over the runtime and fails soft", async () => {
    const { api } = scriptedApi([dummyErrorAssistant(errorMessage)]);
    const aborted = await withContextOverflowClassification(api, {
      decideRetry: async () => "abort" as const,
    })
      .stream(MODEL, BIG_CONTEXT)
      .result();
    expect(aborted.errorMessage).toBe(errorMessage);

    const { api: api2 } = scriptedApi([dummyErrorAssistant(errorMessage)]);
    const soft = await withContextOverflowClassification(api2, {
      decideRetry: () => undefined,
    })
      .stream(MODEL, BIG_CONTEXT)
      .result();
    expect(soft.errorMessage).toContain("Requested token count exceeds");
  });
});

describe("cold-jump retry consults decideRetry", () => {
  const COLD = `400: {"message":"Inference failed. ${NO_PUBLIC_DIAGNOSTIC_SIGNAL}"}`;

  test("abort stops the retry loop with zero sleeps; retry keeps the existing loop", async () => {
    const abortRegistry = answerRegistry(() =>
      choiceAnswer("retry", "abort", { retry: 0.1, abort: 0.9 }),
    );
    setDeciderRuntime({ registry: abortRegistry.registry });
    const abortedRun = scriptedApi([dummyErrorAssistant(COLD)]);
    const sleeps: number[] = [];
    const result = await withColdJumpRetry(abortedRun.api, {
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      retryDelayMs: () => 1,
    })
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(result.stopReason).toBe("error");
    expect(abortedRun.calls.length).toBe(1);
    expect(sleeps).toEqual([]);

    const retryRegistry = answerRegistry(() =>
      choiceAnswer("retry", "retry", { retry: 0.9, abort: 0.1 }),
    );
    setDeciderRuntime({ registry: retryRegistry.registry });
    const retriedRun = scriptedApi([dummyErrorAssistant(COLD)]);
    const sleeps2: number[] = [];
    await withColdJumpRetry(retriedRun.api, {
      sleep: async (ms) => {
        sleeps2.push(ms);
      },
      retryDelayMs: () => 1,
      maxRetries: 1,
    })
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(retriedRun.calls.length).toBe(2);
    expect(sleeps2).toEqual([1]);
  });

  test("an explicit decideRetry option is honoured and undefined falls back", async () => {
    const run = scriptedApi([dummyErrorAssistant(COLD)]);
    await withColdJumpRetry(run.api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
      maxRetries: 1,
      decideRetry: async () => "abort" as const,
    })
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(run.calls.length).toBe(1);

    const run2 = scriptedApi([dummyErrorAssistant(COLD)]);
    await withColdJumpRetry(run2.api, {
      sleep: async () => undefined,
      retryDelayMs: () => 1,
      maxRetries: 1,
      decideRetry: async () => undefined,
    })
      .stream({} as never, { messages: [] } as never)
      .result();
    expect(run2.calls.length).toBe(2);
  });
});

describe("tool-policy prefilter", () => {
  function fakePi() {
    const handlers: Record<
      string,
      Array<(event: unknown, ctx: unknown) => unknown>
    > = {};
    const pi = {
      on(event: string, handler: (e: unknown, c: unknown) => unknown) {
        (handlers[event] ??= []).push(handler);
        return () => {
          const list = handlers[event] ?? [];
          const index = list.indexOf(handler);
          if (index >= 0) list.splice(index, 1);
        };
      },
    };
    const call = async (event: string, payload: unknown, ctx: unknown) => {
      let result: unknown;
      for (const handler of handlers[event] ?? []) {
        const answer = await handler(payload, ctx);
        if (answer !== undefined) result = answer;
      }
      return result;
    };
    return { pi, handlers, call };
  }

  test("blocks at the block threshold and allows below the escalate threshold", async () => {
    const { pi, call } = fakePi();
    registerDeciderHooks(pi as never);
    const block = answerRegistry(() =>
      choiceAnswer("block", "block", { block: 0.9, allow: 0.1 }),
    );
    const blocked = await call(
      "tool_call",
      { toolName: "bash", input: { command: "rm -rf /" } },
      { modelRegistry: block.registry },
    );
    expect(blocked).toMatchObject({ block: true });
    expect((blocked as { reason: string }).reason).toContain("bash");
    expect(activeDeciderRuntime()?.registry).toBe(block.registry);

    const allow = answerRegistry(() =>
      choiceAnswer("block", "allow", { block: 0.1, allow: 0.9 }),
    );
    expect(
      await call(
        "tool_call",
        { toolName: "bash", input: { command: "ls" } },
        { modelRegistry: allow.registry },
      ),
    ).toBeUndefined();
  });

  test("the gray band escalates to ui.confirm and honours the human answer", async () => {
    const { pi, call } = fakePi();
    registerDeciderHooks(pi as never);
    const escalate = answerRegistry(() =>
      choiceAnswer("block", "escalate", {
        block: 0.5,
        escalate: 0.3,
        allow: 0.2,
      }),
    );
    const denied = await call(
      "tool_call",
      { toolName: "bash", input: { command: "curl example.com" } },
      {
        modelRegistry: escalate.registry,
        ui: { confirm: async () => false },
      },
    );
    expect(denied).toMatchObject({ block: true });
    expect((denied as { reason: string }).reason).toContain("human");

    const allowed = await call(
      "tool_call",
      { toolName: "bash", input: { command: "curl example.com" } },
      {
        modelRegistry: escalate.registry,
        ui: { confirm: async () => true },
      },
    );
    expect(allowed).toBeUndefined();

    const noUi = await call(
      "tool_call",
      { toolName: "bash", input: { command: "curl example.com" } },
      { modelRegistry: escalate.registry },
    );
    expect(noUi).toBeUndefined();
  });

  test("a cheap definitive-allowed tool never calls classify", async () => {
    const { pi, call } = fakePi();
    registerDeciderHooks(pi as never);
    const { registry, calls } = answerRegistry(() =>
      choiceAnswer("block", "block", { block: 0.99 }),
    );
    expect(
      await call(
        "tool_call",
        { toolName: "read", input: { path: "x" } },
        { modelRegistry: registry },
      ),
    ).toBeUndefined();
    expect(calls).toEqual([]);
  });

  test("no classifier in the registry leaves the shell guard's existing behavior intact", async () => {
    const { pi, call } = fakePi();
    registerGpuShellGuard(pi as never);
    await writeGpuShellBlocked(true);
    const emptyRegistry: DeciderRegistry = {
      findOfType: () => undefined,
      getModelsOfType: () => [],
    };
    const blocked = await call(
      "tool_call",
      { toolName: "bash", input: { command: "micro gpu status" } },
      { modelRegistry: emptyRegistry },
    );
    expect(blocked).toEqual({ block: true, reason: gpuShellBlockReason() });
  });

  test("the decider prefilter runs before the deterministic shell guard", async () => {
    const { pi, call } = fakePi();
    registerGpuShellGuard(pi as never);
    await writeGpuShellBlocked(false);
    const { registry } = answerRegistry(() =>
      choiceAnswer("block", "block", { block: 0.95 }),
    );
    const blocked = await call(
      "tool_call",
      { toolName: "bash", input: { command: "ls" } },
      { modelRegistry: registry },
    );
    expect(blocked).toMatchObject({ block: true });
    expect((blocked as { reason: string }).reason).toContain("decider");
  });
});

describe("compaction boundary", () => {
  function fakePi() {
    const handlers: Record<
      string,
      Array<(event: unknown, ctx: unknown) => unknown>
    > = {};
    const pi = {
      on(event: string, handler: (e: unknown, c: unknown) => unknown) {
        (handlers[event] ??= []).push(handler);
        return () => undefined;
      },
    };
    const call = async (event: string, payload: unknown, ctx: unknown) => {
      for (const handler of handlers[event] ?? []) {
        const answer = await handler(payload, ctx);
        if (answer !== undefined) return answer;
      }
      return undefined;
    };
    return { pi, call };
  }

  test("cancel and defer cancel the pass; compact keeps pi's default; never writes a summary", async () => {
    const { pi, call } = fakePi();
    registerDeciderHooks(pi as never);
    for (const [label, expected] of [
      ["cancel", { cancel: true }],
      ["defer", { cancel: true }],
      ["compact", undefined],
    ] as const) {
      const { registry } = answerRegistry(() =>
        choiceAnswer("compaction", label, { [label]: 0.9 }),
      );
      const result = await call(
        "session_before_compact",
        { preparation: { tokens: 100 }, signal: new AbortController().signal },
        { modelRegistry: registry },
      );
      expect(result).toEqual(expected);
      if (result && typeof result === "object") {
        expect("compaction" in result).toBe(false);
      }
    }
  });

  test("missing registry or missing decider keeps pi's default", async () => {
    const { pi, call } = fakePi();
    registerDeciderHooks(pi as never);
    expect(
      await call("session_before_compact", { preparation: {} }, {}),
    ).toBeUndefined();
    const emptyRegistry: DeciderRegistry = {
      findOfType: () => undefined,
      getModelsOfType: () => [],
    };
    expect(
      await call(
        "session_before_compact",
        { preparation: {} },
        { modelRegistry: emptyRegistry },
      ),
    ).toBeUndefined();
  });

  test("registerDeciderHooks no-ops on a host without on", () => {
    const dispose = registerDeciderHooks({} as never);
    expect(typeof dispose).toBe("function");
    dispose();
  });
});

describe("mid-conversation guard consults decideContinue", () => {
  test("stop surfaces the gateway error instead of repairing", async () => {
    const gatewayError = dummyErrorAssistant(
      "400: Invalid request. Check your request parameters.",
    );
    const inner = {
      stream: () => {
        const stream = createAssistantMessageEventStream();
        stream.push({
          type: "error",
          reason: "error",
          error: gatewayError,
        } as never);
        stream.end(gatewayError);
        return stream;
      },
      streamSimple: () => {
        throw new Error("not used");
      },
    } as unknown as ProviderStreams;
    let sunk = 0;
    const api = withMidConvoSystemGuard(inner, {
      sink: {
        record: () => {
          sunk += 1;
        },
      },
      decideContinue: async () => "stop" as const,
    });
    const events: unknown[] = [];
    for await (const event of api.stream(
      {
        id: "m",
        compat: { supportsMidConvoSystemMessages: true },
        contextWindow: 200_000,
      } as never,
      {
        messages: [
          { role: "system", content: "head" },
          { role: "user", content: "hi" },
          { role: "system", content: "mid" },
        ],
      } as never,
    )) {
      events.push(event);
    }
    expect(events.map((event) => (event as { type: string }).type)).toEqual([
      "error",
    ]);
    expect(sunk).toBe(0);
  });
});
