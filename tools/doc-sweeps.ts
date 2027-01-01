#!/usr/bin/env bun
/**
 * Documentary sweeps (unit 13, P5 / AC4).
 *
 * Four textual sweeps used to run inside `bun test` as ordinary suites:
 * `test/core-vendor-marks.test.ts` (the `rg -n "qdiv0|QDivZero|nan|NaN"
 * src/core -g '*.ts'` sweep), the textual rows of
 * `test/profile-identity-sweep.test.ts`, the textual pins of
 * `test/unit-12-closeout.test.ts` and the textual rows of
 * `test/manifest-contract.test.ts`. They pin documentary facts — a vendor
 * mark in a core source file, a changeset fragment naming its issue, a
 * README paragraph — over the same source files every `bun test` run already
 * reads. That is the cheapest way to make the assertions true on every run;
 * they do not need a `.test.ts` file to be.
 *
 * The guarantees move here with the owner's explicit confirmation for this
 * unit: those lines leave the test budget without losing their guarantee. The
 * script is invoked by the workflow CI (P14) and at close-out (P16), and it
 * lives in `tools/` rather than `scripts/` on purpose — `scripts/` is the
 * published build/release tooling, `tools/` is the documentary surface that
 * travels with the repository, never in the npm tarball.
 *
 * Every row is the same assertion the retired suite made, with the same
 * tolerances (the documented seams, `Number.NaN` language spellings, the
 * vendor command names). The script prints one line per row and exits 1 the
 * moment a row fails, naming the offenders — a silent pass would be exactly
 * the vacuous gate the coverage entry exists to refuse.
 *
 * Usage:
 *   bun run tools/doc-sweeps.ts
 *
 * Exit 0: every sweep row holds.
 * Exit 1: a row failed — the offender list is printed above the summary.
 * Exit 2: the tree is not where the script was pointed (no `src/core`).
 *
 * The rows are the retired suites' own assertions, row for row: the seam
 * tolerances, the named hard marks, the changeset fragments naming their
 * issue, the extraction headers and the peer pins. The script prints its
 * summary and exit code; the workflow CI and the close-out run it beside the
 * gate, so a broken row stops the pipeline without spending a test-file line.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CORE_DIR = join(REPO_ROOT, "src", "core");
const ROAM_DIR = join(REPO_ROOT, "src", "pi-roam");
const CHANGESET_DIR = join(REPO_ROOT, ".changesets");

interface Row {
  id: string;
  ok: boolean;
  detail: string;
}

const rows: Row[] = [];

function needsTree(id: string, dir: string): boolean {
  if (existsSync(dir)) return true;
  record(id, false, `missing directory: ${dir}`);
  return false;
}

function record(id: string, ok: boolean, detail: string): void {
  rows.push({ id, ok, detail });
}

function read(file: string): string {
  return readFileSync(file, "utf8");
}

function dirFiles(dir: string): string[] {
  return readdirSync(dir).sort();
}

function failOnOffenders(id: string, offenders: string[]): void {
  record(
    id,
    offenders.length === 0,
    offenders.length === 0
      ? "clean"
      : `${offenders.length} offender(s):\n    ${offenders.join("\n    ")}`,
  );
}

// ---------------------------------------------------------------------------
// core-vendor-marks: the AC3 sweep over src/core
// ---------------------------------------------------------------------------

/**
 * Files whose vendor mark is a documented seam (contents allowed to name it).
 * `provider-state.ts` carries the vendor's persisted settings key
 * (`<prefix>GpuShellBlocked`, issue #41 deviation 5): a data key, not a public
 * API mark, deliberately kept until the vendor migrates.
 */
const SEAM_FILES = new Set(["profile.ts", "index.ts", "provider-state.ts"]);

/** The AC sweep pattern: `qdiv0`, `QDivZero`, `nan` or `NaN`, case-sensitive. */
const VENDOR_MARK = /qdiv0|QDivZero|nan|NaN/;

/**
 * Exported symbol names that carry the config-schema module's mark: the
 * stability contract keeps these names as deprecated aliases, so they are part
 * of the seam, together with the provider-agnostic canonical names they alias.
 */
