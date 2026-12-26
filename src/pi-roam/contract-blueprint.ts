/**
 * The model-provider kind contract blueprint (AC2): the backend-free half of
 * a pi-roam provider kind, parametric in the provider's identity.
 *
 * A provider declares one kind implementing `ModelProvider` — its connection,
 * its credential, its usage snapshot and the methods Manage drives. Everything
 * in that declaration is machinery except three strings and the provider's
 * catalogue: the identity this blueprint takes (`providerId`, `providerName`,
 * `kindLabel`) is the provider's, the rest is built here once.
 *
 * `defineModelProviderContract(identity)` answers the declaration
 * `plugin().thing(kindLabel, declaration)` takes, the per-thing values the
 * server facet serves (`credential`, `connection`, `api`, `promptCache`,
 * `usage`, `refresh`), and the identity back. The declaration is a plain data
 * record: the values are declared by the runtime's `plugin()` (a host-facing
 * step the provider's plugin entry performs), so this blueprint stays
 * import-clean in a host-free tree.
 */

import { connectionPatch, usageSnapshotSchema } from "./contract-schemas.ts";

/** The identity a provider passes in; the only provider-shaped input. */
export interface RoamModelProviderIdentity {
  /** The provider's stable id: `acme` (used in names, never in prose). */
  readonly providerId: string;
  /** The name people read in Manage: `Acme`. */
  readonly providerName: string;
  /** The kind's declared name: `<plugin>.model-provider`. */
  readonly kindLabel: string;
}

/** One per-thing value the server facet serves for the kind. */
export interface RoamProviderValueSpec {
  /** The value's short name: `credential`, `connection`, `api`, … */
  readonly short: string;
  /** Its stored shape: the `thingValue` schema the runtime declares. */
  readonly schema:
    "credential" | "connection" | "api" | "promptCache" | "usage" | "refresh";
}

/** The methods the kind's `ModelProvider` interface asks a server to implement. */
export const MODEL_PROVIDER_METHODS = [
  "setConnection",
  "refreshUsage",
  "transcribe",
  "speak",
] as const;

/** The state members the kind declares beyond the interface's own. */
export const MODEL_PROVIDER_STATE = [
  "baseUrl",
  "api",
  "authHeader",
  "usage",
] as const;

/** The per-thing values the server facet serves, in declaration order. */
export const MODEL_PROVIDER_VALUES: readonly RoamProviderValueSpec[] = [
  { short: "credential", schema: "credential" },
  { short: "connection", schema: "connection" },
  { short: "api", schema: "api" },
  { short: "promptCache", schema: "promptCache" },
  { short: "usage", schema: "usage" },
  { short: "refresh", schema: "refresh" },
] as const;

/** The declaration `plugin().thing(kindLabel, declaration)` takes. */
export interface RoamModelProviderDeclaration {
  readonly implements: "ModelProvider";
  readonly version: 1;
  readonly state: {
    readonly baseUrl: unknown;
    readonly api: unknown;
    readonly authHeader: unknown;
    readonly usage: unknown;
  };
  readonly methods: {
    readonly setConnection: unknown;
    readonly refreshUsage: unknown;
    readonly transcribe: unknown;
    readonly speak: unknown;
  };
}

/** What `defineModelProviderContract` answers. */
export interface RoamModelProviderContract {
  readonly identity: RoamModelProviderIdentity;
  /** `<plugin>.model-provider`: the kind's declared name. */
  readonly kindLabel: string;
  /** The declaration for `plugin().thing(kindLabel, declaration)`. */
  readonly declaration: RoamModelProviderDeclaration;
  /** The per-thing values the server facet serves, by short name. */
  readonly values: Readonly<Record<string, RoamProviderValueSpec>>;
  /** The schema builders: the connection patch and the usage snapshot. */
  readonly schemas: {
    readonly connectionPatch: () => Promise<unknown>;
    readonly usageSnapshotSchema: () => Promise<unknown>;
  };
}

/**
 * Build the model-provider kind contract for one provider identity.
 *
 * The identity is echoed back untouched (so a caller can assert the contract
 * it got is the provider's own), the declaration carries the state and method
 * members a `ModelProvider` implementation declares, and `values` indexes the
 * per-thing value specs by their short name.
 */
export function defineModelProviderContract(
  identity: RoamModelProviderIdentity,
): RoamModelProviderContract {
  const values: Record<string, RoamProviderValueSpec> = {};
  for (const spec of MODEL_PROVIDER_VALUES) values[spec.short] = spec;
  return {
    identity,
    kindLabel: identity.kindLabel,
    declaration: {
      implements: "ModelProvider",
      version: 1,
      state: {
        baseUrl: null,
        api: null,
        authHeader: null,
        usage: null,
      },
      methods: {
        setConnection: null,
        refreshUsage: null,
        transcribe: null,
        speak: null,
      },
    },
    values,
    schemas: {
      connectionPatch,
      usageSnapshotSchema,
    },
  };
}
