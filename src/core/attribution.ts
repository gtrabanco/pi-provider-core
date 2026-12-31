/**
 * Provider attribution: an identity header on every outgoing request that
 * says this package (and its exact version) is serving the models.
 *
 * pi-ai merges `model.headers` over its own identity headers in
 * `createClient` (`{ ...getIdentityHeaders(model, identity), ...model.headers }`,
 * the same shape since pi-ai 0.99.1), so attaching the header to every model
 * entry — generated catalog, live merge, unknown-id placeholders, the
 * stale-catalog overlay and image models — reaches
 * the gateway on every supported host without touching the request payload
 * or pi's own `User-Agent`.
 *
 * The header is additive: a dedicated `X-Pi-Provider` value, never a rewrite
 * of headers pi-ai or the host already sends. If the package version cannot
 * be resolved (e.g. a virtual-module bundle with no readable package.json),
 * the header is simply omitted — attribution must never break a request.
 *
 * PRIVACY GATE: the header identifies this package, so it can be turned off.
 * The extension entrypoint wires {@link configureProviderAttribution} to
 * {@link resolveProviderAttributionEnabled}: the profile's opt-out family
 * (historical `<PREFIX>_NO_ATTRIBUTION`, then the bare `NO_ATTRIBUTION` alias,
 * then `PI_CORE_NO_ATTRIBUTION`) disables it, and so does pi's
 * `enableInstallTelemetry: false` on hosts that still have
 * that setting (pi <= 1.6). pi 1.7 removed telemetry altogether — the setting,
 * `PI_TELEMETRY` and the install report are gone, and `getClientIdentity()`
 * always sends pi's own attribution — so there the header is on unless the
 * environment opts out. The gate is evaluated on every read, so toggling it
 * mid-session takes effect on the next request without a restart.
 * Uncancellable-by-settings callers (direct library use of
 * `createNanCompatibleProvider` without the extension entrypoint) get the
 * enabled default; if the gate itself throws, attribution falls back to
 * enabled.
 */

import { readFileSync } from "node:fs";
import { activeProfile, envCandidates } from "./profile.ts";

/** Header added to every model registered by this package's providers. */
export const PROVIDER_ATTRIBUTION_HEADER = "X-Pi-Provider";

/**
 * Environment variable that turns the attribution header off: any of `1`,
 * `true`, `yes`, `on` (case-insensitive). Empty or absent leaves it on.
 */
export const PROVIDER_ATTRIBUTION_OPTOUT_SUFFIX = "NO_ATTRIBUTION";

/** Package identity used as the header value prefix (npm scope without the `@`). */
/**
 * Package identity used as the header value prefix: the active profile's
 * package name with any leading npm scope glyph (`@`) removed — the published
 * header format is `gtrabanco/pi-nan-provider@<version>`.
 */
const PACKAGE_IDENTITY = () => activeProfile().packageName.replace(/^@/, "");

const ATTRIBUTION_CACHE_KEY = Symbol.for(
  "gtrabanco.pi-provider-core.attribution",
);

interface AttributionCache {
  value?: string;
  resolved: boolean;
  /** Profile the value was derived for; a profile switch re-derives. */
  profile?: unknown;
}

/** Cache on globalThis so multi-load (extension + tests + host) resolves once. */
function cache(): AttributionCache {
  const store = globalThis as typeof globalThis & Record<symbol, unknown>;
  if (!store[ATTRIBUTION_CACHE_KEY])
    store[ATTRIBUTION_CACHE_KEY] = { resolved: false };
  return store[ATTRIBUTION_CACHE_KEY] as AttributionCache;
}

/**
 * The attribution header value: ``${PACKAGE_IDENTITY()}@`<version>`, or
 * `undefined` when this package's version cannot be read (header omitted).
 */
