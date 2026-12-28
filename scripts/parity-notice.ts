#!/usr/bin/env bun
/**
 * Parity notice (unit 15, P6 — AC6/AC7): the provider-facing message the
 * parity pass drafts from `skills/pi-parity-sync/references/ISSUE_TEMPLATE.md`
 * and the machine artifact the publish workflow's poster step reads.
 *
 * The notice is PER HOST SURFACE (pi coding-agent vs pi-roam) and identical
 * within a surface: it talks about pi and the repo it is addressed to, never
 * about this core, its exports or any module path. The renderer is a pure
 * function over inputs — no network, no clock, no template engine — so the
 * contract suite pins the shape by calling it.
 *
 *   bun run parity-notice --pi 1.12.0 --date 2026-12-27 --input items.json
 *   bun run parity-notice --repos skills/pi-parity-sync/references/PROVIDER_REPOS.md
 */
import { readFileSync, writeFileSync } from "node:fs";

/** The family AI sign-off line (root AGENTS.md). */
export const DEFAULT_SIGN_OFF = "Automatically written using AI";

/** The marker every rendered body carries so the poster can find its issue. */
export function noticeMarker(
  repo: string,
  piVersion: string,
  surface: string,
): string {
  return `<!-- parity-dedup: ${repo}:${piVersion}:${surface} -->`;
}

/** True when a body already carries the marker (update, never duplicate). */
export function hasDedupMarker(body: string, marker: string): boolean {
  return body.includes(marker);
}

export interface ProviderRepoRow {
  /** `owner/name` exactly as the table spells it. */
  repo: string;
  /** Host surface the repo serves (`pi coding-agent` | `pi-roam` | …). */
  surface: string;
  /** Planned repos exist in the table but are skipped with a warning. */
  planned: boolean;
}

/**
 * Parse the family table from `PROVIDER_REPOS.md`:
 *   | `owner/repo` | host surface | notes |
 * A row whose notes say `planned` is a planned repo — never posted, skipped
 * with a warning. The table is the authority: adding a repo is one row.
 */
