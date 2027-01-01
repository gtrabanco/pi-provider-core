/**
 * Shared provider credential resolution — provider, media tools, usage, debug.
 *
 * Strategy: pi's stored credential (auth.json) wins → env var fallback.
 * Never logs or embeds the key beyond the Authorization header.
 */

import { readStoredCredential } from "./host-lazy.ts";
import { activeProfile, resolveEnv } from "./profile.ts";
import { envFamilyName } from "./base-url.ts";

/** The media-gate env var name: the profile's historical name first. */
export function mediaMcpEnvName(): string {
  return envFamilyName(MEDIA_MCP_SUFFIX);
}

/**
 * Resolve the provider API key through pi's stored credential (auth.json).
 * Reads synchronously via `readStoredCredential(<profile id>)` — the factory-time
 * ExtensionAPI has NO modelRegistry (verified pi 0.99.1); stored credentials
 * must be resolved at load time through the coding-agent API.
 *
 * Guards the credential shape: only accepts `{ type: "api_key", key: "sk-..." }`
 * with a non-empty string key. Wraps in try/catch → undefined on any error.
 *
 * Precedence: this function is the **stored-credential** layer; callers compose
 * it with the env var fallback to achieve stored → env order.
 */
export async function resolveStoredProviderApiKey(): Promise<
  string | undefined
> {
  try {
    const credential = await readStoredCredential(providerId());
    if (
      credential != null &&
      typeof credential === "object" &&
      "type" in credential &&
      credential.type === "api_key" &&
      "key" in credential &&
      typeof credential.key === "string" &&
      credential.key.length > 0
    ) {
      return credential.key;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** Media-surface kill-switch env var (shared semantics with the old bridge). */
export const MEDIA_MCP_SUFFIX = "MEDIA_MCP";
/** The provider API key env var used everywhere. */
export const API_KEY_SUFFIX = "API_KEY";
/** The active provider id (stored-credential lookup, registry lookups). */
const providerId = () => activeProfile().id;

/**
 * Resolve the provider API key: pi's registry first (covers stored auth.json),
 * then env fallback (`<PREFIX>_API_KEY`, then `PI_CORE_API_KEY`). `registryKey`
 * is the result of an attempted registry lookup (already caught and converted
 * to string | undefined by the caller).
 */
export function resolveProviderApiKey(
  registryKey: string | undefined,
): string | undefined {
  if (registryKey) return registryKey;
  return resolveEnv(API_KEY_SUFFIX) || undefined;
}

/** @deprecated Use `resolveProviderApiKey`. */
export const resolveNanApiKey = resolveProviderApiKey;

/**
 * Attempt to resolve the API key through pi's model registry.
 * Catches any error and returns undefined so the caller can fall back to env.
 */
export async function tryResolveProviderApiKeyViaRegistry(
  modelRegistry:
    | { getApiKeyForProvider?(provider: string): Promise<string | undefined> }
    | undefined,
): Promise<string | undefined> {
  try {
    if (typeof modelRegistry?.getApiKeyForProvider !== "function")
      return undefined;
    return await modelRegistry.getApiKeyForProvider(providerId());
  } catch {
    // Registry unavailable — caller falls back to env.
    return undefined;
  }
}

/** Full key resolution for a host context: registry → stored credential → env. */
export async function resolveProviderApiKeyFromRegistry(
  modelRegistry:
    | { getApiKeyForProvider?(provider: string): Promise<string | undefined> }
    | undefined,
): Promise<string | undefined> {
  const registryKey = await tryResolveProviderApiKeyViaRegistry(modelRegistry);
  return (
    registryKey ??
    (await resolveStoredProviderApiKey()) ??
    (resolveEnv(API_KEY_SUFFIX) || undefined)
  );
}

/**
 * Resolve the Dedicated GPU key: the SAME personal key the provider package
 * already resolves (measured on the provider's GPU plane: `API_KEY` works there —
 * `GET /dedicated/v1/models` accepts the personal `sk-` key with an active
 * subscription). A separate GPU credential was considered and dropped: the
 * personal key is the GPU credential. There is no dedicated GPU env var.
 * `registryKey` (pi's registry) and `stored` (auth.json) win first, exactly
 * like the inference key.
 */
export function resolveGpuApiKey(
  registryKey?: string | undefined,
  stored?: string | undefined,
): string | undefined {
  return registryKey ?? stored ?? (resolveEnv(API_KEY_SUFFIX) || undefined);
}

/** Whether the media gate env var is explicitly set (any value). */
export function mediaMcpEnvExplicit(): boolean {
  const value = process.env[mediaMcpEnvName()];
  return value !== undefined && value.trim() !== "";
}

/** Whether the media gate env var is explicitly set and truthy. */
export function mediaMcpEnvTruthy(): boolean {
  const value = process.env[mediaMcpEnvName()]?.trim().toLowerCase();
  return value === "1" || value === "true" || value === "on";
}
