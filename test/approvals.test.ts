/**
 * Local quote/approval persistence — behavioral micro-tests (unit 13, P10 /
 * AC7).
 *
 * Chain paths covered (src/core/approvals.ts — the agent-dir sidecars the
 * GPU quote/approve/launch tools read and write):
 *   - the two sidecar names derive from the active profile (`gpuQuotesFile`
 *     / `gpuApprovalsFile` use the profile's `sidecarPrefix`);
 *   - `cacheGpuQuotes` validates every quote, merges by id (a re-quote of the
 *     same id replaces the record), stamps `kind` + `cached_at`, and bounds
 *     the store at 200 records (the oldest drop off the front);
 *   - `readCachedGpuQuotes` tolerates a missing file, a non-array JSON body
 *     and malformed rows (only a row with a string id survives);
 *   - `findCachedGpuQuote` answers by id and undefined when absent;
 *   - `writeGpuApproval` replaces the record with the same `quote_id` (a
 *     re-approval never duplicates the row), bounds the store at 200, and is
 *     crash-consistent (temp file + rename, mode 0600);
 *   - `readGpuApprovals` / `readGpuApproval` tolerate the same garbage and
 *     filter by `quote_id`;
 *   - an `agentDir` argument redirects both sidecars to that dir.
 *
 * Error taxonomy declared:
 *   4xx — not raised here: this module reads and writes local JSON sidecars,
 *         it makes no request; a malformed quote passed to `cacheGpuQuotes`
 *         throws `GpuPolicyError` (`invalid_quote`) BEFORE any write;
 *   5xx — not raised here (local disk only);
 *   timeout — not raised here;
 *   partial stream — not raised here; a corrupt/partial JSON file is read as
 *         an empty (or filtered) list rather than thrown, so a half-written
 *         sidecar never breaks the tool surface.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  cacheGpuQuotes,
  findCachedGpuQuote,
  gpuApprovalsFile,
  gpuQuotesFile,
  readCachedGpuQuotes,
  readGpuApproval,
  readGpuApprovals,
  writeGpuApproval,
} from "../src/core/approvals.ts";
import {
  GpuPolicyError,
  type GpuApprovalRecord,
  type GpuQuote,
} from "../src/core/policy.ts";
import { activateProfile, deactivateProfile } from "../src/core/profile.ts";
import { dummyProfile, throwawayAgentDir } from "./helpers/index.ts";

const PROFILE = dummyProfile({ id: "micro", envPrefix: "MICRO" });

let scratch: ReturnType<typeof throwawayAgentDir>;

beforeEach(() => {
  activateProfile(PROFILE);
  scratch = throwawayAgentDir("pi-provider-core-approvals-");
});

afterEach(() => {
  scratch.cleanup();
  deactivateProfile();
});

/** A valid quote fixture matching the policy's required shape. */
function quote(overrides: Partial<GpuQuote> = {}): GpuQuote {
  return {
    id: "q-1",
    model: "micro-chat-1",
    gpu: "A100",
    region: "eu",
    spot: false,
    hourly_micros: 500_000,
    max_cost_micros: 2_000_000,
    expires_at: "2026-12-26T23:59:59.000Z",
    compatibility: "verified",
    requires_consent: false,
    ...overrides,
  };
}

/** A valid approval record fixture. */
function approval(
  overrides: Partial<GpuApprovalRecord> = {},
): GpuApprovalRecord {
  return {
    quote_id: "q-1",
    max_micros: 2_000_000,
    expires_at: "2026-12-26T23:59:59.000Z",
    accept_unverified: false,
    accept_restricted: false,
    approved_at: "2026-12-26T10:00:00.000Z",
    ...overrides,
  };
}

describe("the profile-derived sidecar names", () => {
  test("both files carry the profile's sidecar prefix", () => {
    expect(gpuQuotesFile()).toBe("micro-gpu-quotes.json");
    expect(gpuApprovalsFile()).toBe("micro-gpu-approvals.json");
  });
});

