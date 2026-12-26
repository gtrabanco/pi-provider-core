/**
 * AC2 — the kind contract blueprint.
 *
 * A pi-roam provider's contract is one kind implementing `ModelProvider`,
 * plus the per-thing values and the data schemas its facets read. The
 * machinery is the same for every provider; only the identity (provider id,
 * the name people read, the kind label) and the catalogue data are the
 * provider's.
 *
 * What this suite pins:
 *   - `connectionPatch()` and `usageSnapshotSchema()` answer the pi-roam
 *     schema grammar (an object schema with the documented fields);
 *   - `defineModelProviderContract(options)` answers the backend-free half of
 *     a kind contract (the declaration it hands to `plugin().thing`, the
 *     per-thing values it declares, the label the kind carries) with the
 *     provider identity parametric — no provider name, id or brand string is
 *     baked in;
 *   - the module is server-safe: importing it resolves no `@earendil-works/*`
 *     specifier at module evaluation, so a host-free tree can import it.
 *
 * RED-first: this suite fails against a tree with no contract blueprint.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");

/** The identity every provider passes in; nothing here is a vendor's own. */
const IDENTITY = {
  providerId: "acme",
  providerName: "Acme",
  kindLabel: "acme.model-provider",
} as const;

describe("the contract blueprint is parametric in the provider identity (AC2)", () => {
  test("the connection patch schema is built from the pi-roam schema grammar", async () => {
    const { connectionPatch } =
      await import("../src/pi-roam/contract-schemas.ts");
    const schema = await connectionPatch();
    // An object schema: its fields are the patch's documented keys.
    expect(typeof schema).toBe("object");
    const fields = Object.keys((schema as { properties: object }).properties);
    expect(fields).toContain("baseUrl");
    expect(fields).toContain("api");
    expect(fields).toContain("authHeader");
  });

  test("the usage snapshot schema carries the documented rows", async () => {
    const { usageSnapshotSchema } =
      await import("../src/pi-roam/contract-schemas.ts");
    const schema = await usageSnapshotSchema();
    expect(typeof schema).toBe("object");
    const fields = Object.keys((schema as { properties: object }).properties);
    for (const key of [
      "status",
      "at",
      "days",
      "totals",
      "credits",
      "byModel",
      "byDay",
    ]) {
      expect(fields).toContain(key);
    }
  });

  test("the contract answer carries the kind declaration and its per-thing values", async () => {
    const { defineModelProviderContract } =
      await import("../src/pi-roam/contract-blueprint.ts");
    const contract = defineModelProviderContract(IDENTITY);
    expect(contract.kindLabel).toBe("acme.model-provider");
    expect(contract.identity).toEqual(IDENTITY);
    // The declaration handed to `plugin().thing(kindLabel, declaration)`.
    expect(contract.declaration.version).toBe(1);
    expect(Object.keys(contract.declaration.state)).toContain("baseUrl");
    expect(Object.keys(contract.declaration.methods)).toContain(
      "setConnection",
    );
    // The values the server facet serves: credential, connection, api choice,
    // prompt cache, usage, refresh stamp — named from the identity's own kind.
    const values = Object.keys(contract.values);
    expect(values).toContain("credential");
    expect(values).toContain("connection");
    expect(values).toContain("api");
    expect(values).toContain("promptCache");
    expect(values).toContain("usage");
    expect(values).toContain("refresh");
  });

  test("a second identity produces a second, independent contract", async () => {
    const { defineModelProviderContract } =
      await import("../src/pi-roam/contract-blueprint.ts");
    const other = defineModelProviderContract({
      providerId: "globex",
      providerName: "Globex",
      kindLabel: "globex.model-provider",
    });
    expect(other.kindLabel).toBe("globex.model-provider");
    expect(other.identity.providerId).toBe("globex");
    expect(other.declaration.methods).toHaveProperty("setConnection");
  });

  test("the blueprint module names no provider of its own", async () => {
    const source = readFileSync(
      resolve(REPO_ROOT, "src", "pi-roam", "contract-blueprint.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/nan|qdiv0|deepseek|mimo/i);
  });
});

describe("the blueprint modules are server-safe (AC2)", () => {
  test("importing them in a host-free tree resolves no @earendil-works specifier", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-provider-core-contract-"));
    try {
      const probe = join(dir, "probe.mjs");
      // The source path itself: a static import of the module must not pull a
      // host peer at evaluation (the u03 lazy-host shield).
      const entry = resolve(
        REPO_ROOT,
        "src",
        "pi-roam",
        "contract-blueprint.ts",
      );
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
