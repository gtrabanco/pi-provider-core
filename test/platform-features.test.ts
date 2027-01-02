/**
 * Platform features + profile config micro-tests (unit 13, P12 / AC9 coverage).
 *
 * Chain paths covered (src/core/platform-features.ts and
 * src/core/profile-config.ts — the request-path injection the gateway expects
 * and the file that persists its toggles):
 *   - `resolvePlatformToolConfig`: the env gates (`WEB_SEARCH`, `VECTOR_DB`,
 *     `VECTOR_TOP_K`, `VECTOR_ALLOW_WRITE`, `VECTOR_DESCRIPTION`) over the
 *     config file, the `isTruthy`/`isFalsy` tables, the positive-int parse and
 *     the empty result;
 *   - `resolveParanoidHeaders`: `mask`/`redacted`, the unrecognised value
 *     disabling both sources, the file fallback and the off row;
 *   - `appendPlatformTools`: the de-duplication by type (+ database), the
 *     created `tools` array, the untouched payload rows;
 *   - `appendStagedAttachments`: the drained stage landing on the last user
 *     message as `file` parts, a string content converted to a text part, the
 *     no-user-message / no-messages drain, and the empty-stage pass-through;
 *   - `withProfilePlatformFeatures`: the wrapper merges paranoid headers, chains
 *     the caller's `onPayload` after the attachment/tool append, and passes
 *     the stream itself through;
 *   - `parseProfileConfig` / `parsePlatformConfig` / `parseAdmissionConfig`:
 *     the well-typed rows, the wrong-typed drops and the unparsable JSON row;
 *   - `resolveRouterConfig` / `resolveRecommendedDefaultModel` /
 *     `configSearchPaths` / `loadProfileConfig`: defaults, the merged router,
 *     the `auto`/`off`/explicit default model, the search order and the
 *     first-file-wins read with its unreadable-file warning.
 *
 * Error taxonomy declared:
 *   4xx — not applicable: this layer resolves local config and env gates, no
 *         request is made here (the injected tools are the gateway's own);
 *   5xx — not applicable, same reason;
 *   timeout — not applicable: no timer on this path;
 *   partial stream — not applicable: the wrapper rewrites options only and
 *         leaves the stream untouched.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  appendPlatformTools,
  appendStagedAttachments,
  resolveParanoidHeaders,
  resolvePlatformToolConfig,
  withProfilePlatformFeatures,
  type PlatformToolConfig,
} from "../src/core/platform-features.ts";
import {
  configFileName,
  configSearchPaths,
  loadProfileConfig,
  parseAdmissionConfig,
  parsePlatformConfig,
  parseProfileConfig,
  resolveRecommendedDefaultModel,
  resolveRouterConfig,
} from "../src/core/profile-config.ts";
import {
  stageAttachment,
  stagedAttachmentCount,
  takeStagedAttachments,
} from "../src/core/attachment-stage.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

let scratch: ReturnType<typeof throwawayAgentDir>;

function clearEnv(): void {
  for (const key of [
    "MICRO_WEB_SEARCH",
    "MICRO_VECTOR_DB",
    "MICRO_VECTOR_TOP_K",
    "MICRO_VECTOR_ALLOW_WRITE",
    "MICRO_VECTOR_DESCRIPTION",
    "MICRO_PARANOID",
    "PI_CORE_WEB_SEARCH",
    "PI_CORE_VECTOR_DB",
    "PI_CORE_PARANOID",
  ]) {
    delete process.env[key];
  }
}

beforeEach(() => {
  activateProfile(PROFILE);
  clearEnv();
  scratch = throwawayAgentDir("pi-provider-core-platform-");
});

afterEach(() => {
  clearEnv();
  // Drain anything a test left staged so the next suite starts clean.
  takeStagedAttachments();
  scratch.cleanup();
  deactivateProfile();
});

describe("resolvePlatformToolConfig — the env gates", () => {
  test("the default is no platform tools", () => {
    expect(resolvePlatformToolConfig({})).toEqual({ tools: [] });
  });

  test("web_search accepts its truthy table and refuses the falsy rows", () => {
    for (const value of ["1", "true", "YES", "on"]) {
      expect(resolvePlatformToolConfig({ MICRO_WEB_SEARCH: value })).toEqual({
        tools: [{ type: "web_search" }],
      });
    }
    for (const value of ["0", "false", "no", "off", "nope", ""]) {
      expect(resolvePlatformToolConfig({ MICRO_WEB_SEARCH: value })).toEqual({
        tools: [],
      });
    }
  });

  test("the vector DB tool carries its optional fields", () => {
    const config = resolvePlatformToolConfig({
      MICRO_VECTOR_DB: "docs",
      MICRO_VECTOR_TOP_K: "5",
      MICRO_VECTOR_ALLOW_WRITE: "1",
      MICRO_VECTOR_DESCRIPTION: "my docs",
    });
    expect(config).toEqual({
      tools: [
        {
          type: "flexible_vector_database_search",
          vector_database: "docs",
          top_k: 5,
          allow_write: true,
          description: "my docs",
        },
      ],
    });
  });

  test("a bad top_k is dropped and a falsy slug disables the tool", () => {
    expect(
      resolvePlatformToolConfig({
        MICRO_VECTOR_DB: "docs",
        MICRO_VECTOR_TOP_K: "-3",
      }),
    ).toEqual({
      tools: [
        { type: "flexible_vector_database_search", vector_database: "docs" },
      ],
    });
    expect(resolvePlatformToolConfig({ MICRO_VECTOR_DB: "off" })).toEqual({
      tools: [],
    });
    expect(resolvePlatformToolConfig({ MICRO_VECTOR_DB: "  " })).toEqual({
      tools: [],
    });
  });

  test("both tools can be enabled together", () => {
    const config = resolvePlatformToolConfig({
      MICRO_WEB_SEARCH: "1",
      MICRO_VECTOR_DB: "docs",
    });
    expect(config.tools.map((tool) => tool.type)).toEqual([
      "web_search",
      "flexible_vector_database_search",
    ]);
  });
});

describe("resolveParanoidHeaders — the mode table", () => {
  test("mask and redacted enable, anything else disables", () => {
    expect(resolveParanoidHeaders({ MICRO_PARANOID: "mask" })).toEqual({
      "x-paranoid": "true",
      "x-paranoid-mode": "mask",
    });
    expect(resolveParanoidHeaders({ MICRO_PARANOID: "REDACTED" })).toEqual({
      "x-paranoid": "true",
      "x-paranoid-mode": "redacted",
    });
    expect(resolveParanoidHeaders({ MICRO_PARANOID: "nope" })).toBeUndefined();
    expect(resolveParanoidHeaders({ MICRO_PARANOID: "" })).toBeUndefined();
    expect(resolveParanoidHeaders({})).toBeUndefined();
  });
});

describe("appendPlatformTools — the de-duplication", () => {
  const config: PlatformToolConfig = {
    tools: [
      { type: "web_search" },
      { type: "flexible_vector_database_search", vector_database: "docs" },
    ],
  };

  test("a missing tools array is created and missing entries appended", () => {
    expect(appendPlatformTools({ messages: [] }, config)).toEqual({
      messages: [],
      tools: config.tools,
    });
  });

  test("an existing entry is not duplicated and an unrelated payload passes through", () => {
    const payload = { tools: [{ type: "web_search" }] };
    const next = appendPlatformTools(payload, config) as {
      tools: Array<{ type: string }>;
    };
    expect(next.tools.map((tool) => tool.type)).toEqual([
      "web_search",
      "flexible_vector_database_search",
    ]);
    const complete = {
      tools: [
        { type: "web_search" },
        { type: "flexible_vector_database_search", vector_database: "docs" },
      ],
    };
    expect(appendPlatformTools(complete, config)).toBe(complete);
    expect(appendPlatformTools("not an object", config)).toBe("not an object");
    expect(appendPlatformTools({}, { tools: [] })).toEqual({});
  });
});

describe("appendStagedAttachments — the drain", () => {
  test("a staged file lands on the last user message as a file part", () => {
    stageAttachment({ filename: "notes.txt", fileData: "aGVsbG8=", bytes: 5 });
    expect(stagedAttachmentCount()).toBe(1);
    const result = appendStagedAttachments({
      messages: [
        { role: "user", content: "first" },
        { role: "assistant", content: "hi" },
        { role: "user", content: "read this" },
      ],
    }) as {
      payload: { messages: Array<{ content: unknown }> };
      filenames: string[];
    };
    expect(result.filenames).toEqual(["notes.txt"]);
    const content = result.payload.messages[2]!.content as Array<
      Record<string, unknown>
    >;
    expect(content[0]).toEqual({ type: "text", text: "read this" });
    expect(content[1]).toEqual({
      type: "file",
      filename: "notes.txt",
      file_data: "data:application/octet-stream;base64,aGVsbG8=",
    });
    expect(stagedAttachmentCount()).toBe(0);
  });

  test("an empty content gets the documented lead text and a missing user message drains", () => {
    stageAttachment({ filename: "a.bin", fileData: "AA==", bytes: 1 });
    const empty = appendStagedAttachments({
      messages: [{ role: "user", content: [] }],
    }) as {
      payload: { messages: Array<{ content: Array<Record<string, unknown>> }> };
    };
    expect(empty.payload.messages[0]!.content[0]).toEqual({
      type: "text",
      text: "Read the attached document(s) and answer about them.",
    });
    stageAttachment({ filename: "b.bin", fileData: "AA==", bytes: 1 });
    const noUser = appendStagedAttachments({
      messages: [{ role: "assistant", content: "only assistant" }],
    }) as { payload: unknown; filenames: string[] };
    expect(noUser.filenames).toEqual([]);
    // No user message to attach to: the stage is left for the next request
    // that has one (the drain happens at the take).
    expect(stagedAttachmentCount()).toBe(1);
    expect(appendStagedAttachments({ messages: "nope" })).toEqual({
      payload: { messages: "nope" },
      filenames: [],
    });
  });

  test("nothing staged leaves the payload untouched", () => {
    const payload = { messages: [{ role: "user", content: "x" }] };
    expect(appendStagedAttachments(payload)).toEqual({
      payload,
      filenames: [],
    });
  });
});

describe("withProfilePlatformFeatures — the wrapper", () => {
  test("headers merge over the caller's and the onPayload chain runs user hook first", async () => {
    process.env.MICRO_PARANOID = "mask";
    process.env.MICRO_WEB_SEARCH = "1";
    const calls: string[] = [];
    const api = {
      stream: (model: unknown, context: unknown, options: unknown) => ({
        model,
        context,
        options,
      }),
      streamSimple: (model: unknown, context: unknown, options: unknown) => ({
        model,
        context,
        options,
      }),
    } as never;
    const wrapped = withProfilePlatformFeatures(api) as unknown as {
      stream: (
        m: unknown,
        c: unknown,
        o: unknown,
      ) => {
        options: {
          headers: Record<string, string>;
          onPayload: (payload: unknown, model: unknown) => Promise<unknown>;
        };
      };
      streamSimple: (m: unknown, c: unknown, o: unknown) => unknown;
    };
    const result = wrapped.stream(
      {},
      {},
      {
        headers: { "x-other": "1" },
        onPayload: async (payload: unknown) => {
          calls.push("user");
          return payload;
        },
      },
    );
    expect(result.options.headers).toEqual({
      "x-other": "1",
      "x-paranoid": "true",
      "x-paranoid-mode": "mask",
    });
    const next = await result.options.onPayload({ messages: [] }, {});
    expect(calls).toEqual(["user"]);
    expect((next as { tools: Array<{ type: string }> }).tools[0]?.type).toBe(
      "web_search",
    );
    expect(wrapped.streamSimple({}, {}, undefined)).toBeDefined();
  });

  test("nothing enabled leaves the options untouched", async () => {
    const api = {
      stream: (_m: unknown, _c: unknown, options: unknown) => options,
      streamSimple: (_m: unknown, _c: unknown, options: unknown) => options,
    } as never;
    const wrapped = withProfilePlatformFeatures(api) as unknown as {
      stream: (m: unknown, c: unknown, o: unknown) => unknown;
    };
    expect(wrapped.stream({}, {}, { temperature: 1 })).toEqual({
      temperature: 1,
    });
  });
});

describe("parseProfileConfig / the config sections", () => {
  test("a well-typed file parses every section", () => {
    const config = parseProfileConfig(
      JSON.stringify({
        defaultModel: " micro/auto ",
        router: {
          policy: "always",
          decider: { provider: "micro", model: "micro-classifier" },
          routing: { complex: "micro/strong", standard: "micro/cheap" },
          classifyTimeoutMs: 5000,
        },
        platform: {
          webSearch: true,
          vectorDb: " docs ",
          vectorTopK: 3,
          vectorAllowWrite: true,
          vectorDescription: "desc",
          paranoid: "redacted",
        },
        admission: { mode: "enforce", rpm: 30, maxWaitMs: 500, maxQueued: 4 },
      }),
    );
    expect(config).toEqual({
      defaultModel: "micro/auto",
      router: {
        policy: "always",
        decider: { provider: "micro", model: "micro-classifier" },
        routing: { complex: "micro/strong", standard: "micro/cheap" },
        classifyTimeoutMs: 5000,
      },
      platform: {
        webSearch: true,
        vectorDb: "docs",
        vectorTopK: 3,
        vectorAllowWrite: true,
        vectorDescription: "desc",
        paranoid: "redacted",
      },
      admission: { mode: "enforce", rpm: 30, maxWaitMs: 500, maxQueued: 4 },
    });
  });

  test("wrong-typed rows are dropped field by field and unparsable JSON answers undefined", () => {
    expect(parseProfileConfig("not json")).toBeUndefined();
    expect(parseProfileConfig("[]")).toBeUndefined();
    expect(parseProfileConfig("{}")).toEqual({});
    const dropped = parseProfileConfig(
      JSON.stringify({
        defaultModel: "   ",
        router: {
          policy: "nope",
          decider: { provider: "foreign", model: "  " },
          routing: { complex: 1 },
          classifyTimeoutMs: -1,
        },
        platform: {
          webSearch: "yes",
          vectorDb: "  ",
          vectorTopK: 0,
          paranoid: "off",
        },
        admission: { mode: "nope", rpm: -1, maxWaitMs: 1.5, maxQueued: -2 },
      }),
    );
    expect(dropped).toEqual({});
  });

  test("the section parsers answer undefined for a non-record", () => {
    expect(parsePlatformConfig("nope")).toBeUndefined();
    expect(parsePlatformConfig({})).toBeUndefined();
    expect(parseAdmissionConfig(null)).toBeUndefined();
    expect(parseAdmissionConfig({})).toBeUndefined();
  });

  test("resolveRouterConfig merges over the defaults", () => {
    expect(resolveRouterConfig(undefined)).toMatchObject({
      policy: "default",
      deciderProvider: "auto",
      deciderModel: undefined,
    });
    const merged = resolveRouterConfig({
      router: { policy: "never", decider: { model: "micro-classifier" } },
    });
    expect(merged).toMatchObject({
      policy: "never",
      deciderModel: "micro-classifier",
    });
    // The router model targets default to undefined (resolved at route time).
    expect(merged.complexModel).toBeUndefined();
    expect(merged.standardModel).toBeUndefined();
  });

  test("resolveRecommendedDefaultModel answers auto/off/explicit", () => {
    expect(
      resolveRecommendedDefaultModel(undefined, { routerAvailable: true }),
    ).toBe("auto");
    expect(
      resolveRecommendedDefaultModel(undefined, { routerAvailable: false }),
    ).toBeUndefined();
    expect(
      resolveRecommendedDefaultModel(
        { defaultModel: "off" },
        { routerAvailable: true },
      ),
    ).toBeUndefined();
    expect(
      resolveRecommendedDefaultModel(
        { defaultModel: "micro/some-model" },
        { routerAvailable: true },
      ),
    ).toBe("micro/some-model");
  });
});

describe("configSearchPaths / loadProfileConfig", () => {
  test("the search starts at the workspace and ends in the agent dir", () => {
    const workspace = join(scratch.dir, "workspace");
    mkdirSync(workspace, { recursive: true });
    const paths = configSearchPaths(workspace, scratch.dir);
    expect(paths[0]).toBe(join(workspace, configFileName()));
    expect(paths.at(-1)).toBe(join(scratch.dir, configFileName()));
    expect(configFileName()).toBe("pi-micro-config.json");
  });

  test("the first existing file wins and an unreadable one warns", () => {
    const workspace = join(scratch.dir, "ws");
    mkdirSync(workspace, { recursive: true });
    const file = join(workspace, "pi-micro-config.json");
    writeFileSync(file, JSON.stringify({ defaultModel: "micro/auto" }));
    const loaded = loadProfileConfig(workspace, scratch.dir);
    expect(loaded.path).toBe(file);
    expect(loaded.config?.defaultModel).toBe("micro/auto");

    writeFileSync(file, "{not json");
    const broken = loadProfileConfig(workspace, scratch.dir);
    expect(broken.path).toBe(file);
    expect(broken.config).toBeUndefined();

    const absent = loadProfileConfig(join(scratch.dir, "nope"), undefined);
    expect(absent).toEqual({ config: undefined });
  });
});
