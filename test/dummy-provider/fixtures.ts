/**
 * Dummy provider fixtures (unit 13, P7 / AC6).
 *
 * The shared recipe for a provider the suite can exercise end to end with
 * zero network: a `CoreProfile` from the shared builder, a `fetch` whose
 * responder the test injects, and a fake SSE stream the responder can answer
 * with. Every name stays general so the package doubles as the reference for
 * porting the next provider.
 */

import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { CatalogSource } from "../../src/core/fetch-models.ts";
import type { CoreProfile } from "../../src/core/profile.ts";
import type { AdmissionPostRecord } from "../../src/core/admission.ts";
import { dummyProfile } from "../helpers/index.ts";

/** The one model id the dummy provider serves. */
export const DUMMY_MODEL_ID = "dummy-chat-1";

/** The dummy provider's id, name and base url. */
export const DUMMY_PROVIDER_ID = "dummy";
export const DUMMY_PROVIDER_NAME = "Dummy";
export const DUMMY_BASE_URL = "https://dummy.example/v1";

/** The dummy profile: the shared builder, pinned to the dummy base url. */
export function createDummyProfile(
  overrides: { id?: string } = {},
): CoreProfile {
  const id = overrides.id ?? DUMMY_PROVIDER_ID;
  return dummyProfile({
    id,
    name: DUMMY_PROVIDER_NAME,
    defaultBaseUrl: DUMMY_BASE_URL,
  });
}

/** The catalog source the dummy provider registers against. */
export function dummyCatalogSource(): CatalogSource {
  return { providerId: DUMMY_PROVIDER_ID, baseUrl: DUMMY_BASE_URL };
}

/** One recorded fetch call: what the injected responder saw. */
export interface DummyFetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

/** An injected `fetch` that records every call and answers through `respond`. */
export type DummyFetch = typeof fetch & {
  readonly calls: readonly DummyFetchCall[];
  reset(): void;
};

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return (input as Request).url;
}

function headersOf(
  init: Parameters<typeof fetch>[1] | undefined,
): Record<string, string> {
  const raw = init?.headers;
  if (!raw) return {};
  if (raw instanceof Headers) return Object.fromEntries(raw.entries());
  if (Array.isArray(raw)) return Object.fromEntries(raw);
  return { ...(raw as Record<string, string>) };
}

/**
 * Build the injected fetch: every call is recorded before the responder runs,
 * and the responder decides the answer (a plain `Response`, a streaming body
 * or a rejected promise for the failure taxonomy).
 */
export function createDummyFetch(
  respond: (call: DummyFetchCall) => Response | Promise<Response>,
): DummyFetch {
  const calls: DummyFetchCall[] = [];
  const impl = (async (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): Promise<Response> => {
    const call: DummyFetchCall = {
      url: urlOf(input),
      method: init?.method ?? "GET",
      headers: headersOf(init),
      body: typeof init?.body === "string" ? init.body : undefined,
    };
    calls.push(call);
    return await respond(call);
  }) as typeof fetch;
  return Object.assign(impl, {
    calls,
    reset: () => {
      calls.length = 0;
    },
  }) as DummyFetch;
}

/**
 * A fake SSE stream: text deltas then a terminal `done` event. The chunk shape
 * is the guard chain's own (`text_delta` then `done`), so a composed chain
 * sees exactly what a real provider would emit.
 */
export async function* makeDummySseStream(
  deltas: readonly string[],
): AsyncGenerator<unknown> {
  for (const delta of deltas) {
    yield { type: "text_delta", delta };
  }
  yield { type: "done" };
}

/** Drain a fixture stream into an array. */
export async function drainDummyStream(
  deltas: readonly string[] = ["ok"],
): Promise<unknown[]> {
  const chunks: unknown[] = [];
  for await (const chunk of makeDummySseStream(deltas)) chunks.push(chunk);
  return chunks;
}

/** The dummy model a stream call targets. */
export function dummyModel(overrides: Record<string, unknown> = {}) {
  return {
    id: DUMMY_MODEL_ID,
    name: "Dummy Chat",
    provider: DUMMY_PROVIDER_ID,
    api: "openai-completions",
    baseUrl: DUMMY_BASE_URL,
    contextWindow: 8_192,
    maxTokens: 1_024,
    ...overrides,
  };
}

/** The zero usage every fixture message carries. */
function zeroUsage(): AssistantMessage["usage"] {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      total: 0,
    },
  };
}

/** A terminal assistant message carrying `errorMessage`. */
export function dummyErrorAssistant(errorMessage: string): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: DUMMY_PROVIDER_ID,
    model: DUMMY_MODEL_ID,
    usage: zeroUsage(),
    stopReason: "error",
    errorMessage,
    timestamp: 0,
  };
}

/** A successful assistant message carrying one text block. */
export function dummyOkAssistant(text: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "openai-completions",
    provider: DUMMY_PROVIDER_ID,
    model: DUMMY_MODEL_ID,
    usage: zeroUsage(),
    stopReason: "stop",
    timestamp: 0,
  };
}

/** A record-capable sink: the evidence seam every layer accepts. */
export interface RecordingSink<T = unknown> {
  record(entry: T): void;
  recorded(): readonly T[];
}

/** An in-memory evidence sink the layers can record into. */
export function recordDummySink<T = unknown>(): RecordingSink<T> {
  const entries: T[] = [];
  return {
    record: (entry: T) => {
      entries.push(entry);
    },
    recorded: () => entries,
  };
}

/** Narrow a recording sink to the admission post rows it captured. */
export function admissionRows(
  sink: RecordingSink<unknown>,
): AdmissionPostRecord[] {
  return sink.recorded() as AdmissionPostRecord[];
}
