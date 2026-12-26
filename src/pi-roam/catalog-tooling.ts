/**
 * Catalog tooling: the snapshot+overrides generator and validator a
 * pi-roam provider runs so a model catalog update is a data PR.
 *
 * A provider's catalog is a pair: the **overrides table** (the one
 * hand-maintained source, every entry carrying a provenance note) and the
 * **emitted snapshot** (the committed module the runtime serves). This module
 * turns the first into the second and validates either:
 *
 *   - `applyOverrides(snapshot, overrides)` folds an overrides table over a
 *     snapshot: declared fields replace one-for-one, a new id enters as an
 *     entry, and an override field the snapshot's shape does not declare is
 *     refused rather than guessed.
 *   - `deriveTwins(overrides, twinBases)` copies a base entry's capability
 *     fields onto its twin, so a derived entry can never drift from its base.
 *   - `validateCatalog(snapshot, overrides, { fields })` answers every problem
 *     it finds — a missing required field, an override with no snapshot row,
 *     a note with no provenance (no URL and no date), a duplicate id. It
 *     never throws, so a CI step reads the verdict.
 *   - `generateCatalog(input)` emits the snapshot source text: byte-stable for
 *     the same input, header-carrying, and refused when the catalog would not
 *     validate.
 *   - `parseCatalogSource(source, name?)` reads an emitted source back into
 *     entries, so a deployment can diff the artifact against the table.
 *
 * Everything provider-specific arrives as input: the field list, the override
 * table, the twin bases, the export name, the header lines. No provider id,
 * catalog row, quota or endpoint appears here — a second provider reuses the
 * tooling with its own data.
 */

/** One override block: the fields a catalog entry may carry plus its provenance note. */
export interface CatalogOverride {
  /** Display name. */
  name?: string;
  /** Whether the model reasons. */
  reasoning?: boolean;
  /** Context window, in tokens. */
  contextWindow?: number;
  /** Max output tokens. */
  maxTokens?: number;
  /** Streaming api the entry rides, when it differs from the provider default. */
  api?: string;
  /** Provenance note: where the values were confirmed (URL and/or date). */
  note: string;
  /** Any further declared capability field. */
  [field: string]: unknown;
}

/** One emitted catalog entry: an id plus the fields the snapshot declares. */
export interface CatalogSnapshotEntry {
  id: string;
  [field: string]: unknown;
}

/** The field list a catalog is validated against (the note is always required). */
export interface CatalogValidationOptions {
  fields: readonly string[];
}

/** One problem `validateCatalog` found, named by a stable code. */
export interface CatalogProblem {
  code: "missing-field" | "orphan-override" | "no-provenance" | "duplicate-id";
  id?: string;
  detail: string;
}

/** The validator's verdict: a boolean plus every problem found. */
export interface CatalogValidation {
  ok: boolean;
  problems: CatalogProblem[];
}

/** What `generateCatalog` emits. */
export interface GenerateCatalogInput {
  /** The hand-maintained overrides table, keyed by model id. */
  overrides: Record<string, CatalogOverride>;
  /** The snapshot the overrides fold over; an override may leave a field out. */
  snapshot?: readonly CatalogSnapshotEntry[];
  /** Twin id → base id, applied before the overrides are folded in. */
  twinBases?: Record<string, string>;
  /** Lines emitted verbatim above the export (a "do not edit" header). */
  header?: string;
  /** Required fields every emitted entry must carry. */
  fields?: readonly string[];
  /** The exported const name. */
  name: string;
}

/**
 * The fields a twin copies from its base: the capability values a transport
 * twin shares with the model it mirrors. `name`, `note` and the transport-only
 * keys stay the twin's own.
 */
const TWIN_CAPABILITIES = [
  "reasoning",
  "input",
  "cost",
  "contextWindow",
  "maxTokens",
  "reasoningEffortValues",
  "thinkingLevelMap",
  "promptCache",
  "toolsRequireEffortNone",
  "toolsNeverOnChat",
] as const;

/** A note proves its provenance when it carries a URL or a date. */
const PROVENANCE_URL = /https?:\/\//;
const PROVENANCE_DATE = /\d{4}-\d{2}-\d{2}/;

/**
 * Fold an overrides table over a snapshot.
 *
 * A declared field replaces the entry's value one-for-one (the snapshot's own
 * value wins when the override leaves the field out). An override field the
 * snapshot's entry shape does not declare is refused: guessing what a field
 * means is how a catalog starts lying about a model.
 */
export function applyOverrides(
  snapshot: readonly CatalogSnapshotEntry[],
  overrides: Record<string, CatalogOverride>,
): CatalogSnapshotEntry[] {
  const byId = new Map<string, CatalogSnapshotEntry>();
  for (const entry of snapshot) byId.set(entry.id, { ...entry });

  for (const [id, override] of Object.entries(overrides)) {
    const existing = byId.get(id);
    if (!existing) {
      byId.set(id, { id, ...override });
      continue;
    }
    const known = new Set(Object.keys(existing));
    for (const field of Object.keys(override)) {
      if (!known.has(field)) {
        throw new Error(
          `catalog override "${id}" declares "${field}", which the snapshot entry does not declare`,
        );
      }
    }
    const merged: CatalogSnapshotEntry = { ...existing };
    for (const [field, value] of Object.entries(override)) {
      if (value !== undefined) merged[field] = value;
    }
    byId.set(id, merged);
  }

  return [...byId.values()];
}

