/**
 * The coverage gate (unit 13, AC1/P2): `bun run coverage-gate` reads bun's
 * lcov report and compares ONE project-level number against the threshold —
 * the line-weighted aggregate `ΣLH/ΣLF` (lines) and `ΣFNH/ΣFNF` (functions).
 *
 * Why a script and not `bunfig.toml`'s `coverageThreshold`: on bun
 * 1.5.1-canary.1 the object form exits 1 whenever the `lines` key is present
 * (at any value, 0.0 included), and the two-key object and the scalar both
 * enforce **per file** — 23 files of this tree sit at 0.00% functions, so no
 * threshold > 0 could ever pass. See the SPEC row `AC1 gate probe (P2,
 * BLOCKED)` and decisions D6.
 *
 * These tests pin the contract without running the whole suite: a fixture
 * lcov report is parsed and the verdict is read from the exit code and the
 * printed rows.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = new URL("../scripts/coverage-gate.ts", import.meta.url).pathname;

// Every fixture dir this suite writes is tracked and removed at the end: the
// suite runs on every `bun test` and an unbounded temp dir per row leaked
// thousands of entries into the host's /tmp.
const scratchDirs: string[] = [];

async function scratchDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pi-provider-core-covgate-"));
  scratchDirs.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(
    scratchDirs.map((dir) =>
      rm(dir, { recursive: true, force: true }).catch(() => undefined),
    ),
  );
  scratchDirs.length = 0;
});

/** Minimal lcov record for one file: LH/LF lines, FNH/FNF functions. */
function record(
  path: string,
  lh: number,
  lf: number,
  fnh: number,
  fnf: number,
) {
  return [
    "TN:",
    `SF:${path}`,
    `FNF:${fnf}`,
    `FNH:${fnh}`,
    `LF:${lf}`,
    `LH:${lh}`,
    "end_of_record",
  ].join("\n");
}

interface RunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function runGate(lcov: string, args: string[] = []): Promise<RunResult> {
  const dir = await scratchDir();
  const lcovPath = join(dir, "lcov.info");
  await writeFile(lcovPath, lcov);
  const proc = Bun.spawnSync(["bun", "run", SCRIPT, ...args], {
    env: { ...process.env, COVERAGE_LCOV: lcovPath },
  });
  return {
    exitCode: proc.exitCode,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
}

describe("coverage-gate — project-level aggregate over a lcov report", () => {
  test("the gate reads the lcov report named by COVERAGE_LCOV", async () => {
    const lcov = [
      record("src/a.ts", 900, 1000, 90, 100),
      record("src/b.ts", 800, 1000, 80, 100),
    ].join("\n");
    const run = await runGate(lcov);
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toContain("src/a.ts");
    expect(run.stdout).toContain("src/b.ts");
  });

  test("lines are weighted by file size, not averaged per file", async () => {
    // 90/100 + 10/100 weighted = 50% lines. The per-file average would be 50%
    // too, so use an asymmetric pair to separate the two formulas.
    const lcov = [
      record("src/big.ts", 0, 1000, 0, 100),
      record("src/small.ts", 100, 100, 10, 10),
    ].join("\n");
    const run = await runGate(lcov);
    // weighted lines = 100/1100 = 9.09% -> below the 0.85 gate -> exit 1
    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain("9.09");
    // the per-file average (50%) must NOT be what the gate compares
    expect(run.stdout).toContain("weighted");
  });

  test("functions are weighted the same way (ΣFNH/ΣFNF)", async () => {
    const lcov = [
      record("src/big.ts", 1000, 1000, 0, 100),
      record("src/small.ts", 100, 100, 10, 10),
    ].join("\n");
    const run = await runGate(lcov);
    // weighted functions = 10/110 = 9.09%
    expect(run.exitCode).toBe(1);
    expect(run.stdout).toContain("9.09");
  });

  test("a report clearing the threshold exits 0 with both rows printed", async () => {
    const lcov = [record("src/a.ts", 900, 1000, 90, 100)].join("\n");
    const run = await runGate(lcov);
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toMatch(/lines/i);
    expect(run.stdout).toMatch(/functions/i);
  });

  test("a report below the threshold exits 1 and names the failing axis", async () => {
    const lcov = [record("src/a.ts", 10, 100, 5, 10)].join("\n");
    const run = await runGate(lcov);
    expect(run.exitCode).toBe(1);
    expect(run.stderr.toLowerCase()).toContain("lines");
  });

  test("an empty or missing report fails loudly instead of passing vacuously", async () => {
    const run = await runGate("");
    expect(run.exitCode).toBe(2);
    expect(run.stderr.toLowerCase()).toMatch(/lcov|empty|missing/);
  });

  test("a missing lcov file exits 2, never 0", async () => {
    const dir = await scratchDir();
    const proc = Bun.spawnSync(["bun", "run", SCRIPT], {
      env: { ...process.env, COVERAGE_LCOV: join(dir, "absent.info") },
    });
    expect(proc.exitCode).toBe(2);
    expect(proc.stderr.toString().toLowerCase()).toMatch(/lcov|missing|open/);
  });

  test("the threshold is configurable and defaults to the 0.85 final gate", async () => {
    // 50% lines / 50% functions: below the 0.85 default gate.
    const lcov = [record("src/a.ts", 50, 100, 5, 10)].join("\n");
    const below = await runGate(lcov);
    expect(below.exitCode).toBe(1);
    // ...and a lower threshold on the command line passes the same report.
    const pass = await runGate(lcov, ["--threshold", "0.5"]);
    expect(pass.exitCode).toBe(0);
    // ...and a higher threshold on the command line fails a clearing report.
    const clearing = [record("src/a.ts", 900, 1000, 90, 100)].join("\n");
    const fail = await runGate(clearing, ["--threshold", "0.99"]);
    expect(fail.exitCode).toBe(1);
  });

  test("the 0.85 default is the boundary the gate compares, not a lower one", async () => {
    // 84% lines / 84% functions without a --threshold: the default must fail
    // it. A default relaxed to 0.55 (or any value <= 0.84) would pass here,
    // so this row pins the boundary rather than "some default above 50%".
    const under = [record("src/a.ts", 84, 100, 84, 100)].join("\n");
    const belowDefault = await runGate(under);
    expect(belowDefault.exitCode).toBe(1);
    expect(belowDefault.stderr).toContain("85.00%");
    // 86% clears the same default.
    const over = [record("src/a.ts", 86, 100, 86, 100)].join("\n");
    const aboveDefault = await runGate(over);
    expect(aboveDefault.exitCode).toBe(0);
    expect(aboveDefault.stdout).toContain("threshold 85.00%");
  });
});
