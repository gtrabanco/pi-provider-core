/**
 * Lazy host resolution (#14, unit 03-dependencias-host).
 *
 * The peer packages (`@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`)
 * stay declared as optional peers, which is only honest when no module resolves
 * them at module evaluation. Importing the package must be host-free: the host
 * specifier resolves inside a function call, never at import time, so a
 * consumer without mounted peers can load the package and call the parts that
 * do not need a host.
 *
 * One owner for the loader: every module that reads `getAgentDir()` or a
 * pi-coding-agent/pi-ai version asks here instead of importing the host value
 * statically. The `./pi` entry registers the Pi-mapped host packages from
 * `host-loader-registration.ts`.
 *
 * Evidence sinks need the agent dir synchronously (issue #41, deviation 4):
 * `record()` must leave its row on disk before returning (#77). The sync
 * resolver below derives the same two answers pi's own `getAgentDir()` gives —
 * `PI_CODING_AGENT_DIR` (tilde-expanded) or `~/.pi/agent` — because the host
 * peer is ESM-only and cannot be required at runtime. The env is read per
 * call, so `--agent-dir` (which pi applies after every module has loaded) is
 * honoured; only the last derivation is kept at module scope, keyed on that
 * env, and `getAgentDir()` uses the registered host when present, else this
 * resolver.
 */

import { homedir } from "node:os";
import { join } from "node:path";

/** The env var pi reads for `--agent-dir` (dist/config.js `ENV_AGENT_DIR`). */
const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";

/** pi's config dir name under the home dir (dist/config.js `CONFIG_DIR_NAME`). */
const HOME_CONFIG_DIR = ".pi";

/** What the sync derivation last answered and the env it answered for. */
let lastAgentDir: { env: string | undefined; dir: string } | undefined;

/**
 * A pre-seed hook for a caller that already resolved the agent dir (a test, a
 * consumer with its own agent dir). The seed answers the next sync reads until
 * the env moves; `clearAgentDirCache()` forgets it.
 */
export function cacheAgentDir(dir: string): void {
  lastAgentDir = { env: process.env[AGENT_DIR_ENV], dir };
}

/**
 * Forget the sync derivation's memory. The env is read per call, so this only
 * drops the pre-seed and the last answer; tests use it when the host moved the
 * dir without touching the env.
 */
export function clearAgentDirCache(): void {
  lastAgentDir = undefined;
}

/** `~` and `~/…` expanded against the home dir (pi's `normalizePath`). */
function expandTilde(path: string): string {
  if (path === "~") return homedir();
  if (
    path.startsWith("~/") ||
    (process.platform === "win32" && path.startsWith("~\\"))
  )
    return join(homedir(), path.slice(2));
  return path;
}

/**
 * Resolve pi's agent config directory synchronously (issue #41, deviation 4).
 *
 * Mirrors pi's own `getAgentDir()`: `PI_CODING_AGENT_DIR` (tilde-expanded)
 * when set, else `~/.pi/agent`. The env is read per call — never cached at
 * module scope — so `--agent-dir` applied after module load is honoured. A
 * pre-seed from `cacheAgentDir()` answers until the env moves.
 */
export function resolveAgentDirSync(): string {
  const env = process.env[AGENT_DIR_ENV];
  if (lastAgentDir !== undefined && lastAgentDir.env === env)
    return lastAgentDir.dir;
  const dir =
    env !== undefined && env.length > 0
      ? expandTilde(env)
      : join(homedir(), HOME_CONFIG_DIR, "agent");
  lastAgentDir = { env, dir };
  return dir;
}

type HostCodingAgentModule = typeof import("@earendil-works/pi-coding-agent");
type HostPiAiModule = typeof import("@earendil-works/pi-ai");

let codingAgentModule: HostCodingAgentModule | undefined;
let piAiModule: HostPiAiModule | undefined;

/**
 * Resolve pi's agent config directory at call time: the registered host's own
 * answer when Pi is present (it also handles `file://` URLs, Windows
 * shell-style paths and a rebranded config variable/folder), else the sync
 * derivation used by host-free consumers.
 */
export async function getAgentDir(): Promise<string> {
  return codingAgentModule
    ? codingAgentModule.getAgentDir()
    : resolveAgentDirSync();
}

export interface HostPackages {
  codingAgent: HostCodingAgentModule;
  piAi: HostPiAiModule;
}

/** Register the Pi-resolved host packages provided by the `./pi` entry. */
export function registerHostPackages(packages: HostPackages): void {
  codingAgentModule = packages.codingAgent;
  piAiModule = packages.piAi;
}

// The fallback imports cover unit tests and non-Pi consumers, where the host
// peer resolves from the tree. A plugin that never imports `./pi` also lands
// here, and on a clean Pi install the import fails (issue #51).
async function loadHostCodingAgent(): Promise<HostCodingAgentModule> {
  return codingAgentModule ?? import("@earendil-works/pi-coding-agent");
}

export async function loadHostPiAi(): Promise<HostPiAiModule> {
  return piAiModule ?? import("@earendil-works/pi-ai");
}

/** Read a stored credential (auth.json) at call time. */
export async function readStoredCredential(provider: string): Promise<unknown> {
  const host = await loadHostCodingAgent();
  return host.readStoredCredential(provider);
}

/** The installed pi coding-agent version, read at call time. */
export async function piCodingAgentVersion(): Promise<string> {
  const host = await loadHostCodingAgent();
  return host.VERSION;
}

/** The installed pi-ai version, read at call time. */
export async function piAiVersion(): Promise<string> {
  const host = await loadHostPiAi();
  return host.PI_AI_VERSION;
}
