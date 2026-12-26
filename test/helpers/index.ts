/**
 * Shared fixture builders for the test suite (unit 13, P3 / AC2).
 *
 * Every later suite builds from these instead of re-declaring the same
 * literals: the dummy `CoreProfile` (its id/env/sidecar trio moves
 * together), a stub `CatalogAdapter` that can be installed and restored, and
 * a throwaway agent dir that never touches the process-wide isolation.
 *
 * The builders stay vendor-free on purpose: the fixture names are general so
 * the dummy provider doubles as the reference for porting the next provider.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  CoreProfile,
  CoreProfileSignals,
} from "../../src/core/profile.ts";
import {
  clearCatalogAdapter,
  setCatalogAdapter,
  type CatalogAdapter,
  type ChatCompletionsToolPolicy,
} from "../../src/core/catalog-registry.ts";

/** What a caller may override on `dummyProfile`. */
export interface DummyProfileOverrides {
  id?: string;
  name?: string;
  envPrefix?: string;
  sidecarPrefix?: string;
  logTag?: string;
  settingsFile?: string;
  defaultBaseUrl?: string;
  packageName?: string;
  signals?: CoreProfileSignals;
  envAliases?: Readonly<Record<string, readonly string[]>>;
}

/**
 * A dummy `CoreProfile`: every required field filled, no measured signal
 * (an unmeasured gateway is the honest default — every classifier off).
 * Overriding `id` moves env prefix, sidecar prefix, log tag, settings file
 * and display name with it unless a field is overridden explicitly.
 */
export function dummyProfile(
  overrides: DummyProfileOverrides = {},
): CoreProfile {
  const id = overrides.id ?? "dummy";
  const envPrefix = overrides.envPrefix ?? id.toUpperCase();
  const profile: CoreProfile = {
    id,
    name: overrides.name ?? id,
    envPrefix,
    sidecarPrefix: overrides.sidecarPrefix ?? id,
    logTag: overrides.logTag ?? `[${id}-provider]`,
    settingsFile: overrides.settingsFile ?? `${id}-provider.json`,
    defaultBaseUrl: overrides.defaultBaseUrl ?? "https://gateway.example/v1",
    packageName: overrides.packageName ?? `pi-${id}-provider`,
    signals: { ...(overrides.signals ?? {}) },
    ...(overrides.envAliases ? { envAliases: overrides.envAliases } : {}),
  };
  return profile;
}

/** What a caller may override on `dummyCatalogAdapter`. */
export interface DummyCatalogOverrides {
  nonChatModelIds?: Readonly<Record<string, string>>;
  measuredPins?: Readonly<Record<string, unknown>>;
  toolPolicy?: ChatCompletionsToolPolicy;
}

/**
 * A stub `CatalogAdapter` for in-memory tests: dedicated ids are the
 * `dedicated/<uuid>` shape, `-responses` twins resolve to their base id, and
 * the chat tool policy defaults to `keep`.
 */
export function dummyCatalogAdapter(
  overrides: DummyCatalogOverrides = {},
): CatalogAdapter {
  const policy = overrides.toolPolicy ?? "keep";
  const adapter: CatalogAdapter = {
    isDedicatedModelId: (id) => id.startsWith("dedicated/"),
    responsesTwinBaseId: (modelId) =>
      modelId.endsWith("-responses")
        ? modelId.slice(0, -"-responses".length)
        : undefined,
    chatCompletionsToolPolicyFor: () => policy,
    ...(overrides.nonChatModelIds
      ? { nonChatModelIds: () => overrides.nonChatModelIds! }
      : {}),
    ...(overrides.measuredPins ? { measuredPins: overrides.measuredPins } : {}),
  };
  return adapter;
}

/**
 * Install a dummy catalog adapter into the real registry and hand back the
 * restore hook: it clears the install so the next read fails loudly again.
 */
export function installDummyCatalog(overrides: DummyCatalogOverrides = {}): {
  adapter: CatalogAdapter;
  restore: () => void;
} {
  const adapter = dummyCatalogAdapter(overrides);
  setCatalogAdapter(adapter);
  return {
    adapter,
    restore: () => clearCatalogAdapter(),
  };
}

/** A throwaway temp dir standing in for pi's agent dir. */
export interface ThrowawayAgentDir {
  dir: string;
  prefix: string;
  cleanup: () => void;
}

/**
 * A fresh temp dir to hand to `PI_CODING_AGENT_DIR`, removable on demand.
 * It is distinct from the process-wide isolation preload so a suite may
 * delete it without disturbing any other suite's fallback.
 */
export function throwawayAgentDir(
  prefix = "pi-provider-core-scratch-",
): ThrowawayAgentDir {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return {
    dir,
    prefix,
    cleanup: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // Best-effort: a leftover temp dir must never fail the suite.
      }
    },
  };
}

export {
  dummyProfile as profileFixture,
  dummyCatalogAdapter as catalogFixture,
};