const SEAM_IDENTIFIERS = [
  "loadProfileConfig",
  "parseProfileConfig",
  "ProfileConfig",
  "GatewayParanoidMode",
  "withProfilePlatformFeatures",
  "registerProfileAutoRouter",
  "PROFILE_CONFIG_FILE",
  "createOpenAICompatibleProvider",
  "OpenAICompatibleProviderOptions",
  "fetchOpenAICompatibleModels",
  "OPENAI_COMPAT_API",
  "OpenAIChatApi",
  "resolveProviderImageSize",
  "validateProviderImageSize",
  "CreateProviderImagesApiOptions",
  "parseCliVersion",
  "isGenericBadRequest",
  "resolveProviderApiKey",
  "loadQdiv0Config",
  "parseQdiv0Config",
  "Qdiv0Config",
  "Qdiv0ParanoidMode",
  "withQdiv0PlatformFeatures",
  "registerQdiv0AutoRouter",
  "QDIV0_CONFIG_FILE",
] as const;

/** Global `Number.NaN` / `Number.isNaN` spellings are JavaScript, not a mark. */
function withoutLanguageSpellings(line: string): string {
  return line.replaceAll("Number.isNaN", "").replaceAll("Number.NaN", "");
}

/** Strip the documented seam occurrences so they do not count as marks. */
function withoutSeams(line: string): string {
  let out = withoutLanguageSpellings(line);
  for (const name of SEAM_IDENTIFIERS) out = out.replaceAll(name, "");
  out = out.replaceAll("./profile-config.ts", "");
  out = out.replace(/https:\/\/qdiv0\.com\/\S+/g, "");
  out = out.replace(/https:\/\/nan\.builders\/\S+/g, "");
  out = out.replaceAll("nan-provider.json", "");
  return out;
}

/** A command whose own name is the vendor's (`/nan-debug`, `/nan-usage`). */
function vendorCommandName(line: string): boolean {
  return /\/nan-(debug|usage)|nan-(debug|usage)/.test(line);
}

function coreSourceFiles(): string[] {
  return dirFiles(CORE_DIR).filter((name) => name.endsWith(".ts"));
}

function readCore(file: string): string {
  return read(join(CORE_DIR, file));
}

const namedHardMarks = [
  'ROUTER_PROVIDER_ID = "qdiv0"',
  'DECIDER_PROVIDER_PRECEDENCE = ["qdiv0"]',
  "[pi-qdiv0-unlimited]",
  "QDivZero stream timed out",
  "exceeds QDivZero gateway limit",
  ".qdiv0/spill",
  '"qdiv0", id',
  '"nan-admission-shadow.jsonl"',
  'options.providerId ?? "nan"',
  'ADMISSION_SHADOW_FILE = "nan',
  'NAN_GPU_CLI_BIN = "nan"',
];

const coreFiles = () => coreSourceFiles();

if (!needsTree("tree: src/core is present", CORE_DIR)) {
  console.error("doc-sweeps: the tree is not where the script was pointed");
  process.exit(2);
}

