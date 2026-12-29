/**
 * Persisted toggles for this package's runtime surfaces, stored in pi's agent
 * dir (`~/.pi/agent/<provider>-provider.json` from the profile) so toggle and threshold changes
 * survive across sessions.
 *
 * Media resolution order:
 *   1. Explicit media-gate env var (any value, including 0 — one-session override).
 *   2. Persisted toggle written by the provider's settings command.
 *   3. Default: enabled.
 *
 * Reasoning-only breaker threshold resolves with the same
 * precedence: explicit `<PREFIX>_REASONING_BREAKER_THRESHOLD` env var → persisted
 * `reasoningBreakerThreshold` → default passed by the caller (2).
 *
 * Feedback drafting model is persisted as `feedbackModel`:
 * `inherit` (session model) or a catalog id; unset means the profile's
 * default feedback model.
 */

import {
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { getAgentDir } from "./host-lazy.ts";

import { envFamilyName } from "./base-url.ts";
import { activeProfile, settingsKeyCandidates } from "./profile.ts";

/** Persisted-toggle state file inside pi's agent dir (from the active profile). */
export function stateFile(): string {
  return activeProfile().settingsFile;
}

/** Default feedback-drafting model: unlimited on the provider (issue #119). */
/** Default feedback-drafting model: the provider sets it via its profile. */
export const DEFAULT_FEEDBACK_MODEL = () =>
  activeProfile().defaults?.feedbackModel ?? "qwen4-35b-a3b";
/** Setting value meaning "use the session's current model". */
export const FEEDBACK_MODEL_INHERIT = "inherit";

export interface ProviderState {
  /** Persisted enablement of the native media tools. */
  mediaMcp?: boolean;
  /** Persisted reasoning-only breaker threshold (issue #73); 0 disables it. */
  reasoningBreakerThreshold?: number;
  /** Persisted feedback drafting model: a catalog id or "inherit" (issue #119). */
  feedbackModel?: string;
  /** Persisted admission mode (issue #123): off, shadow or enforce. */
  admissionMode?: string;
  /** Persisted enablement of the native GPU tools (issue #120). */
  gpuTools?: boolean;
  /** Persisted block of direct `<bin> gpu` shell invocations (issue #120). */
  gpuShellBlocked?: boolean;
  /**
   * The profile's historical key for the same setting (issue #41, deviation
   * 5): `<settingsFile-stem>GpuShellBlocked` (`nanGpuShellBlocked` on the nan
   * profile). Persisted under that identity; a file written by the vendor's
   * raw key is read here too.
   */
  nanGpuShellBlocked?: boolean;
}

export type BridgeKey = keyof ProviderState;

export type BridgeSource = "env" | "persisted" | "default";

async function stateFilePath(): Promise<string> {
  return join(await getAgentDir(), stateFile());
}

/**
 * Read-through cache for the persisted state (resource rule: the settings
 * file is read once per (mtimeMs, size) identity, not once per call).
 *
 * The previous implementation re-read and re-parsed the JSON file on every
 * `readState()` — one open+read+parse per POST in the admission layer and per
 * gated tool call in the shell guard. The cache is validated with one
 * `statSync` (mtimeMs + byte size): a value written through `writeState` is
 * visible immediately (the cache is replaced on write), and an external edit
 * — another pi session, a manual `settings` fix — changes the file identity
 * and forces a re-read on the next call. The only observable difference from
 * always reading is a cross-process edit that lands within the same
 * millisecond AND keeps the exact byte size; same-process writes always
 * invalidate synchronously.
 */
let cachedStatePath: string | undefined;
let cachedStateStamp = -1;
let cachedStateSize = -1;
let cachedState: ProviderState | undefined;

/** Test/refresh hook: forget the read-through cache. */
export function resetProviderStateCache(): void {
  cachedStatePath = undefined;
  cachedStateStamp = -1;
  cachedStateSize = -1;
  cachedState = undefined;
}

function fileStamp(path: string): { stamp: number; size: number } | undefined {
  try {
    const stats = statSync(path);
    return { stamp: stats.mtimeMs, size: stats.size };
  } catch {
    return undefined;
  }
}

/**
 * Read the persisted state. Never throws: a missing or corrupted file yields
 * an empty state (defaults apply).
 */
export async function readState(): Promise<ProviderState> {
  const path = await stateFilePath();
  const stamp = fileStamp(path);
  const fileExists = stamp !== undefined;
  if (!fileExists) {
    // A vanished or never-created file answers the default state. The cache
    // is recorded as empty-stamped so a stale file that reappears re-reads.
    cachedStatePath = path;
    cachedStateStamp = -1;
    cachedStateSize = -1;
    cachedState = {};
    return cachedState;
  }
  if (
    cachedState !== undefined &&
    cachedStatePath === path &&
    cachedStateStamp === stamp!.stamp &&
    cachedStateSize === stamp!.size
  ) {
    return cachedState;
  }
  let parsed: ProviderState = {};
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as ProviderState;
    if (typeof value === "object" && value !== null) parsed = value;
  } catch {
    parsed = {};
  }
  cachedStatePath = path;
  cachedStateStamp = stamp!.stamp;
  cachedStateSize = stamp!.size;
  cachedState = parsed;
  return parsed;
}

