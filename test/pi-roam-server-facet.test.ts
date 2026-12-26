/**
 * AC3 — the server facet machinery.
 *
 * A pi-roam model provider's server facet is the same machine for every
 * provider: one kind served through `thingServer`, its per-thing values
 * (credential, connection, api choice, prompt cache, usage snapshot, refresh
 * stamp), one request's `authorize` from the stored Secrets key, a finished
 * sign-in adopted once, an https-checked connection, the contract member's
 * `info` / `models` / `modelsRefreshedAt` from the declared catalogue, and
 * `policy.restrict` on the kind's make.
 *
 * What this suite pins:
 *   - `defineRoamServerFacet(contract, host)` answers the server facet input
 *     named `<plugin>.server` whose `thingServer` call carries the contract's
 *     values, `policy: { restrict: {} }` and the `implement` half;
 *   - the served member surface answers `info` from the identity + sign-in
 *     state, `models` sorted by name then id with no page behind, and
 *     `modelsRefreshedAt` in the contract's own three states;
 *   - `setConnection` refuses a non-https address and records an https one
 *     plus the api choice; `authorize` refuses without a key; the sign-in
 *     adoption stores the key in Secrets and the value in the credential row
 *     (the key's bytes never in the row);
 *   - `MODEL_ROWS` / `sortedModelRows` order the declared catalogue and
 *     `modelRowsConstant` answers the whole `list` value with `moreAfter:false`;
 *   - the module names no provider and importing it resolves no
 *     `@earendil-works/*` specifier at evaluation (u03 lazy-host shield).
 *
 * RED-first: this suite fails against a tree with no server facet machinery.
 * Every name here is machinery — the profile, the identity and the catalogue
 * are the caller's.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  activateProfile,
  type CoreProfile,
  type ProviderDefinition,
} from "../src/core/index.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

const PROFILE: CoreProfile = {
  id: "acme",
  name: "Acme",
  envPrefix: "ACME",
  sidecarPrefix: "acme-server",
  logTag: "[acme-provider]",
  settingsFile: "acme-provider.json",
  packageName: "@acme/pi-provider",
  defaultBaseUrl: "https://api.acme.test/v1",
  signals: {},
};

const IDENTITY = {
  providerId: "acme",
  providerName: "Acme",
  kindLabel: "acme.model-provider",
} as const;

/** The catalogue the provider declares: unsorted on purpose. */
const CATALOG = [
  { id: "acme-zeta", name: "Zeta", provider: "acme" },
  { id: "acme-alpha", name: "Alpha", provider: "acme" },
  { id: "acme-beta", name: "Beta", provider: "acme" },
  { id: "acme-alpha", name: "Alpha", provider: "acme" },
];

function definition(): ProviderDefinition {
  return {
    profile: PROFILE,
    auth: "stored-credential-env",
    defaultBaseUrl: "https://api.acme.test/v1",
    apiKeyEnvSuffix: "API_KEY",
    catalog: {
      baseline: CATALOG,
      loadBaseline: () => CATALOG,
    },
  };
}

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

beforeEach(() => {
  activateProfile(PROFILE);
});

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
});

/** One recorded `thingServer` call, as the machinery handed it to the host. */
interface ThingServerCall {
  readonly kind: unknown;
  readonly options: Record<string, unknown>;
}

/** A host that records what the machinery declares, so the shape can be read without a running Pi. */
function recordingHost(kind: unknown = { name: IDENTITY.kindLabel }) {
  const calls: ThingServerCall[] = [];
  const contributions: unknown[] = [];
  const host = {
    defineFacet: (build: (host: unknown, self: unknown) => void) => {
      const self = {
        contribute: (registry: unknown, values: unknown) => {
          contributions.push({ registry, values });
        },
      };
      build(host, self);
    },
    serve: () => undefined,
    thingServer: (called: unknown, options: Record<string, unknown>) => {
      calls.push({ kind: called, options });
    },
  };
  return { host, calls, contributions, kind };
}

describe("the server facet answers the plugin's server facet input (AC3)", () => {
  test("the facet input is named <plugin>.server and carries the contract's values", async () => {
    const { defineModelProviderContract } =
      await import("../src/pi-roam/index.ts");
    const { defineRoamServerFacet } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const contract = defineModelProviderContract(IDENTITY);
    const recorder = recordingHost();
    const facetInput = defineRoamServerFacet(
      definition(),
      contract,
      recorder.host as never,
    );
    expect(facetInput.name).toBe(`${PROFILE.id}.server`);
    expect(recorder.calls.length).toBe(1);
    const options = recorder.calls[0]!.options;
    // Every per-thing value the contract names is declared to the host.
    const declared = options.values as readonly unknown[];
    expect(Array.isArray(declared)).toBe(true);
    expect(declared.length).toBe(Object.keys(contract.values).length);
    // Device policy may restrict making the kind.
    expect(options.policy).toEqual({ restrict: {} });
    // Both halves a thing server needs: the implementation and the make.
    expect(typeof (options as { implement?: unknown }).implement).toBe(
      "function",
    );
    expect(typeof (options as { making?: unknown }).making).toBe("function");
  });

  test("a server facet refuses a contract that is not the profile's own kind", async () => {
    const { defineModelProviderContract } =
      await import("../src/pi-roam/index.ts");
    const { defineRoamServerFacet } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const foreign = defineModelProviderContract({
      providerId: "globex",
      providerName: "Globex",
      kindLabel: "globex.model-provider",
    });
    const recorder = recordingHost();
    expect(() =>
      defineRoamServerFacet(definition(), foreign, recorder.host as never),
    ).toThrow(/globex/);
  });
});

