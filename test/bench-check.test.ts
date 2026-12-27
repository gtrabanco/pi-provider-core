/**
 * Bench comparator contract (issue #26, P1-P2): the golden snapshot has a
 * committed baseline (bench/snapshot.json, generated from the code at the
 * time of the performance campaign) and a comparator (tools/snapshot-diff.sh)
 * that re-runs bench/snapshot.ts and fails loudly on any byte drift.
 *
 * The contract pinned here is the command a developer and the CI workflow
 * invoke (`bun run bench:check`) plus the failure shape: a readable, bounded
 * diff and exit code 1 when the output differs from the baseline.
 */

import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const TOOL = resolve(REPO_ROOT, "tools", "snapshot-diff.sh");
const BASELINE = resolve(REPO_ROOT, "bench", "snapshot.json");

function packageScripts(): Record<string, string> {
  const pkg = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "package.json"), "utf-8"),
  ) as { scripts?: Record<string, string> };
  return pkg.scripts ?? {};
}

describe("bench comparator contract (#26)", () => {
  test("package.json exposes the bench:check script", () => {
    const script = packageScripts()["bench:check"];
    expect(typeof script).toBe("string");
    expect(script?.trim().length ?? 0).toBeGreaterThan(0);
  });

  test("tools/snapshot-diff.sh exists and is executable", () => {
    expect(existsSync(TOOL)).toBe(true);
    expect(statSync(TOOL).mode & 0o111).toBeGreaterThan(0);
  });

  test("bench:check passes byte-for-byte against the committed baseline", () => {
    expect(existsSync(BASELINE)).toBe(true);
    const proc = Bun.spawnSync([process.execPath, "run", "bench:check"], {
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = `${proc.stdout.toString()}\n${proc.stderr.toString()}`;
    expect(proc.exitCode).toBe(0);
    expect(output).toContain("snapshot");
  }, 60_000);

  test("the committed baseline is formatter-stable (bun fmt --check passes)", () => {
    // .prettierignore keeps bench/snapshot.json out of the formatter: the
    // generator emits JSON.stringify(..., null, 1) bytes that bun fmt would
    // rewrite (2-space indent, collapsed arrays, trailing newline), which
    // would break the byte-for-byte gate after a routine `bun fmt`.
    const proc = Bun.spawnSync([process.execPath, "fmt", "--check", BASELINE], {
      cwd: REPO_ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(proc.exitCode).toBe(0);
  }, 60_000);

  test("a drifted baseline fails with exit 1 and a bounded readable diff", () => {
    expect(existsSync(TOOL)).toBe(true);
    expect(existsSync(BASELINE)).toBe(true);
    const original = readFileSync(BASELINE, "utf-8");
    const anchor = '"reason": "quota-signal"';
    expect(original).toContain(anchor);
    const dir = mkdtempSync(join(tmpdir(), "bench-snapshot-drift-"));
    try {
      const drifted = join(dir, "baseline.json");
      writeFileSync(
        drifted,
        original.replace(anchor, '"reason": "quota-drift"'),
      );
      const proc = Bun.spawnSync(["sh", TOOL, drifted], {
        cwd: REPO_ROOT,
        stdout: "pipe",
        stderr: "pipe",
      });
      const stderr = proc.stderr.toString();
      expect(proc.exitCode).toBe(1);
      expect(stderr).toContain("differs");
      expect(stderr).toContain("quota-drift");
      // The whole 2.7 MB JSON never floods the terminal.
      expect(stderr.length).toBeLessThan(20_000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
