/**
 * Golden-output snapshot for the hot path (resource-optimization campaign).
 *
 * Runs the sanitizer, the marker detector, the admission classifier and the
 * bounded JSONL sink over a fixed corpus (bench/snapshot-corpus.ts) and
 * writes the JSON results to a file. `bench/snapshot.json` (the committed
 * baseline) and the current run are compared byte-for-byte by
 * tools/snapshot-diff.sh — proof that an optimization or a build change
 * altered no observable output.
 *
 * This wrapper imports the source tree. bench/snapshot-bundle.ts runs the
 * same corpus over a built bundle (node/bun twins) for cross-target
 * byte-identity (issue #26, P6).
 *
 * Usage: bun bench/snapshot.ts <out.json>
 */

import { writeFileSync } from "node:fs";
import * as sourceCore from "../src/core/index.ts";
import { buildSnapshot } from "./snapshot-corpus.ts";

const out = process.argv[2];
if (!out) {
  console.error("usage: bun bench/snapshot.ts <out.json>");
  process.exit(2);
}

const snapshot = buildSnapshot(sourceCore);
writeFileSync(out, snapshot);
console.log(`snapshot written: ${out} (${snapshot.length} bytes)`);
