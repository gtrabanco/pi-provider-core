/**
 * Contract pins for the profile-driven router identity (AC3, task P5).
 *
 * The router pair (auto-router + decision-router) must not carry a vendor
 * mark another provider would register: the virtual model provider id, the
 * decider provider precedence, the config-pin default and every log mark
 * derive from `activeProfile()`, and the qdiv0 profile keeps today's values
 * byte-for-byte (the existing package tests read them).
 *
 * RED-first: `routerProviderId()` and `deciderProviderPrecedence()` did not
 * exist and the constants were hard `qdiv0` marks when this suite landed.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  activateProfile,
  deactivateProfile,
  type CoreProfile,
} from "../src/core/profile.ts";
import {
  DECIDER_PROVIDER_PRECEDENCE,
  deciderProviderPrecedence,
  deciderProviderPin,
  deciderImageMaxPerRequest,
  routerProviderId,
  routingTargetErrorMessage,
  pinnedDeciderWarnMessage,
  defaultRoutingErrorMessage,
  resolvePhaseModels,
  resolveDecider,
} from "../src/core/decision-router.ts";
import {
  ROUTER_MODEL_ID,
  registerProfileAutoRouter,
} from "../src/core/auto-router.ts";
import { configFileName } from "../src/core/profile-config.ts";
import type { ResolvedRouterConfig } from "../src/core/profile-config.ts";

const ACME: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  defaultBaseUrl: "https://api.acme.test/v1",
  packageName: "@acme/provider",
  signals: {},
};

const QDIV0: CoreProfile = {
  ...ACME,
  id: "qdiv0",
  name: "QDivZero",
  envPrefix: "QDIV0",
  sidecarPrefix: "qdiv0",
  logTag: "[pi-qdiv0-unlimited]",
  settingsFile: "qdiv0-provider.json",
  defaultBaseUrl: "https://api.qdiv0.com/v1",
  packageName: "pi-qdiv0-unlimited",
};

function routerConfig(
  overrides: Partial<ResolvedRouterConfig> = {},
): ResolvedRouterConfig {
  return {
    policy: "default",
    deciderProvider: "auto",
    deciderModel: undefined,
    complexModel: undefined,
    standardModel: undefined,
    classifyTimeoutMs: 20_000,
    ...overrides,
  };
}

beforeEach(() => deactivateProfile());
afterEach(() => deactivateProfile());

describe("the virtual model identity comes from the profile", () => {
  test("routerProviderId answers the active profile id, per profile", () => {
    activateProfile(ACME);
    expect(routerProviderId()).toBe("acme");
    activateProfile(QDIV0);
    expect(routerProviderId()).toBe("qdiv0");
    expect(ROUTER_MODEL_ID).toBe("auto");
  });

  test("a provider that registers no vendor mark gets its own id", () => {
    activateProfile(ACME);
    expect(routerProviderId()).not.toBe("qdiv0");
    expect(routerProviderId()).not.toContain("qdiv0");
  });
});

describe("the decider precedence derives from the profile", () => {
  test("a second profile does not inherit the qdiv0 precedence", () => {
    activateProfile(ACME);
    expect([...deciderProviderPrecedence()]).toEqual(["acme"]);
    activateProfile(QDIV0);
    expect([...deciderProviderPrecedence()]).toEqual(["qdiv0"]);
  });

  test("DECIDER_PROVIDER_PRECEDENCE answers per read", () => {
    activateProfile(ACME);
    expect([...DECIDER_PROVIDER_PRECEDENCE]).toEqual(["acme"]);
    activateProfile(QDIV0);
    expect([...DECIDER_PROVIDER_PRECEDENCE]).toEqual(["qdiv0"]);
  });

  test("the config pin default is the profile id, not a vendor literal", () => {
    activateProfile(ACME);
    expect(deciderProviderPin()).toBe("acme");
    activateProfile(QDIV0);
    expect(deciderProviderPin()).toBe("qdiv0");
  });

  test("resolveDecider without a config pin probes the active profile's provider", () => {
    activateProfile(ACME);
    const calls: string[] = [];
    const acmeRegistry = {
      findOfType(type: string, provider: string, id: string) {
        calls.push(provider);
        return type === "classifier" && id === "public:clef-2"
          ? { id, api: "typesafe-system-one" }
          : undefined;
      },
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const resolved = resolveDecider(acmeRegistry as never, routerConfig(), []);
    expect(calls).toContain("acme");
    expect(resolved?.provider).toBe("acme");
    expect(resolved?.provider).not.toBe("qdiv0");
  });
});

describe("router error texts carry the profile's log tag and vocabulary", () => {
  test("log marks derive from the profile", () => {
    activateProfile(ACME);
    expect(pinnedDeciderWarnMessage("acme", "public:clef-2")).toContain(
      "[acme-provider]",
    );
    expect(pinnedDeciderWarnMessage("acme", "public:clef-2")).not.toContain(
      "qdiv0",
    );
    expect(pinnedDeciderWarnMessage("acme", "public:clef-2")).toContain("acme");
  });

  test("explicit routing-target failure names the profile's config file and catalog", () => {
    activateProfile(ACME);
    const find = () => undefined;
    expect(() =>
      resolvePhaseModels(routerConfig({ complexModel: "missing-model" }), find),
    ).toThrow(/\[acme-provider\] router routing target "missing-model"/);
    expect(() =>
      resolvePhaseModels(routerConfig({ complexModel: "missing-model" }), find),
    ).toThrow(/pi-acme-config\.json/);
  });

  test("the default-routing failure names the profile's catalog, never qdiv0", () => {
    activateProfile(ACME);
    const find = () => undefined;
    let message = "";
    try {
      resolvePhaseModels(routerConfig({ complexModel: undefined }), find);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain("[acme-provider]");
    expect(message).toContain("pi-acme-config.json");
    expect(message).not.toContain("qdiv0");
  });

  test("qdiv0 keeps its own log tag and config file byte-for-byte", () => {
    activateProfile(QDIV0);
    expect(configFileName()).toBe("pi-qdiv0-config.json");
    expect(pinnedDeciderWarnMessage("qdiv0", "public:clef-2")).toContain(
      "[pi-qdiv0-unlimited]",
    );
    expect(routingTargetErrorMessage("x")).toContain("[pi-qdiv0-unlimited]");
    expect(defaultRoutingErrorMessage()).toContain("pi-qdiv0-config.json");
  });
});

describe("the router registers under the active profile's provider id", () => {
  // The registration path is a no-op on a PI WEB host (virtual models are
  // shadowed there); these two cases run the plain pi branch regardless of
  // the ambient session marker.
  const originalHostMarker = process.env.PI_WEB_SESSION;
  beforeEach(() => {
    delete process.env.PI_WEB_SESSION;
  });
  afterEach(() => {
    if (originalHostMarker === undefined) delete process.env.PI_WEB_SESSION;
    else process.env.PI_WEB_SESSION = originalHostMarker;
  });

  test("registerProfileAutoRouter uses the profile id and its config file", async () => {
    activateProfile(ACME);
    const registered: Array<{ provider: string; id: string; name: string }> =
      [];
    const fakePi = {
      registerVirtualModel: (model: {
        provider: string;
        id: string;
        name: string;
      }) => {
        registered.push(model);
      },
      unregisterVirtualModel: () => undefined,
    };
    const config = await registerProfileAutoRouter(fakePi as never, {
      workspaceRoot: "/nonexistent-acme-workspace",
      agentDir: "/nonexistent-acme-agent",
      loadConfig: () => ({ config: undefined }),
    });
    expect(config).toBeDefined();
    expect(registered).toHaveLength(1);
    expect(registered[0]?.provider).toBe("acme");
    expect(registered[0]?.id).toBe("auto");
    expect(registered[0]?.name).not.toContain("QDivZero");
    expect(registered[0]?.name).toContain("Auto");
  });

  test("the qdiv0 profile keeps the historical virtual model name", async () => {
    activateProfile(QDIV0);
    const registered: Array<{ provider: string; name: string }> = [];
    const fakePi = {
      registerVirtualModel: (model: { provider: string; name: string }) => {
        registered.push(model);
      },
      unregisterVirtualModel: () => undefined,
    };
    await registerProfileAutoRouter(fakePi as never, {
      workspaceRoot: "/nonexistent-qdiv0-workspace",
      agentDir: "/nonexistent-qdiv0-agent",
      loadConfig: () => ({ config: undefined }),
    });
    expect(registered[0]?.provider).toBe("qdiv0");
    expect(registered[0]?.name).toContain("QDivZero");
  });
});

describe("the decider's image cap derives from the per-model catalog limit", () => {
  const clef2 = {
    id: "public:clef-2",
    api: "typesafe-system-one",
    inputLimits: { images: { maxPerRequest: 32 } },
  };
  const clefFlash = {
    id: "subscription:cloudflare/clef-flash",
    api: "typesafe-system-one",
    inputLimits: { images: { maxPerRequest: 4 } },
  };

  test("clef-2 answers 32 and clef-flash 4 (measured 2026-12-22)", () => {
    expect(deciderImageMaxPerRequest(clef2 as never)).toBe(32);
    expect(deciderImageMaxPerRequest(clefFlash as never)).toBe(4);
  });

  test("a decider with no declared limit answers undefined, never a guess", () => {
    expect(deciderImageMaxPerRequest(undefined)).toBeUndefined();
    expect(
      deciderImageMaxPerRequest({
        id: "public:other",
        api: "typesafe-system-one",
      } as never),
    ).toBeUndefined();
    expect(
      deciderImageMaxPerRequest({
        id: "public:zero",
        api: "typesafe-system-one",
        inputLimits: { images: { maxPerRequest: 0 } },
      } as never),
    ).toBeUndefined();
  });

  test("resolveDecider surfaces the model carrying its declared limit", () => {
    activateProfile(QDIV0);
    const registry = {
      findOfType: (type: string, provider: string, id: string) =>
        type === "classifier" && provider === "qdiv0" && id === "public:clef-2"
          ? clef2
          : undefined,
      getProviderAuthStatus: () => ({ configured: true }),
    };
    const resolved = resolveDecider(registry as never, routerConfig(), []);
    expect(resolved?.model.id).toBe("public:clef-2");
    expect(deciderImageMaxPerRequest(resolved?.model)).toBe(32);
  });
});
