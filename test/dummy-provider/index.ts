/**
 * The dummy provider, composed (unit 13, P7–P8 / AC6).
 *
 * One call builds the whole chain the real provider factory builds — strict
 * sanitizer, size guard, reasoning-only guard, mid-conversation repair,
 * overflow classifier, admission, cache-anomaly capture and the HTTP-attempt
 * tap — around a dummy streaming api, with every sink, the clock and the
 * fetch injectable so a suite can assert each layer without network.
 *
 * `run()` walks factory → chain → admission → watchdog over one successful
 * stream; `runStream()` is the failure path's entry point (explicit request
 * transcript + fetch, a terminal error rejects unless `continueOnError`).
 * `fetch` is the injected responder every layer shares, so the recorded calls
 * are the same bytes the tap observed.
 *
 * The fixture streaming api answers the way pi-ai's own does: it calls the
 * `onPayload` hooks, then the injected `fetch`, then maps the answer onto a
 * real `AssistantMessageEventStream` — a 200 SSE body becomes the streamed
 * text, a non-200 status becomes the stream's terminal `error` message
 * carrying the status + body, and a thrown fetch becomes the terminal error
 * too. That is what makes the chain's classifiers (overflow, reasoning-only,
 * mid-conversation repair) and the failure taxonomy reachable from a suite.
 */

