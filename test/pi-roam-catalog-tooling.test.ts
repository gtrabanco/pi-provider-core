/**
 * AC8 (unit 12, catalog tooling) — the snapshot+overrides generator/validator.
 *
 * A provider's model catalog is a **snapshot + overrides** pair: the snapshot
 * is the emitted, committed artifact the provider's runtime serves; the
 * overrides table is the one hand-maintained source it is generated from. This
 * suite drives the machinery that turns an update into a data PR — a
 * deterministic generator, a validator that fails loud instead of inventing a
 * value, an override folded over the entry one-for-one, and twin derivation so
 * a derived entry can never drift from its base.
 *
 * What this suite pins:
 *   - `applyOverrides(snapshot, overrides)` folds the table over the snapshot:
 *     declared fields are replaced one-for-one, a new id enters as a full
 *     entry, and an override field the entry's shape does not declare is
 *     refused (never guessed);
 *   - `deriveTwins(overrides, twinBases)` copies the base entry's capability
 *     fields onto the twin, refuses an unknown base, and leaves the twin's own
 *     fields alone (`name`, `note`, transport-only keys);
 *   - `validateCatalog(snapshot, overrides, { fields })` answers every problem
 *     it finds — a missing required field, an override for an id the snapshot
 *     never declares, a note with no provenance (no URL and no date), a
 *     duplicate id — as a `CatalogValidation` verdict, never a throw;
 *   - `generateCatalog({ overrides, twinBases?, header?, fields?, name })`
 *     answers the emitted snapshot source text: byte-stable (same input, same
 *     bytes twice), carrying the header comment, the ids in override order, and
 *     every entry the validator accepts — the generator refuses to emit a
 *     catalog that does not validate;
 *   - `parseCatalogSource(source, name)` reads an emitted source back into
 *     entries, so a deployment can diff the artifact against the table;
 *   - the module is provider-parametric: it names no provider and no catalog
 *     data, and importing it resolves no `@earendil-works/*` at evaluation.
 *
 * RED-first: this suite fails against a tree where the catalog tooling module
 * does not exist.
 */

import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REPO_ROOT = resolve(import.meta.dir, "..");

interface ModelOverride {
  name?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
  note: string;
}

interface CatalogEntry {
  id: string;
  name: string;
  reasoning: boolean;
  contextWindow: number;
  maxTokens: number;
  note: string;
}

const REQUIRED_FIELDS = [
  "name",
  "reasoning",
  "contextWindow",
  "maxTokens",
  "note",
] as const;

const SNAPSHOT: CatalogEntry[] = [
  {
    id: "acme-1",
    name: "Acme 1",
    reasoning: true,
    contextWindow: 200_000,
    maxTokens: 32_000,
    note: "Acme card https://acme.example/models (checked 2026-12-01).",
  },
];

const OVERRIDES: Record<string, ModelOverride> = {
  "acme-1": {
    name: "Acme 1 (pinned)",
    note: "Acme card https://acme.example/models (checked 2026-12-01); pin kept.",
  },
  "acme-2": {
    name: "Acme 2",
    reasoning: false,
    contextWindow: 1_000_000,
    maxTokens: 64_000,
    note: "Acme card https://acme.example/models (checked 2026-12-02).",
  },
};

const TWIN_BASES: Record<string, string> = {
  "acme-2-responses": "acme-2",
};

async function catalogModule(): Promise<Record<string, unknown>> {
  return (await import("../src/pi-roam/catalog-tooling.ts")) as Record<
    string,
    unknown
  >;
}

