/**
 * The provider-definition wire-up (AC1): one `ProviderDefinition` + its
 * profile become the plugin names a pi-roam provider declares.
 *
 * `defineRoamProviderPlugin(profile, definition)` validates the definition at
 * wire-up time — a broken definition fails where it is built, not at first
 * request — installs the profile as this process's active profile, and answers
 * the kit a provider composes from: the plugin identity maker (`plugin()`,
 * `<name>.<short>` for every name the plugin owns) and the three facet inputs
 * (kind, server, worker) named after that identity.
 *
 * The kit carries the definition as the single integration surface; the facet
 * machinery consumes it rather than a parallel per-provider config.
 */

import {
  validateDefinition,
  type ProviderDefinition,
} from "../core/definition.ts";
import { activateProfile, type CoreProfile } from "../core/profile.ts";

/**
 * The plugin identity maker, structurally typed against pi-roam's `Plugin<P>`
 * so this module resolves no `@earendil-works/*` specifier at evaluation (the
 * u03 lazy-host shield; `./pi-roam` stays server-safe). The concrete maker
 * arrives injected by the provider's pi-roam runtime.
 */
export interface RoamPluginIdentity {
  readonly name: string;
  /** `<plugin>.<short>`, the name every declaration below carries. */
  id<const S extends string>(short: S): `${string}.${S}`;
  /** A kind: the things layer's contract, named `<plugin>.<short>`. */
  thing<const S extends string>(
    short: S,
    declaration: unknown,
  ): { readonly name: string };
  /** A value per thing of one of the plugin's own kinds. */
  thingValue<T>(
    kind: unknown,
    short: string,
    options: unknown,
  ): { readonly name: string } & T;
}

/** How the provider's runtime supplies `plugin()` to the wire-up kit. */
export type RoamPluginMaker = (name: string) => RoamPluginIdentity;

/** One facet input: its declared name plus the facet it contributes. */
export interface RoamFacetInput {
  readonly name: string;
  readonly facet: unknown;
}

/** The kit a provider composes from: identity, facets, the surface itself. */
export interface RoamProviderPluginKit {
  readonly profile: CoreProfile;
  readonly definition: ProviderDefinition;
  readonly names: {
    /** The kind contract's name: `<plugin>.model-provider`. */
    readonly kind: string;
    /** The server facet's name: `<plugin>.server`. */
    readonly server: string;
    /** The worker facet's name: `<plugin>.worker`. */
    readonly worker: string;
    /** The images facet's name: `<plugin>.images`. */
    readonly images: string;
  };
  readonly plugin: RoamPluginIdentity;
  readonly kind: RoamFacetInput;
  readonly server: RoamFacetInput;
  readonly worker: RoamFacetInput;
  readonly images: RoamFacetInput;
}

/**
 * The `plugin()` maker lookup. pi-roam's `/v1` is an optional peer, so the
 * maker is resolved lazily and only when the kit is asked for it: importing
 * `./pi-roam` in a host-free tree must resolve nothing.
 */
export async function roamPluginMaker(
  name: string,
): Promise<RoamPluginIdentity> {
  const v1 = (await import("@earendil-works/pi-roam/v1")) as {
    plugin(name: string): RoamPluginIdentity;
  };
  return v1.plugin(name);
}

/**
 * Wire one provider definition into a pi-roam plugin kit.
 *
 * Throws when the definition is invalid (carrying the validator's own message)
 * or when it names another profile than the one being wired: a kit whose
 * profile and definition disagree would declare half a plugin under the wrong
 * identity.
 *
 * `makePlugin` defaults to a structural maker (`<name>.<short>` names, no
 * pi-roam runtime touched), so a server-safe caller gets the identity names
 * without resolving the optional peer; a provider's pi-roam runtime passes the
 * real `plugin()` from `roamPluginMaker(name)`.
 */
export function defineRoamProviderPlugin(
  profile: CoreProfile,
  definition: ProviderDefinition,
  makePlugin: RoamPluginMaker = structuralPluginMaker,
): RoamProviderPluginKit {
  const errors = validateDefinition(definition);
  if (errors.length > 0) {
    throw new Error(
      `[pi-provider-core] invalid provider definition: ${errors.join("; ")}`,
    );
  }
  if (definition.profile.id !== profile.id) {
    throw new Error(
      `[pi-provider-core] definition profile "${definition.profile.id}" does not match the wired profile "${profile.id}"`,
    );
  }
  activateProfile(profile);
  const plugin = makePlugin(profile.id);
  const names = {
    kind: plugin.id("model-provider"),
    server: plugin.id("server"),
    worker: plugin.id("worker"),
    images: plugin.id("images"),
  };
  return {
    profile,
    definition,
    names,
    plugin,
    kind: facetInput(names.kind),
    server: facetInput(names.server),
    worker: facetInput(names.worker),
    images: facetInput(names.images),
  };
}

/**
 * The minimal maker the wire-up uses when no runtime injects one: every name
 * it declares is `<plugin>.<short>`, and the two declaration kinds answer
 * their own name (`<plugin>.<short>` for a kind, thing and value alike). This
 * mirrors pi-roam's naming rule (`plugin()` names every declaration
 * `<plugin>.<short>`) without importing the things layer.
 */
function structuralPluginMaker(pluginId: string): RoamPluginIdentity {
  const named = (short: string) => ({ name: `${pluginId}.${short}` });
  return {
    name: pluginId,
    id: (short) => `${pluginId}.${short}` as `${string}.${typeof short}`,
    thing: (short) => named(short),
    // A value's owner is named after its kind: `<kind name>.<short>`.
    thingValue: (kind, short) => {
      const owner = (kind as { readonly name?: unknown } | undefined)?.name;
      const ownerName = typeof owner === "string" ? owner : pluginId;
      return { name: `${ownerName}.${short}` } as never;
    },
  };
}

/** A facet input the wire-up names; the facet modules fill the facet in. */
function facetInput(name: string): RoamFacetInput {
  return { name, facet: { name } };
}