export function providerAttributionHeaderValue(): string | undefined {
  const state = cache();
  const profile = activeProfile();
  if (state.resolved && state.profile === profile) return state.value;
  state.resolved = true;
  state.profile = profile;
  state.value = undefined;
  if (
    typeof profile.packageVersion === "string" &&
    profile.packageVersion.length > 0
  ) {
    state.value = `${PACKAGE_IDENTITY()}@${profile.packageVersion}`;
    return state.value;
  }
  try {
    const pkg = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf-8"),
    ) as { version?: unknown };
    if (typeof pkg.version === "string" && pkg.version.length > 0) {
      state.value = `${PACKAGE_IDENTITY()}@${pkg.version}`;
    }
  } catch {
    // Unreadable package.json (virtual-module bundle, atypical loader):
    // attribution is best-effort — omit the header, never fail a request.
  }
  return state.value;
}

type AttributionGate = () => boolean;

let gate: AttributionGate = () => true;

/**
 * Read the current enablement. Overridable via {@link configureProviderAttribution};
 * the default (no gate configured) is enabled. A throwing gate — e.g. a host
 * without `getSettings()` — falls back to enabled (pi's shipped default).
 */
export function providerAttributionEnabled(): boolean {
  try {
    return gate();
  } catch {
    return true;
  }
}

/**
 * Install the enablement gate. The extension entrypoint passes a closure over
 * `pi.getSettings()`, evaluated FRESH on every call so a mid-session change
 * applies on the next request.
 */
export function configureProviderAttribution(isEnabled: AttributionGate): void {
  gate = isEnabled;
}

/**
 * True when the environment opts out of the attribution header. The candidate
 * names are the active profile's env family: `<PREFIX>_NO_ATTRIBUTION` (wins),
 * documented profile aliases, the bare `NO_ATTRIBUTION` legacy suffix, then
 * `PI_CORE_NO_ATTRIBUTION`. The first present name decides, so an explicit
 * `0` on the historical name beats a `1` on the generic knob.
 */
export function providerAttributionOptedOut(
  env: Record<string, string | undefined> = process.env,
): boolean {
  for (const name of envCandidates(PROVIDER_ATTRIBUTION_OPTOUT_SUFFIX)) {
    const raw = env[name];
    if (typeof raw !== "string" || raw.trim().length === 0) continue;
    return /^(1|true|yes|on)$/i.test(raw.trim());
  }
  return false;
}

/**
 * Resolve the gate for this host: the package opt-out first, then pi's legacy
 * install-telemetry setting (pi 1.4-1.6). A host that reports neither — pi 1.7
 * removed the setting together with its telemetry endpoints — keeps the header
 * on, the same choice pi makes for its own client identity.
 */
export function resolveProviderAttributionEnabled(
  settings: unknown,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (providerAttributionOptedOut(env)) return false;
  if (settings && typeof settings === "object") {
    const legacy = (settings as { enableInstallTelemetry?: unknown })
      .enableInstallTelemetry;
    if (legacy === false) return false;
  }
  return true;
}

/**
 * Attach the attribution header to a model (or any object carrying
 * `headers`), preserving existing headers. Returns the same object when the
 * version is unavailable or the privacy gate is disabled. Our own header wins
 * over any pre-existing value.
 */
export function withProviderAttribution<
  T extends { headers?: Record<string, string> },
>(model: T): T {
  const value = providerAttributionEnabled()
    ? providerAttributionHeaderValue()
    : undefined;
  if (!value) return model;
  return {
    ...model,
    headers: { ...model.headers, [PROVIDER_ATTRIBUTION_HEADER]: value },
  } as T;
}

/**
 * Remove the attribution header from a model that already carries it (factory-
 * time entries baked the header when the gate was enabled). Used on read paths
 * so a mid-session gate flip takes effect without rebuilding the catalog.
 */
export function stripProviderAttribution<
  T extends { headers?: Record<string, string> },
>(model: T): T {
  if (!model.headers || !(PROVIDER_ATTRIBUTION_HEADER in model.headers))
    return model;
  const { [PROVIDER_ATTRIBUTION_HEADER]: _drop, ...rest } = model.headers;
  return { ...model, headers: rest } as T;
}