describe("cacheGpuQuotes / readCachedGpuQuotes / findCachedGpuQuote", () => {
  test("caches validated quotes with their kind and timestamp and reads them back", async () => {
    const records = await cacheGpuQuotes([quote()], {
      kind: "inference",
      now: new Date("2026-12-26T10:00:00.000Z"),
      agentDir: scratch.dir,
    });
    expect(records.length).toBe(1);
    expect(records[0]).toMatchObject({
      id: "q-1",
      kind: "inference",
      cached_at: "2026-12-26T10:00:00.000Z",
    });
    const read = await readCachedGpuQuotes(scratch.dir);
    expect(read.map((q) => q.id)).toEqual(["q-1"]);
    expect(
      (await findCachedGpuQuote("q-1", { agentDir: scratch.dir }))?.model,
    ).toBe("micro-chat-1");
    expect(
      await findCachedGpuQuote("q-missing", { agentDir: scratch.dir }),
    ).toBeUndefined();
  });

  test("a re-quote of the same id replaces the record instead of duplicating it", async () => {
    await cacheGpuQuotes([quote()], {
      kind: "inference",
      now: new Date("2026-12-26T10:00:00.000Z"),
      agentDir: scratch.dir,
    });
    await cacheGpuQuotes([quote({ hourly_micros: 400_000 })], {
      kind: "train",
      now: new Date("2026-12-26T10:05:00.000Z"),
      agentDir: scratch.dir,
    });
    const read = await readCachedGpuQuotes(scratch.dir);
    expect(read.length).toBe(1);
    expect(read[0]).toMatchObject({
      id: "q-1",
      kind: "train",
      hourly_micros: 400_000,
    });
  });

  test("an invalid quote throws GpuPolicyError before any write", async () => {
    await expect(
      cacheGpuQuotes([{ id: "", max_cost_micros: 1 } as unknown as GpuQuote], {
        kind: "inference",
        agentDir: scratch.dir,
      }),
    ).rejects.toBeInstanceOf(GpuPolicyError);
    expect(existsSync(join(scratch.dir, gpuQuotesFile()))).toBe(false);
  });

  test("the store is bounded at 200 records: the oldest are dropped", async () => {
    const quotes = Array.from({ length: 205 }, (_, i) =>
      quote({ id: `q-${String(i).padStart(3, "0")}` }),
    );
    await cacheGpuQuotes(quotes, {
      kind: "inference",
      now: new Date("2026-12-26T10:00:00.000Z"),
      agentDir: scratch.dir,
    });
    const read = await readCachedGpuQuotes(scratch.dir);
    expect(read.length).toBe(200);
    expect(read[0]!.id).toBe("q-005");
    expect(read.at(-1)!.id).toBe("q-204");
  });

  test("a missing file, a non-array JSON body, and malformed rows never throw", async () => {
    expect(await readCachedGpuQuotes(scratch.dir)).toEqual([]);
    writeFileSync(
      join(scratch.dir, gpuQuotesFile()),
      JSON.stringify({ not: "an array" }),
    );
    expect(await readCachedGpuQuotes(scratch.dir)).toEqual([]);
    writeFileSync(
      join(scratch.dir, gpuQuotesFile()),
      JSON.stringify([
        {
          id: "q-ok",
          max_cost_micros: 1,
          expires_at: "2030-01-01T00:00:00Z",
          compatibility: "verified",
          requires_consent: false,
        },
        { nothing: true },
        null,
        { id: 42 },
      ]),
    );
    const rows = await readCachedGpuQuotes(scratch.dir);
    expect(rows.map((r) => r.id)).toEqual(["q-ok"]);
  });
});

describe("writeGpuApproval / readGpuApprovals / readGpuApproval", () => {
  test("writes the record crash-consistently (temp + rename, mode 0600) and reads it back", async () => {
    const written = await writeGpuApproval(approval(), scratch.dir);
    expect(written.quote_id).toBe("q-1");
    const path = join(scratch.dir, gpuApprovalsFile());
    expect(existsSync(path)).toBe(true);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    // the temp file is renamed away, never left behind
    expect(existsSync(`${path}.${process.pid}.tmp`)).toBe(false);
    expect(JSON.parse(readFileSync(path, "utf8"))).toHaveLength(1);

    expect(await readGpuApproval("q-1", scratch.dir)).toMatchObject({
      quote_id: "q-1",
      max_micros: 2_000_000,
    });
    expect(await readGpuApproval("q-missing", scratch.dir)).toBeUndefined();
  });

  test("a re-approval of the same quote replaces the record instead of duplicating it", async () => {
    await writeGpuApproval(approval({ max_micros: 1_000_000 }), scratch.dir);
    await writeGpuApproval(approval({ max_micros: 3_000_000 }), scratch.dir);
    const rows = await readGpuApprovals(scratch.dir);
    expect(rows.length).toBe(1);
    expect(rows[0]!.max_micros).toBe(3_000_000);
  });

  test("the store is bounded at 200 records", async () => {
    for (let i = 0; i < 205; i += 1) {
      await writeGpuApproval(
        approval({ quote_id: `q-${String(i).padStart(3, "0")}` }),
        scratch.dir,
      );
    }
    const rows = await readGpuApprovals(scratch.dir);
    expect(rows.length).toBe(200);
    expect(rows[0]!.quote_id).toBe("q-005");
  });

  test("a missing or non-array approvals file reads as an empty list", async () => {
    expect(await readGpuApprovals(scratch.dir)).toEqual([]);
    writeFileSync(
      join(scratch.dir, gpuApprovalsFile()),
      JSON.stringify({ nope: true }),
    );
    expect(await readGpuApprovals(scratch.dir)).toEqual([]);
    writeFileSync(
      join(scratch.dir, gpuApprovalsFile()),
      JSON.stringify([approval(), { not: "a record" }, { quote_id: 7 }]),
    );
    const rows = await readGpuApprovals(scratch.dir);
    expect(rows.length).toBe(1);
    expect(rows[0]!.quote_id).toBe("q-1");
  });
});
