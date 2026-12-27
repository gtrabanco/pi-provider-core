/**
 * Provider api-key resolution — behavioral micro-tests (unit 13, P10 / AC7).
 *
 * Chain paths covered (src/core/api-key.ts — the credential layer every
 * provider surface reads before a request, plus the media kill-switch):
 *   - `resolveProviderApiKey`: the registry key wins when present, otherwise
 *     the env family (`<PREFIX>_API_KEY`, then the `PI_CORE_` alias); an
 *     empty env value answers undefined, never an empty key;
 *   - the alias `resolveNanApiKey` is the same function;
 *   - `tryResolveProviderApiKeyViaRegistry`: a registry answering a key wins;
 *     a missing method or a solver without the method answers undefined; a
 *     throwing registry is caught and answers undefined (never breaks the
 *     caller);
 *   - `resolveStoredProviderApiKey`: reads pi's stored credential for the
 *     active profile id through `readStoredCredential` (the auth.json layer);
 *     only a `{ type: "api_key", key }` credential with a non-empty string
 *     key is accepted; a wrong shape / a host throw answers undefined;
 *   - `resolveProviderApiKeyFromRegistry`: registry → stored credential → env,
 *     in that precedence order;
 *   - `resolveGpuApiKey`: registry → stored → env, the same precedence for
 *     the dedicated plane (the personal key IS the GPU credential);
 *   - the media surface: `mediaMcpEnvName` is the profile's historical env
 *     name, `mediaMcpEnvExplicit` is true for any non-empty value, and
 *     `mediaMcpEnvTruthy` only for `1` / `true` / `on` (case-insensitive,
 *     trimmed).
 *
 * Error taxonomy declared:
 *   4xx — not raised here: this module resolves a credential, it makes no
 *         request; the auth.json read is wrapped and an auth failure answers
 *         `undefined` so the caller falls through to env (never a throw);
 *   5xx — not raised here (no transport);
 *   timeout — not raised here (no transport);
 *   partial stream — not raised here (no request is sent, no body is read).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { envFamilyName } from "../src/core/base-url.ts";
import {
  API_KEY_SUFFIX,
  MEDIA_MCP_SUFFIX,
  mediaMcpEnvExplicit,
  mediaMcpEnvName,
  mediaMcpEnvTruthy,
  resolveGpuApiKey,
  resolveNanApiKey,
  resolveProviderApiKey,
  resolveProviderApiKeyFromRegistry,
  resolveStoredProviderApiKey,
  tryResolveProviderApiKeyViaRegistry,
} from "../src/core/api-key.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile } from "./helpers/index.ts";

const PROFILE = dummyProfile({
  id: "micro",
  envPrefix: "MICRO",
  envAliases: { API_KEY: ["MICRO_LEGACY_KEY"] },
});

/** A registry stub carrying the optional lookup the module reads. */
function registry(impl: (provider: string) => Promise<string | undefined>) {
  return {
    getApiKeyForProvider: (provider: string) => impl(provider),
  };
}

beforeEach(() => {
  activateProfile(PROFILE);
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
  delete process.env.MICRO_LEGACY_KEY;
  delete process.env[envFamilyName(MEDIA_MCP_SUFFIX)];
  delete process.env.PI_CORE_MEDIA_MCP;
});

afterEach(() => {
  delete process.env[envFamilyName(MEDIA_MCP_SUFFIX)];
  delete process.env.PI_CORE_MEDIA_MCP;
  delete process.env.MICRO_API_KEY;
  delete process.env.PI_CORE_API_KEY;
  delete process.env.MICRO_LEGACY_KEY;
  deactivateProfile();
});

describe("resolveProviderApiKey — registry key then env family", () => {
  test("the registry key wins over the env family", () => {
    process.env.MICRO_API_KEY = "sk-env";
    expect(resolveProviderApiKey("sk-registry")).toBe("sk-registry");
  });

  test("no registry key falls back to the env family through the generic alias", () => {
    process.env.MICRO_API_KEY = "sk-family";
    expect(resolveProviderApiKey(undefined)).toBe("sk-family");
    delete process.env.MICRO_API_KEY;
    process.env.PI_CORE_API_KEY = "sk-core";
    expect(resolveProviderApiKey(undefined)).toBe("sk-core");
  });

  test("a profile env alias is consulted between the family and the core knob", () => {
    process.env.MICRO_LEGACY_KEY = "sk-alias";
    expect(resolveProviderApiKey(undefined)).toBe("sk-alias");
  });

  test("an empty env value answers undefined, never an empty key", () => {
    process.env.MICRO_API_KEY = "";
    expect(resolveProviderApiKey(undefined)).toBeUndefined();
  });

  test("resolveNanApiKey is the same resolver (historical alias)", () => {
    expect(resolveNanApiKey).toBe(resolveProviderApiKey);
  });
});

describe("tryResolveProviderApiKeyViaRegistry", () => {
  test("a registry answering a key wins and asks for the active profile id", async () => {
    const asked: string[] = [];
    const key = await tryResolveProviderApiKeyViaRegistry(
      registry(async (provider) => {
        asked.push(provider);
        return "sk-registry";
      }),
    );
    expect(key).toBe("sk-registry");
    expect(asked).toEqual(["micro"]);
  });

  test("an undefined modelRegistry, a missing method, or a throwing lookup all answer undefined", async () => {
    expect(
      await tryResolveProviderApiKeyViaRegistry(undefined),
    ).toBeUndefined();
    expect(await tryResolveProviderApiKeyViaRegistry({})).toBeUndefined();
    const throwing = await tryResolveProviderApiKeyViaRegistry(
      registry(async () => {
        throw new Error("registry unavailable");
      }),
    );
    expect(throwing).toBeUndefined();
  });
});