export function parseProviderRepos(markdown: string): ProviderRepoRow[] {
  const rows: ProviderRepoRow[] = [];
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    const cells = trimmed
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const [repoCell, surface, notes] = cells as [string, string, string];
    if (!repoCell.includes("/")) continue;
    const repo = repoCell.replace(/`/g, "").trim();
    if (!repo.includes("/")) continue;
    rows.push({
      repo,
      surface,
      planned: /^planned\b/i.test(notes),
    });
  }
  return rows;
}

/** The distinct host surfaces the table declares, in table order. */
export function surfaceLines(rows: ProviderRepoRow[]): string[] {
  const seen: string[] = [];
  for (const row of rows)
    if (!seen.includes(row.surface)) seen.push(row.surface);
  return seen;
}

/** Rows a surface posts: the non-planned rows serving exactly that surface. */
export function filterReposForSurface(
  rows: ProviderRepoRow[],
  surface: string,
): ProviderRepoRow[] {
  return rows.filter((row) => row.surface === surface && !row.planned);
}

/** Rows a surface selects (alias used by the drafting helper). */
export function selectSurfaceRows(
  rows: ProviderRepoRow[],
  surface: string,
): ProviderRepoRow[] {
  return filterReposForSurface(rows, surface);
}

/** Rows the table marks planned — skipped with a warning, never posted. */
export function plannedRepos(rows: ProviderRepoRow[]): ProviderRepoRow[] {
  return rows.filter((row) => row.planned);
}

// The neutral-text rule: a provider-facing body never exposes internals.
// The core package name is allowed since the notice IS the core's release
// note; any module path (src/, scripts/) or file name is still refused.
const CORE_LEAK = /src\/|scripts\//i;

function assertNeutral(field: string, value: string): void {
  if (CORE_LEAK.test(value)) {
    throw new Error(
      `notice ${field} leaks the core (${value.slice(0, 60)}): the notice talks about pi and the repo only — name the pi surface, never the core or a module path`,
    );
  }
}

export interface NoticeItem {
  surface: string;
  what: string;
  how: string;
  measurement: string;
}

export interface NoticeLaterItem {
  item: string;
  waitingOn: string;
}

export interface NoticeNotApplicable {
  item: string;
  reason: string;
}

export interface NoticeWorkaround {
  symptom: string;
  behavior: string;
  verifyWith: string;
}

/**
 * An item the parity pass marked for **universalization**: it is not adopted
 * per repo yet, it needs work on the pi surface itself. The notice lists it so
 * the consumer repo knows it is coming, and the poster opens one tracking
 * issue in this repo per item (dedup by title) — the universalize section of
 * the parity report, owner decision 5.
 */
export interface NoticeUniversalizeItem {
  item: string;
  detail: string;
  gate: string;
}

export interface NoticeInput {
  /** The core release this notice announces (npm's published version). */
  coreVersion: string;
  /** The pi sdk line the announced release was verified against. */
  piLine: string;
  verifiedAt: string;
  verificationBlock: string;
  summary: string;
  adoptNow: readonly NoticeItem[];
  adoptLater: readonly NoticeLaterItem[];
  notApplicable: readonly NoticeNotApplicable[];
  workaroundsObsolete: readonly NoticeWorkaround[];
  universalize?: readonly NoticeUniversalizeItem[];
  wireBehavior: string;
  signOff?: string;
  registryNote?: string;
}

export interface RenderInput extends NoticeInput {
  surface: string;
  repo: string;
}

/** The verification block as the notice embeds it (the check-latest report). */
function verificationSection(input: RenderInput): string[] {
  const lines = [
    "**Verified latest at posting** (" + input.verifiedAt + ", UTC)",
    "",
  ];
  const block = input.verificationBlock.trim();
  if (block.length === 0) {
    // Never ship an empty block: a notice without its verification receipt
    // would claim a verification it does not show.
    lines.push(
      "Verification block missing — run `bun run check-latest --report` in the posting session and paste its block here.",
      "",
    );
    return lines;
  }
  lines.push("```text", block, "```", "");
  return lines;
}

function adoptNowSection(items: readonly NoticeItem[]): string[] {
  if (items.length === 0) return ["_Nothing to adopt now._", ""];
  const out: string[] = [];
  items.forEach((item, index) => {
    const n = index + 1;
    out.push(
      `${n}. ${item.surface} — ${item.what}`,
      `   How to adopt: ${item.how}`,
      `   Measurement gate: ${item.measurement}`,
    );
  });
  out.push("");
  return out;
}

/**
 * Render one provider notice for a repo from the parity pass's items.
 * Every field is checked against the neutral-text rule before it lands — a
 * leak throws instead of shipping a core-facing issue to a provider repo.
 */
export function renderNotice(input: RenderInput): string {
  const signOff = input.signOff ?? DEFAULT_SIGN_OFF;
  assertNeutral("summary", input.summary);
  assertNeutral("wireBehavior", input.wireBehavior);
  if (input.registryNote !== undefined)
    assertNeutral("registryNote", input.registryNote);
  for (const item of input.adoptNow) {
    assertNeutral("adoptNow.surface", item.surface);
    assertNeutral("adoptNow.what", item.what);
    assertNeutral("adoptNow.how", item.how);
    assertNeutral("adoptNow.measurement", item.measurement);
  }
  for (const later of input.adoptLater) {
    assertNeutral("adoptLater.item", later.item);
    assertNeutral("adoptLater.waitingOn", later.waitingOn);
  }
  for (const na of input.notApplicable) {
    assertNeutral("notApplicable.item", na.item);
    assertNeutral("notApplicable.reason", na.reason);
  }
  for (const workaround of input.workaroundsObsolete) {
    assertNeutral("workaroundsObsolete.symptom", workaround.symptom);
    assertNeutral("workaroundsObsolete.behavior", workaround.behavior);
    assertNeutral("workaroundsObsolete.verifyWith", workaround.verifyWith);
  }
  for (const item of input.universalize ?? []) {
    assertNeutral("universalize.item", item.item);
    assertNeutral("universalize.detail", item.detail);
    assertNeutral("universalize.gate", item.gate);
  }

  const marker = noticeMarker(input.repo, input.coreVersion, input.surface);
  const out: string[] = [
    marker,
    "",
    `## pi-provider-core ${input.coreVersion} release — updates for ${input.repo}`,
    "",
    `Verified against pi ${input.piLine} (the sdk line this release was built for).`,
    "",
    ...verificationSection(input),
  ];

  if (input.registryNote !== undefined) out.push(input.registryNote, "");
  out.push(input.summary, "");

  out.push("### Adopt now", "");
  out.push(...adoptNowSection(input.adoptNow));

  out.push("### Adopt later", "");
  if (input.adoptLater.length === 0) {
    out.push("- none this release");
  } else {
    for (const later of input.adoptLater) {
      out.push(
        `- ${later.item} — waiting on ${later.waitingOn}. Re-evaluate next release.`,
      );
    }
  }
  out.push("");

  out.push("### Not applicable", "");
  if (input.notApplicable.length === 0) {
    out.push("- none this release");
  } else {
    for (const na of input.notApplicable) {
      out.push(`- ${na.item} — ${na.reason}`);
    }
  }
  out.push("");

  out.push("### Workarounds likely obsolete (verify before deleting)", "");
  if (input.workaroundsObsolete.length === 0) {
    out.push("- none this release");
  } else {
    for (const workaround of input.workaroundsObsolete) {
      out.push(
        `- ${workaround.symptom}: ${workaround.behavior}; this repo's ${workaround.symptom} should be covered upstream. Verify with ${workaround.verifyWith}, then delete.`,
      );
    }
  }
  out.push("");

  if ((input.universalize ?? []).length > 0) {
    out.push("### Universalize (tracked in this core repo)", "");
    for (const item of input.universalize ?? []) {
      out.push(
        `- ${item.item} — ${item.detail}. Tracking issue opened in this core repo; adopt per repo after the pi surface lands (${item.gate}).`,
      );
    }
    out.push("");
  }

  out.push("### Adoption checklist", "");
  out.push(
    "- [ ] re-run the verification block above right before applying (a newer release may have landed in the meantime)",
    `- [ ] bump \`pi-provider-core\` to ${input.coreVersion} in devDependencies (the pi sdk pins this core was verified against are listed above — no direct bump needed)`,
    "- [ ] `bun install` then the repo's gate (`bun test` + typecheck) with `src/` untouched",
    "- [ ] measured probes only with approved quota budget (default: none)",
    "- [ ] changeset fragment for the released surface",
    "- [ ] adopt per repo the \`### Adopt now\` items above; the version decision follows the release line this core pins (pi MINOR → repo MINOR, else PATCH, per repo policy)",
    "",
  );

  out.push("### Wire behavior", "");
  out.push(input.wireBehavior, "");
  out.push("_Issued by this repo's parity automation._");
  out.push(`_${signOff}_`);

  return out.join("\n");
}