import {
  createAssistantMessageEventStream,
  type AssistantMessage,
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
import type { CoreProfile } from "../../src/core/profile.ts";
import { activateProfile, deactivateProfile } from "../../src/core/profile.ts";
import { withStreamIdleGuard } from "../../src/core/stream-idle-guard.ts";
import {
  createDummyFetch,
  createDummyProfile,
  dummyErrorAssistant,
  dummyModel,
  dummyOkAssistant,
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
  /** Size-guard limit in bytes; omitted keeps the chain default. */
  maxRequestBytes?: number;
  /** Spill directory for oversize user text; omitted keeps the profile default. */
  spillDir?: string;
  /** Per-request stream idle window; omitted keeps the guard's own default. */
  idleTimeoutMs?: number;
  /**
   * Resolve a terminal `error` stream instead of rejecting. The default is
   * false so a refusal (admission wait, size limit) reads as a thrown error,
   * the way the real chain surfaces it.
   */
  continueOnError?: boolean;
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

/** One call's outcome: the events the stream emitted and its settled message. */
export interface DummyStreamResult {
  events: unknown[];
  result: AssistantMessage;
}

/** The per-call overrides a failure test needs (fetch + request transcript). */
export interface DummyRunOptions {
  fetch?: DummyFetch;
  apiKey?: string;
  messages?: readonly unknown[];
}

/** A composed dummy provider: the wrapped api plus the evidence it recorded. */
export interface DummyProvider {
  /** The chain-wrapped api. */
  api: ProviderStreams;
  /** The profile this provider activated. */
  profile: CoreProfile;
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
  /**
   * One stream through the composed chain with an explicit request transcript
   * and fetch: the failure path's entry point. Throws what the chain throws
   * (a size-limit error, an admission refusal) or rejects with the terminal
   * error message unless `continueOnError` was set.
   */
  runStream(
    request?: DummyRunOptions,
    overrides?: DummyRunOptions,
  ): Promise<DummyStreamResult>;
  /** A watchdog over the dummy profile, injectable clock and hooks. */
  watchdog(
    overrides?: DummyWatchdogOptions,
  ): RunningIdleWatchdog & { tick(): void };
  /** Restore the catalog adapter and the active profile. */
  dispose(): void;
}

/** Read a response body as SSE text deltas; anything else is the plain text. */
async function readDeltas(response: Response): Promise<string[]> {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (!contentType.includes("text/event-stream")) return text ? [text] : [];
  const deltas: string[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice("data:".length).trim();
    if (payload === "" || payload === "[DONE]") continue;
    try {
      const parsed = JSON.parse(payload) as { delta?: unknown };
      if (typeof parsed.delta === "string") deltas.push(parsed.delta);
    } catch {
      // A non-JSON data line: keep it as a delta verbatim.
      deltas.push(payload);
    }
  }
  return deltas;
}

/**
 * The fixture streaming api the chain wraps. It does what pi-ai's own
 * implementation does: call the `onPayload` hooks, then the injected `fetch`,
 * then answer with a real `AssistantMessageEventStream`. A non-2xx status or a
 * thrown fetch becomes the stream's terminal error message; a 2xx body becomes
 * the streamed text deltas.
 */
function dummyStreamApi(): ProviderStreams {
  const stream = (
    _model: unknown,
    context: unknown,
    options?: Record<string, unknown>,
  ) => {
    const transcript = (context as { messages?: unknown })?.messages;
    const payload = {
      model: DUMMY_MODEL_ID,
      messages: Array.isArray(transcript) ? transcript : [],
    };
    const open = createAssistantMessageEventStream();
    void (async () => {
      try {
        const rewritten = await (
          options?.onPayload as ((p: unknown) => Promise<unknown>) | undefined
        )?.(payload);
        const body = rewritten ?? payload;
        const fetchImpl = options?.fetch as typeof fetch | undefined;
        const response = await fetchImpl!(
          `${DUMMY_BASE_URL}/chat/completions`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          },
        );
        if (!response.ok) {
          const text = await response.text();
          open.end(dummyErrorAssistant(`${response.status}: ${text}`));
          return;
        }
        const deltas = await readDeltas(response);
        for (const delta of deltas) {
          open.push({ type: "text_delta", delta } as never);
        }
        open.end(dummyOkAssistant(deltas.join("")));
      } catch (error) {
        open.end(
          dummyErrorAssistant(
            error instanceof Error ? error.message : String(error),
          ),
        );
      }
    })();
    return open;
  };
  return {
    stream: stream as never,
    streamSimple: stream as never,
  } as never;
}

/** Drain a stream and keep both the events and the settled message. */
async function drainStream(
  api: ProviderStreams,
  model: unknown,
  context: unknown,
  options: Record<string, unknown>,
): Promise<DummyStreamResult> {
  const result = await Promise.resolve(
    api.stream(model as never, context as never, options as never),
  );
  const events: unknown[] = [];
  for await (const event of result as unknown as AsyncIterable<unknown>) {
    events.push(event);
  }
  // The fixture api dispatches the POST off the stream, as pi-ai does: give
  // the injected fetch its turn before the caller reads the recorded calls.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { events, result: await result.result() };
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

  const composed = composeDefenseChain(dummyStreamApi(), {
    sinkMode: "own-sink",
    sinks,
    admissionConfig: admission,
    ...(options.maxRequestBytes !== undefined
      ? { maxRequestBytes: options.maxRequestBytes }
      : { maxRequestBytes: 64_000 }),
    ...(options.spillDir !== undefined ? { spillDir: options.spillDir } : {}),
    pruneUserMedia: false,
    sessionId: "dummy-session",
  });
  // The idle guard the chain does not compose: a hung SSE body is its class.
  const api =
    options.idleTimeoutMs !== undefined
      ? withStreamIdleGuard(composed, { timeoutMs: options.idleTimeoutMs })
      : composed;

  const provider: DummyProvider = {
    api,
    profile,
    fetch: fetchImpl,
    admissionRows: () => admissionSink.recorded() as AdmissionPostRecord[],
    async run(messages = []) {
      const perCall = createDummyFetch(async (call: DummyFetchCall) =>
        (fetchImpl as unknown as (c: DummyFetchCall) => Promise<Response>)(
          call,
        ),
      );
      const streamed = await provider.runStream({
        fetch: perCall,
        messages,
      });
      return {
        chunks: streamed.events,
        calls: perCall.calls,
        admissionRows: provider.admissionRows(),
      };
    },
    async runStream(request = {}, overrides = {}) {
      const fetchForCall = overrides.fetch ?? request.fetch ?? fetchImpl;
      const messages = overrides.messages ?? request.messages ?? [];
      const apiKey = overrides.apiKey ?? request.apiKey ?? "dummy-key";
      const streamed = await drainStream(
        api,
        dummyModel(),
        { messages },
        { apiKey, fetch: fetchForCall },
      );
      if (
        streamed.result.stopReason === "error" &&
        options.continueOnError !== true
      ) {
        throw new Error(streamed.result.errorMessage ?? "stream error");
      }
      return streamed;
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
  return provider;
}
