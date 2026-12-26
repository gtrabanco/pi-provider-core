/**
 * The dummy provider, composed (unit 13, P7 / AC6).
 *
 * One call builds the whole chain the real provider factory builds — strict
 * sanitizer, size guard, reasoning-only guard, mid-conversation repair,
 * overflow classifier, admission, cache-anomaly capture and the HTTP-attempt
 * tap — around a dummy streaming api, with every sink, the clock and the
 * fetch injectable so a suite can assert each layer without network.
 *
 * `run()` walks factory → chain → admission → watchdog over one successful
 * stream; `fetch` is the injected responder every layer shares, so the
 * recorded calls are the same bytes the tap observed.
 */

import {
  createAssistantMessageEventStream,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import {
  composeDefenseChain,
  type DefenseChainOptions,
} from "../../src/core/defense-chain.ts";
import {
  createIdleWatchdog,
  type IdleWatchdogSink,
  type RunningIdleWatchdog,
} from "../../src/core/idle-watchdog.ts";
import type {
  AdmissionConfig,
  AdmissionPostRecord,
} from "../../src/core/admission.ts";
import { activateProfile, deactivateProfile } from "../../src/core/profile.ts";
import {
  createDummyFetch,
  createDummyProfile,
  dummyModel,
  DUMMY_BASE_URL,
  DUMMY_MODEL_ID,
  recordDummySink,
  type DummyFetch,
  type DummyFetchCall,
  type RecordingSink,
} from "./fixtures.ts";
import { installDummyCatalog } from "../helpers/index.ts";

/** What a caller may inject into the composed dummy provider. */
export interface DummyProviderOptions {
  /** Sinks the chain records into; a left-out one stays silent. */
  sinks?: NonNullable<DefenseChainOptions["sinks"]>;
  /** Explicit admission config; omitted keeps the shadow default. */
  admission?: AdmissionConfig;
  /** The injected fetch; omitted builds one answering the fixture stream. */
  fetch?: DummyFetch;
  /** The deltas the default responder streams. */
  deltas?: readonly string[];
}

/** The watchdog seams a suite may inject (clock, hooks, profile gate). */
export interface DummyWatchdogOptions {
  now?: () => number;
  abort?: () => void;
  kick?: (content: string) => void;
  activeModel?: () => { provider?: unknown } | undefined;
  windowMs?: number;
  abortAfterMs?: number;
  kickAfterMs?: number;
  reportAfterMs?: number;
  sink?: IdleWatchdogSink;
}

/** A composed dummy provider: the wrapped api plus the evidence it recorded. */
export interface DummyProvider {
  /** The chain-wrapped api. */
  api: ProviderStreams;
  /** The injected fetch every layer shares. */
  fetch: DummyFetch;
  /** The admission shadow rows the chain recorded. */
  admissionRows(): readonly AdmissionPostRecord[];
  /** Walk factory → chain → admission → watchdog over one stream. */
  run(messages?: readonly unknown[]): Promise<{
    chunks: unknown[];
    calls: readonly DummyFetchCall[];
    admissionRows: readonly AdmissionPostRecord[];
  }>;
  /** A watchdog over the dummy profile, injectable clock and hooks. */
  watchdog(
    overrides?: DummyWatchdogOptions,
  ): RunningIdleWatchdog & { tick(): void };
  /** Restore the catalog adapter and the active profile. */
  dispose(): void;
}

/**
 * The fixture streaming api the chain wraps. It does what pi-ai's own
 * implementation does: call the `onPayload` hooks, then the injected `fetch`,
 * then answer with a real `AssistantMessageEventStream`.
 */
function dummyStreamApi(): ProviderStreams {
  const stream = (
    _model: unknown,
    _context: unknown,
    options?: Record<string, unknown>,
  ) => {
    const payload = { model: DUMMY_MODEL_ID, messages: [] };
    void (async () => {
      const rewritten = await (
        options?.onPayload as ((p: unknown) => Promise<unknown>) | undefined
      )?.(payload);
      const body = rewritten ?? payload;
      const fetchImpl = options?.fetch as typeof fetch | undefined;
      await fetchImpl?.(`${DUMMY_BASE_URL}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    })();
    const open = createAssistantMessageEventStream();
    open.push({ type: "text_delta", delta: "ok" } as never);
    open.end({
      role: "assistant",
      content: [{ type: "text", text: "ok" }],
      stopReason: "stop",
      usage: { input: 0, output: 0 },
    } as never);
    return open;
  };
  return {
    stream: stream as never,
    streamSimple: stream as never,
  } as never;
}

async function drain(
  api: ProviderStreams,
  options: Record<string, unknown>,
): Promise<unknown[]> {
  const result = await Promise.resolve(
    api.stream(
      dummyModel() as never,
      { messages: [] } as never,
      options as never,
    ),
  );
  const chunks: unknown[] = [];
  for await (const chunk of result as unknown as AsyncIterable<unknown>) {
    chunks.push(chunk);
  }
  // The fixture api dispatches the POST off the stream, as pi-ai does: give
  // the injected fetch its turn before the caller reads the recorded calls.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return chunks;
}

// The watchdog timer seam: a test must never be held open by the interval.
const noopWatchdogTimer = (() =>
  0 as unknown as ReturnType<typeof setInterval>) as never;
const clearNoop = (() => undefined) as never;

/** A responder answering every call with the fixture SSE stream. */
function fixtureFetch(deltas: readonly string[]): DummyFetch {
  return createDummyFetch(
    async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (const delta of deltas) {
              controller.enqueue(
                new TextEncoder().encode(
                  `data: ${JSON.stringify({ delta })}\n\n`,
                ),
              );
            }
            controller.close();
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ),
  );
}

/**
 * Build the composed dummy provider. The profile is activated (the chain reads
 * it for sidecar names and env families), the catalog adapter is installed and
 * restored on dispose, and every layer's sink can be inspected.
 */
export function withDummyProvider(
  options: DummyProviderOptions = {},
): DummyProvider {
  const profile = createDummyProfile();
  activateProfile(profile);
  const catalog = installDummyCatalog();

  const admissionSink: RecordingSink<unknown> =
    (options.sinks?.admissionShadow as RecordingSink<unknown> | undefined) ??
    recordDummySink();
  const sinks = {
    admissionShadow: admissionSink as never,
    httpAttempts: options.sinks?.httpAttempts ?? recordDummySink(),
    ...(options.sinks?.cacheAnomaly
      ? { cacheAnomaly: options.sinks.cacheAnomaly }
      : {}),
    ...(options.sinks?.midConvo ? { midConvo: options.sinks.midConvo } : {}),
    ...(options.sinks?.responseRay
      ? { responseRay: options.sinks.responseRay }
      : {}),
  };

  const admission: AdmissionConfig = options.admission ?? {
    mode: "shadow",
    rpm: 60,
    maxWaitMs: 30_000,
    maxQueued: 32,
  };
  const fetchImpl = options.fetch ?? fixtureFetch(options.deltas ?? ["ok"]);

  const api = composeDefenseChain(dummyStreamApi(), {
    sinkMode: "own-sink",
    sinks,
    admissionConfig: admission,
    maxRequestBytes: 64_000,
    pruneUserMedia: false,
    sessionId: "dummy-session",
  });

  return {
    api,
    fetch: fetchImpl,
    admissionRows: () => admissionSink.recorded() as AdmissionPostRecord[],
    async run(messages = []) {
      const chunks = await drain(api, {
        apiKey: "dummy-key",
        fetch: fetchImpl,
        messages,
      });
      return {
        chunks,
        calls: fetchImpl.calls,
        admissionRows: this.admissionRows(),
      };
    },
    watchdog(overrides = {}) {
      return createIdleWatchdog({
        profile,
        tickMs: 0,
        sink: (overrides.sink ?? recordDummySink()) as IdleWatchdogSink,
        setIntervalImpl: noopWatchdogTimer,
        clearIntervalImpl: clearNoop,
        ...(overrides.now ? { now: overrides.now } : {}),
        ...(overrides.abort ? { abort: overrides.abort } : {}),
        ...(overrides.kick ? { kick: overrides.kick } : {}),
        ...(overrides.activeModel
          ? { activeModel: overrides.activeModel }
          : {}),
        ...(overrides.windowMs !== undefined
          ? { windowMs: overrides.windowMs }
          : {}),
        ...(overrides.abortAfterMs !== undefined
          ? { abortAfterMs: overrides.abortAfterMs }
          : {}),
        ...(overrides.kickAfterMs !== undefined
          ? { kickAfterMs: overrides.kickAfterMs }
          : {}),
        ...(overrides.reportAfterMs !== undefined
          ? { reportAfterMs: overrides.reportAfterMs }
          : {}),
      }) as RunningIdleWatchdog & { tick(): void };
    },
    dispose() {
      catalog.restore();
      deactivateProfile();
    },
  };
}
