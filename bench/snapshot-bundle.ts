/**
 * Runs the golden snapshot corpus over a built bundle entry (issue #26, P6).
 *
 *   node bench/snapshot-bundle.ts dist/index.js out-node.json
 *   bun  bench/snapshot-bundle.ts dist-bun/index.js out-bun.json
 *
 * The file is erasable TypeScript on purpose: Node 22.19+ strips the types and
 * runs it directly, so the same corpus proves both targets emit byte-identical
 * output — not just that each bundle imports.
 */

import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { buildSnapshot, type SnapshotApi } from "./snapshot-corpus.ts";

const entry = process.argv[2];
const out = process.argv[3];
if (!entry || !out) {
  console.error("usage: snapshot-bundle <bundle-entry.js> <out.json>");
  process.exit(2);
}

// SAFETY: a built entry re-exports the root surface; the corpus consumes only
// the SnapshotApi slice, whose names the export comparison in
// test/dual-target-bundle.test.ts pins for every entry and both runtimes.
const api = (await import(pathToFileURL(entry).href)) as unknown as SnapshotApi;
const snapshot = buildSnapshot(api);
writeFileSync(out, snapshot);
console.log(`snapshot written: ${out} (${snapshot.length} bytes)`);
