/**
 * Contract tests for the perf-sensitive internals, written RED-first before
 * the optimizations. They pin observable behavior only — not implementation —
 * so the optimization work can change structure freely without drifting:
 *
 *   - provider-state: persisted reads answer file contents; writes are
 *     read-through (a second read answers the patch);
 *   - profile env families: resolution stays env-first per profile;
 *   - reasoning-only guard chunk hook: marker detection on raw chunks;
 *   - bounded JSONL sink: append-only between compactions, bounded at rest.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  readState,
  writeState,
  resolveBridgeEnabled,
  readBridgeState,
  readAdmissionModeSetting,
  writeAdmissionModeSetting,
} from "../src/core/provider-state.ts";
import { resolveValidatedBaseUrl } from "../src/core/base-url.ts";
import {
  isReasoningOnlyStreamChunk,
  REASONING_ONLY_STREAM_REASON,
} from "../src/core/reasoning-only-stream-guard.ts";
import { createBoundedJsonlSink } from "../src/core/jsonl-sink.ts";
import {
  isRequestSizeLimitMessage,
  requestSizeLimitMarkerText,
} from "../src/core/request-size-guard.ts";
import { classifyErrorMessage } from "../src/core/debug-report.ts";
import { readFileSync } from "node:fs";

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

beforeEach(() => activateProfile(PROFILE));
afterEach(() => {
  deactivateProfile();
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("NAN_") || key.startsWith("PI_CORE_"))
      delete process.env[key];
  }
});

describe("provider-state contract", () => {
  test("writeState persists and readState answers it (read-through)", async () => {
    const file = join(process.env.PI_CODING_AGENT_DIR!, PROFILE.settingsFile);
    await writeState({ mediaMcp: false, feedbackModel: "glm5.3" });
    expect((await readState()).mediaMcp).toBe(false);
    expect((await readState()).feedbackModel).toBe("glm5.3");
    expect(existsSync(file)).toBe(true);
  });

  test("a file written by hand is answered verbatim (fresh read client)", async () => {
    const file = join(process.env.PI_CODING_AGENT_DIR!, PROFILE.settingsFile);
    writeFileSync(
      file,
      JSON.stringify({ gpuTools: false, reasoningBreakerThreshold: 4 }),
    );
    expect((await readState()).gpuTools).toBe(false);
    expect((await readState()).reasoningBreakerThreshold).toBe(4);
  });

  test("readBridgeState answers the persisted boolean; absent is undefined", async () => {
    await writeState({ gpuTools: true });
    expect(await readBridgeState("gpuTools")).toBe(true);
    expect(await readBridgeState("mediaMcp")).toBeUndefined();
    expect(await resolveBridgeEnabled("gpuTools", false, false, false)).toBe(
      true,
    );
  });

  test("admission mode setting round-trips", async () => {
    expect(await readAdmissionModeSetting()).toBeUndefined();
    await writeAdmissionModeSetting("enforce");
    expect(await readAdmissionModeSetting()).toBe("enforce");
  });

  test("mid-session file edit is picked up (no stale cache across writes)", async () => {
    await writeState({ gpuTools: true });
    expect(await readBridgeState("gpuTools")).toBe(true);
    const file = join(process.env.PI_CODING_AGENT_DIR!, PROFILE.settingsFile);
    writeFileSync(file, JSON.stringify({ gpuTools: false }));
    expect(await readBridgeState("gpuTools")).toBe(false);
  });
});

describe("base-url contract", () => {
  test("documented default resolves without env", () => {
    expect(resolveValidatedBaseUrl()).toBe("https://api.nan.builders/v1");
  });

  test("env override wins and trailing slashes trim", () => {
    process.env.NAN_BASE_URL = "https://proxy.example/v1/";
    expect(resolveValidatedBaseUrl()).toBe("https://proxy.example/v1");
  });
});

describe("reasoning-only marker contract", () => {
  test("top-level marker chunk is detected", () => {
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(true);
  });

  test("nested response marker is detected", () => {
    expect(
      isReasoningOnlyStreamChunk({
        response: { nan_truncation: { reason: REASONING_ONLY_STREAM_REASON } },
      }),
    ).toBe(true);
  });

  test("clean chunk and non-object pass false", () => {
    expect(isReasoningOnlyStreamChunk({ id: "x" })).toBe(false);
    expect(isReasoningOnlyStreamChunk(null)).toBe(false);
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: "something_else" },
      }),
    ).toBe(false);
  });

  test("marker under a different profile signal is honored", () => {
    deactivateProfile();
    activateProfile({
      ...PROFILE,
      signals: { ...PROFILE.signals, truncationMarker: "xz_truncation" },
    });
    expect(
      isReasoningOnlyStreamChunk({
        xz_truncation: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(true);
    expect(
      isReasoningOnlyStreamChunk({
        nan_truncation: { reason: REASONING_ONLY_STREAM_REASON },
      }),
    ).toBe(false);
  });
});

describe("size-limit recognition contract", () => {
  test("the active profile's marker recognizes", () => {
    expect(
      isRequestSizeLimitMessage(
        `request ${requestSizeLimitMarkerText()} (10 bytes > 5)`,
      ),
    ).toBe(true);
  });

  test("the pre-rename marker still recognizes on any profile", () => {
    expect(
      isRequestSizeLimitMessage(
        "request exceeds QDivZero gateway limit (4964768 bytes > 4500000)",
      ),
    ).toBe(true);
  });

  test("non-matching and empty messages answer false", () => {
    expect(isRequestSizeLimitMessage("context window exceeded")).toBe(false);
    expect(isRequestSizeLimitMessage("rate limit exceeded")).toBe(false);
    expect(isRequestSizeLimitMessage("exceeds  gateway limit")).toBe(false);
    expect(isRequestSizeLimitMessage("")).toBe(false);
    expect(isRequestSizeLimitMessage(undefined)).toBe(false);
    expect(isRequestSizeLimitMessage(null)).toBe(false);
  });

  test("classifyErrorMessage maps a marker-bearing message to size_limit", () => {
    expect(
      classifyErrorMessage(
        `request ${requestSizeLimitMarkerText()} (10 bytes > 5)`,
      ),
    ).toBe("size_limit");
    expect(
      classifyErrorMessage(
        "request exceeds QDivZero gateway limit (4964768 bytes > 4500000)",
      ),
    ).toBe("size_limit");
    // The other classes keep their meaning.
    expect(classifyErrorMessage("context window exceeded")).toBe("overflow");
    expect(classifyErrorMessage("rate limit exceeded")).toBe("rate_limited");
    expect(
      classifyErrorMessage("Invalid request. Check your request parameters."),
    ).toBe("invalid_request");
    expect(classifyErrorMessage("socket hang up")).toBe("transport");
    expect(classifyErrorMessage("something else entirely")).toBe("other");
  });
});

describe("bounded jsonl sink contract", () => {
  test("records append; a compact keeps rows bounded at rest", () => {
    const dir = mkdtempSync(join(tmpdir(), "contract-sink-"));
    try {
      const path = join(dir, "side.jsonl");
      const sink = createBoundedJsonlSink({
        resolvePath: () => path,
        maxLines: 10,
        warn: () => undefined,
      });
      for (let i = 0; i < 25; i += 1) sink.record({ i });
      const lines = readFileSync(path, "utf8")
        .split("\n")
        .filter((l) => l.length > 0);
      expect(lines.length).toBeLessThanOrEqual(10);
      // Newest survive: the last record is in the file.
      expect(lines.at(-1)).toContain('"i":24');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
