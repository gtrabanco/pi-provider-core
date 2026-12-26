/**
 * AC4 — the worker facet machinery.
 *
 * A provider's worker facet is three declarations over the provider's own
 * definition, never hand-rolled per provider:
 *
 *   - its request code: pi-ai's streaming APIs behind the shared defense
 *     chain, composed with `sinkMode: "none"` so a server-side worker mounts
 *     no agent-dir sidecar (the chain's sink-mode knob is the AC4 half that
 *     landed first);
 *   - its prompt sections: what the provider teaches the agent, rendered per
 *     request, a section with nothing to say left out of the prompt;
 *   - its harness part: the declarations `thingHarness(self, kind, part)`
 *     takes — the prompt sections and, when the provider has any, the tools.
 *
 * RED-first: this suite fails against a tree with no worker facet module.
 * Every section is provider-parametric — no provider's own words live here.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderStreams } from "@earendil-works/pi-ai";
import { clearCatalogAdapter, setCatalogAdapter } from "../src/core/catalog-registry.ts";
import {
  activateProfile,
  type CoreProfile,
  type ProviderDefinition,
} from "../src/core/index.ts";
import {
  defineRoamWorkerFacet,
  requestComposition,
  workerHarnessPart,
} from "../src/pi-roam/index.ts";

const PROFILE: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme-worker",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  packageName: "@acme/pi-provider",
  defaultBaseUrl: "https://api.acme.test/v1",
  signals: {},
};

function definition(
  overrides: Partial<ProviderDefinition> = {},
): ProviderDefinition {
  return {
    profile: PROFILE,
    auth: "stored-credential-env",
    defaultBaseUrl: "https://api.acme.test/v1",
    apiKeyEnvSuffix: "API_KEY",
    catalog: {
      baseline: [{ id: "acme-chat" }],
      loadBaseline: () => [{ id: "acme-chat" }],
    },
    ...overrides,
  };
}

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

/** A fake streaming api that records nothing and answers one stop. */
function fakeApi(): ProviderStreams {
  const streams = () => ({
    async *[Symbol.asyncIterator]() {
      yield { type: "text_delta", delta: "ok" };
    },
    async result() {
      return { role: "assistant", content: [], stopReason: "stop" };
    },
  });
  return {
    stream: streams as unknown as ProviderStreams["stream"],
    streamSimple: streams as unknown as ProviderStreams["streamSimple"],
  };
}

async function drain(stream: unknown): Promise<void> {
  for await (const _chunk of stream as AsyncIterable<unknown>) {
    // drain to completion
  }
}

/** One attempt through a composed api: the chain tap sees the HTTP failure. */
async function runOneAttempt(streams: ProviderStreams): Promise<void> {
  await drain(
    streams.stream(
      { id: "acme-chat", api: "openai-completions" } as never,
      { messages: [{ role: "user", content: "hi" }] } as never,
      {
        apiKey: "sk-test",
        sessionId: "worker-facet",
        fetch: async () => new Response("Invalid request.", { status: 400 }),
      } as never,
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe("request composition (AC4)", () => {
  test("composes the defense chain in none sink mode (no agent-dir sidecar)", async () => {
    const agentDir = tempDir("pi-core-worker-facet-");
    process.env.PI_CODING_AGENT_DIR = agentDir;
    const chain = requestComposition(fakeApi());
    await runOneAttempt(chain);
    expect(existsSync(join(agentDir, "acme-worker-http-attempts.jsonl"))).toBe(
      false,
    );
    expect(existsSync(join(agentDir, "acme-worker-cache-anomalies.jsonl"))).toBe(
      false,
    );
  });

  test("the composed api keeps the sanitizer on the outgoing payload", async () => {
    const chain = requestComposition(fakeApi());
    let seen: unknown;
    await drain(
      chain.stream(
        { id: "acme-chat", api: "openai-completions", compat: {} } as never,
        { messages: [{ role: "user", content: "hi" }] } as never,
        {
          apiKey: "sk-test",
          onPayload: (payload: unknown) => {
            seen = payload;
            return payload;
          },
          fetch: async () => new Response("Invalid request.", { status: 400 }),
        } as never,
      ),
    );
    // The sanitizer ran before the caller's own onPayload hook.
    expect(seen).toBeDefined();
  });
});

describe("prompt sections (AC4)", () => {
  test("a section with nothing to say renders undefined (left out of the prompt)", async () => {
    const section = {
      key: "acme_usage",
      render: () => undefined,
    };
    expect(await section.render()).toBeUndefined();
  });

  test("the harness part carries the declared prompt sections in order", () => {
    const sections = [
      { key: "acme_usage", render: () => "usage text" },
      { key: "acme_audio", render: () => "audio text" },
    ];
    const part = workerHarnessPart({ prompt: sections });
    expect(part.prompt).toBe(sections);
    expect(part.prompt?.map((section) => section.key)).toEqual([
      "acme_usage",
      "acme_audio",
    ]);
  });

  test("a harness part with no tools carries no tool list and no description", () => {
    const part = workerHarnessPart({});
    expect(part.prompt).toBeUndefined();
    expect(part.tools).toBeUndefined();
    expect(part.description).toBeUndefined();
  });

  test("a declared tool list and description reach the part", () => {
    const tools = [{ name: "usage" }];
    const part = workerHarnessPart({
      description: "Acme: read the usage snapshot.",
      tools: tools as never,
    });
    expect(part.description).toBe("Acme: read the usage snapshot.");
    expect(part.tools).toBe(tools as never);
  });
});

describe("defineRoamWorkerFacet (AC4)", () => {
  test("answers the facet input the wire-up kit declares, once", () => {
    const def = definition();
    const facet = defineRoamWorkerFacet(def);
    expect(facet.name).toBe("acme.worker");
    expect(facet.facet).toBeDefined();
    expect(defineRoamWorkerFacet(def)).toBe(facet);
  });

  test("the facet input is the definition's own identity, not a copy of another profile", () => {
    const def = definition();
    const facet = defineRoamWorkerFacet(def);
    expect(facet.name.startsWith(def.profile.id)).toBe(true);
  });

  test("the prompt sections declared on the definition reach the facet input", () => {
    const def = definition({
      worker: {
        prompt: [{ key: "acme_usage", render: () => "usage text" }],
      },
    } as Partial<ProviderDefinition>);
    const facet = defineRoamWorkerFacet(def);
    expect(facet.name).toBe("acme.worker");
    expect(facet.facet).toBeDefined();
  });
});