export interface NoticeRowArtifact {
  repo: string;
  surface: string;
  planned: boolean;
  title: string;
  marker: string;
  body: string;
}

export interface NoticeArtifact {
  coreVersion: string;
  verifiedAt: string;
  rows: NoticeRowArtifact[];
  /** The universalize items the poster opens tracking issues for (this repo). */
  universalize: NoticeUniversalizeItem[];
}

export interface BuildArtifactInput extends NoticeInput {
  rows: readonly ProviderRepoRow[];
}

/**
 * The machine artifact the workflow's poster step reads: one row per repo,
 * with the exact title, marker and body to post. Planned rows travel with
 * their flag so the poster skips them with a warning instead of dropping
 * them silently at build time.
 */
export function buildNoticeArtifact(input: BuildArtifactInput): NoticeArtifact {
  const rows: NoticeRowArtifact[] = [];
  for (const repoRow of input.rows) {
    const body = renderNotice({
      ...input,
      surface: repoRow.surface,
      repo: repoRow.repo,
    });
    rows.push({
      repo: repoRow.repo,
      surface: repoRow.surface,
      planned: repoRow.planned,
      title: `pi-provider-core ${input.coreVersion} release — ${repoRow.repo}`,
      marker: noticeMarker(repoRow.repo, input.coreVersion, repoRow.surface),
      body,
    });
  }
  return {
    coreVersion: input.coreVersion,
    verifiedAt: input.verifiedAt,
    rows,
    universalize: [...(input.universalize ?? [])],
  };
}

export interface PostedRow {
  repo: string;
  action: "created" | "updated";
  issue: number;
}

/** One tracking issue row: the universalize item, opened in this repo. */
export interface PostedTrackingRow {
  repo: string;
  title: string;
  action: "created" | "updated";
  issue: number;
}

export interface ResumeReport {
  done: string[];
  missing: string[];
  exitCode: number;
}

/** The tracking issue title for one universalize item (the dedup key). */
export function trackingTitle(coreVersion: string, item: string): string {
  return `pi-provider-core ${coreVersion} universalize: ${item}`;
}

/** The tracking issue body: the item, its detail and its gate. */
export function trackingBody(
  coreVersion: string,
  item: NoticeUniversalizeItem,
  signOff: string = DEFAULT_SIGN_OFF,
): string {
  return [
    `## pi-provider-core ${coreVersion} universalize — ${item.item}`,
    "",
    item.detail,
    "",
    `**Gate:** ${item.gate}`,
    "",
    `_Opened by the parity poster after the pi-provider-core ${coreVersion} release._`,
    `_${signOff}_`,
  ].join("\n");
}

/**
 * The resume report: which rows landed and which still need a post. A run
 * with a missing row exits 1 — the job fails loudly and the next run posts
 * only the rows the report names as missing (no duplicate issues).
 *
 * Tracking rows (the universalize tracking issues opened in this repo) count
 * too: a missing tracking issue is a missing row, reported as
 * `tracking:<title>`.
 */
