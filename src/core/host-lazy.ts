/**
 * Pi's agent config directory, without a host import (#14, #41).
 *
 * Pi derives `getAgentDir()` from `PI_CODING_AGENT_DIR` (tilde-expanded) or
 * `~/.pi/agent`; `--agent-dir` sets that env var during CLI parsing, before
 * extensions load. The sync resolver below mirrors those two answers, so the
 * evidence sinks and the async callers share one host-free derivation (the
 * host peer is ESM-only and cannot be required at runtime). The env is read
 * per call, so a move after module evaluation is honoured; only the last
 * derivation is kept at module scope, keyed on that env.
 *
 * Host package values (stored credential, pi/pi-ai versions) stay lazy: the
 * root and `./core` entry points register loader closures built in
 * `host-loader-registration.ts`, where Pi's extension loader can rewrite
 * their dynamic imports through the host module mapping (issue #51). This
 * module keeps no static host import so host-free consumers can load it.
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

/**
 * Resolve pi's agent config directory at call time. Kept async for the host
 * callers that await it; `--agent-dir` moves the env before requests, so the
 * env is read on every call.
 */
export async function getAgentDir(): Promise<string> {
  return resolveAgentDirSync();
}

type HostCodingAgentModule = typeof import("@earendil-works/pi-coding-agent");
type HostPiAiModule = typeof import("@earendil-works/pi-ai");
type HostLoader<T> = () => Promise<T>;

let codingAgentLoader: HostLoader<HostCodingAgentModule> | undefined;
let piAiLoader: HostLoader<HostPiAiModule> | undefined;

export interface HostPackageLoaders {
  codingAgent?: HostLoader<HostCodingAgentModule>;
  piAi?: HostLoader<HostPiAiModule>;
}

/**
 * Register the Pi-mapped host loaders built in a transpiled module
 * (`host-loader-registration.ts`). The fallback imports below cover unit
 * tests and non-Pi consumers, where the host peer resolves from the tree.
 */
export function registerHostPackageLoaders(loaders: HostPackageLoaders): void {
  if (loaders.codingAgent) codingAgentLoader = loaders.codingAgent;
  if (loaders.piAi) piAiLoader = loaders.piAi;
}

async function loadHostCodingAgent(): Promise<HostCodingAgentModule> {
  return codingAgentLoader
    ? codingAgentLoader()
    : import("@earendil-works/pi-coding-agent");
}

export async function loadHostPiAi(): Promise<HostPiAiModule> {
  return piAiLoader ? piAiLoader() : import("@earendil-works/pi-ai");
}

/** Read a stored credential at call time. */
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