// AC3: no hard mark outside the seams.
{
  const offenders: string[] = [];
  let scanned = 0;
  for (const file of coreFiles()) {
    if (SEAM_FILES.has(file)) continue;
    readCore(file)
      .split("\n")
      .forEach((line, index) => {
        scanned += 1;
        if (VENDOR_MARK.test(withoutSeams(line)) && !vendorCommandName(line)) {
          offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
  }
  record(
    "core-vendor-marks: no hard vendor mark outside the documented seams",
    offenders.length === 0,
    offenders.length === 0
      ? `clean (${coreFiles().length} files, ${scanned} lines)`
      : `${offenders.length} offender(s):\n    ${offenders.join("\n    ")}`,
  );
}

// AC3: the named hard marks stay gone.
{
  const all = coreFiles().map(readCore).join("\n");
  failOnOffenders(
    "core-vendor-marks: the named hard marks stay gone",
    namedHardMarks.filter((mark) => all.includes(mark)),
  );
}

// AC3: the router identity is resolved from the profile, never a literal.
{
  const autoRouter = readCore("auto-router.ts");
  const decisionRouter = readCore("decision-router.ts");
  const problems: string[] = [];
  if (autoRouter.includes('= "qdiv0"'))
    problems.push('auto-router.ts has = "qdiv0"');
  if (!autoRouter.includes("routerProviderId()"))
    problems.push("auto-router.ts lost routerProviderId()");
  if (decisionRouter.includes('["qdiv0"]'))
    problems.push('decision-router.ts has ["qdiv0"]');
  if (!decisionRouter.includes("deciderProviderPrecedence()"))
    problems.push("decision-router.ts lost deciderProviderPrecedence()");
  failOnOffenders(
    "core-vendor-marks: the router identity is resolved from the profile",
    problems,
  );
}

// AC3: the spill path derives from the profile id.
{
  const guard = readCore("request-size-guard.ts");
  const problems: string[] = [];
  if (!guard.includes("defaultSpillDir"))
    problems.push("request-size-guard.ts lost defaultSpillDir");
  if (!/\.\$\{activeProfile\(\)\.id\.toLowerCase\(\)\}/.test(guard))
    problems.push("request-size-guard.ts lost the profile-derived spill path");
  failOnOffenders(
    "core-vendor-marks: the spill path derives from the profile",
    problems,
  );
}

// AC3: no module logs under a vendor's own tag.
{
  const offenders: string[] = [];
  for (const file of coreFiles()) {
    if (SEAM_FILES.has(file)) continue;
    readCore(file)
      .split("\n")
      .forEach((line, index) => {
        if (/\[(nan|qdiv0|pi-nan|pi-qdiv0)-provider\]/.test(line)) {
          offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        }
      });
  }
  failOnOffenders(
    "core-vendor-marks: no module logs under a vendor's own tag",
    offenders,
  );
}

// AC3: the mid-conversation sidecar name is not a vendor literal.
{
  const midConvo = readCore("mid-convo-system.ts");
  const problems: string[] = [];
  if (midConvo.includes('"nan-mid-convo-system.jsonl"'))
    problems.push("mid-convo-system.ts carries the vendor sidecar literal");
  if (!midConvo.includes("sidecarFile("))
    problems.push("mid-convo-system.ts lost sidecarFile(");
  failOnOffenders(
    "core-vendor-marks: the mid-conversation sidecar name derives from the profile",
    problems,
  );
}

// AC3: the admission shadow sidecar name derives from the profile.
{
  const admission = readCore("admission.ts");
  const problems: string[] = [];
  if (admission.includes('"nan-admission-shadow.jsonl"'))
    problems.push("admission.ts carries the vendor shadow sidecar literal");
  if (!admission.includes("sidecarFile("))
    problems.push("admission.ts lost sidecarFile(");
  failOnOffenders(
    "core-vendor-marks: the admission shadow sidecar name derives from the profile",
    problems,
  );
}

// AC3: the GPU CLI binary name derives from the profile, never a literal.
{
  const cli = readCore("cli.ts");
  const shellGuard = readCore("shell-guard.ts");
  const problems: string[] = [];
  if (cli.includes('NAN_GPU_CLI_BIN = "nan"'))
    problems.push('cli.ts carries NAN_GPU_CLI_BIN = "nan"');
  if (cli.includes('?? "nan"')) problems.push('cli.ts carries ?? "nan"');
  if (!cli.includes("gpuCliBin()")) problems.push("cli.ts lost gpuCliBin()");
  if (shellGuard.includes('base === "nan"'))
    problems.push('shell-guard.ts carries base === "nan"');
  failOnOffenders(
    "core-vendor-marks: the GPU CLI binary name derives from the profile",
    problems,
  );
}

// AC3: the reasoning-only guard scopes to the profile provider, not a literal.
{
  const guard = readCore("reasoning-only-stream-guard.ts");
  const problems: string[] = [];
  if (guard.includes('options.providerId ?? "nan"'))
    problems.push("reasoning-only-stream-guard.ts carries a vendor default");
  if (guard.includes("NaN timed out the stream"))
    problems.push(
      "reasoning-only-stream-guard.ts carries a vendor timeout text",
    );
  failOnOffenders(
    "core-vendor-marks: the reasoning-only guard scopes to the profile provider",
    problems,
  );
}

// AC3: the debug report's provider filter reads the profile.
{
  const report = readCore("debug-report.ts");
  failOnOffenders(
    "core-vendor-marks: the debug report's provider filter reads the profile",
    [
      ...(report.includes('record.provider !== "nan"')
        ? ['debug-report.ts carries record.provider !== "nan"']
        : []),
    ],
  );
}

// ---------------------------------------------------------------------------
// profile-identity-sweep: the textual half of the identity sweep
// ---------------------------------------------------------------------------
//
// `test/profile.test.ts` proves the identity sweep behaviorally — activate a
// profile and read the sidecar, the log tag, the settings file. These two
// rows are its textual counterpart: the source paths those suites exercise
// must keep reading the profile instead of a vendor literal. They moved out
// of bun test with the rest of the sweep; the behavioral assertions stayed.

{
  const midConvo = readCore("mid-convo-system.ts");
  const profile = readCore("profile.ts");
  failOnOffenders(
    "profile-identity-sweep: sidecar names derive from sidecarFile()",
    [
      ...(midConvo.includes('"nan-mid-convo-system.jsonl"')
        ? ["mid-convo-system.ts carries the vendor sidecar literal"]
        : []),
      ...(midConvo.includes("sidecarFile(")
        ? []
        : ["mid-convo-system.ts lost sidecarFile("]),
      ...(profile.includes("sidecarFile(")
        ? []
        : ["profile.ts lost sidecarFile("]),
    ],
  );
}

{
  const piAiLoader = readCore("pi-ai-loader.ts");
  failOnOffenders(
    "profile-identity-sweep: the lazy pi-ai loader warns under the profile tag",
    [
      ...(piAiLoader.includes('"[nan-provider]"')
        ? ["pi-ai-loader.ts carries the vendor log tag"]
        : []),
      ...(piAiLoader.includes("logTag") ? [] : ["pi-ai-loader.ts lost logTag"]),
    ],
  );
}

// ---------------------------------------------------------------------------
// unit-12-closeout: the changeset fragments and the extraction docs
// ---------------------------------------------------------------------------

const UNIT_12_FRAGMENTS = [
  "2026-12-26-feature-piroam-plugin-kit.md",
  "2026-12-26-feature-piroam-contract-blueprint.md",
  "2026-12-26-feature-piroam-server-facet.md",
  "2026-12-26-feature-piroam-worker-facet.md",
  "2026-12-26-feature-defense-chain-sink-mode.md",
  "2026-12-26-feature-piroam-images-counterpart.md",
  "2026-12-26-feature-piroam-usage-service.md",
  "2026-12-26-feature-piroam-audio-engine.md",
  "2026-12-26-feature-piroam-catalog-tooling.md",
  "2026-12-26-feature-piroam-widget-file-detection.md",
  "2026-12-26-feature-piroam-widget-loaders.md",
  "2026-12-26-feature-piroam-widget-renderers.md",
  "2026-12-26-breaking-core-image-models-install-seam.md",
  "2026-12-26-feature-measured-pins-provider-data.md",
];

const changesetDirs = [
  CHANGESET_DIR,
  ...readdirSync(CHANGESET_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name === "delivered")
    .flatMap((entry) =>
      readdirSync(join(CHANGESET_DIR, entry.name), { withFileTypes: true })
        .filter((inner) => inner.isDirectory())
        .map((inner) => join(CHANGESET_DIR, entry.name, inner.name)),
    ),
];

const changesets = changesetDirs
  .flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith(".md") && name !== "README.md")
      .sort()
      .map((file) => ({ file, text: read(join(dir, file)) })),
  )
  .sort((left, right) => left.file.localeCompare(right.file));

{
  const problems: string[] = [];
  for (const file of UNIT_12_FRAGMENTS) {
    const entry = changesets.find((c) => c.file === file);
    if (entry === undefined) {
      problems.push(`${file}: missing`);
      continue;
    }
    if (!/^---\n[\s\S]*?\bissue: 12\b/.test(entry.text)) {
      problems.push(`${file}: front matter does not name issue 12`);
    }
  }
  failOnOffenders(
    "unit-12-closeout: every unit-12 surface carries its own fragment naming the issue",
    problems,
  );
}

{
  const usage = changesets.find(
    (c) => c.file === "2026-12-26-feature-piroam-usage-service.md",
  );
  failOnOffenders(
    "unit-12-closeout: the ordered MODEL_QUOTAS removal has its fragment",
    [
      ...(usage === undefined ? ["the usage-service fragment is missing"] : []),
      ...(usage !== undefined && !usage.text.includes("MODEL_QUOTAS")
        ? ["the fragment does not name MODEL_QUOTAS"]
        : []),
    ],
  );
}

{
  const fix = changesets.find((c) => c.file === "2026-12-26-fix-01228ec0.md");
  failOnOffenders(
    "unit-12-closeout: a fix fragment carries issue 1, not unit 12",
    [
      ...(fix === undefined ? ["the fix fragment is missing"] : []),
      ...(fix !== undefined && !/\bissue: 1\b/.test(fix.text)
        ? ["the fix fragment does not name issue 1"]
        : []),
    ],
  );
}

{
  const roamSources = readdirSync(ROAM_DIR)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .sort();
  const noHeader = roamSources.filter(
    (name) => !read(join(ROAM_DIR, name)).startsWith("/**"),
  );
  failOnOffenders(
    "unit-12-closeout: every module under src/pi-roam opens with its header doc",
    noHeader.map((name) => `${name}: missing header comment`),
  );
}

{
  const STUB = /\b(TODO|FIXME|TBD|XXX|WIP|placeholder stub)\b/;
  const roamSources = readdirSync(ROAM_DIR)
    .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
    .sort();
  const problems = roamSources.flatMap((name) => {
    const match = STUB.exec(read(join(ROAM_DIR, name)));
    return match === null ? [] : [`${name}: stub placeholder ${match[0]}`];
  });
  failOnOffenders(
    "unit-12-closeout: no extraction copy carries a stub placeholder comment",
    problems,
  );
}

{
  const readme = read(join(REPO_ROOT, "README.md"));
  const problems: string[] = [];
  if (!readme.includes("pi-roam")) problems.push("README names no pi-roam");
  if (!readme.toLowerCase().includes("widget"))
    problems.push("README names no widget");
  if (!readme.includes("widgetTheme"))
    problems.push("README names no widgetTheme slot");
  failOnOffenders(
    "unit-12-closeout: the README tells the pi-roam standard",
    problems,
  );
}

// ---------------------------------------------------------------------------
// manifest-contract: the textual half of the manifest agreement
// ---------------------------------------------------------------------------
//
// `test/manifest-contract.test.ts` keeps the behavioral rows: the declared
// specifiers over src/ and dist/, the module-evaluation host-freedom probe and
// the host-free jiti probe. These rows are the textual pins it carried on top
// of them — the peer ranges, the optional marks, the retired re-exports.

{
  const pkg = JSON.parse(read(join(REPO_ROOT, "package.json"))) as {
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
    dependencies?: Record<string, string>;
  };
  const problems: string[] = [];
  if (pkg.peerDependencies?.typebox !== "1.3.27")
    problems.push(
      `typebox peer is ${pkg.peerDependencies?.typebox ?? "absent"}, expected 1.3.27`,
    );
  if (pkg.dependencies?.typebox !== undefined)
    problems.push("typebox is also a direct dependency");
  for (const peer of [
    "@earendil-works/pi-ai",
    "@earendil-works/pi-coding-agent",
    "@earendil-works/pi-roam",
  ]) {
    if (pkg.peerDependencies?.[peer] !== "^1.11.0")
      problems.push(
        `${peer} peer is ${pkg.peerDependencies?.[peer] ?? "absent"}, expected ^1.11.0`,
      );
    if (pkg.peerDependenciesMeta?.[peer]?.optional !== true)
      problems.push(`${peer} is not marked optional`);
  }
  if (pkg.peerDependenciesMeta?.typebox?.optional !== true)
    problems.push("typebox is not marked optional");
  failOnOffenders(
    "manifest-contract: peer ranges allow the tested pi line and optionality stays",
    problems,
  );
}

{
  const source = read(join(ROAM_DIR, "index.ts"));
  const problems: string[] = [];
  if (source.includes("composeDefenseChain"))
    problems.push("pi-roam/index.ts re-exports composeDefenseChain");
  if (source.includes("wrapApiForStrictSanitization"))
    problems.push("pi-roam/index.ts re-exports wrapApiForStrictSanitization");
  failOnOffenders(
    "manifest-contract: the two host-drawing value re-exports stay retired",
    problems,
  );
}

// ---------------------------------------------------------------------------
// report
// ---------------------------------------------------------------------------

const failed = rows.filter((row) => !row.ok);

console.log(`doc-sweeps — ${rows.length} documentary rows over ${REPO_ROOT}`);
for (const row of rows) {
  console.log(`  ${row.ok ? "ok  " : "FAIL"} ${row.id}`);
  if (!row.ok) console.log(`       ${row.detail}`);
}
console.log(
  failed.length === 0
    ? "doc-sweeps: PASS"
    : `doc-sweeps: FAIL — ${failed.length} of ${rows.length} rows`,
);
process.exit(failed.length === 0 ? 0 : 1);
