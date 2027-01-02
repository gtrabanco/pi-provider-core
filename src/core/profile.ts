/**
 * Provider runtime profile — the single parameter surface of the core.
 *
 * The core never hard-codes a provider: every env-var family, sidecar file
 * name, persisted-settings file and log tag resolves through the ACTIVE
 * profile, installed once by the provider package at extension load
 * (`activateProfile`). A module that reads env directly reads it through
 * `resolveEnv`, so both namespaces work:
 *
 *   - the provider's historical namespace (`NAN_API_KEY`, `QDIV0_API_KEY`,
 *     endless legacy value — never a breaking change), and
 *   - the core-generic namespace `PI_CORE_*` (`PI_CORE_API_KEY`), the shared
 *     knob that works identically on every provider built on the core.
 *
 * Precedence is provider-first, core-second: an operator who always used
 * `NAN_BASE_URL` keeps working, and a generic deployment can set one
 * `PI_CORE_BASE_URL` for whichever provider is active. Inside a family, a
 * provider alias beats the core name — it is the name the provider documents.
 *
 * The sidecar names keep their historical values per provider
 * (`nan-cache-anomalies.jsonl`) by deriving from `sidecarPrefix`; a provider
 * without history picks its id. Nothing about the on-disk contract changes
 * for existing installs.
 */

/** The generic core env namespace. Not definitive; aliasing keeps it cheap to rename. */
export const CORE_ENV_PREFIX = "PI_CORE";

/** Everything provider-specific the core reads. Built by `defineProfile`. */
export interface CoreProfile {
  /** Provider id registered in pi-ai/pi, e.g. "nan", "qdiv0". */
  readonly id: string;
  /** Display name, e.g. "NaN". */
  readonly name: string;
  /** Historical env prefix (no trailing underscore), e.g. "NAN", "QDIV0". */
  readonly envPrefix: string;
  /**
   * Extra env aliases consulted when the family has no `<envPrefix>_` name,
   * keyed by the family's suffix (e.g. `{ API_KEY: ["NAN_GPU_KEY"] }`).
   */
  readonly envAliases?: Readonly<Record<string, readonly string[]>>;
  /** Prefix for evidence sidecars in pi's agent dir, e.g. "nan". */
  readonly sidecarPrefix: string;
  /** Log tag used in warnings, e.g. "[pi-roam-nan-provider]". */
  readonly logTag: string;
  /** Persisted-settings file name in pi's agent dir, e.g. "nan-provider.json". */
  readonly settingsFile: string;
  /** Documented OpenAI-compatible base URL (the default of the BASE_URL family). */
  readonly defaultBaseUrl: string;
  /** The package this profile ships from; used in docs and debug reports. */
  readonly packageName: string;
  /**
   * The provider package's own version, e.g. "1.12.0". Reported in the
   * `X-Pi-Provider` header, in the debug report's `versions.provider` and in
   * `--report` feedback drafts. Trimmed; blank or unset uses the core version.
   */
  readonly packageVersion?: string;
  /**
   * Optional provider-declared image API id, e.g. "acme-images". When set
   * (trimmed, non-blank) `imageApiId()` returns it verbatim; otherwise the
   * historical `<id>-images` derivation applies.
   */
  readonly imagesApiId?: string;
  /** Gateway-specific wire signals the classifiers key on (measured facts). */
  readonly signals: CoreProfileSignals;
  /** Provider-chosen defaults for shared surfaces. */
  readonly defaults?: CoreProfileDefaults;
}

/** Defaults a provider may override on shared core surfaces. */
export interface CoreProfileDefaults {
  /** The unlimited feedback-drafting model id (unset: qwen4-35b-a3b). */
  readonly feedbackModel?: string;
  /** The GPU CLI binary name (unset: "nan"). */
  readonly gpuCliBin?: string;
}

