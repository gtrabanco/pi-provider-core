/**
 * Contract pins for the optional gateway signals (issue #7).
 *
 * The contract: `CoreProfileSignals` fields are optional, an unmeasured signal
 * deactivates its classifier (no invented sentinel), a `0`/`undefined` ceiling
 * answers `Infinity`, `activateProfile` rejects empty-string signals loudly,
 * the vendor constants leave the core, and the "sin medir" contract lives on
 * `profile.ts`.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
  type CoreProfileSignals,
} from "../src/core/profile.ts";
import * as profileModule from "../src/core/profile.ts";
import * as coreModule from "../src/core/index.ts";
import {
  classifyContextOverflowError,
  coldCacheCeilingTokens,
  genericBadRequest,
  isGenericBadRequest,
} from "../src/core/context-overflow-classifier.ts";
import {
  isReasoningOnlyStreamChunk,
  REASONING_ONLY_STREAM_REASON,
  truncationMarker,
} from "../src/core/reasoning-only-stream-guard.ts";
import type { AssistantMessage } from "@earendil-works/pi-ai";

const BASE_PROFILE: CoreProfile = {
  id: "unmeasured",
  name: "Unmeasured",
  envPrefix: "QDIV0",
  sidecarPrefix: "qdiv0",
  logTag: "[pi-qdiv0-unlimited]",
  settingsFile: "qdiv0-provider.json",
  packageName: "pi-qdiv0-unlimited",
  defaultBaseUrl: "https://api.qdiv0.com/v1",
  signals: {},
};

const MEASURED: CoreProfileSignals = {
  genericBadRequest: "Invalid request. Check your request parameters.",
  coldCacheCeilingTokens: 200_000,
  truncationMarker: "nan_truncation",
};

const MEASURED_PROFILE: CoreProfile = { ...BASE_PROFILE, signals: MEASURED };

afterEach(() => {
  deactivateProfile();
  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith("NAN_") ||
      key.startsWith("QDIV0_") ||
      key.startsWith("PI_CORE_")
    ) {
      delete process.env[key];
    }
  }
});

function errorMessage(text: string): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "openai-responses",
    provider: "qdiv0",
    model: "m-1",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    timestamp: 0,
    errorMessage: text,
  } as unknown as AssistantMessage;
}

const GENERIC_400 = {
  contextWindow: 100_000,
} as unknown as Parameters<typeof classifyContextOverflowError>[1];

const CF_524 = "524: origin_response_timeout";

describe("AC1 — an unmeasured profile compiles and activates, all classifiers inert", () => {
  test("signals: {} type-checks and activates", () => {
    const signals: CoreProfileSignals = {};
    expect(typeof signals).toBe("object");
    expect(() => activateProfile(BASE_PROFILE)).not.toThrow();
  });

  test("isGenericBadRequest answers false for any error message", () => {
    activateProfile(BASE_PROFILE);
    const message = errorMessage(GENERIC_400 as unknown as string);
    expect(isGenericBadRequest(errorMessage(""))).toBe(false);
    expect(isGenericBadRequest(errorMessage("boom"))).toBe(false);
    expect(isGenericBadRequest(message)).toBe(false);
    expect(
      isGenericBadRequest(
        errorMessage("400: Invalid request. Check your request parameters."),
      ),
    ).toBe(false);
  });

  test("the 400 branch never rewrites", () => {
    activateProfile(BASE_PROFILE);
    const message = errorMessage(
      `400: ${JSON.stringify({ error: { message: GENERIC_400 } })}`,
    );
    message.errorMessage =
      "400: Invalid request. Check your request parameters.";
    const before = message.errorMessage;
    classifyContextOverflowError(message, GENERIC_400, 500_000);
    expect(message.errorMessage).toBe(before);
  });

  test("the 524 branch never fires (ceiling is Infinity)", () => {
    activateProfile(BASE_PROFILE);
    expect(coldCacheCeilingTokens()).toBe(Number.POSITIVE_INFINITY);
    const message = errorMessage(CF_524);
    classifyContextOverflowError(message, undefined, 10_000_000);
    expect(message.errorMessage).toBe(CF_524);
  });

  test("isReasoningOnlyStreamChunk answers false for any marker key", () => {
    activateProfile(BASE_PROFILE);
    expect(truncationMarker()).toBeUndefined();
    const chunk = {
      nan_truncation: { reason: REASONING_ONLY_STREAM_REASON },
    };
    expect(isReasoningOnlyStreamChunk(chunk)).toBe(false);
    expect(
      isReasoningOnlyStreamChunk({
        response: { nan_truncation: { reason: REASONING_ONLY_STREAM_REASON } },
      }),
    ).toBe(false);
    expect(
      isReasoningOnlyStreamChunk({
        some_other_marker: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(false);
  });
});

describe("AC2 — a measured bad-request body keeps today's behavior exactly", () => {
  test("the 400 rewrite fires with the same rewritten message", () => {
    activateProfile(MEASURED_PROFILE);
    const message = errorMessage(
      "400: Invalid request. Check your request parameters.",
    );
    expect(isGenericBadRequest(message)).toBe(true);
    const out = classifyContextOverflowError(message, GENERIC_400, 500_000);
    expect(out.errorMessage).toContain(
      `The provider's gateway answered HTTP 400 "${MEASURED.genericBadRequest}"`,
    );
    expect(out.errorMessage).toContain(`context length of 100000 tokens`);
    expect(out.errorMessage).toContain(`estimated 500000 input tokens`);
  });

  test("under the window the message is left untouched", () => {
    activateProfile(MEASURED_PROFILE);
    const message = errorMessage(
      "400: Invalid request. Check your request parameters.",
    );
    const before = message.errorMessage;
    classifyContextOverflowError(message, GENERIC_400, 10_000);
    expect(message.errorMessage).toBe(before);
  });

  test("a non-matching error is not the generic bad request", () => {
    activateProfile(MEASURED_PROFILE);
    expect(isGenericBadRequest(errorMessage("500: internal"))).toBe(false);
  });
});

describe("AC3 — ceiling: unmeasured and 0 answer Infinity, env wins, measured kept", () => {
  test("undefined signal answers Infinity", () => {
    activateProfile(BASE_PROFILE);
    expect(coldCacheCeilingTokens()).toBe(Number.POSITIVE_INFINITY);
  });

  test("a 0 profile value counts as unmeasured", () => {
    activateProfile({
      ...BASE_PROFILE,
      signals: { coldCacheCeilingTokens: 0 },
    });
    expect(coldCacheCeilingTokens()).toBe(Number.POSITIVE_INFINITY);
  });

  test("a positive env override still wins over unmeasured", () => {
    activateProfile({
      ...BASE_PROFILE,
      signals: { coldCacheCeilingTokens: 0 },
    });
    process.env.QDIV0_COLD_CACHE_CEILING_TOKENS = "150000";
    expect(coldCacheCeilingTokens()).toBe(150_000);
  });

  test("a measured profile value keeps today's behavior", () => {
    activateProfile(MEASURED_PROFILE);
    expect(coldCacheCeilingTokens()).toBe(200_000);
  });
});

describe("AC4 — truncationMarker unmeasured vs measured", () => {
  test("unmeasured answers undefined and no chunk matches", () => {
    activateProfile(BASE_PROFILE);
    expect(truncationMarker()).toBeUndefined();
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(false);
  });

  test("measured marker detects top-level and response-nested shapes", () => {
    activateProfile(MEASURED_PROFILE);
    expect(truncationMarker()).toBe("nan_truncation");
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(true);
    expect(
      isReasoningOnlyStreamChunk({
        response: { nan_truncation: { reason: REASONING_ONLY_STREAM_REASON } },
      }),
    ).toBe(true);
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: "other" },
      }),
    ).toBe(false);
  });
});

describe("AC5 — activateProfile rejects empty-string signals loudly", () => {
  test("an empty genericBadRequest names the signal in the error", () => {
    expect(() =>
      activateProfile({
        ...BASE_PROFILE,
        signals: { genericBadRequest: "" },
      }),
    ).toThrow(/genericBadRequest/);
  });

  test("an empty truncationMarker is rejected and named", () => {
    expect(() =>
      activateProfile({
        ...BASE_PROFILE,
        signals: { truncationMarker: "" },
      }),
    ).toThrow(/truncationMarker/);
  });

  test("measured and absent values pass activation", () => {
    expect(() => activateProfile(BASE_PROFILE)).not.toThrow();
    expect(() => activateProfile(MEASURED_PROFILE)).not.toThrow();
  });

  test("the error is thrown by activation, not at first classifier use", () => {
    let threwAtActivation = false;
    try {
      activateProfile({
        ...BASE_PROFILE,
        signals: { genericBadRequest: "" },
      });
    } catch {
      threwAtActivation = true;
    }
    expect(threwAtActivation).toBe(true);
    // No profile was installed by the rejected activation.
    expect(() => genericBadRequest()).toThrow(/no provider profile active/);
  });
});

describe("AC6 — the vendor constants leave the core exports", () => {
  test("none of the three vendor constants is exported by profile.ts", () => {
    const exports = profileModule as Record<string, unknown>;
    expect("NAN_COLD_CACHE_CEILING_TOKENS" in exports).toBe(false);
    expect("LITELLM_GENERIC_BAD_REQUEST" in exports).toBe(false);
    expect("NAN_TRUNCATION_MARKER" in exports).toBe(false);
  });

  test("none of the three vendor constants is exported by the core index", () => {
    const exports = coreModule as Record<string, unknown>;
    expect("NAN_COLD_CACHE_CEILING_TOKENS" in exports).toBe(false);
    expect("LITELLM_GENERIC_BAD_REQUEST" in exports).toBe(false);
    expect("NAN_TRUNCATION_MARKER" in exports).toBe(false);
  });

  test("profile.ts carries no vendor constant declarations", () => {
    const source = readFileSync(
      join(import.meta.dir, "..", "src", "core", "profile.ts"),
      "utf8",
    );
    expect(source).not.toContain("NAN_COLD_CACHE_CEILING_TOKENS");
    expect(source).not.toContain("LITELLM_GENERIC_BAD_REQUEST");
    expect(source).not.toContain("NAN_TRUNCATION_MARKER");
    expect(source).not.toContain("export const NAN_");
  });
});

describe("AC7 — the 'sin medir' contract is documented where the type is declared", () => {
  const source = readFileSync(
    join(import.meta.dir, "..", "src", "core", "profile.ts"),
    "utf8",
  );

  test("documents what each signal measures", () => {
    expect(source).toMatch(/genericBadRequest[\s\S]{0,200}measured/i);
    expect(source).toMatch(/coldCacheCeilingTokens[\s\S]{0,200}measured/i);
    expect(source).toMatch(/truncationMarker[\s\S]{0,200}measured/i);
  });

  test("documents unmeasured-deactivates per classifier", () => {
    expect(source).toMatch(/unmeasured/i);
    expect(source).toMatch(/Infinity/);
  });

  test("documents that the core ships no vendor default", () => {
    expect(source).toMatch(/no vendor default/i);
  });

  test("no longer claims a 200k default for the ceiling", () => {
    expect(source).not.toContain("200k");
    expect(source).not.toContain("200_000");
    expect(source).not.toContain("200,000");
  });
});
