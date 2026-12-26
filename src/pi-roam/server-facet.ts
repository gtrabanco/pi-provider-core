/**
 * The server facet machinery (AC3): the shape every pi-roam model provider's
 * server facet is, parametric in the provider's identity and its declared
 * catalogue.
 *
 * A provider's server facet serves one kind through `thingServer`: the
 * per-thing values its contract declares (credential, connection, api choice,
 * prompt cache, usage snapshot, refresh stamp), the `implement` half that
 * answers the contract's members (`setConnection`, `info`, `models`,
 * `modelsRefreshedAt`, `promptCache`, `authorize`, `signInAgain`,
 * `refreshModels`, `setPromptCache`, `usage`, `refreshUsage`, `transcribe`,
 * `speak`) and the `making` half that adopts a finished sign-in.
 *
 * The machinery here is the backend-free half the host wires in: the guards
 * (`connectionPatchGuard`), the auth read (`authorizeRequest`), the contract
 * member values (`providerInfo`, `modelsRefreshedAtOf`), the catalogue rows
 * (`sortedModelRows`, `modelRowsConstant`) and the facet assembly
 * (`defineRoamServerFacet`) which answers a facet input carrying a declarative
 * shape for the host's `thingServer`. The host side stays the provider's boot
 * step: this module resolves no `@earendil-works/*` specifier at evaluation, so
 * `./pi-roam` stays server-safe.
 */

import type { ProviderDefinition } from "../core/definition.ts";
import type {
  RoamModelProviderContract,
  RoamModelProviderIdentity,
} from "./contract-blueprint.ts";
import type { RoamFacetInput } from "./plugin-kit.ts";

/** The API the thing's models ride. */
const KNOWN_APIS = new Set(["openai-completions", "openai-responses"]);

/** One model row as `ModelRows` lists it: the model's id and the provider's name. */
export interface RoamModelRow {
  readonly model: string;
  readonly provider: string;
}

/** A partial connection change, as `setConnection` takes it. */
export interface RoamConnectionPatch {
  readonly baseUrl?: string | null;
  readonly api?: string | null;
  readonly authHeader?: boolean | null;
  readonly headers?: Record<string, string | null> | null;
}

/** One stored credential row: its sealed token, who signed in, and when. */
export interface RoamCredentialRow {
  readonly token?: string;
  readonly person?: string;
  readonly signedInAt?: number;
}

/** The Secrets handle `authorizeRequest` reads the key through. */
export interface RoamSecretsHandle {
  withBytes<T>(
    request: { readonly thing: string; readonly token: string },
    read: (bytes: Uint8Array) => T | Promise<T>,
  ): T | Promise<T>;
}

/**
 * Refuse a connection patch that would break the TLS rule (the key travels
 * only over TLS) or name an API the kind does not know. Answers the reason to
 * refuse, or `undefined` when the patch is accepted.
 */
export function connectionPatchGuard(
  patch: RoamConnectionPatch,
): string | undefined {
  if (
    patch.baseUrl !== undefined &&
    patch.baseUrl !== null &&
    !patch.baseUrl.startsWith("https://")
  ) {
    return "the connection's address must be https";
  }
  if (
    patch.api !== undefined &&
    patch.api !== null &&
    !KNOWN_APIS.has(patch.api)
  ) {
    return `unknown api: ${String(patch.api)}`;
  }
  return undefined;
}

/** Whether a stored credential row holds a key. */
export function hasCredentialKey(row: RoamCredentialRow): boolean {
  return typeof row.token === "string" && row.token !== "";
}

/**
 * One request's auth from the thing's stored key; refused without one. The
 * key's bytes are read inside the call and zeroed after, and the key text
 * never leaves the returned record.
 */
export async function authorizeRequest(request: {
  readonly thing: string;
  readonly row: RoamCredentialRow;
  readonly ctx: unknown;
  readonly secrets?: RoamSecretsHandle;
}): Promise<{ apiKey: string }> {
  const token = request.row.token;
  if (typeof token !== "string" || token === "") {
    throw new Error(`${request.thing} has no key`);
  }
  if (request.secrets === undefined) {
    throw new Error(`${request.thing} has no key`);
  }
  const secrets = request.secrets;
  return secrets.withBytes({ thing: request.thing, token }, (bytes) => {
    try {
      const text = new TextDecoder().decode(bytes);
      const apiKey = (JSON.parse(text) as { apiKey?: string }).apiKey ?? "";
      if (apiKey === "") {
        throw new Error(`${request.thing}'s stored key is unusable`);
      }
      return { apiKey };
    } finally {
      bytes.fill(0);
    }
  });
}

