/**
 * pi-provider-core — the common language for the provider packages.
 *
 * Namespaces (subpath exports):
 *   - "./core"     every host-agnostic module: defense chain, profile,
 *                  definition contract, evidence sidecars, gpu family.
 *   - "./pi"       pi coding-agent adapters (extension wiring, commands)
 *                  — dès que la primera capa provider lo consuma.
 *   - "./pi-roam"  pi-roam adapters (worker/request composition)
 *                  — dès que pi-roam-nan-provider lo consuma.
 *
 * The deliberate import rule for provider packages: a provider imports ONLY
 * "pi-provider-core" roots (never a pi/pi-ai subpath) and declares its own
 * identity (profile + catalog access) at extension load.
 */

import "./core/host-loader-registration.ts";

export * from "./core/index.ts";
