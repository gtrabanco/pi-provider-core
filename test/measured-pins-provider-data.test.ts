/**
 * AC10 (unit 12, P21) — the measured-pin table is provider data, not core data.
 *
 * `MEASURED_PINS` was a provider row inside `src/core/fetch-models.ts`: one
 * model id with a gateway-measured ceiling. The core already has the seam for
 * per-model provider facts (`CatalogAdapter`), so the pins install through it
 * and the core answers none of its own.
 *
 * This suite pins:
 *   - no core module carries a measured-pin row (`MEASURED_PINS`,
 *     `mimo-v2.6-flash`, the pinned ceiling literal are gone from `src/core`);
 *   - `measuredPinFor(id)` answers nothing with no adapter installed, and the
 *     installed adapter's pin otherwise;
 *   - the adapter seam carries the optional `measuredPinFor` member, so a
 *     provider installs its own pins at load and the core reads through it.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { clearCatalogAdapter, setCatalogAdapter } from "../src/core/catalog-registry.ts";
import { measuredPinFor } from "../src/core/fetch-models.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

function coreSources(): string[] {
  return [...new Bun.Glob("*.ts").scanSync(join(REPO_ROOT, "src", "core"))].sort();
}

describe("measured pins are provider data (AC10)", () => {
  test("the core ships no measured-pin row of its own", () => {
    for (const file of coreSources()) {
      const source = readFileSync(join(REPO_ROOT, "src", "core", file), "utf8");
      expect(source).not.toContain("MEASURED_PINS");
      expect(source).not.toContain("mimo-v2.6-flash");
    }
  });

  test("no installed adapter answers no pin", () => {
    clearCatalogAdapter();
    expect(measuredPinFor("acme-1")).toBeUndefined();
  });

  test("an installed adapter answers its own pin", () => {
    setCatalogAdapter({
      isDedicatedModelId: () => false,
      responsesTwinBaseId: () => undefined,
      chatCompletionsToolPolicyFor: () => "keep",
      measuredPinFor: (id) => (id === "acme-1" ? { contextWindow: 2_000_000 } : undefined),
    });
    try {
      expect(measuredPinFor("acme-1")).toEqual({ contextWindow: 2_000_000 });
      expect(measuredPinFor("acme-2")).toBeUndefined();
    } finally {
      clearCatalogAdapter();
    }
  });
});
