/**
 * AC1 — the provider-definition wire-up kit.
 *
 * `defineRoamProviderPlugin(profile, definition)` turns one `ProviderDefinition`
 * into the pi-roam names a plugin declares: its `plugin()` identity
 * (`<name>.<short>` for every thing it owns) and the three facet inputs the
 * provider composes from (kind, server facet, worker facet). `validateDefinition`
 * runs at wire-up time, so a broken definition fails loudly where it is built
 * rather than at first request.
 *
 * RED-first: this suite fails against a tree with no wire-up module.
 */

import { describe, expect, test } from "bun:test";
import {
  activeProfile,
  validateDefinition,
  type CoreProfile,
  type ProviderDefinition,
} from "../src/core/index.ts";
import { defineRoamProviderPlugin } from "../src/pi-roam/index.ts";

const acmeProfile: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  defaultBaseUrl: "https://api.acme.test/v1",
  packageName: "@acme/pi-provider",
  signals: {},
};

function acmeDefinition(
  overrides: Partial<ProviderDefinition> = {},
): ProviderDefinition {
  return {
    profile: acmeProfile,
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

describe("defineRoamProviderPlugin (AC1)", () => {
  test("produces the plugin identity from the declared profile", () => {
    const kit = defineRoamProviderPlugin(acmeProfile, acmeDefinition());
    expect(kit.plugin.name).toBe("acme");
    expect(kit.plugin.id("model-provider")).toBe("acme.model-provider");
    expect(kit.plugin.id("models")).toBe("acme.models");

    const thing = kit.plugin.thing("model-provider", {
      version: 1,
      states: {},
      methods: {},
      events: {},
      ticks: {},
    } as never);
    expect(thing.name).toBe("acme.model-provider");

    const value = kit.plugin.thingValue(thing, "credential", {
      schema: null as never,
      fallback: null as never,
    } as never);
    expect(value.name).toBe("acme.model-provider.credential");
  });

  test("the three facet inputs are named after the plugin's own short names", () => {
    const kit = defineRoamProviderPlugin(acmeProfile, acmeDefinition());
    expect(kit.names.kind).toBe("acme.model-provider");
    expect(kit.names.server).toBe("acme.server");
    expect(kit.names.worker).toBe("acme.worker");
    expect(kit.server.facet).toBeDefined();
    expect(kit.worker.facet).toBeDefined();
  });

  test("carries the definition through as the single integration surface", () => {
    const definition = acmeDefinition();
    const kit = defineRoamProviderPlugin(acmeProfile, definition);
    expect(kit.definition).toBe(definition);
    expect(kit.profile).toBe(acmeProfile);
  });

  test("validateDefinition runs at wire-up time and reports the broken fields", () => {
    const broken = acmeDefinition({ apiKeyEnvSuffix: "" });
    expect(validateDefinition(broken)).toEqual([
      "apiKeyEnvSuffix must be a non-empty string",
    ]);
    expect(() => defineRoamProviderPlugin(acmeProfile, broken)).toThrow(
      /apiKeyEnvSuffix must be a non-empty string/,
    );
  });

  test("a definition naming another profile is refused", () => {
    const other: CoreProfile = { ...acmeProfile, id: "other" };
    expect(() =>
      defineRoamProviderPlugin(
        acmeProfile,
        acmeDefinition({
          profile: other,
        }),
      ),
    ).toThrow(/profile/);
  });

  test("a capability-less definition is accepted", () => {
    const kit = defineRoamProviderPlugin(
      acmeProfile,
      acmeDefinition({ capabilities: undefined }),
    );
    expect(kit.names.kind).toBe("acme.model-provider");
  });

  test("wiring installs the definition's profile as the active profile", () => {
    defineRoamProviderPlugin(acmeProfile, acmeDefinition());
    expect(activeProfile().id).toBe("acme");
  });
});