export function resumeReport(
  artifact: NoticeArtifact,
  posted: readonly PostedRow[],
  tracking: readonly PostedTrackingRow[] = [],
): ResumeReport {
  const postedRepos = new Set(posted.map((row) => row.repo));
  const target = artifact.rows.filter((row) => !row.planned);
  const done = target
    .filter((row) => postedRepos.has(row.repo))
    .map((row) => row.repo);
  const missing = target
    .filter((row) => !postedRepos.has(row.repo))
    .map((row) => row.repo);

  const trackingDone = new Set(tracking.map((row) => row.title));
  for (const item of artifact.universalize ?? []) {
    const title = trackingTitle(artifact.coreVersion, item.item);
    if (trackingDone.has(title)) done.push(`tracking:${title}`);
    else missing.push(`tracking:${title}`);
  }
  return { done, missing, exitCode: missing.length > 0 ? 1 : 0 };
}

// ---------------------------------------------------------------------------
// CLI — the drafting step: read the item file + the repo table, write the
// artifact the poster attaches. No network, no clock.
// ---------------------------------------------------------------------------

interface CliOptions {
  coreVersion?: string;
  piLine?: string;
  date?: string;
  inputPath?: string;
  reposPath?: string;
  outPath?: string;
  surfaces?: string;
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  const out: CliOptions = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--core-version" && next !== undefined) {
      out.coreVersion = next;
      i += 1;
    } else if (arg === "--pi-line" && next !== undefined) {
      out.piLine = next;
      i += 1;
    } else if (arg === "--date" && next !== undefined) {
      out.date = next;
      i += 1;
    } else if (arg === "--input" && next !== undefined) {
      out.inputPath = next;
      i += 1;
    } else if (arg === "--repos" && next !== undefined) {
      out.reposPath = next;
      i += 1;
    } else if (arg === "--out" && next !== undefined) {
      out.outPath = next;
      i += 1;
    } else if (arg === "--surfaces" && next !== undefined) {
      out.surfaces = next;
      i += 1;
    }
  }
  return out;
}

if (import.meta.main) {
  const options = parseCliArgs(Bun.argv.slice(2));
  const reposPath =
    options.reposPath ?? "skills/pi-parity-sync/references/PROVIDER_REPOS.md";
  const rows = parseProviderRepos(readFileSync(reposPath, "utf8"));

  const inputPath = options.inputPath;
  if (inputPath === undefined) {
    console.error(
      "parity-notice: --input <items.json> is required (the drafted items the notice instantiates; `{}` renders the bare template)",
    );
    process.exit(2);
  }
  const raw = JSON.parse(
    readFileSync(inputPath, "utf8"),
  ) as Partial<NoticeInput>;
  // The item file is the machine face of the drafted notice; the lists and
  // the summary default to empty/neutral rather than inventing content.
  const item: Omit<NoticeInput, "coreVersion" | "piLine" | "verifiedAt"> & {
    coreVersion?: string;
    piLine?: string;
    verifiedAt?: string;
  } = {
    summary: raw.summary ?? "",
    verificationBlock: raw.verificationBlock ?? "",
    coreVersion: raw.coreVersion,
    piLine: raw.piLine,
    verifiedAt: raw.verifiedAt,
    adoptNow: raw.adoptNow ?? [],
    adoptLater: raw.adoptLater ?? [],
    notApplicable: raw.notApplicable ?? [],
    workaroundsObsolete: raw.workaroundsObsolete ?? [],
    universalize: raw.universalize ?? [],
    wireBehavior:
      raw.wireBehavior ?? "No request payloads change in this migration.",
    signOff: raw.signOff,
    registryNote: raw.registryNote,
  };

  const coreVersion = options.coreVersion ?? item.coreVersion;
  if (coreVersion === undefined) {
    console.error(
      "parity-notice: missing --core-version x.y.z (the core release the notice announces)",
    );
    process.exit(2);
  }
  const piLine = options.piLine ?? item.piLine;
  if (piLine === undefined) {
    console.error(
      "parity-notice: missing --pi-line x.y (the pi sdk line the release was verified against)",
    );
    process.exit(2);
  }
  const date = options.date ?? item.verifiedAt;
  if (date === undefined) {
    console.error(
      "parity-notice: missing --date YYYY-MM-DD (the posting session's UTC date)",
    );
    process.exit(2);
  }

  const wanted = options.surfaces?.split(",").map((s) => s.trim());
  const selectedRows =
    wanted === undefined
      ? rows
      : rows.filter((row) => wanted.includes(row.surface));

  const artifact = buildNoticeArtifact({
    ...item,
    coreVersion,
    piLine,
    verifiedAt: date,
    rows: selectedRows,
  });

  const body = JSON.stringify(artifact, null, 2);
  if (options.outPath !== undefined)
    writeFileSync(options.outPath, body + "\n");
  else console.log(body);
}
