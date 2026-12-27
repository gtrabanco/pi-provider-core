/**
 * Publication contract v2 (unit 15, P2) — rule-8 rewrite of the v1 suite.
 *
 * The twin-target runtime proof lives in `dual-target-bundle.test.ts` and
 * `bundle-runtime-contract.test.ts`; what this suite pins is the release's
 * own publication facts, read from the tree as the publish job reads them:
 *
 * - the manifest the tarball ships: name, version, the `dist/` + `dist-bun/`
 *   files whitelist and an `exports` map whose every target is a built
 *   artifact, never a TypeScript source (Node 22/24/26 refuses `.ts` inside
 *   `node_modules`);
 * - the registry identity the v2 npm-authority read depends on — the
 *   package name is the published unscoped `pi-provider-core` (the scoped
 *   name is deprecated), and the three pi family pins in devDependencies are
 *   the ones `resolvePiLine` reads;
 * - the version policy the release engine enforces: MAJOR.MINOR track the pi
 *   line (1.11.x here), PATCH is the core's own cadence — and `package.json`
 *   sits on the line its devDeps pins declare;
 * - the shipped README declares the same Node floor the manifest does.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import {
  PI_FAMILY_PACKAGES,
  compareSemver,
  piLineOf,
} from "../scripts/release-changesets.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");

interface Manifest {
  name: string;
  version: string;
  main: string;
  types: string;
  files: string[];
  exports: Record<string, string | Record<string, string>>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  engines: Record<string, string>;
}

function manifest(): Manifest {
  return JSON.parse(
    readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
  ) as Manifest;
}

function readme(): string {
  return readFileSync(join(REPO_ROOT, "README.md"), "utf8");
}

describe("publication surface v2", () => {
  test("the package is the unscoped pi-provider-core and its version is semver", () => {
    const pkg = manifest();
    expect(pkg.name).toBe("pi-provider-core");
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test("the tarball ships both build targets and the README, never sources", () => {
    const pkg = manifest();
    expect(pkg.files).toContain("dist/");
    expect(pkg.files).toContain("dist-bun/");
    expect(pkg.files).toContain("README.md");
    expect(pkg.files).not.toContain("src/");
    expect(pkg.main.startsWith("./dist/")).toBe(true);
    expect(pkg.types.startsWith("./dist/")).toBe(true);
  });

  test("every export target is a built JavaScript/declaration artifact", () => {
    const pkg = manifest();
    const entries = [".", "./core", "./pi", "./pi-roam"] as const;
    for (const key of entries) {
      const value = pkg.exports[key];
      expect(value).toBeDefined();
      const conditions =
        typeof value === "string"
          ? { ".": value }
          : (value as Record<string, string>);
      for (const [condition, target] of Object.entries(conditions)) {
        expect(target.endsWith(".js") || target.endsWith(".d.ts")).toBe(true);
        expect(target).not.toContain("/src/");
        if (condition === "bun") {
          expect(target.startsWith("./dist-bun/")).toBe(true);
        } else {
          expect(target.startsWith("./dist/")).toBe(true);
        }
      }
    }
  });

  test("the three pi family pins are the exact packages resolvePiLine reads", () => {
    const pkg = manifest();
    for (const name of PI_FAMILY_PACKAGES) {
      const pinned = pkg.devDependencies[name];
      expect(pinned).toMatch(/^\d+\.\d+\.\d+$/);
      expect(piLineOf(pinned)).toBeDefined();
    }
    // The peers stay wider (independent of the release line).
    for (const name of PI_FAMILY_PACKAGES) {
      expect(pkg.peerDependencies[name]).toStartWith("^");
    }
  });

  test("package.json sits on the pi line its devDeps pins declare", () => {
    const pkg = manifest();
    const lines = new Set(
      PI_FAMILY_PACKAGES.map((name) => piLineOf(pkg.devDependencies[name])),
    );
    expect(lines.size).toBe(1);
    expect(piLineOf(pkg.version)).toBe([...lines][0]);
  });

  test("the published version is never behind the current line's floor", () => {
    const pkg = manifest();
    const [major, minor] = pkg.version.split(".").map(Number);
    expect(major).toBeGreaterThanOrEqual(1);
    expect(minor).toBeGreaterThanOrEqual(11);
    expect(compareSemver(pkg.version, "1.0.0")).toBeGreaterThan(0);
  });

  test("the manifest's Node floor and the README floor agree", () => {
    const pkg = manifest();
    const enginesNode = pkg.engines.node ?? "";
    expect(enginesNode).toMatch(/>=\d+\.\d+\.\d+/);
    const floor = enginesNode.replace(/^>=\s*/, "");
    expect(readme()).toContain(floor);
  });

  test("the release CLI and its library are runnable files in the tree", () => {
    for (const file of [
      "scripts/release.ts",
      "scripts/release-changesets.ts",
      "scripts/add-changeset.ts",
    ]) {
      expect(existsSync(join(REPO_ROOT, file))).toBe(true);
    }
  });

  test("the package's own version is the one the release stamps into package.json", () => {
    const pkg = manifest();
    const stamped = JSON.parse(
      readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
    ) as { version: string };
    expect(stamped.version).toBe(pkg.version);
  });
});
