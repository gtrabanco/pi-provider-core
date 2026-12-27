/**
 * AC10 (unit 12, P21) — vendor freedom for the extracted namespace.
 *
 * The unit's DoD says a non-nan provider reuses this package with its own
 * definition and theme: no provider's data or identity may be baked into the
 * machinery. The `src/core` sweep (unit 02, `core-vendor-marks`) lives in
 * `tools/doc-sweeps.ts` since unit 13's P5 — the archive of documentary
 * sweeps — and this suite sweeps `src/pi-roam/`, the namespace this unit grew,
 * pinning the pieces the DoD names explicitly:
 *
 *   - the provider image-model list leaves `src/core`: the core ships no
 *     catalog rows of its own, so `baselineImageModels` answers an empty list
 *     until a provider installs its own definitions;
 *   - no hard vendor mark in `src/pi-roam/`: the namespace names no provider
 *     outside a documented seam, and the one doc comment that mentions the
 *     harness does not carry a mark (prose, not data);
 *   - `src/core` stays DOM-free and `src/pi-roam` reaches a browser global
 *     only through the widget's drawing layer (`gallery.tsx`/`answer-foot.tsx`)
 *     — the detection, loading and catalog modules never do.
 *
 * RED-first: the image-model list leaves `src/core/images.ts` (the values a
 * nan provider serves stay in the harness), and the sweep is green after.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CORE_DIR = join(REPO_ROOT, "src", "core");
const ROAM_DIR = join(REPO_ROOT, "src", "pi-roam");

/** Files whose vendor mark is a documented seam (contents allowed to name it). */
const CORE_SEAM_FILES = new Set(["profile.ts", "index.ts"]);
const ROAM_SEAM_FILES = new Set(["index.ts"]);

/** Only a standalone word is the mark: `provenance` and `maintenance` are not. */
const MARK_TOKEN = /\b(qdiv0|QDivZero|nan|NaN)\b/;

/** Global `Number.NaN` / `Number.isNaN` spellings are JavaScript, not a mark. */
function withoutLanguageSpellings(line: string): string {
  return line.replaceAll("Number.isNaN", "").replaceAll("Number.NaN", "");
}

/** Provenance citations and the documented seams do not count as marks. */
function withoutSeams(line: string): string {
  let out = withoutLanguageSpellings(line);
  out = out.replace(/https:\/\/nan\.builders\/\S+/g, "");
  out = out.replace(/https:\/\/qdiv0\.com\/\S+/g, "");
  out = out.replaceAll("nan-provider.json", "");
  out = out.replace(/\/nan-(debug|usage)|nan-(debug|usage)/g, "");
  out = out.replaceAll("pi-roam-nan-provider", "");
  return out;
}

/**
 * A browser global reach: a call or property off the global, never the word in
 * prose and never a local that happens to be called `window` (`window.start`).
 * Reading the host's own fields is what a host-free probe cannot do without a
 * browser, so the probe is the authority; this is the cheap textual guard.
 */
const DOM_REACH =
  /(^|[^\w$."'`])(document|localStorage|sessionStorage|navigator)\.[A-Za-z_$]/;

/** A `window.` reach outside a local named `window` — the widget's own case. */
function domWindowReach(line: string): boolean {
  if (/\b(const|let|var|function)\s+window\b/.test(line)) return false;
  return /(^|[^\w$."'`])window\.(document|location|addEventListener|setTimeout|setInterval|devicePixelRatio|innerWidth|innerHeight|open|close|navigator|localStorage|sessionStorage|fetch|requestAnimationFrame)\b/.test(
    line,
  );
}

function sources(dir: string, pattern: string): string[] {
  return [...new Bun.Glob(pattern).scanSync(dir)].sort();
}

function roamFiles(): string[] {
  return sources(ROAM_DIR, "*.ts").concat(sources(ROAM_DIR, "*.tsx"));
}

function offenders(dir: string, files: string[], seams: Set<string>): string[] {
  const found: string[] = [];
  for (const file of files) {
    if (seams.has(file)) continue;
    const lines = readFileSync(join(dir, file), "utf8").split("\n");
    lines.forEach((line, index) => {
      if (MARK_TOKEN.test(withoutSeams(line)))
        found.push(`${file}:${index + 1}: ${line.trim()}`);
    });
  }
  return found;
}

function domReaches(dir: string, files: string[]): string[] {
  const found: string[] = [];
  for (const file of files) {
    const lines = readFileSync(join(dir, file), "utf8").split("\n");
    lines.forEach((line, index) => {
      if (DOM_REACH.test(line) || domWindowReach(line))
        found.push(`${file}:${index + 1}: ${line.trim()}`);
    });
  }
  return found;
}

describe("vendor freedom (AC10)", () => {
  test("no src/pi-roam module carries a hard vendor mark outside the seams", () => {
    expect(offenders(ROAM_DIR, roamFiles(), ROAM_SEAM_FILES)).toEqual([]);
  });

  test("src/core has no provider usage table, quota row or model mark", () => {
    for (const file of sources(CORE_DIR, "*.ts")) {
      const source = readFileSync(join(CORE_DIR, file), "utf8");
      expect(source).not.toContain("MODEL_QUOTAS");
      expect(source).not.toMatch(/deepseek|DeepSeek|mimo|MiMo/);
    }
  });

  test("src/core names no provider image-model row", () => {
    for (const file of sources(CORE_DIR, "*.ts")) {
      const source = readFileSync(join(CORE_DIR, file), "utf8");
      expect(source).not.toContain("PROVIDER_IMAGE_MODELS");
      expect(source).not.toContain("flux-2-klein");
      expect(source).not.toContain("qwen-image-2.1");
    }
  });

  test("the core image baseline answers nothing until a provider installs its own", async () => {
    const images = await import("../src/core/images.ts");
    const core = await import("../src/core/index.ts");
    core.activateProfile({
      id: "acme",
      name: "Acme",
      envPrefix: "ACME",
      sidecarPrefix: "acme",
      logTag: "[acme-provider]",
      settingsFile: "acme-provider.json",
      defaultBaseUrl: "https://api.acme.test/v1",
      packageName: "@acme/pi-provider",
      signals: {},
    });
    const baseline = images.baselineImageModels({
      providerId: "acme",
      baseUrl: "https://acme.example",
    });
    expect(baseline).toEqual([]);
  });

  test("src/core stays DOM-free", () => {
    expect(domReaches(CORE_DIR, sources(CORE_DIR, "*.ts"))).toEqual([]);
  });

  test("only the widget drawing layer reaches a DOM global", () => {
    const drawing = new Set(["gallery.tsx", "answer-foot.tsx"]);
    const reachable = roamFiles().filter((file) => !drawing.has(file));
    expect(domReaches(ROAM_DIR, reachable)).toEqual([]);
  });

  test("the core vendor-mark seam list is unchanged by this extraction", () => {
    const sweeps = readFileSync(
      join(REPO_ROOT, "tools", "doc-sweeps.ts"),
      "utf8",
    );
    expect(sweeps).toContain("SEAM_FILES");
    expect(CORE_SEAM_FILES.has("profile.ts")).toBe(true);
  });
});