/**
 * The measured gateway signals the core's classifiers key on, per provider.
 *
 * Every signal is optional and each one is a measurement of the provider's own
 * gateway: the core ships no vendor default, so a provider that has measured
 * nothing activates `signals: {}`. An absent signal is "sin medir" (unmeasured)
 * and deactivates its classifier — no fabricated sentinel is ever fed into a
 * match:
 *
 *   - `genericBadRequest` — the gateway's generic HTTP 400 body. Unmeasured,
 *     `isGenericBadRequest` answers false and the 400 overflow branch never
 *     rewrites (never `.includes("")`, which would match every error).
 *   - `coldCacheCeilingTokens` — the cold-cache ceiling in tokens. Unmeasured
 *     (absent, or a `0` profile value) `coldCacheCeilingTokens()` answers
 *     `Infinity`, so the 524 branch never fires; a positive
 *     `<family>_COLD_CACHE_CEILING_TOKENS` env value still wins.
 *   - `truncationMarker` — the top-level truncation marker key the gateway
 *     injects on cut streams. Unmeasured, `truncationMarker()` answers
 *     `undefined` and marker detection stays off (no invented key is read).
 *
 * An unmeasured signal never throws: only an empty string is rejected, loudly,
 * by `activateProfile`.
 */
export interface CoreProfileSignals {
  /** The gateway's generic HTTP 400 body (measured; unset = no 400 rewrite). */
  readonly genericBadRequest?: string;
  /** The cold-cache ceiling tokens (measured; 0 or unset = `Infinity`). */
  readonly coldCacheCeilingTokens?: number;
  /** The top-level truncation marker key (measured; unset = detection off). */
  readonly truncationMarker?: string;
}

/** The installed profile. Modules read it through `activeProfile()`. */
let ACTIVE: CoreProfile | undefined;

/** Signal names whose empty string would make a classifier match everything. */
const STRING_SIGNALS = ["genericBadRequest", "truncationMarker"] as const;

/**
 * Install the profile for this process. Providers call this at extension load.
 * An empty string is a measurement mistake, not an unmeasured signal, so it is
 * rejected here — at activation, never at first classifier use.
 */
export function activateProfile(profile: CoreProfile): void {
  for (const name of STRING_SIGNALS) {
    if (profile.signals[name] === "") {
      throw new Error(
        `[pi-provider-core] profile "${profile.id}" declares an empty ${name} signal: an empty string matches everything; omit the signal instead (sin medir = classifier off)`,
      );
    }
  }
  ACTIVE = Object.freeze(profile);
}

/** The active profile, or a loud error — reading env without one is a bug. */
export function activeProfile(): CoreProfile {
  if (!ACTIVE) {
    throw new Error(
      "[pi-provider-core] no provider profile active: call activateProfile() from the provider extension before any core module reads env or sidecars",
    );
  }
  return ACTIVE;
}

/** Test hook: forget the active profile. */
export function deactivateProfile(): void {
  ACTIVE = undefined;
}

