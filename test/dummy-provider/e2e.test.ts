/**
 * Dummy provider package (unit 13, P7 / AC6).
 *
 * Chain paths covered: factory → composed defense chain → admission →
 * idle watchdog, over ONE successful stream whose fetch is injected under
 * the preloaded network guard (zero network).
 *
 * Error taxonomy exercised here: the happy path only. The failure taxonomy
 * (4xx generic 400, timeout/hung stream, 5xx oversize) lands in P8's suite
 * over the same fixtures.
 *
 * The fixture names stay general (no provider marks) so this package doubles
 * as the reference recipe for porting the next provider.
 */

import { afterEach, describe, expect, test } from "bun:test";
import {
  createDummyFetch,
  createDummyProfile,
  dummyModel,
  makeDummySseStream,
  recordDummySink,
  type DummyFetchCall,
} from "./fixtures.ts";
import { withDummyProvider, type DummyProvider } from "./index.ts";

describe("dummy provider fixtures", () => {
  test("createDummyProfile builds a vendor-free profile off the shared builder", () => {
    const profile = createDummyProfile();
    expect(profile.id).toBe("dummy");
    expect(profile.envPrefix).toBe("DUMMY");
    expect(profile.signals).toEqual({});
    expect(profile.packageName).not.toContain("nan");
    expect(profile.defaultBaseUrl).toContain("dummy");
  });

  test("createDummyFetch records the call and answers through the injected responder", async () => {
    const fetchImpl = createDummyFetch(() => new Response("ok"));
    const response = await fetchImpl("https://dummy.example/v1/models");
    expect(await response.text()).toBe("ok");
    const calls: readonly DummyFetchCall[] = fetchImpl.calls;
    expect(calls.length).toBe(1);
    expect(calls[0]?.url).toBe("https://dummy.example/v1/models");
  });

  test("the injected fetch never reaches the guarded global fetch", async () => {
    const fetchImpl = createDummyFetch(() => new Response("ok"));
    await fetchImpl("https://dummy.example/v1/models");
    await expect(fetch("https://dummy.example/v1/models")).rejects.toThrow(
      "test-network-guard",
    );
  });

  test("makeDummySseStream emits text deltas and a terminal done event", async () => {
    const chunks: unknown[] = [];
    for await (const chunk of makeDummySseStream(["he", "llo"])) {
      chunks.push(chunk);
    }
    expect(chunks[0]).toEqual({ type: "text_delta", delta: "he" });
    expect(chunks[1]).toEqual({ type: "text_delta", delta: "llo" });
    expect(chunks.at(-1)).toMatchObject({ type: "done" });
  });

  test("dummyModel carries the provider identity the admission layer scopes on", () => {
    const model = dummyModel() as { provider: string; id: string; api: string };
    expect(model.provider).toBe("dummy");
    expect(model.id).toBe("dummy-chat-1");
    expect(model.api).toBe("openai-completions");
  });
});

describe("dummy provider e2e — success path", () => {
  let provider: DummyProvider | undefined;

  afterEach(() => {
    provider?.dispose();
    provider = undefined;
  });

  test("the composed chain walks factory → chain → admission → watchdog over one stream", async () => {
    provider = withDummyProvider();
    const result = await provider.run([{ role: "user", content: "hello" }]);

    expect(result.chunks.length).toBeGreaterThan(0);
    expect(result.calls.length).toBe(1);
    expect(result.calls[0]?.url).toContain("/chat/completions");
    expect(result.admissionRows.length).toBeGreaterThan(0);
    expect(result.admissionRows[0]?.decision).toBeDefined();
  });

  test("the HTTP-attempt tap records the same fetch the caller injected", async () => {
    const httpAttempts = recordDummySink();
    provider = withDummyProvider({
      sinks: { httpAttempts: httpAttempts as never },
    });
    const result = await provider.run();

    const rows = httpAttempts.recorded() as { kind?: string; model?: string }[];
    expect(rows.some((row) => row.kind === "attempt")).toBe(true);
    expect(rows.some((row) => row.model === "dummy-chat-1")).toBe(true);
    expect(result.calls[0]?.url).toContain("/chat/completions");
  });

  test("the admission layer records a shadow post row before the request lands", async () => {
    const admissionShadow = recordDummySink();
    provider = withDummyProvider({
      sinks: { admissionShadow: admissionShadow as never },
      admission: { mode: "shadow", rpm: 2, maxWaitMs: 1_000, maxQueued: 10 },
    });
    await provider.run();

    const rows = admissionShadow.recorded() as { kind?: string }[];
    expect(rows.some((row) => row.kind === "post")).toBe(true);
    expect(provider.admissionRows().length).toBeGreaterThan(0);
  });

  test("the idle watchdog fires its abort level after a silent active run", () => {
    provider = withDummyProvider();
    let now = 0;
    const aborted: string[] = [];
    const watchdog = provider.watchdog({
      now: () => now,
      abort: () => aborted.push("abort"),
      windowMs: 100,
      abortAfterMs: 100,
    });
    watchdog.events.record("agent_start", undefined);
    now = 250;
    watchdog.tick();

    expect(aborted).toEqual(["abort"]);
    expect(watchdog.firedLevels()).toContain("abort");
    watchdog.dispose();
  });

  test("the watchdog stays quiet while the provider gate is foreign", () => {
    provider = withDummyProvider();
    let now = 0;
    const aborted: string[] = [];
    const watchdog = provider.watchdog({
      now: () => now,
      abort: () => aborted.push("abort"),
      activeModel: () => ({ provider: "another-provider" }),
      windowMs: 100,
      abortAfterMs: 100,
    });
    watchdog.events.record("agent_start", undefined);
    now = 250;
    watchdog.tick();

    expect(aborted).toEqual([]);
    expect(watchdog.firedLevels()).toEqual([]);
    watchdog.dispose();
  });
});
