/**
 * Target-API decision harness (issue #26, P4).
 *
 * The issue names two hot-path switches for a compile-time BUILD_TARGET seam:
 * the bounded JSONL sink's `appendFileSync` → `Bun.file().writer` (PoC said
 * 18×) and non-crypto digests → `Bun.hash` (PoC said ~37×). The issue's rule
 * is that a switch lands only with a measured A/B *and* byte-identical
 * observable outputs; anything else is reverted.
 *
 * This harness measures speed and the semantics that decide eligibility:
 * every number and every probe below is printed, so the unit doc quote can be
 * reproduced with `bun bench/target-apis.bench.ts`.
 *
 * Outcome recorded in docs/features/14-perf-chain-twin-build/SPEC.md: neither
 * switch is eligible, so no BUILD_TARGET branch ships. Run this before
 * retrying either one.
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintApiKey } from "../src/core/admission.ts";
import { fingerprintPayload } from "../src/core/cache-anomaly.ts";
import { createBoundedJsonlSink } from "../src/core/jsonl-sink.ts";

const RECORDS = 5_000;
const LINE = `${JSON.stringify({
  event: "attempt",
  ts: 1_735_000_000_000,
  status: 200,
  ms: 42,
  model: "glm5.3",
  note: "x".repeat(120),
})}\n`;
const ROUNDS = 5;

const scratch = mkdtempSync(join(tmpdir(), "target-apis-bench-"));
const reset = (path: string): void => {
  rmSync(path, { force: true });
};
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

function timed(fn: () => void): number {
  const started = performance.now();
  fn();
  return performance.now() - started;
}

// ── 1. JSONL append: appendFileSync vs Bun.file().writer ────────────────────

function sinkRunBytes(path: string): number {
  return existsSync(path) ? readFileSync(path).length : 0;
}

console.log("== JSONL append A/B (interleaved rounds) ==");
const appendRuns: { name: string; run: (path: string) => void }[] = [
  {
    name: "appendFileSync",
    run: (path) => {
      for (let i = 0; i < RECORDS; i += 1) appendFileSync(path, LINE);
    },
  },
  {
    name: "writer+flush-per-record",
    run: (path) => {
      const writer = Bun.file(path).writer();
      for (let i = 0; i < RECORDS; i += 1) {
        writer.write(LINE);
        void writer.flush();
      }
      void writer.end();
    },
  },
  {
    name: "writer-no-flush",
    run: (path) => {
      const writer = Bun.file(path).writer();
      for (let i = 0; i < RECORDS; i += 1) writer.write(LINE);
      void writer.end();
    },
  },
  {
    name: "writer-per-record",
    run: (path) => {
      for (let i = 0; i < RECORDS; i += 1) {
        const writer = Bun.file(path).writer();
        writer.write(LINE);
        void writer.end();
      }
    },
  },
];
const samples = new Map<string, number[]>(
  appendRuns.map((candidate) => [candidate.name, []]),
);
const bytes = new Map<string, number>();
// Interleave the candidates round by round so JIT drift cannot favor one.
for (let round = 0; round < ROUNDS; round += 1) {
  for (const candidate of appendRuns) {
    const path = join(scratch, `${candidate.name}.jsonl`);
    reset(path);
    samples.get(candidate.name)!.push(timed(() => candidate.run(path)));
    bytes.set(candidate.name, sinkRunBytes(path));
  }
}
const sinkMedians = new Map<string, number>();
for (const candidate of appendRuns) {
  sinkMedians.set(
    candidate.name,
    median(samples.get(candidate.name) ?? [Number.NaN]),
  );
}
const appendBaseline = sinkMedians.get("appendFileSync") ?? 1;
for (const [name, value] of sinkMedians) {
  console.log(
    `sink ${name}: median ${value.toFixed(2)} ms / ${RECORDS} records (${bytes.get(name)} bytes) → ${(appendBaseline / value).toFixed(1)}x`,
  );
}

// ── 2. JSONL semantics: what the sink contract needs and writer() breaks ────

console.log("\n== JSONL writer() semantics ==");
{
  const path = join(scratch, "semantics-append.jsonl");
  writeFileSync(path, "existing\n");
  const writer = Bun.file(path).writer();
  writer.write("new\n");
  void writer.end();
  const text = readFileSync(path, "utf8");
  console.log(
    `existing content ${text.includes("existing") ? "kept" : "OVERWRITTEN from offset 0 (no O_APPEND)"} → ${JSON.stringify(text)}`,
  );
}
{
  // Compaction rewrites the file with writeFileSync while a cached writer is
  // still open: the writer's offset is stale after the truncate.
  const path = join(scratch, "semantics-compact.jsonl");
  const writer = Bun.file(path).writer();
  for (let i = 0; i < 5; i += 1) {
    writer.write(`line${i}\n`);
    void writer.flush();
  }
  writeFileSync(path, "kept\n");
  writer.write("after-compact\n");
  void writer.end();
  const text = readFileSync(path, "utf8");
  console.log(
    `open writer across compaction rewrite: ${text.includes("\u0000") ? "CORRUPTED with NUL padding" : "clean"}`,
  );
}
{
  // Two processes appending the same sidecar: the second writer() opens with
  // truncation, so the first process's already-flushed records vanish.
  const path = join(scratch, "semantics-race.jsonl");
  rmSync(path, { force: true });
  const first = Bun.spawn([
    process.execPath,
    "-e",
    `const w = Bun.file(${JSON.stringify(path)}).writer(); w.write("A1\\n"); void w.flush(); await Bun.sleep(250); w.write("A2\\n"); void w.flush(); void w.end();`,
  ]);
  Bun.sleepSync(100);
  const second = Bun.spawnSync([
    process.execPath,
    "-e",
    `const w = Bun.file(${JSON.stringify(path)}).writer(); w.write("B1\\n"); void w.end();`,
  ]);
  await first.exited;
  const raceText = readFileSync(path, "utf8");
  console.log(
    `second writer while first is open: ${JSON.stringify(raceText)}${raceText.includes("A1") ? "" : " (A1 LOST)"} ${second.exitCode === 0 ? "" : "(second failed)"}`,
  );
}
{
  // Process dies before flush: the JS-side buffer is lost.
  const path = join(scratch, "semantics-crash.jsonl");
  rmSync(path, { force: true });
  Bun.spawnSync([
    process.execPath,
    "-e",
    `const w = Bun.file(${JSON.stringify(path)}).writer(); for (let i = 0; i < 3; i++) w.write("line" + i + "\\n"); process.kill(process.pid, "SIGKILL");`,
  ]);
  const text = existsSync(path) ? readFileSync(path, "utf8") : "<missing>";
  console.log(
    `writer records present after SIGKILL before flush: ${JSON.stringify(text)}`,
  );
}
{
  // The real sink: 25 records through a cap of 10 compacts twice. Compare the
  // file content with appendFileSync as the control.
  const path = join(scratch, "semantics-sink.jsonl");
  const sink = createBoundedJsonlSink({
    resolvePath: () => path,
    maxLines: 10,
    warn: () => undefined,
  });
  for (let i = 0; i < 25; i += 1) sink.record({ i });
  const lines = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.length > 0);
  console.log(
    `current sink (appendFileSync): ${lines.length} rows, last ${lines.at(-1)}`,
  );
}

// ── 3. Digests: sha256 vs Bun.hash on the real call sites ───────────────────

console.log("\n== digest A/B (real call-site inputs) ==");
const digestInputs = [
  {
    site: "admission.ts fingerprintApiKey (59-char key)",
    input: `sk-proj-${"A".repeat(51)}`,
    iterations: 20_000,
  },
  {
    site: "cache-anomaly.ts fingerprintPayload (28 KB payload)",
    input: JSON.stringify({
      model: "glm5.3",
      messages: Array.from({ length: 120 }, (_, i) => ({
        role: "user",
        content: `message ${i} ${"x".repeat(200)}`,
      })),
    }),
    iterations: 2_000,
  },
  {
    site: "request-size-guard.ts spill hash (50 KB text)",
    input: `User message: ${"y".repeat(50_000)}`,
    iterations: 2_000,
  },
];
for (const { site, input, iterations } of digestInputs) {
  const sha = (): string => createHash("sha256").update(input).digest("hex");
  const wy = (): bigint => Bun.hash(input);
  const shaSamples: number[] = [];
  const wySamples: number[] = [];
  for (let round = 0; round < 3; round += 1) {
    shaSamples.push(
      timed(() => {
        for (let i = 0; i < iterations; i += 1) sha();
      }),
    );
    wySamples.push(
      timed(() => {
        for (let i = 0; i < iterations; i += 1) wy();
      }),
    );
  }
  const shaUsPerOp = (median(shaSamples) * 1000) / iterations;
  const wyUsPerOp = (median(wySamples) * 1000) / iterations;
  console.log(
    `${site}: sha256 ${shaUsPerOp.toFixed(2)} µs/op vs wyhash ${wyUsPerOp.toFixed(2)} µs/op → ${(shaUsPerOp / wyUsPerOp).toFixed(1)}x (n=${iterations})`,
  );
}
console.log(
  "  digests are observable outputs: fingerprintApiKey (admission ledger key), fingerprintPayload (persisted payload_sha256, compared across processes), spill hash (file name in the returned pointer), debug-report md5 labels, prepare-python sha256 verified against the CLI receipt. wyhash exists only under bun, so a twin-target switch would make node and bun emit different bytes.",
);
console.log(
  `  real call sites unchanged: ${fingerprintApiKey("sk-probe")} / ${fingerprintPayload({ a: 1 })?.slice(0, 16)}…`,
);

rmSync(scratch, { recursive: true, force: true });
