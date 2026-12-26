/**
 * Shared fixture builders — contract of the `test/helpers/` module (unit 13,
 * P3 / AC2).
 *
 * The later suites (P4 merge, P7–P10 micro-tests) consume these builders so
 * no consumer re-declares the same literal. This suite pins that:
 *   - a dummy profile fills every required `CoreProfile` field and is
 *     overridable per field (the id/env/sidecar trio moves together unless
 *     overridden explicitly);
 *   - a stub catalog adapter satisfies `CatalogAdapter` and can be installed
 *     and cleared through the real registry (no invisible state);
 *   - a throwaway agent dir is a fresh temp dir, removable, and does not
 *     disturb the process-wide isolation preload;
 *   - the helpers carry no vendor marks (the fixture builders stay general,
 *     per the unit doc's Future cost note).
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { isolatedAgentDir } from "../agent-dir-isolation.ts";
import {
  dummyCatalogAdapter,
  dummyProfile,
  installDummyCatalog,
  throwawayAgentDir,
} from "./index.ts";
import { activateProfile, activeProfile } from "../../src/core/profile.ts";
import {
  catalogAdapter,
  clearCatalogAdapter,
} from "../../src/core/catalog-registry.ts";

describe("dummyProfile", () => {
  test("fills every required CoreProfile field", () => {
    const profile = dummyProfile();
    expect(profile.id.length).toBeGreaterThan(0);
    expect(profile.name.length).toBeGreaterThan(0);
    expect(profile.envPrefix).toBe(profile.envPrefix.toUpperCase());
    expect(profile.sidecarPrefix).toBe(profile.id);
    expect(profile.logTag).toContain(profile.id);
    expect(profile.settingsFile).toEndWith("-provider.json");
    expect(profile.defaultBaseUrl).toStartWith("https://");
    expect(profile.packageName.length).toBeGreaterThan(0);
    expect(profile.signals).toEqual({});
  });

  test("installs as the active profile through the real seam", () => {
    const profile = dummyProfile();
    activateProfile(profile);
    expect(activeProfile().id).toBe(profile.id);
  });

  test("moves id, env prefix, sidecar prefix, log tag and settings file together", () => {
    const profile = dummyProfile({ id: "acme" });
    expect(profile.id).toBe("acme");
    expect(profile.envPrefix).toBe("ACME");
    expect(profile.sidecarPrefix).toBe("acme");
    expect(profile.logTag).toContain("acme");
    expect(profile.settingsFile).toBe("acme-provider.json");
    expect(profile.name).toBe("acme");
  });

  test("explicit field overrides win over the id-derived defaults", () => {
    const profile = dummyProfile({
      id: "acme",
      envPrefix: "ACME_FAMILY",
      name: "Acme Provider",
      signals: { genericBadRequest: "bad request" },
    });
    expect(profile.envPrefix).toBe("ACME_FAMILY");
    expect(profile.name).toBe("Acme Provider");
    expect(profile.signals.genericBadRequest).toBe("bad request");
  });

  test("each call returns an independent profile", () => {
    const first = dummyProfile();
    const second = dummyProfile();
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(first.signals).not.toBe(second.signals);
  });
});

describe("dummyCatalogAdapter", () => {
  test("satisfies CatalogAdapter and answers every read", () => {
    const adapter = dummyCatalogAdapter();
    expect(adapter.isDedicatedModelId("dedicated/abc")).toBe(true);
    expect(adapter.isDedicatedModelId("plain-model")).toBe(false);
    expect(adapter.responsesTwinBaseId("model-responses")).toBe("model");
    expect(adapter.responsesTwinBaseId("model")).toBeUndefined();
    expect(adapter.chatCompletionsToolPolicyFor("any")).toBe("keep");
  });

  test("per-model overrides reach the adapter answers", () => {
    const adapter = dummyCatalogAdapter({
      nonChatModelIds: { "vision-only": "media" },
      measuredPins: { model: 128_000 },
    });
    expect(adapter.nonChatModelIds?.()["vision-only"]).toBe("media");
    expect(adapter.measuredPins).toEqual({ model: 128_000 });
  });

  test("installDummyCatalog installs into the registry and restores the previous seam", () => {
    const installed = installDummyCatalog();
    expect(catalogAdapter().chatCompletionsToolPolicyFor("any")).toBe("keep");
    installed.restore();
    expect(() => catalogAdapter()).toThrow(/no catalog adapter/);
    clearCatalogAdapter();
  });
});

describe("throwawayAgentDir", () => {
  test("is a fresh existing temp dir, removable on cleanup", () => {
    const scratch = throwawayAgentDir();
    expect(existsSync(scratch.dir)).toBe(true);
    expect(scratch.dir).toContain(scratch.prefix);
    scratch.cleanup();
    expect(existsSync(scratch.dir)).toBe(false);
  });

  test("never points at the process-wide isolated agent dir", () => {
    const scratch = throwawayAgentDir();
    expect(scratch.dir).not.toBe(isolatedAgentDir());
    scratch.cleanup();
  });

  test("a custom prefix is honored and cleanup is idempotent", () => {
    const scratch = throwawayAgentDir("p3-contract-");
    expect(scratch.prefix).toBe("p3-contract-");
    scratch.cleanup();
    scratch.cleanup();
    expect(existsSync(scratch.dir)).toBe(false);
  });
});

describe("vendor freedom", () => {
  test("the helpers module carries no provider marks", () => {
    const source = readFileSync(new URL("./index.ts", import.meta.url), "utf8");
    for (const mark of ["nan", "qdiv0"]) {
      expect(source.toLowerCase()).not.toContain(mark);
    }
  });
});