/** First set env value among the candidates, or undefined. Empty strings count as unset. */
function firstEnv(names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Resolve one env family: `<envPrefix>_<SUFFIX>` (historical, wins) →
 * `envAliases[SUFFIX]` → documented bare-suffix aliases (see
 * `LEGACY_SUFFIX_ALIASES`) → `<CORE_ENV_PREFIX>_<SUFFIX>` (generic core knob).
 *
 * `resolveEnv("BASE_URL")` on the nan profile answers `NAN_BASE_URL`, then
 * `PI_CORE_BASE_URL`. For prefix families (the classifier's per-model
 * capacity vars answer `<PREFIX>_CAPACITY_<MODEL>`), use `resolveEnvPrefix`.
 */
export function resolveEnv(suffix: string): string | undefined {
  const profile = activeProfile();
  return firstEnv(familyNames(profile, suffix));
}

/**
 * Documented core aliases spelled as a bare suffix: the name the core read
 * before the family existed. They sit between a profile's own aliases and the
 * generic `PI_CORE_*` knob, so an operator who set the bare name keeps the
 * switch and a provider's prefix still wins. One entry per family, never a
 * provider literal.
 */
const LEGACY_SUFFIX_ALIASES: Readonly<Record<string, readonly string[]>> = {
  NO_ATTRIBUTION: ["NO_ATTRIBUTION"],
};

/**
 * Candidate-name cache: the profile is frozen at activation and new env-var
 * SUFFIXES arrive at most once per read family, so each (profile, suffix)
 * builds its candidate list once and reuses it. `envCandidates` keeps the
 * historical array-returning contract (a copy, so callers cannot mutate the
 * cache); tests reinstall profiles between cases, and the cache is keyed on
 * the frozen profile object, so activation swaps invalidate it naturally.
 */
const familyNameCache = new Map<CoreProfile, Map<string, readonly string[]>>();

function familyNames(profile: CoreProfile, suffix: string): readonly string[] {
  let perProfile = familyNameCache.get(profile);
  if (perProfile === undefined) {
    perProfile = new Map();
    familyNameCache.set(profile, perProfile);
  }
  const cached = perProfile.get(suffix);
  if (cached !== undefined) return cached;
  const built = [
    `${profile.envPrefix}_${suffix}`,
    ...(profile.envAliases?.[suffix] ?? []),
    ...(LEGACY_SUFFIX_ALIASES[suffix] ?? []),
    `${CORE_ENV_PREFIX}_${suffix}`,
  ];
  perProfile.set(suffix, built);
  return built;
}

/** The candidate env names of a family, in resolution order. */
function familyCandidates(suffix: string): readonly string[] {
  return familyNames(activeProfile(), suffix);
}

/**
 * Resolve a prefix family: `<PREFIX>_<PREFIXFAMILY><KEY>` → alias → core.
 * Falling back only within the same key — a partial-prefix match never wins.
 */
export function resolveEnvPrefix(
  prefixFamily: string,
  key: string,
): string | undefined {
  const profile = activeProfile();
  const candidates = [
    `${profile.envPrefix}_${prefixFamily}${key}`,
    `${CORE_ENV_PREFIX}_${prefixFamily}${key}`,
  ];
  for (const [aliasSuffix, aliases] of Object.entries(
    profile.envAliases ?? {},
  )) {
    if (!aliasSuffix.startsWith(prefixFamily)) continue;
    for (const alias of aliases) candidates.push(`${alias}${key}`);
  }
  return firstEnv(candidates);
}

/** Like `resolveEnv` but answers the candidate names, for docs and gates. */
export function envCandidates(suffix: string): readonly string[] {
  return familyCandidates(suffix);
}

/** True when the family's value matches a truthy token ("1", "true", "on", "yes"). */
export function resolveEnvFlag(suffix: string, fallback: boolean): boolean {
  const raw = resolveEnv(suffix);
  if (raw === undefined) return fallback;
  const normalized = raw.trim().toLowerCase();
  if (["1", "true", "on", "yes"].includes(normalized)) return true;
  if (["0", "false", "off", "no"].includes(normalized)) return false;
  return fallback;
}

/** Sidecar file name in pi's agent dir: `<sidecarPrefix>-<name>.jsonl`. */
export function sidecarFile(name: string): string {
  return `${activeProfile().sidecarPrefix}-${name}.jsonl`;
}

/**
 * The persisted settings key for a logical core setting.
 *
 * A profile that keeps a pre-sweep settings file declares that identity: the
 * historical key is `<settingsFile stem minus "-provider">GpuShellBlocked`
 * (`nan-provider.json` → `nanGpuShellBlocked`, issue #41 deviation 5), so a user
 * who blocked the GPU shell before the core adoption stays blocked. A profile
 * without that historical settings file (the generic core profile) keeps the
 * bare `gpuShellBlocked` name.
 */
export function settingsKey(name: "gpuShellBlocked"): string {
  const stem = activeProfile().settingsFile.replace(/\.json$/i, "");
  const declared = /^([a-z0-9][a-z0-9_-]*)-provider$/i.exec(stem);
  if (declared === null) return name;
  return `${declared[1]!.replace(/[^a-z0-9]+/gi, "_")}GpuShellBlocked`;
}

/** Every key a persisted setting is read from: the declared identity, then the core name. */
export function settingsKeyCandidates(name: "gpuShellBlocked"): string[] {
  const declared = settingsKey(name);
  return declared === name ? [name] : [declared, name];
}