describe("catalog tooling (AC8)", () => {
  test("applyOverrides replaces declared fields and refuses an undeclared one", async () => {
    const { applyOverrides } = await catalogModule();
    const fn = applyOverrides as (
      snapshot: CatalogEntry[],
      overrides: Record<string, ModelOverride>,
    ) => CatalogEntry[];
    const merged = fn(SNAPSHOT, OVERRIDES);
    const acme1 = merged.find((entry) => entry.id === "acme-1");
    expect(acme1?.name).toBe("Acme 1 (pinned)");
    // every unmentioned field survives untouched
    expect(acme1?.contextWindow).toBe(200_000);
    expect(acme1?.maxTokens).toBe(32_000);
    // an id the snapshot never carried enters as a full entry
    const acme2 = merged.find((entry) => entry.id === "acme-2");
    expect(acme2?.contextWindow).toBe(1_000_000);
    expect(merged.length).toBe(2);

    // an override field the entry does not declare is refused, not guessed
    expect(() =>
      fn(SNAPSHOT, {
        "acme-1": {
          note: "Acme card https://acme.example/models (checked 2026-12-01).",
          notAField: true,
        } as unknown as ModelOverride,
      }),
    ).toThrow(/notAField/);
  });

  test("deriveTwins copies capability fields from the base and leaves the twin's own", async () => {
    const { deriveTwins } = await catalogModule();
    const fn = deriveTwins as (
      overrides: Record<string, ModelOverride>,
      twinBases: Record<string, string>,
    ) => Record<string, ModelOverride>;
    const twins = fn(
      {
        ...OVERRIDES,
        "acme-2-responses": {
          note: "Acme responses twin (checked 2026-12-03).",
          name: "Acme 2 (Responses)",
        },
      },
      TWIN_BASES,
    );
    const twin = twins["acme-2-responses"]!;
    expect(twin.contextWindow).toBe(1_000_000);
    expect(twin.maxTokens).toBe(64_000);
    expect(twin.reasoning).toBe(false);
    expect(twin.name).toBe("Acme 2 (Responses)");
    // an unknown base is refused
    expect(() =>
      fn(
        { "acme-x-responses": { note: "twin (checked 2026-12-03)." } },
        { "acme-x-responses": "acme-missing" },
      ),
    ).toThrow(/acme-missing/);
  });

  test("validateCatalog answers problems instead of throwing", async () => {
    const { validateCatalog } = await catalogModule();
    const fn = validateCatalog as (
      snapshot: CatalogEntry[],
      overrides: Record<string, ModelOverride>,
      options: { fields: readonly string[] },
    ) => {
      ok: boolean;
      problems: { code: string; id?: string; detail: string }[];
    };

    const good = fn(
      [
        ...SNAPSHOT,
        {
          id: "acme-2",
          name: "Acme 2",
          reasoning: false,
          contextWindow: 1_000_000,
          maxTokens: 64_000,
          note: "Acme card https://acme.example/models (checked 2026-12-02).",
        },
      ],
      OVERRIDES,
      { fields: REQUIRED_FIELDS },
    );
    expect(good.ok).toBe(true);
    expect(good.problems).toEqual([]);

    const missingField = fn(
      [{ ...SNAPSHOT[0]!, maxTokens: undefined as unknown as number }],
      {},
      { fields: REQUIRED_FIELDS },
    );
    expect(missingField.ok).toBe(false);
    expect(missingField.problems.map((problem) => problem.code)).toContain(
      "missing-field",
    );
    expect(missingField.problems[0]?.id).toBe("acme-1");

    const orphanOverride = fn(
      SNAPSHOT,
      { "acme-ghost": { note: "overrides only (checked 2026-12-01)." } },
      { fields: REQUIRED_FIELDS },
    );
    expect(orphanOverride.ok).toBe(false);
    expect(orphanOverride.problems.map((problem) => problem.code)).toContain(
      "orphan-override",
    );

    const noProvenance = fn(
      [{ ...SNAPSHOT[0]!, note: "Acme card, no url and no date." }],
      {},
      { fields: REQUIRED_FIELDS },
    );
    expect(noProvenance.ok).toBe(false);
    expect(noProvenance.problems.map((problem) => problem.code)).toContain(
      "no-provenance",
    );

    const duplicate = fn(
      [...SNAPSHOT, { ...SNAPSHOT[0]! }],
      {},
      { fields: REQUIRED_FIELDS },
    );
    expect(duplicate.ok).toBe(false);
    expect(duplicate.problems.map((problem) => problem.code)).toContain(
      "duplicate-id",
    );
  });

  test("generateCatalog emits a byte-stable module and refuses an invalid catalog", async () => {
    const { generateCatalog } = await catalogModule();
    const generate = generateCatalog as (input: {
      overrides: Record<string, ModelOverride>;
      snapshot?: CatalogEntry[];
      twinBases?: Record<string, string>;
      header?: string;
      fields?: readonly string[];
      name: string;
    }) => string;

    const first = generate({
      overrides: OVERRIDES,
      snapshot: SNAPSHOT,
      fields: REQUIRED_FIELDS,
      name: "ACME_GENERATED_MODELS",
      header: "// generated — do not edit by hand",
    });
    const second = generate({
      overrides: OVERRIDES,
      snapshot: SNAPSHOT,
      fields: REQUIRED_FIELDS,
      name: "ACME_GENERATED_MODELS",
      header: "// generated — do not edit by hand",
    });
    expect(second).toBe(first);
    expect(first.startsWith("// generated — do not edit by hand")).toBe(true);
    expect(first).toContain("export const ACME_GENERATED_MODELS");
    expect(first).toContain("acme-2");

    // the generator refuses a catalog that would not validate
    expect(() =>
      generate({
        overrides: { "acme-1": { name: "Acme 1", note: "no provenance" } },
        fields: REQUIRED_FIELDS,
        name: "ACME_GENERATED_MODELS",
      }),
    ).toThrow();
  });

  test("parseCatalogSource reads an emitted snapshot back into entries", async () => {
    const { generateCatalog, parseCatalogSource } = await catalogModule();
    const generate = generateCatalog as (input: {
      overrides: Record<string, ModelOverride>;
      snapshot?: CatalogEntry[];
      fields?: readonly string[];
      name: string;
    }) => string;
    const parse = parseCatalogSource as (
      source: string,
      name?: string,
    ) => CatalogEntry[];
    const source = generate({
      overrides: OVERRIDES,
      snapshot: SNAPSHOT,
      fields: REQUIRED_FIELDS,
      name: "ACME_GENERATED_MODELS",
    });
    const entries = parse(source, "ACME_GENERATED_MODELS");
    expect(entries.map((entry) => entry.id)).toEqual(["acme-1", "acme-2"]);
    expect(entries[1]?.maxTokens).toBe(64_000);
  });

  test("the module is provider-parametric and host-free at evaluation", async () => {
    const source = await Bun.file(
      join(REPO_ROOT, "src", "pi-roam", "catalog-tooling.ts"),
    ).text();
    expect(source).not.toMatch(/qdiv0|QDivZero/);
    expect(source).not.toMatch(/\bnan\b/);
    expect(source).not.toContain("@earendil-works");

    const dir = mkdtempSync(join(tmpdir(), "catalog-tooling-hostfree-"));
    try {
      const probe = join(dir, "probe.ts");
      const imported = pathToFileURL(
        join(REPO_ROOT, "src", "pi-roam", "catalog-tooling.ts"),
      ).href;
      writeFileSync(
        probe,
        `const mod = await import(${JSON.stringify(imported)});\n` +
          `console.log(JSON.stringify(Object.keys(mod).sort()));\n`,
      );
      const proc = Bun.spawnSync(["bun", probe], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "", HOME: dir },
        stdout: "pipe",
        stderr: "pipe",
      });
      expect(proc.stderr.toString()).toBe("");
      expect(proc.exitCode).toBe(0);
      const keys = JSON.parse(proc.stdout.toString()) as string[];
      expect(keys).toContain("applyOverrides");
      expect(keys).toContain("validateCatalog");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
