/**
 * Profile: the single parameter surface of the core, its identity sweep and
 * the provider backward-compatibility pins.
 *
 * Wave 1 consolidation (unit 13, P4 / AC3): the former `profile.test.ts`,
 * `profile-identity-sweep.test.ts` and `provider-parity.test.ts` suites merged
 * into this one file — reorganization only, every assertion still runs.
 *
 * Pinned behaviors (mirrors pi-nan-provider's env semantics — never breaking):
 *   - precedence: provider-historical env first, aliases, then the generic
 *     PI_CORE_* knob;
 *   - sidecar names derive per provider, keeping on-disk history intact;
 *   - reading env without an active profile is a loud bug, not a default;
 *   - sidecar names and log marks derive from the profile, never a vendor
 *     literal;
 *   - the provider packages' env semantics survive byte-for-byte.
 *
 * P5 (AC4): the textual half of the identity sweep — the source rows the
 * behavioral tests below exercise — moved out of `bun test` into
 * `tools/doc-sweeps.ts`. What stays here is behavioral: activate a profile and
 * read the sidecar, the log tag, the settings file.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  CORE_ENV_PREFIX,
  activateProfile,
  activeProfile,
  deactivateProfile,
  envCandidates,
  resolveEnv,
  resolveEnvPrefix,
  resolveEnvFlag,
  sidecarFile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  MID_CONVO_SYSTEM_SIDECAR,
  defaultMidConvoCollapsePath,
  midConvoSystemLogFile,
} from "../src/core/mid-convo-system.ts";
import { resolvePiAiSpecifier } from "../src/core/pi-ai-loader.ts";

const BASE: CoreProfile = {
  id: "nan",
  name: "NaN",
  envPrefix: "NAN",
  sidecarPrefix: "nan",
  logTag: "[pi-nan-provider]",
  settingsFile: "nan-provider.json",
  packageName: "@gtrabanco/pi-nan-provider",
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {
    genericBadRequest: "Invalid request. Check your request parameters.",
    coldCacheCeilingTokens: 200_000,
    truncationMarker: "nan_truncation",
  },
};

const QDIV0: CoreProfile = {
  id: "qdiv0",
  name: "QDivZero",
  envPrefix: "QDIV0",
  sidecarPrefix: "qdiv0",
  logTag: "[pi-qdiv0-unlimited]",
  settingsFile: "qdiv0-provider.json",
  packageName: "pi-qdiv0-unlimited",
  defaultBaseUrl: "https://api.qdiv0.com/v1",
  signals: {
    genericBadRequest: "GPU selection or capacity is unavailable.",
    coldCacheCeilingTokens: 0,
    truncationMarker: "nan_truncation",
  },
};

const ACME: CoreProfile = {
  ...BASE,
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  packageName: "acme-provider",
  defaultBaseUrl: "https://api.acme.example/v1",
};

beforeEach(() => deactivateProfile());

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

describe("activateProfile", () => {
  test("reading env without a profile throws loudly", () => {
    expect(() => resolveEnv("BASE_URL")).toThrow(/no provider profile active/);
  });

  test("sidecarFile derives per provider and keeps history", () => {
    activateProfile(BASE);
    expect(sidecarFile("cache-anomalies")).toBe("nan-cache-anomalies.jsonl");

    activateProfile({
      ...BASE,
      id: "qdiv0",
      envPrefix: "QDIV0",
      sidecarPrefix: "qdiv0",
    });
    expect(sidecarFile("cache-anomalies")).toBe("qdiv0-cache-anomalies.jsonl");
  });

  test("profile is frozen after activation", () => {
    activateProfile(BASE);
    expect(Object.isFrozen(activeProfile())).toBe(true);
  });
});

describe("resolveEnv precedence", () => {
  test("provider-historical name wins over the generic core knob", () => {
    activateProfile(BASE);
    process.env.NAN_BASE_URL = "https://nan-first.example";
    process.env.PI_CORE_BASE_URL = "https://core-should-lose.example";
    expect(resolveEnv("BASE_URL")).toBe("https://nan-first.example");
  });

  test("generic PI_CORE knob answers when the family has no provider var", () => {
    activateProfile(BASE);
    process.env.PI_CORE_BASE_URL = "https://core-alias.example";
    expect(resolveEnv("BASE_URL")).toBe("https://core-alias.example");
  });

  test("envAliases sit between the historical name and the core knob", () => {
    activateProfile({ ...BASE, envAliases: { GPU_KEY: ["NAN_GPU_KEY"] } });
    process.env.PI_CORE_GPU_KEY = "core-key";
    expect(resolveEnv("GPU_KEY")).toBe("core-key");
    process.env.NAN_GPU_KEY = "alias-key";
    expect(resolveEnv("GPU_KEY")).toBe("alias-key");
  });

  test("a literal PROVIDER suffix is never expanded (prefix families use resolveEnvPrefix)", () => {
    activateProfile(BASE);
    process.env.NAN_CAPACITY_PROVIDER = "literal";
    expect(resolveEnv("CAPACITY_PROVIDER")).toBe("literal");
    delete process.env.NAN_CAPACITY_PROVIDER;
  });

  test("empty strings count as unset", () => {
    activateProfile(BASE);
    process.env.NAN_BASE_URL = "";
    expect(resolveEnv("BASE_URL")).toBeUndefined();
  });

  test("envCandidates documents the whole family in order", () => {
    activateProfile(BASE);
    expect(envCandidates("BASE_URL")).toEqual([
      "NAN_BASE_URL",
      `${CORE_ENV_PREFIX}_BASE_URL`,
    ]);
  });
});

describe("resolveEnvFlag", () => {
  test("capacity prefix family resolves via resolveEnvPrefix", () => {
    activateProfile(BASE);
    process.env.NAN_CAPACITY_MIMO = "1";
    expect(resolveEnvPrefix("CAPACITY_", "MIMO")).toBe("1");
    delete process.env.NAN_CAPACITY_MIMO;
    process.env.PI_CORE_CAPACITY_MIMO = "2";
    expect(resolveEnvPrefix("CAPACITY_", "MIMO")).toBe("2");
    delete process.env.PI_CORE_CAPACITY_MIMO;
    expect(resolveEnvPrefix("CAPACITY_", "MIMO")).toBeUndefined();
  });
  test("truthy tokens — including a historical 0-means-off override", () => {
    activateProfile(BASE);
    process.env.NAN_MEDIA_MCP = "1";
    expect(resolveEnvFlag("MEDIA_MCP", false)).toBe(true);
  });

  test("falsy tokens and undefined fall back correctly", () => {
    activateProfile(BASE);
    expect(resolveEnvFlag("MEDIA_MCP", true)).toBe(true);
    process.env.NAN_MEDIA_MCP = "0";
    expect(resolveEnvFlag("MEDIA_MCP", true)).toBe(false);
    process.env.NAN_MEDIA_MCP = "garbage";
    expect(resolveEnvFlag("MEDIA_MCP", true)).toBe(true);
  });
});

describe("profile-derived identity sweep", () => {
  describe("the mid-conversation sidecar name derives from the profile", () => {
    test("the sidecar name carries the profile's sidecar prefix, not a vendor literal", () => {
      activateProfile(ACME);
      expect(midConvoSystemLogFile()).toBe(
        `acme-${MID_CONVO_SYSTEM_SIDECAR}.jsonl`,
      );
      activateProfile(BASE);
      expect(midConvoSystemLogFile()).toBe(
        `nan-${MID_CONVO_SYSTEM_SIDECAR}.jsonl`,
      );
    });

    test("the default sidecar path ends with the profile-derived name", async () => {
      activateProfile(ACME);
      const path = await defaultMidConvoCollapsePath();
      expect(path.endsWith("acme-mid-convo-system.jsonl")).toBe(true);
    });
  });

  describe("the lazy pi-ai loader warns under the profile's log tag", () => {
    test("the anchorless warning carries the profile tag, never a vendor literal", () => {
      const warnings: string[] = [];
      activateProfile(ACME);
      resolvePiAiSpecifier("@earendil-works/pi-ai", {
        anchorUrl: undefined,
        warn: (message: string) => warnings.push(message),
        resolve: (specifier: string) => specifier,
      });
      expect(warnings.length).toBe(1);
      expect(warnings[0]).toContain("[acme-provider]");
      expect(warnings[0]).not.toContain("nan-provider");
    });
  });
});

describe("historical env families keep their names per provider", () => {
  test("NAN_ADMISSION_MODE exists on the nan profile via envFamilyName", async () => {
    activateProfile(BASE);
    const { envFamilyName } = await import("../src/core/base-url.ts");
    expect(envFamilyName("ADMISSION_MODE")).toBe("NAN_ADMISSION_MODE");
  });

  test("QDIV0_ADMISSION_MODE exists on the qdiv0 profile", async () => {
    activateProfile(QDIV0);
    const { envFamilyName } = await import("../src/core/base-url.ts");
    expect(envFamilyName("ADMISSION_MODE")).toBe("QDIV0_ADMISSION_MODE");
  });

  test("sidecar files keep their historical names per provider", async () => {
    activateProfile(BASE);
    const { cacheAnomalyFile } = await import("../src/core/cache-anomaly.ts");
    expect(cacheAnomalyFile()).toBe("nan-cache-anomalies.jsonl");
    const { responseRaysFile } = await import("../src/core/response-rays.ts");
    expect(responseRaysFile()).toBe("nan-response-rays.jsonl");
    const { httpAttemptsFile } = await import("../src/core/http-attempts.ts");
    expect(httpAttemptsFile()).toBe("nan-http-attempts.jsonl");

    activateProfile(QDIV0);
    expect(cacheAnomalyFile()).toBe("qdiv0-cache-anomalies.jsonl");
  });

  test("the settings file derives from the profile", async () => {
    activateProfile(BASE);
    const { stateFile } = await import("../src/core/provider-state.ts");
    expect(stateFile()).toBe("nan-provider.json");
    activateProfile(QDIV0);
    expect(stateFile()).toBe("qdiv0-provider.json");
  });
});

describe("gateway signals stay per provider", () => {
  test("the generic 400 body answers from the active profile", async () => {
    activateProfile(BASE);
    const co = await import("../src/core/context-overflow-classifier.ts");
    expect(co.genericBadRequest()).toBe(
      "Invalid request. Check your request parameters.",
    );
    activateProfile(QDIV0);
    expect(co.genericBadRequest()).toBe(
      "GPU selection or capacity is unavailable.",
    );
  });

  test("the cold-cache ceiling is env-overridable, profile as default", async () => {
    activateProfile(BASE);
    const co = await import("../src/core/context-overflow-classifier.ts");
    expect(co.coldCacheCeilingTokens()).toBe(200_000);
    process.env.NAN_COLD_CACHE_CEILING_TOKENS = "150000";
    expect(co.coldCacheCeilingTokens()).toBe(150_000);
  });

  test("the truncation marker comes from the profile", async () => {
    activateProfile(BASE);
    const guard = await import("../src/core/reasoning-only-stream-guard.ts");
    expect(guard.truncationMarker()).toBe("nan_truncation");
  });
});
