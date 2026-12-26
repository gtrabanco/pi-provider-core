/**
 * The worker facet machinery (AC4): what a pi-roam provider's worker facet
 * declares — the request code its models ride, the prompt sections it teaches
 * the agent, the harness part that carries them — over its own definition.
 *
 * Nothing here knows a provider: the words, the tools and the APIs are the
 * caller's, the composition is the core's. The request composition mounts the
 * shared defense chain in `sinkMode: "none"`: a session worker has no agent
 * dir to spill evidence into (the server owns the credentials, the worker
 * holds one request's auth in memory).
 *
 * This module imports only the core's chain (its api type comes from the
 * chain's own options, so no host surface resolves at module evaluation —
 * `./pi-roam` stays server-safe: a host-free tree, or jiti without a mounted
 * pi host, can import it).
 */

import { composeDefenseChain } from "../core/defense-chain.ts";
import type { DefenseChainOptions } from "../core/defense-chain.ts";
import type { ProviderDefinition } from "../core/definition.ts";
import type { RoamFacetInput } from "./plugin-kit.ts";

/** The api the chain wraps: whatever `composeDefenseChain` takes. */
type ComposedApi = Parameters<typeof composeDefenseChain>[0];

/**
 * The worker's request composition: the core's defense chain over one
 * streaming api, mounted with no evidence sink.
 *
 * The chain's own options are the caller's (a provider that measured its
 * gateway's signals passes the size guard's pass-throughs); the sink mode is
 * not: a worker mounts no agent-dir sidecar, and passing `sinkMode` here is
 * how a provider would spill one, so this composition decides it.
 */
export function requestComposition(
  api: ComposedApi,
  options: Omit<DefenseChainOptions, "sinkMode"> = {},
): ComposedApi {
  return composeDefenseChain(api, { ...options, sinkMode: "none" });
}

/** One prompt section a worker facet declares: its key and its per-request text. */
export interface WorkerPromptSection {
  readonly key: string;
  /** The section's text for this request; `undefined` leaves it out. */
  render: () => string | undefined | Promise<string | undefined>;
}

/**
 * The harness part a worker facet answers from the declarations it was given:
 * `thingHarness(self, kind, part)` calls the part with the held things and the
 * session's objects and installs what it answers. Only what the provider
 * declared reaches it — no shared boilerplate, no empty fields — so a part
 * with no tools stays a prompt-only part.
 */
export interface WorkerHarnessPart {
  readonly prompt?: readonly WorkerPromptSection[];
  readonly tools?: readonly unknown[];
  readonly description?: string;
}

/** The declarations a worker facet contributes. */
export interface WorkerHarnessDeclarations {
  readonly prompt?: readonly WorkerPromptSection[];
  readonly tools?: readonly unknown[];
  readonly description?: string;
}

/** The worker declarations a provider may carry on its definition. */
export type RoamWorkerDeclarations = WorkerHarnessDeclarations;

/**
 * Answer the harness part from a facet's declarations. The part carries the
 * declared sections in order, the declared tools beside them, and the
 * namespace's one line when the provider gave one.
 */
export function workerHarnessPart(
  declarations: WorkerHarnessDeclarations,
): WorkerHarnessPart {
  return {
    ...(declarations.prompt !== undefined
      ? { prompt: declarations.prompt }
      : {}),
    ...(declarations.tools !== undefined ? { tools: declarations.tools } : {}),
    ...(declarations.description !== undefined
      ? { description: declarations.description }
      : {}),
  };
}

/**
 * The worker facet input for one provider definition: its declared name plus
 * the facet the provider's runtime fills in.
 *
 * The name is the wire-up kit's own (`<plugin>.worker`), so a provider that
 * declares both the kit and this facet names one worker, not two. The facet
 * answers the harness part the declarations produce; the declarations stay on
 * the facet so a runtime that needs them before the part is called reads them
 * instead of rebuilding a parallel list.
 */
export function defineRoamWorkerFacet(
  definition: ProviderDefinition,
): RoamFacetInput & { readonly declarations: RoamWorkerDeclarations } {
  const declarations: RoamWorkerDeclarations =
    (definition as { readonly worker?: RoamWorkerDeclarations }).worker ?? {};
  return {
    name: `${definition.profile.id}.worker`,
    facet: { harness: () => workerHarnessPart(declarations), declarations },
    declarations,
  };
}
