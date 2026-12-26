/**
 * AC4 — the defense chain's sink mode.
 *
 * The chain mounts evidence sinks on its sidecars: by default they write to
 * the pi agent dir (`<agentDir>/<sidecarPrefix>-*.jsonl`). A server-side worker
 * owns no agent dir, so `composeDefenseChain` grows an explicit sink mode:
 *
 *   - `agent-dir` (default): today's behavior, byte-identical;
 *   - `none`: nothing is persisted anywhere (the sinks drop their records);
 *   - `own-sink`: the caller owns persistence through an injected `sinks`
 *     object — a sink left out stays unmounted (no sidecar, and a sink the
 *     caller did not inject is never replaced by a file sink).
 *
 * One evidence field (`httpAttempts`) carries the pin: a sidecar's existence is
 * a filesystem fact, so the contract is checked there.
 *
 * RED-first: the sink-mode knob does not exist yet on the chain.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
} from "../src/core/catalog-registry.ts";
import { composeDefenseChain } from "../src/core/defense-chain.ts";
import { activateProfile, type CoreProfile } from "../src/core/profile.ts";

const PROFILE: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme-sink",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  packageName: "@acme/pi-provider",
  defaultBaseUrl: "https://api.acme.test/v1",
  signals: {},
};

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

beforeEach(() => {
  activateProfile(PROFILE);
  setCatalogAdapter({
    isDedicatedModelId: () => false,
    responsesTwinBaseId: () => undefined,
    chatCompletionsToolPolicyFor: () => "keep",
  });
});

afterEach(() => {
  delete process.env.PI_CODING_AGENT_DIR;
  clearCatalogAdapter();
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** A fake api that answers a plain 400 on every stream call. */
function failingApi(): ProviderStreams {
  const sourceStream = () => ({
    async *[Symbol.asyncIterator]() {
      yield { type: "text_delta", delta: "ok" };
    },
    async result() {
      return { role: "assistant", content: [], stopReason: "stop" };
    },
  });
  const stream = () => sourceStream();
  return {
    stream: stream as unknown as ProviderStreams["stream"],
    streamSimple: stream as unknown as ProviderStreams["streamSimple"],
  };
}

async function drain(stream: unknown): Promise<void> {
  for await (const _chunk of stream as AsyncIterable<unknown>) {
    // drain to completion
  }
}

const ATTEMPTS_SIDECAR = "acme-sink-http-attempts.jsonl";

/**
 * The chain's own evidence hooks: the http-attempt tap records through the
 * sink composed here, so one attempt is enough to prove where the evidence
 * went. Drain, then give the sink's async path resolution a turn to land.
 */
async function runOneAttempt(streams: ProviderStreams): Promise<void> {
  await drain(
    streams.stream(
      { id: "acme-chat", api: "openai-completions" } as never,
      { messages: [{ role: "user", content: "hi" }] } as never,
      {
        apiKey: "sk-test",
        sessionId: "sink-mode",
        fetch: async () => new Response("Invalid request.", { status: 400 }),
      } as never,
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("composeDefenseChain sink mode (AC4)", () => {
  test("default mode persists evidence to the agent dir (behavior untouched)", async () => {
    const agentDir = tempDir("pi-core-sink-default-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = composeDefenseChain(failingApi());
    await runOneAttempt(chain);
    const sidecar = join(agentDir, ATTEMPTS_SIDECAR);
    expect(existsSync(sidecar)).toBe(true);
    expect(readFileSync(sidecar, "utf-8")).toContain("acme-chat");
  });

  test("the explicit agent-dir mode matches the default", async () => {
    const agentDir = tempDir("pi-core-sink-agent-dir-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = composeDefenseChain(failingApi(), { sinkMode: "agent-dir" });
    await runOneAttempt(chain);
    expect(existsSync(join(agentDir, ATTEMPTS_SIDECAR))).toBe(true);
  });

  test("sink mode none persists nothing and creates no sidecar", async () => {
    const agentDir = tempDir("pi-core-sink-none-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = composeDefenseChain(failingApi(), { sinkMode: "none" });
    await runOneAttempt(chain);
    expect(existsSync(join(agentDir, ATTEMPTS_SIDECAR))).toBe(false);
    expect(existsSync(join(agentDir, "acme-sink-cache-anomalies.jsonl"))).toBe(
      false,
    );
    expect(existsSync(join(agentDir, "acme-sink-response-rays.jsonl"))).toBe(
      false,
    );
  });

  test("an injected own-sink object receives the evidence instead of a sidecar", async () => {
    const agentDir = tempDir("pi-core-sink-own-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const recorded: string[] = [];
    const chain = composeDefenseChain(failingApi(), {
      sinkMode: "own-sink",
      sinks: {
        httpAttempts: {
          record: (entry) => recorded.push(JSON.stringify(entry)),
        },
      },
    });
    await runOneAttempt(chain);
    expect(recorded.length).toBeGreaterThan(0);
    expect(existsSync(join(agentDir, ATTEMPTS_SIDECAR))).toBe(false);
  });

  test("own-sink mode mounts no sidecar for a sink the caller left out", async () => {
    const agentDir = tempDir("pi-core-sink-own-partial-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = composeDefenseChain(failingApi(), {
      sinkMode: "own-sink",
      sinks: {
        httpAttempts: { record: () => undefined },
      },
    });
    await runOneAttempt(chain);
    expect(existsSync(join(agentDir, ATTEMPTS_SIDECAR))).toBe(false);
    expect(existsSync(join(agentDir, "acme-sink-cache-anomalies.jsonl"))).toBe(
      false,
    );
    expect(existsSync(join(agentDir, "acme-sink-response-rays.jsonl"))).toBe(
      false,
    );
    expect(existsSync(join(agentDir, "acme-sink-mid-convo-system.jsonl"))).toBe(
      false,
    );
    expect(existsSync(join(agentDir, "acme-sink-admission-shadow.jsonl"))).toBe(
      false,
    );
  });

  test("own-sink mode without a sinks object persists nothing at all", async () => {
    const agentDir = tempDir("pi-core-sink-own-empty-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = composeDefenseChain(failingApi(), { sinkMode: "own-sink" });
    await runOneAttempt(chain);
    expect(existsSync(join(agentDir, ATTEMPTS_SIDECAR))).toBe(false);
    expect(existsSync(join(agentDir, "acme-sink-cache-anomalies.jsonl"))).toBe(
      false,
    );
  });
});