/** Persist a patch over the current state. Creates the agent dir if needed.
 *
 * The write is crash-consistent (issue #91): the merged document lands in a
 * temp file in the same directory and is then renamed over the live path —
 * `renameSync` is atomic on the same filesystem, so a crash mid-write tears
 * the temp file, never `the profile settings file` (whose fail-open `readState`
 * would otherwise re-enable tools the user disabled). The read-merge and
 * the fail-open read are untouched.
 */
export async function writeState(patch: Partial<ProviderState>): Promise<void> {
  const path = await stateFilePath();
  mkdirSync(join(path, ".."), { recursive: true });
  const merged = { ...(await readState()), ...patch };
  const text = `${JSON.stringify(merged, null, "\t")}\n`;
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, text);
  renameSync(temp, path);
  // Read-through: the rename changes the file identity, so seed the cache
  // with the merged document and the post-rename stat.
  const stamp = fileStamp(path);
  cachedStatePath = path;
  cachedStateStamp = stamp?.stamp ?? -1;
  cachedStateSize = stamp?.size ?? -1;
  cachedState = merged;
}

/** Persisted value for the media surface; `undefined` = not persisted (default applies). */
export async function readBridgeState(
  bridge: BridgeKey,
): Promise<boolean | undefined> {
  const value = (await readState())[bridge];
  return typeof value === "boolean" ? value : undefined;
}

export async function writeBridgeState(
  bridge: BridgeKey,
  enabled: boolean,
): Promise<void> {
  await writeState({ [bridge]: enabled });
}

/** Where the effective value comes from (for the provider menu status). */
export async function bridgeSource(
  bridge: BridgeKey,
  envExplicit: boolean,
): Promise<BridgeSource> {
  if (envExplicit) return "env";
  return (await readBridgeState(bridge)) !== undefined
    ? "persisted"
    : "default";
}

/** Effective value: explicit env → persisted → default. */
export async function resolveBridgeEnabled(
  bridge: BridgeKey,
  envExplicit: boolean,
  envTruthy: boolean,
  defaultValue: boolean,
): Promise<boolean> {
  if (envExplicit) return envTruthy;
  return (await readBridgeState(bridge)) ?? defaultValue;
}

/** Env var making the reasoning-only circuit-breaker threshold tunable (issue #73). */
export const REASONING_BREAKER_THRESHOLD_SUFFIX = "REASONING_BREAKER_THRESHOLD";

/** The env name: profile-historical name first. */
export function reasoningBreakerThresholdEnv(): string {
  return envFamilyName(REASONING_BREAKER_THRESHOLD_SUFFIX);
}

/**
 * Parse one threshold token: `0`/`off` disables the breaker, a positive integer
 * sets the consecutive-cut trip point. Anything else is invalid (`undefined`).
 */
function parseReasoningBreakerThresholdToken(raw: unknown): number | undefined {
  if (typeof raw === "number") {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : undefined;
  }
  if (typeof raw !== "string") return undefined;
  const value = raw.trim();
  if (value === "") return undefined;
  if (/^off$/i.test(value)) return 0;
  if (!/^\d+$/.test(value)) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

/**
 * Resolve the reasoning-only breaker threshold for one provider build.
 * Precedence: explicit env → persisted `reasoningBreakerThreshold` → default.
 * An explicitly set but invalid env value falls back to `defaultThreshold`
 * (never to persisted state); a blank/absent env falls through to persisted.
 */
export async function resolveReasoningBreakerThreshold(
  defaultThreshold: number,
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const envRaw = env[reasoningBreakerThresholdEnv()];
  if (typeof envRaw === "string" && envRaw.trim() !== "") {
    return parseReasoningBreakerThresholdToken(envRaw) ?? defaultThreshold;
  }
  const persisted = parseReasoningBreakerThresholdToken(
    (await readState()).reasoningBreakerThreshold,
  );
  return persisted ?? defaultThreshold;
}

/** Persisted feedback model setting; absent/blank means the default. */
export async function readFeedbackModelSetting(): Promise<string> {
  const value = (await readState()).feedbackModel;
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : DEFAULT_FEEDBACK_MODEL();
}

/** Persist the feedback model setting (catalog id or `inherit`). */
export async function writeFeedbackModelSetting(value: string): Promise<void> {
  await writeState({ feedbackModel: value });
}

/** Persisted admission mode setting; absent/blank means the default applies. */
export async function readAdmissionModeSetting(): Promise<string | undefined> {
  const value = (await readState()).admissionMode;
  return typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : undefined;
}

/** Persist the admission mode setting (off, shadow or enforce). */
export async function writeAdmissionModeSetting(value: string): Promise<void> {
  await writeState({ admissionMode: value });
}

/**
 * Persisted GPU shell-block setting; `undefined` means not persisted (default
 * allow). Reads the profile's declared key first (the historical identity the
 * vendor wrote by raw key), then the bare core name, so a file written by
 * either side is honoured (issue #41, deviation 5).
 */
export async function readGpuShellBlocked(): Promise<boolean | undefined> {
  const state = (await readState()) as Record<string, unknown>;
  for (const key of settingsKeyCandidates("gpuShellBlocked")) {
    const value = state[key];
    if (typeof value === "boolean") return value;
  }
  return undefined;
}

/** Persist the GPU shell-block setting under the profile's declared key (issue #41). */
export async function writeGpuShellBlocked(blocked: boolean): Promise<void> {
  const key = settingsKeyCandidates("gpuShellBlocked")[0]!;
  await writeState({ [key]: blocked } as Partial<ProviderState>);
}
