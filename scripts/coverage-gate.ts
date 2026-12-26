#!/usr/bin/env bun
/**
 * Coverage gate (unit 13, AC1/P2): read bun's lcov report and compare the ONE
 * project-level number against the threshold.
 *
 * Why a script and not `bunfig.toml`'s `coverageThreshold`: on bun
 * 1.5.1-canary.1 the object form exits 1 whenever the `lines` key is present
 * (at any value, `lines = 0.0` included with 100% measured lines), a
 * single-key object also exits 1, and the two-key object and the scalar both
 * enforce **per file** — this tree has 23 files at 0.00% functions and a
 * weakest file at 1.46% lines, so no threshold > 0 could ever pass. Probe
 * evidence: SPEC row `AC1 gate probe (P2, BLOCKED)`; decision D6.
 *
 * The measured number is the **project-level** weighted aggregate:
 *   lines     = ΣLH / ΣLF
 *   functions = ΣFNH / ΣFNF
 * Both come from the lcov records, so a big hollow module cannot be hidden
 * behind many small well-covered files (which is what the unweighted
 * per-file average, and bun's own "All files" row, would allow).
 *
 * Usage:
 *   bun run scripts/coverage-gate.ts                       # gate the run that
 *                                                         # produced COVERAGE_LCOV
 *   bun run scripts/coverage-gate.ts --lcov <path>         # explicit report
 *   bun run scripts/coverage-gate.ts --threshold 0.85      # override the floor
 *
 * Exit 0: every measured axis clears the threshold.
 * Exit 1: the coverage table ran and an axis is below the threshold.
 * Exit 2: the report is missing, empty or unreadable — never a silent pass.
 */

import { readFileSync } from "node:fs";

/**
 * Final gate (AC9, P12): the project-level weighted aggregate must clear
 * 0.85 on both axes. The ladder started at the 0.38 day-one floor (D6);
 * each move is its own phase deliverable.
 */
const DEFAULT_THRESHOLD = 0.85;

interface Totals {
  linesFound: number;
  linesHit: number;
  functionsFound: number;
  functionsHit: number;
  files: string[];
}

interface Options {
  lcovPath: string;
  threshold: number;
}

/** Parse the argv: `--lcov <path>` / `--threshold <n>`; anything else is ignored. */
function parseArgs(argv: string[]): Options {
  let lcovPath = process.env.COVERAGE_LCOV ?? "coverage/lcov.info";
  let threshold = DEFAULT_THRESHOLD;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--lcov" && argv[i + 1] !== undefined) {
      lcovPath = argv[i + 1] as string;
      i += 1;
    } else if (arg === "--threshold" && argv[i + 1] !== undefined) {
      const parsed = Number(argv[i + 1]);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
        threshold = parsed;
      }
      i += 1;
    }
  }
  return { lcovPath, threshold };
}

/**
 * Sum the lcov record totals. Each `SF:` block carries `LF`/`LH` (lines
 * found/hit) and `FNF`/`FNH` (functions found/hit); the sums are the
 * weighted aggregate's numerator and denominator.
 */
function parseLcov(text: string): Totals {
  const totals: Totals = {
    linesFound: 0,
    linesHit: 0,
    functionsFound: 0,
    functionsHit: 0,
    files: [],
  };
  for (const block of text.split("end_of_record")) {
    const file = block.match(/^SF:(.+)$/m);
    if (!file) continue;
    totals.files.push(file[1] as string);
    const num = (key: string): number => {
      const match = block.match(new RegExp(`^${key}:(\\d+)$`, "m"));
      return match ? Number(match[1]) : 0;
    };
    totals.linesFound += num("LF");
    totals.linesHit += num("LH");
    totals.functionsFound += num("FNF");
    totals.functionsHit += num("FNH");
  }
  return totals;
}

function percent(hit: number, found: number): number {
  return found === 0 ? 0 : (hit / found) * 100;
}

const { lcovPath, threshold } = parseArgs(process.argv.slice(2));

let report: string;
try {
  report = readFileSync(lcovPath, "utf8");
} catch (error) {
  console.error(
    `coverage-gate: cannot read the lcov report at ${lcovPath} (${
      error instanceof Error ? error.message : String(error)
    })`,
  );
  process.exit(2);
}

const totals = parseLcov(report);
if (totals.files.length === 0 || totals.linesFound === 0) {
  console.error(
    `coverage-gate: the lcov report at ${lcovPath} is empty — refusing to pass vacuously`,
  );
  process.exit(2);
}

const linesPct = percent(totals.linesHit, totals.linesFound);
const functionsPct = percent(totals.functionsHit, totals.functionsFound);
const floorPct = threshold * 100;

console.log(
  `coverage-gate — weighted project-level aggregate over ${totals.files.length} files`,
);
for (const file of totals.files) console.log(`  ${file}`);
console.log(
  `  lines     ${linesPct.toFixed(2)}%  (${totals.linesHit}/${totals.linesFound})  threshold ${floorPct.toFixed(2)}%`,
);
console.log(
  `  functions ${functionsPct.toFixed(2)}%  (${totals.functionsHit}/${totals.functionsFound})  threshold ${floorPct.toFixed(2)}%`,
);

const failures: string[] = [];
if (linesPct < floorPct)
  failures.push(`lines ${linesPct.toFixed(2)}% < ${floorPct.toFixed(2)}%`);
if (functionsPct < floorPct)
  failures.push(
    `functions ${functionsPct.toFixed(2)}% < ${floorPct.toFixed(2)}%`,
  );

if (failures.length > 0) {
  console.error(`coverage-gate: FAIL — ${failures.join("; ")}`);
  process.exit(1);
}

console.log("coverage-gate: PASS");
process.exit(0);
