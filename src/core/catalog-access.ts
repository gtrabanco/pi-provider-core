/**
 * The one import surface for a provider's generated-model data. The provider
 * package installs the typed rows (generatedModels + liveCapabilities
 * accessors) through setCatalogAccess at extension load; the factory reads
 * them here. Keeps the core free of generated snapshots.
 */

import type { CatalogAdapter } from "./catalog-registry.ts";
import { registerAccessResolver } from "./catalog-registry.ts";

export type { GeneratedModelEntry } from "./catalog-entry.ts";
import type { GeneratedModelEntry } from "./catalog-entry.ts";

/** What the provider installs beyond the CatalogAdapter. */
export interface CatalogAccess extends CatalogAdapter {
  /** The generated chat catalog snapshot (id → entry). */
  generatedModels: readonly GeneratedModelEntry[];
  /** Live capability rows per id, as measured by fetch-models refreshes. */
  liveCapabilities?: ReadonlyMap<string, unknown>;
  /** Measured pins applied over the generated entry (provider-owned). */
  measuredPins?: ReadonlyMap<string, unknown>;
}

let ACCESS: CatalogAccess | undefined;

// The registry passthroughs resolve adapter → access (unit 04 D1): they need
// to see the installed access without importing this module at runtime.
registerAccessResolver(() => ACCESS);

/** Install (provider package, extension load). */
export function setCatalogAccess(access: CatalogAccess): void {
  ACCESS = Object.freeze(access);
}

/** Test hook. */
export function clearCatalogAccess(): void {
  ACCESS = undefined;
}

/** The installed access (loud when absent — a provider must install it). */
export function catalogRegistry(): CatalogAccess {
  if (!ACCESS) {
    throw new Error(
      "[pi-provider-core] no catalog access installed: call setCatalogAccess() from the provider package",
    );
  }
  return ACCESS;
}

/** The generated catalog snapshot. */
export function generatedModels(): readonly GeneratedModelEntry[] {
  return catalogRegistry().generatedModels;
}

/**
 * The non-chat table when a provider installed one, `{}` when none is
 * installed. The lenient twin of `NON_CHAT_MODEL_IDS()`: a read path that must
 * work without a catalog (the served-set composer) consults it instead of the
 * loud accessor, so compose never throws for a missing install and acts on the
 * table it was given.
 */
export function installedNonChatModelIds(): Readonly<Record<string, string>> {
  const fromAccess = ACCESS?.nonChatModelIds;
  if (typeof fromAccess === "function") return fromAccess();
  if (fromAccess && typeof fromAccess === "object") return fromAccess;
  return {};
}