/**
 * Derive each twin's capability fields from its base.
 *
 * The twin's own fields (`name`, `note`, the transport keys) are left alone;
 * only the capability values the base declares are copied. An unknown base or
 * a twin with no override block is refused at table time rather than emitted.
 */
export function deriveTwins(
  overrides: Record<string, CatalogOverride>,
  twinBases: Record<string, string>,
): Record<string, CatalogOverride> {
  const derived: Record<string, CatalogOverride> = { ...overrides };

  for (const [twinId, baseId] of Object.entries(twinBases)) {
    const base = overrides[baseId];
    if (!base)
      throw new Error(
        `responses twin "${twinId}" names unknown base "${baseId}"`,
      );
    const twin = derived[twinId];
    if (!twin)
      throw new Error(`responses twin "${twinId}" has no override block`);
    const copied: Record<string, unknown> = { ...twin };
    for (const field of TWIN_CAPABILITIES) {
      const value = base[field] as unknown;
      if (value !== undefined && copied[field] === undefined) {
        copied[field] = Array.isArray(value) ? [...value] : value;
      }
    }
    derived[twinId] = copied as CatalogOverride;
  }

  return derived;
}

/**
 * Validate a catalog against the field list it declares.
 *
 * Every problem found is answered in one verdict rather than thrown, so a
 * caller (a CI step, the generator itself) reads the whole list instead of the
 * first failure. Provenance is checked on the note: a catalog entry without a
 * confirmable source is a guess.
 */
export function validateCatalog(
  snapshot: readonly CatalogSnapshotEntry[],
  overrides: Record<string, CatalogOverride>,
  options: CatalogValidationOptions,
): CatalogValidation {
  const problems: CatalogProblem[] = [];
  const seen = new Set<string>();

  for (const entry of snapshot) {
    if (seen.has(entry.id)) {
      problems.push({
        code: "duplicate-id",
        id: entry.id,
        detail: `entry "${entry.id}" is declared twice`,
      });
    }
    seen.add(entry.id);

    for (const field of options.fields) {
      const value = entry[field];
      if (value === undefined || value === null || value === "") {
        problems.push({
          code: "missing-field",
          id: entry.id,
          detail: `entry "${entry.id}" declares no "${field}"`,
        });
      }
    }

    const note = typeof entry.note === "string" ? entry.note : "";
    if (!PROVENANCE_URL.test(note) && !PROVENANCE_DATE.test(note)) {
      problems.push({
        code: "no-provenance",
        id: entry.id,
        detail: `entry "${entry.id}" carries no provenance note (no URL, no date)`,
      });
    }
  }

  for (const id of Object.keys(overrides)) {
    if (!seen.has(id)) {
      problems.push({
        code: "orphan-override",
        id,
        detail: `overrides table has "${id}", which the snapshot never declares`,
      });
    }
  }

  return { ok: problems.length === 0, problems };
}

/**
 * Emit the snapshot source text from the overrides table.
 *
 * The tables are folded in the order the caller declared them, the entries are
 * serialized with a stable key order, and the output depends on nothing else —
 * the same input answers the same bytes, so a regeneration that changes
 * nothing produces an empty diff. A catalog the validator refuses is thrown
 * before a single byte is emitted.
 */
export function generateCatalog(input: GenerateCatalogInput): string {
  const fields =
    input.fields ??
    (["name", "reasoning", "contextWindow", "maxTokens", "note"] as const);
  const overrides = input.twinBases
    ? deriveTwins(input.overrides, input.twinBases)
    : input.overrides;
  const entries = applyOverrides(input.snapshot ?? [], overrides);
  const verdict = validateCatalog(entries, overrides, { fields });
  if (!verdict.ok) {
    const detail = verdict.problems
      .map((problem) => `${problem.code}:${problem.id ?? ""} ${problem.detail}`)
      .join("; ");
    throw new Error(`catalog will not validate — ${detail}`);
  }

  const header =
    input.header ??
    `// Auto-generated by the catalog tooling. Do not edit by hand.`;
  const body = JSON.stringify({ entries }, null, 2)
    .split("\n")
    .map((line, index) => (index === 0 ? line : `  ${line}`))
    .join("\n");
  return `${header}\n\nexport const ${input.name} = ${body};\n`;
}

/**
 * Read an emitted snapshot source back into entries.
 *
 * The emitted file is a real module — `export const <name> = { entries: [...] }`
 * — so parsing it is reading JSON out of the module's own artifact, without
 * importing it. `name` is optional: the emitter's shape is the same for every
 * provider, and a second provider's snapshot reads the same way.
 */
export function parseCatalogSource(
  source: string,
  name = "entries",
): CatalogSnapshotEntry[] {
  const exportAt = source.search(/export\s+const\s+/);
  if (exportAt < 0)
    throw new Error("catalog source carries no exported snapshot");
  const equalsAt = source.indexOf("=", exportAt);
  if (equalsAt < 0) throw new Error("catalog source has no assignment to read");
  const body = source
    .slice(equalsAt + 1)
    .trim()
    .replace(/;\s*$/, "");
  const parsed: unknown = JSON.parse(body);
  if (Array.isArray(parsed)) return parsed as CatalogSnapshotEntry[];
  if (
    parsed !== null &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { entries?: unknown }).entries)
  ) {
    return (parsed as { entries: CatalogSnapshotEntry[] }).entries;
  }
  throw new Error(
    `catalog source "${name}" answers neither an array nor an { entries } object`,
  );
}