describe("the model rows come from the declared catalogue (AC3)", () => {
  test("sortedModelRows orders by name then id, each model once", async () => {
    const { sortedModelRows } = await import("../src/pi-roam/server-facet.ts");
    const rows = sortedModelRows(CATALOG);
    expect(rows.map((row: { model: string }) => row.model)).toEqual([
      "acme-alpha",
      "acme-beta",
      "acme-zeta",
    ]);
  });

  test("modelRowsConstant answers the whole list with no page behind", async () => {
    const { modelRowsConstant, sortedModelRows } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const list = modelRowsConstant(sortedModelRows(CATALOG));
    expect(list.moreAfter).toBe(false);
    expect(list.rows.length).toBe(3);
    // One frozen array: the list is read whole by every thing of the kind.
    expect(Object.isFrozen(list.rows)).toBe(true);
  });

  test("a model row carries the identity's provider type and name", async () => {
    const { sortedModelRows } = await import("../src/pi-roam/server-facet.ts");
    const rows = sortedModelRows(CATALOG, IDENTITY);
    expect(rows[0]!.provider).toBe("acme");
  });
});

describe("the connection is https-validated and the api choice recorded (AC3)", () => {
  test("setConnection refuses an http address and keeps the stored one", async () => {
    const { connectionPatchGuard } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const refused = connectionPatchGuard({ baseUrl: "http://api.acme.test/v1" });
    expect(refused).toBeDefined();
    expect(String(refused)).toMatch(/https/);
    const accepted = connectionPatchGuard({
      baseUrl: "https://api.acme.test/v1",
    });
    expect(accepted).toBeUndefined();
  });

  test("setConnection accepts an api choice and refuses an unknown one", async () => {
    const { connectionPatchGuard } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    expect(
      connectionPatchGuard({ api: "openai-responses" }),
    ).toBeUndefined();
    expect(String(connectionPatchGuard({ api: "openai-chat" as never }))).toMatch(
      /api/i,
    );
  });
});

describe("the credential and one request's auth (AC3)", () => {
  test("authorize refuses a thing with no stored key", async () => {
    const { authorizeRequest } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const ctx = {
      get: () => Promise.resolve({}),
    };
    await expect(
      authorizeRequest({ thing: "thing-1", row: {}, ctx: ctx as never }),
    ).rejects.toThrow(/no key/);
  });

  test("authorize reads the key from Secrets inside the call and zeroes the bytes", async () => {
    const { authorizeRequest } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    const bytes = new TextEncoder().encode(
      JSON.stringify({ apiKey: "sk-acme-test" }),
    );
    const seen: { bytes?: Uint8Array } = {};
    const ctx = {
      get: () => Promise.resolve({}),
    };
    const auth = await authorizeRequest({
      thing: "thing-1",
      row: { token: "tok-1" },
      ctx: ctx as never,
      secrets: {
        async withBytes(_request: unknown, read: (b: Uint8Array) => unknown) {
          seen.bytes = bytes;
          return read(bytes);
        },
      } as never,
    });
    expect(auth).toEqual({ apiKey: "sk-acme-test" });
    // The bytes handed out are zeroed after the call.
    expect(seen.bytes!.every((b) => b === 0)).toBe(true);
  });
});

describe("the contract members answer from the identity and the sign-in state (AC3)", () => {
  test("providerInfo answers signedIn or signInAgain over the identity", async () => {
    const { providerInfo } = await import("../src/pi-roam/server-facet.ts");
    const signed = providerInfo(IDENTITY, true);
    expect(signed.providerType).toBe("acme");
    expect(signed.providerName).toBe("Acme");
    expect(signed.method).toBe("api_key");
    expect(signed.status).toBe("signedIn");
    expect(signed.catalog).toEqual({ kind: "listed" });
    expect(providerInfo(IDENTITY, false).status).toBe("signInAgain");
  });

  test("modelsRefreshedAtOf answers the three contract states", async () => {
    const { modelsRefreshedAtOf } = await import(
      "../src/pi-roam/server-facet.ts"
    );
    expect(modelsRefreshedAtOf({ at: 0 }, false)).toEqual({ kind: "none" });
    expect(modelsRefreshedAtOf({ at: 0 }, true)).toEqual({ kind: "never" });
    expect(modelsRefreshedAtOf({ at: 1234 }, true)).toEqual({
      kind: "refreshed",
      at: 1234,
    });
  });
});

describe("the server facet module is parametric and host-free (AC3)", () => {
  test("the module names no provider of its own", async () => {
    const source = readFileSync(
      resolve(REPO_ROOT, "src", "pi-roam", "server-facet.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/nan-provider|qdiv0|deepseek|mimo/i);
  });

  test("importing it in a host-free tree resolves no @earendil-works specifier", async () => {
    const dir = tempDir("pi-provider-core-server-facet-");
    try {
      const probe = join(dir, "probe.mjs");
      const entry = resolve(REPO_ROOT, "src", "pi-roam", "server-facet.ts");
      writeFileSync(
        probe,
        `await import(${JSON.stringify(pathToFileURL(entry).href)});\n` +
          `process.stdout.write("ok");\n`,
      );
      const proc = Bun.spawnSync([process.execPath, probe], { cwd: REPO_ROOT });
      expect(proc.stderr.toString()).not.toContain("@earendil-works");
      expect(proc.exitCode).toBe(0);
      expect(proc.stdout.toString()).toContain("ok");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