describe("resolveStoredProviderApiKey — the auth.json layer", () => {
  let originalAgentDir: string | undefined;
  let scratch: string;

  beforeEach(() => {
    originalAgentDir = process.env.PI_CODING_AGENT_DIR;
    scratch = join(
      (originalAgentDir ?? "/tmp").toString(),
      `api-key-auth-${process.pid}-${Math.random().toString(36).slice(2, 8)}`,
    );
    mkdirSync(scratch, { recursive: true });
    process.env.PI_CODING_AGENT_DIR = scratch;
  });

  afterEach(async () => {
    const { rmSync } = await import("node:fs");
    rmSync(scratch, { recursive: true, force: true });
    if (originalAgentDir === undefined) {
      delete process.env.PI_CODING_AGENT_DIR;
    } else {
      process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    }
  });

  test("accepts an api_key credential with a non-empty string key", async () => {
    writeFileSync(
      join(scratch, "auth.json"),
      JSON.stringify({ micro: { type: "api_key", key: "sk-stored" } }),
    );
    expect(await resolveStoredProviderApiKey()).toBe("sk-stored");
  });

  test("rejects a wrong credential shape, an empty key, and an absent entry", async () => {
    writeFileSync(
      join(scratch, "auth.json"),
      JSON.stringify({
        micro: { type: "oauth", key: "sk-oauth" },
      }),
    );
    expect(await resolveStoredProviderApiKey()).toBeUndefined();
    writeFileSync(
      join(scratch, "auth.json"),
      JSON.stringify({ micro: { type: "api_key", key: "" } }),
    );
    expect(await resolveStoredProviderApiKey()).toBeUndefined();
    writeFileSync(join(scratch, "auth.json"), JSON.stringify({}));
    expect(await resolveStoredProviderApiKey()).toBeUndefined();
  });

  test("a missing or malformed auth.json answers undefined instead of throwing", async () => {
    const { rmSync } = await import("node:fs");
    rmSync(join(scratch, "auth.json"), { force: true });
    expect(await resolveStoredProviderApiKey()).toBeUndefined();
    writeFileSync(join(scratch, "auth.json"), "{ not json");
    expect(await resolveStoredProviderApiKey()).toBeUndefined();
  });
});

describe("resolveProviderApiKeyFromRegistry — registry → stored → env", () => {
  test("a registry key short-circuits stored and env", async () => {
    process.env.MICRO_API_KEY = "sk-env";
    const key = await resolveProviderApiKeyFromRegistry(
      registry(async () => "sk-registry"),
    );
    expect(key).toBe("sk-registry");
  });

  test("no registry key falls through to the env family when no stored credential exists", async () => {
    process.env.MICRO_API_KEY = "sk-env";
    const key = await resolveProviderApiKeyFromRegistry(undefined);
    expect(key).toBe("sk-env");
  });

  test("nothing resolves answers undefined", async () => {
    expect(await resolveProviderApiKeyFromRegistry(undefined)).toBeUndefined();
  });
});

describe("resolveGpuApiKey — registry → stored → env", () => {
  test("the registry key wins, then the stored credential, then the env family", () => {
    process.env.MICRO_API_KEY = "sk-env";
    expect(resolveGpuApiKey("sk-registry", "sk-stored")).toBe("sk-registry");
    expect(resolveGpuApiKey(undefined, "sk-stored")).toBe("sk-stored");
    expect(resolveGpuApiKey(undefined, undefined)).toBe("sk-env");
    delete process.env.MICRO_API_KEY;
    expect(resolveGpuApiKey()).toBeUndefined();
  });
});

describe("the media kill-switch surface", () => {
  test("the env name is the profile's historical family name", () => {
    expect(mediaMcpEnvName()).toBe(envFamilyName(MEDIA_MCP_SUFFIX));
    expect(mediaMcpEnvName()).toBe(`MICRO_${MEDIA_MCP_SUFFIX}`);
  });

  test("explicit means any non-empty value; truthy means 1/true/on only", () => {
    process.env[mediaMcpEnvName()] = "   ";
    expect(mediaMcpEnvExplicit()).toBe(false);
    expect(mediaMcpEnvTruthy()).toBe(false);
    process.env[mediaMcpEnvName()] = "0";
    expect(mediaMcpEnvExplicit()).toBe(true);
    expect(mediaMcpEnvTruthy()).toBe(false);
    process.env[mediaMcpEnvName()] = "  TRUE ";
    expect(mediaMcpEnvTruthy()).toBe(true);
    process.env[mediaMcpEnvName()] = "on";
    expect(mediaMcpEnvTruthy()).toBe(true);
    process.env[mediaMcpEnvName()] = "1";
    expect(mediaMcpEnvTruthy()).toBe(true);
    delete process.env[mediaMcpEnvName()];
    expect(mediaMcpEnvExplicit()).toBe(false);
  });

  test("the API_KEY suffix constant is the env family suffix the resolver reads", () => {
    expect(API_KEY_SUFFIX).toBe("API_KEY");
  });
});