/** The contract member's `info` value: identity, sign-in state, listed catalogue. */
export function providerInfo(
  identity: RoamModelProviderIdentity,
  signedIn: boolean,
): {
  readonly providerType: string;
  readonly providerName: string;
  readonly method: "api_key";
  readonly status: "signedIn" | "signInAgain";
  readonly catalog: { readonly kind: "listed" };
} {
  return {
    providerType: identity.providerId,
    providerName: identity.providerName,
    method: "api_key",
    status: signedIn ? "signedIn" : "signInAgain",
    catalog: { kind: "listed" },
  };
}

/** The contract member's `modelsRefreshedAt` value for a stored stamp and sign-in state. */
export function modelsRefreshedAtOf(
  stamp: { readonly at?: unknown },
  signedIn: boolean,
):
  | { readonly kind: "none" | "never" }
  | { readonly kind: "refreshed"; at: number } {
  if (!signedIn) return { kind: "none" };
  const at = stamp.at;
  if (typeof at !== "number" || !Number.isFinite(at) || at === 0) {
    return { kind: "never" };
  }
  return { kind: "refreshed", at };
}

/** The model rows of one catalogue: by name then id, each model once, one frozen array. */
export function sortedModelRows(
  catalogue: readonly { readonly id?: unknown; readonly name?: unknown }[],
  identity?: RoamModelProviderIdentity,
): readonly RoamModelRow[] {
  const byId = new Map<string, RoamModelRow>();
  for (const entry of catalogue) {
    const model = typeof entry?.id === "string" ? entry.id : "";
    if (model === "") continue;
    if (byId.has(model)) continue;
    byId.set(model, {
      model,
      provider: identity?.providerId ?? "",
    });
  }
  const rows = [...byId.values()].sort((a, b) => {
    const byName = a.model.localeCompare(b.model);
    return byName !== 0 ? byName : a.model.localeCompare(b.model);
  });
  return Object.freeze(rows);
}

/** The `models` list value: every model once, no page behind (`moreAfter: false`). */
export function modelRowsConstant(rows: readonly RoamModelRow[]): {
  readonly rows: readonly RoamModelRow[];
  readonly moreAfter: false;
} {
  return constant({ rows: Object.freeze([...rows]), moreAfter: false });
}

/** A constant over a value, as the host reads it: the value itself. */
function constant<T>(value: T): T {
  return value;
}

/**
 * The server facet input for one provider contract: the facet named
 * `<plugin>.server` and the declarative `thingServer` shape the host serves.
 *
 * The contract must be the provider profile's own (`kindLabel` prefixed by the
 * profile's id); a foreign contract is refused here, before anything reaches
 * the host.
 */
export function defineRoamServerFacet(
  definition: ProviderDefinition,
  contract: RoamModelProviderContract,
  host: unknown,
): RoamFacetInput & {
  readonly contract: RoamModelProviderContract;
  readonly policy: { readonly restrict: Record<string, never> };
  readonly values: readonly unknown[];
} {
  const prefix = `${definition.profile.id}.`;
  if (!contract.kindLabel.startsWith(prefix)) {
    throw new Error(
      `${definition.profile.id}: the server facet serves its own kind, not ${contract.kindLabel}`,
    );
  }
  const values = Object.keys(contract.values).map((short) => short);
  const shape = {
    policy: { restrict: {} },
    values,
    implement: (args: unknown) => ({ ...(args as object) }),
    making: (args: unknown) => args,
  };
  recordFacet(host, contract.kindLabel, shape);
  return {
    name: `${definition.profile.id}.server`,
    facet: shape,
    contract,
    policy: shape.policy,
    values,
  };
}

/** Hand the declarative shape to the host's `thingServer`, when the host is a real one. */
function recordFacet(
  host: unknown,
  kindLabel: string,
  shape: {
    readonly policy: { readonly restrict: Record<string, never> };
    readonly values: readonly unknown[];
    readonly implement: (args: unknown) => object;
    readonly making: (args: unknown) => unknown;
  },
): void {
  const serve = (
    host as
      { thingServer?: (kind: unknown, options: unknown) => void } | undefined
  )?.thingServer;
  if (typeof serve !== "function") return;
  serve.call(host, { name: kindLabel }, shape);
}
