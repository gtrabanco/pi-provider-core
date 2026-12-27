# 14 — Perf-chain twin build (issue #26)

> Restore the performance chain's mechanical proof (golden snapshot +
> comparator + CI) and migrate the build from tsc per-file to twin-target
> bundles (node + bun) with export conditions. Local branch only: P8 stops
> before push and PR (owner reviews first).

Source: forge issue #26 (`gtrabanco/pi-provider-core`), read verbatim. It is
the second unit of the 2026-12-26 post-audit plan; #25 (unit 13) is the first
and runs in parallel. P8 is out of scope for this branch: no push, no PR, no
GitHub comment.

## Objective

1. `bench/snapshot.json` is a committed baseline and `bun run bench:check`
   compares the current snapshot byte-for-byte against it, locally and in its
   own CI workflow.
2. The two hot-path switches the issue names are decided by measurement on
   the real call sites, including semantics — not by the PoC numbers.
3. `bun run build` emits bundle targets (node in `dist/`, bun in `dist-bun/`)
   with valid `.d.ts`, externals for peers/react, and export conditions that
   keep a single shared module instance per entry across `./`, `./core`,
   `./pi`, `./pi-roam`.
4. The published package keeps working for its consumers: all exports under
   node and bun, cross-entry profile activation, dual-runtime snapshot
   byte-identity.

## Phases and evidence

Failing tests at each phase's `bun run check` are the two pre-existing
baseline failures of this machine (see "Baseline") — no new failures enter.

| Phase | Deliverable             | Evidence                                                                                                                                                                                                                                                                                                                                            | Commit        |
| ----- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| P1    | RED contract + baseline | `bun test test/bench-check.test.ts` → 4 fail (script, tool, baseline missing); `bench/snapshot.json` generated from HEAD (2,774,945 bytes, sha256 `be099407…`)                                                                                                                                                                                      | `e1e6175e`    |
| P2    | Comparator              | `tools/snapshot-diff.sh` (POSIX sh): exit 0 identical, 1 drifted with 60-line unified diff, 2 snapshot failed; `bun run bench:check` → identical; contract suite 4 pass; drift probe: 1 changed line → exit 1, bounded diff                                                                                                                         | `28db6409`    |
| P3    | Wire-up + corpus        | `package.json` `bench:check` (landed in P2 with the tool so P2 could go green), `.github/workflows/bench.yml` (own workflow, PR + dispatch, strict), corpus gained the deterministic `jsonlSink` section, baseline regenerated (2,775,298 bytes, sha256 `055d6892…`) after the three original sections were verified equal to the previous baseline | `7554bf37`    |
| P4    | Measurement + revert    | `bench/target-apis.bench.ts`: neither switch eligible (semantics for writer(), byte-identity for Bun.hash); no `BUILD_TARGET` seam (nothing consumes it)                                                                                                                                                                                            | `deaa73f9`    |
| P5    | Twin-target build       | `scripts/build.ts`: node bundle in `dist/`, bun bundle in `dist-bun/`, declarations via tsc, externals, Bun-API-free node check; `test/manifest-contract.test.ts` host-free tree copies all of `dist/**/*.js`                                                                                                                                       | `caeefc4b`    |
| P6    | Dual verification       | `bench/snapshot-bundle.ts` + `test/dual-target-bundle.test.ts`: 3 pass (38 expects), both runtimes, shared module state within a target (M1), node bundle Bun-free, snapshot byte-identical to baseline and across targets                                                                                                                          | `c04f50aa`    |
| P7    | Publication             | `package.json` export conditions + `files`, `test/publication.test.ts` (5 pass), changeset `2026-12-26-perf-abd4a8b1.md` (filed as `breaking`; relabeled `perf` by owner decision, see L4)                                                                                                                                                          | `5f0363e3`    |
| P8    | Local review + report   | this section; no push, no PR                                                                                                                                                                                                                                                                                                                        | (this commit) |

## Baseline (before this branch)

Measured on the worktree's branch point `38f6d422` with local bun 1.5.0
(macOS arm64), Node v26.7.0:

- `bun run check`: **397 tests / 40 files, 5.34 s, 2 pre-existing failures**
  on this machine:
  - `test/widget-page.test.tsx`: `SyntaxError: Export named 'registerHooks'
not found in module 'node:module'` — bun 1.5.0 lacks `registerHooks`
    (measured on 1.5.1-canary in the issue); file belongs to #28, untouched.
  - `test/core-completion-corrections.test.ts` "an injected agent dir is a
    read fallback for the menu file": expects `/var/…`, receives
    `/private/var/…` (macOS symlinked tmpdir) — platform artifact, test
    untouched.
- `bun run build` (tsc per-file): 0.32 s, `dist/` 1.5 MB, `npm pack` tarball
  364,711 bytes / 169 files.
- `bun bench/snapshot.ts` 0.15 s → 2,774,945 bytes.
- Exported names from the tsc build (node and bun identical):
  `index.js` 407, `core/index.js` 407, `pi/index.js` 20, `pi-roam/index.js` 71.
- `tools/snapshot-diff.sh` and `bench/snapshot.json` never existed in git
  history (`git log --all -- bench/snapshot.json tools/snapshot-diff.sh` →
  empty): the issue's claim is confirmed.

## P4 measurement

See the "P4" section appended when the measurement landed.

## P4 — seam and measured switches

Harness: `bun bench/target-apis.bench.ts` (bun 1.5.0, macOS arm64, Node not
involved). Every run prints speed and the semantics probes; the numbers below
are one run of it. The issue's rule is applied literally: a switch lands only
with a measured A/B **and** unchanged observable output; otherwise it is
reverted.

### Switch 1 — JSONL sink append: `appendFileSync` → `Bun.file().writer`

5,000 records of 207 bytes (1,035,000 bytes), 5 interleaved rounds:

| mode                                      | median   | vs appendFileSync | per-record visibility                          |
| ----------------------------------------- | -------- | ----------------- | ---------------------------------------------- |
| `appendFileSync` (current)                | 180.9 ms | 1.0×              | yes (synchronous write)                        |
| cached writer + `flush()` per record      | 16.1 ms  | **11.2×**         | yes (flush is effective before it resolves)    |
| cached writer, flush every 100 / no flush | 0.90 ms  | 202×              | **no** — read back before flush is empty       |
| writer opened per record                  | 145.4 ms | 1.2×              | no — only the last record survives (207 bytes) |

Semantics probes (`Bun.file(path).writer()` opens the file **without
`O_APPEND`** — it writes at offset 0):

- existing sidecar content is **overwritten from offset 0** (`"existing\n"` +
  `"new\n"` → `"new\nting\n"`); the sink must append to the history on disk;
- two processes writing the same sidecar (normal with two pi sessions): the
  second writer overwrites the first's flushed records — `"A1\n"` + `"B1\n"` +
  `"A2\n"` ends as `"B1\nA2\n"`, `A1` lost;
- a cached writer across the compaction rewrite (`writeFileSync` truncates
  and rewrites the file) writes at its stale offset and pads with NUL bytes:
  `"kept\n\u0000…\u0000after-compact\n"` — a corrupt sidecar;
- process dies (SIGKILL) before a flush: the buffered records are lost
  (file exists, 0 bytes). `appendFileSync` returned before the kill already
  wrote them.

Verdict: **not migrated (reverted)**. The only mode that keeps the sink's
current contract (append, cross-process safety, immediate visibility,
compaction interleaving) would have to close and reopen the writer around
every compaction, and even then the missing `O_APPEND` still loses concurrent
processes' records. The measured 11× does not buy a weaker evidence sidecar.

Finding for a design decision (not invented here): keeping one `O_APPEND`
descriptor per sink (`openSync(path, "a")` + `writeSync(fd, line)`) measured
170 ms → 16.5 ms (~10×) for the same 5,000 records with append semantics
intact. It is a Node API, not the Bun API the issue names, and it adds an fd
lifecycle (close on compaction, on failure, at exit) the sink does not own
today. Left out pending the owner's decision.

### Switch 2 — digests: sha256 → `Bun.hash` (wyhash)

Measured on the real call-site inputs (`sha256` via `node:crypto`,
`Bun.hash` 64-bit):

| call site                               | input         | sha256  | wyhash  | ratio                                  |
| --------------------------------------- | ------------- | ------- | ------- | -------------------------------------- |
| `admission.ts` `fingerprintApiKey`      | 59-char key   | 0.25 µs | 0.03 µs | 9.6× (absolute: 0.2 µs saved per call) |
| `cache-anomaly.ts` `fingerprintPayload` | 28 KB payload | 14.5 µs | 1.59 µs | 9.1×                                   |
| `request-size-guard.ts` spill hash      | 50 KB text    | 24.9 µs | 2.73 µs | 9.1×                                   |

Not 37× on this machine, and all five digest call sites are observable
outputs, so a target-conditional hash breaks the issue's own byte-identity
rule:

- `fingerprintApiKey` is the admission ledger key (persisted, compared
  across processes; hashing a credential with a non-cryptographic hash would
  also be a security regression) — `src/core/admission.ts:177`;
- `fingerprintPayload` is `payload_sha256`, persisted in `anomalies.jsonl`
  and compared between records (`previousSha`/`currentSha`) across processes
  — `src/core/cache-anomaly.ts:213`;
- the spill hash is the file name inside the returned pointer — `src/core/request-size-guard.ts:237`;
- `md5Short` anonymizes debug-report labels (returned report output) — `src/core/debug-report.ts:937`;
- `operations.ts:626` is a real sha256 compared against the CLI receipt.

Verdict: **not migrated (kept in `node:crypto`)**. `Bun.hash` exists only
under bun; a `BUILD_TARGET` switch would make the node bundle and the bun
bundle emit different bytes for the same input, which contradicts P6's
"outputs byte-identical between targets" and the persisted identities above.

### Seam

`src/core/runtime.ts` with `declare const BUILD_TARGET` is **not
introduced**: with both switches reverted nothing consumes it, and a
compile-time constant with no reader is dead code. The twin-target build
(P5) still emits both targets and P6 proves the node bundle references no Bun
API at all, so the next measured switch only has to add the seam.

## P5 — twin-target build (scripts/build.ts)

`scripts/build.ts` no longer runs `tsc` for JavaScript. Per target it runs
one `bun build` invocation with four entries (`src/index.ts`,
`src/core/index.ts`, `src/pi/index.ts`, `src/pi-roam/index.ts`):

    bun build src/index.ts src/core/index.ts src/pi/index.ts src/pi-roam/index.ts \
      --outdir=dist --target=node --splitting --root=src --minify \
      --external=react --external=react-dom --external=typebox \
      --external=marked --external=@earendil-works/*

and the same with `--target=bun --outdir=dist-bun`. Declarations stay
per-file: `tsc -p tsconfig.build.json --emitDeclarationOnly` writes the same
`.d.ts` tree (83 files) into `dist/`.

Design points:

- `--splitting` in a single invocation: modules shared between `./`,
  `./core`, `./pi` and `./pi-roam` land in one chunk, so module state (the
  active profile, catalog seams) is one instance across entries **within that
  target**. Four independent bundles would duplicate it (profile activation is
  module state). Across targets the instance is per condition: see M1 below.
- externals: peers and optional peers are never bundled (`react`,
  `react-dom`, `typebox`, `marked`, `@earendil-works/*`). `marked` was added
  to the issue's react/react-dom pair: it is a declared dependency, the
  dynamic import stays `import("marked")` as tsc emitted it, and bundling it
  put a 54 KB copy inside the tarball for nothing.
- `--minify`: smaller chunks and dead-branch stripping; public names survive
  because each entry re-exports them explicitly (verified by the export-set
  comparison below).
- build validation keeps the previous check (every `main` + `exports` target
  resolves to a file on disk) and adds: each target has its four entries, and
  the node bundle contains no `Bun.<api>` reference at all (Node has no
  `Bun` global; a target-conditional branch must be gone from this bundle).
  `dist-bun/` is gitignored like `dist/`.

Measured (bun 1.5.0, macOS arm64):

| build                 | time                                             | output size                                                                  |
| --------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------- |
| tsc per-file (before) | 0.32 s                                           | `dist/` 1.5 MB, 169 files in the tarball                                     |
| twin-target (after)   | 0.49 s wall (bundles 62 ms, declarations 317 ms) | `dist/` 836 KB (node JS 283 KB + 83 `.d.ts`), `dist-bun/` 300 KB (JS 283 KB) |

Exported names, bundle vs the tsc build, in both runtimes: identical sets —
`index.js` 407, `core/index.js` 407, `pi/index.js` 20, `pi-roam/index.js` 71
(zero names added or lost, node and bun).

Suite change required by the bundle layout: `test/manifest-contract.test.ts`
(#11 reproduction) copied only `dist/pi-roam` and `dist/core` into a host-free
jiti tree; the pi-roam entry now also imports the shared chunk at `dist/`
root, so the tree copy covers all of `dist/**/*.js`. The guarantee is
unchanged: importing `./pi-roam` in a tree with no `node_modules` and no host
succeeds, and the entry resolves no `@earendil-works` specifier at module
evaluation.

## P6 — dual-runtime verification

`bench/snapshot-bundle.ts` runs the same corpus (`bench/snapshot-corpus.ts`)
over a built bundle entry. It is erasable TypeScript, so Node >= 22.19 (the
package floor, type stripping unflagged) and bun both run the same file.

`test/dual-target-bundle.test.ts` (new suite, own file):

- imports all four entries under bun against `dist-bun/` and under node
  against `dist/` in one probe per runtime and asserts: root and core expose
  the same names; both targets expose identical name sets for every entry;
  activating a profile through `./core` is read back from `./`
  (`activeProfile().id`) and from `./pi` (`gpuToolsEnvNames()` →
  `PROBE_GPU_TOOLS`/`PROBE_GPU_MCP`), with `root.activeProfile ===
core.activeProfile`; activating through `./pi-roam`'s
  `defineRoamProviderPlugin` is read back from `./` and `./pi`;
- scans every `dist/**/*.js` and asserts no `Bun.<api>` reference (the build
  enforces the same);
- runs the golden snapshot through the node bundle in node and the bun bundle
  in bun: both outputs are byte-identical to `bench/snapshot.json` and to each
  other.

Result: 3 pass, 38 expect() calls, 0.81 s for the file (suite still ~5 s).

The node probe skips with an explicit warning when no Node >= 22.19 is on
PATH (same shape as `publication.test.ts`); on this machine Node v26.7.0 ran
it.

## P7 — publication

`package.json` changes on this branch (complete list; nothing else in the
manifest moved — no `engines`, no version, no dependencies):

1. `scripts["bench:check"] = "sh tools/snapshot-diff.sh"` (landed in P2 with
   the comparator so the P1 contract could go green there).
2. `files`: `["dist/", "dist-bun/", "README.md"]` — the bun target ships in
   the tarball.
3. `exports` for `.`, `./core`, `./pi`, `./pi-roam`, each with the same
   conditions in order:

   ```json
   {
     "types": "./dist/<entry>.d.ts",
     "bun": "./dist-bun/<entry>.js",
     "node": "./dist/<entry>.js",
     "import": "./dist/<entry>.js"
   }
   ```

   Bun matches `bun`; Node matches `node`; other runtimes fall back to
   `import`; `types` first for TypeScript.

`test/publication.test.ts` is updated to the bundle form (5 tests): main and
every export condition resolve to a built file with a `.d.ts` sibling,
`files` carries both targets, the conditions route `bun` to `dist-bun/` and
`node`/`import` to `dist/` with the same entry path, a real Node process
imports all four entries through the exports map (self-reference, the exact
consumer path) and lands in `dist/`, a Bun process resolves all four through
`dist-bun/`, and consumer-strict tsc over the shipped declarations reports
zero errors.

Changeset: `.changesets/2026-12-26-perf-abd4a8b1.md` (`type: perf`, issue 26)
— the published artifact changes (twin bundles + export conditions). History:
the issue asked for `feat!`, the repo's fragment grammar has no `feat!`, and
the fragment first landed as `breaking` pending the owner. Owner decision
(2026-12-26, after PR #29): no provider release has shipped yet, so the
fragment is `perf` — the release stays on the PATCH cadence. Nothing in this
branch breaks consumers (same exported names 407/407/20/71, Node still
resolves `dist/`, `exports` gains conditions, a superset).

### Tarball proof (before → after)

|                  | tsc per-file (branch point) | twin bundles                                                       |
| ---------------- | --------------------------- | ------------------------------------------------------------------ |
| `npm pack` size  | 364,711 bytes               | **309,618 bytes** pre-`--keep-names`; **324,475 bytes** final (L1) |
| files in tarball | 169                         | 108 (11 of them `dist-bun/`)                                       |
| JS sources       | `dist/core/*.js` per module | `dist/*.js` chunks + 4 entries, `dist-bun/*.js`                    |
| declarations     | `.d.ts` next to every `.js` | 83 `.d.ts` under `dist/` (same tree)                               |

Real consumer proof (temp project, `npm install <tarball>`, peer packages
linked from the repo tree the way a pi host provides them):

- node v26.7.0: all four specifiers resolve into `dist/` — exports
  `pi-provider-core` 407, `/core` 407, `/pi` 20, `/pi-roam` 71;
- bun 1.5.0: all four resolve into `dist-bun/` — same 407/407/20/71 counts;
- exported names vs the tsc build baseline: zero names added or lost in
  either runtime, for every entry;
- profile activation through `pi-provider-core/core` read back through
  `pi-provider-core` (`activeProfile().id`) and `pi-provider-core/pi`
  (`gpuToolsEnvNames()`), and activation through `pi-provider-core/pi-roam`
  read back through the root and `/pi` — in both runtimes;
- consumer-strict `tsc` (strict, noUncheckedIndexedAccess, NodeNext) over the
  installed declarations importing values and types from all four entries:
  exit 0, no output.

## P8 — local review (no push, no PR)

Verification at the branch head (bun 1.5.0 macOS arm64, Node v26.7.0; a bun
1.5.1 copy installed under a temp dir, the global bun untouched):

- `bun run bench:check` → identical (2,775,298 bytes), also from another cwd.
- `bun test test/bench-check.test.ts test/dual-target-bundle.test.ts
test/publication.test.ts test/manifest-contract.test.ts` → 20 pass, 0 fail;
  the same 20 pass under the bun 1.5.1 copy.
- `bun test` (whole suite) at this pre-correction head → 406 tests / 42 files,
  404 pass, 2 fail — the two pre-existing failures of `origin/main` (see
  Baseline; after the corrections: 411 tests / 43 files, 409 pass, 2 fail,
  4.55 s — see "Final verification").
- Typecheck (what `bun run typecheck` is meant to run):
  `tsc -p tsconfig.json --noEmit --jsx react-jsx` → exit 0 on the tree; a
  scratch file with a type error makes it exit 2 (it really checks).
- Consumer proof from the installed tarball (P7).
- ~~`bun fmt --check` clean on every file this branch changed~~ — **false at
  this head**: the changeset fragment was unformatted and
  `bench/snapshot.json` was not formatter-stable. Corrected post-review, see
  M2 below.

Findings recorded at this head:

1. `bun run typecheck` runs `bun check --incremental --jsx react-jsx`; on bun
   1.5.0 `bun check` resolves the package script named `check` (this repo has
   one: `bun test && bun run typecheck`) instead of the builtin typechecker.
   So the typecheck half of `bun run check` never runs on this machine, and if
   the two baseline test failures were fixed it would recurse (`check` →
   `bun run typecheck` → `bun check` → `check`). Pre-existing; renaming the
   script is a repo decision.
2. `test/manifest-contract.test.ts`'s specifier scanner matched `from "x"`
   with whitespace — minified static imports (`from"typebox"`) were not
   matched. Addressed post-review, see M3.
3. `build.ts` ran in three test files in parallel (`publication`,
   `manifest-contract`, `dual-target`), one rebuild removing `dist` under
   another reader. Addressed post-review, see L3 (four callers now, with a
   lock and freshness stamp).

### Files this branch changes that #25 may also touch

- `package.json` — exactly: `scripts["bench:check"]`, `exports` conditions
  (`bun`, `node` added per entry), `files` (`dist-bun/` added). Nothing else.
- `test/publication.test.ts` — P7 requires the bundle form.
- `test/manifest-contract.test.ts` — the host-free jiti tree copy (not on
  #25's restriction list).
- `.gitignore` — `dist-bun`, `.build.lock`, `.build-stamp.json` added.
- `.prettierignore` — new: keeps `bench/snapshot.json` out of the formatter
  (M2).
- `src/core/attribution.ts` — one-line fix of the `PACKAGE_IDENTITY()` call
  (H1); the only `src/` file this branch touches.
- New files: `tools/snapshot-diff.sh`, `bench/snapshot-corpus.ts`,
  `bench/snapshot-bundle.ts`, `bench/target-apis.bench.ts`,
  `bench/snapshot.json`, `test/bench-check.test.ts`,
  `test/dual-target-bundle.test.ts`, `test/bundle-runtime-contract.test.ts`,
  `.github/workflows/bench.yml`, `.changesets/2026-12-26-perf-abd4a8b1.md`,
  `docs/features/14-perf-chain-twin-build/SPEC.md`.

Not touched from #25/#27/#28: `bunfig.toml`, `test/helpers/`,
`test/coverage-entry.test.ts`, `test/dummy-provider/`, profile/widget/vendor
sweeps, `engines`, `tests.yml`, git hooks, public-surface snapshot,
`publish.yml`, `scripts/release*.ts`, pi pins, `widget-page.test.tsx`.

### Open questions for Gabriel (decisions not invented)

1. **P4 jsonl switch**: `Bun.file().writer()` does not open with `O_APPEND`;
   it overwrites the sidecar from offset 0, loses a concurrent process's
   records, NUL-corrupts around compaction and loses unflushed records on a
   crash. Keep `appendFileSync`, or approve a follow-up using one
   `openSync(path, "a")` + `writeSync` descriptor (measured 170 ms → 16.5 ms
   for 5,000 records, append semantics intact, adds fd lifecycle)? Left out.
2. **P4 digest switch**: `Bun.hash` exists only under bun and every
   sha256/md5 call site is observable or persisted (admission ledger key,
   `payload_sha256`, spill file name, debug labels, receipt-verified sha256);
   measured 9.1–9.6×, not 37×. Code keeps `node:crypto`; confirm no follow-up.
3. **Seam**: `src/core/runtime.ts` with `declare const BUILD_TARGET` is not
   committed because no switch consumes it. Commit it unused now so the next
   measured switch is a one-line change, or wait for the switch?
4. **Changeset type**: RESOLVED by the owner (2026-12-26): relabeled to
   `perf` — no provider release has shipped yet, and nothing here breaks
   consumers (same exported names 407/407/20/71, Node still resolves `dist/`,
   `exports` gains conditions). Evidence retained: the repo's fragment
   grammar has no `patch` type (feature, fix, perf, refactor, docs,
   breaking); any type other than `breaking`/`feature` yields the PATCH bump
   under `--auto`, and the default release mode is PATCH regardless of
   fragment types.
5. **`bun run typecheck` shadowing** (finding 1): rename the `check` script
   (e.g. `gate`) or invoke the builtin another way?
6. **Baseline red on `origin/main`**: two tests fail here (widget-page
   `registerHooks`, menu fallback `/var` vs `/private/var`). Do they block
   the PR gate, or are they tracked elsewhere (#28 owns widget-page)?
7. Questions raised by the post-review corrections: the attribution header
   behavior and pairing (H1 section), and the Bun + jiti mixed resolution
   (M1 section).

## Post-review corrections (independent verification, 2026-12-26)

The verify report (`verify-26.md`, read-only, head `e04889d4`) found one
blocker (H1), three MEDIUM concerns (M1–M3) and four LOW/concerns (L1–L5).
Each correction has its own commit below.

### H1 — attribution header and `packageVersion()` on the built bundle

The bundle moved `src/core/attribution.ts` from `dist/core/` to a chunk at
`dist/` root, so `new URL("../package.json", import.meta.url)` now resolves
the real manifest where it used to throw. That exposed a latent bug:
`src/core/attribution.ts:78` interpolated the function `PACKAGE_IDENTITY`
without calling it, so the header value became `()=>e().packageName@1.11.0`
(both runtimes, observed). Fixed: `${PACKAGE_IDENTITY()}@${pkg.version}`.

- RED → GREEN: new `test/bundle-runtime-contract.test.ts` runs the probe
  against the **built** entries (`dist/` in node, `dist-bun/` in bun) and
  failed before the fix (`Expected "pi-provider-core@1.11.0"`, received
  `()=>e().packageName@1.11.0` both runtimes), passes after (2 pass, 24
  expects). A src-only test cannot see it: `src/` has no `../package.json`.
- The same suite pins `packageVersion()` = the manifest version (was
  `"unknown"` on main, `1.11.0` on the bundle) and the layout-dependent peer
  resolution from the bundle chunk: anchored `import.meta.resolve` returns
  `@earendil-works/pi-ai`'s file URL and the `createRequire(import.meta.url)`
  fallback resolves `typebox` (CJS-resolvable; the ESM-only pi peer is not
  resolvable through `require` on either runtime, as on main).
- Full scan for layout dependence in `src/`: only the two
  `new URL("../package.json", import.meta.url)` reads (`attribution.ts:75`,
  `debug-report.ts:963`) and the anchored resolver in `pi-ai-loader.ts`. No
  `__dirname`, no `import.meta.dir`, no other relative asset reads.

Question for the owner (not decided here): on `origin/main` the published
package never sends `X-Pi-Provider` (`dist/core/attribution.js` → missing
`dist/package.json` → header omitted; `packageVersion()` = `"unknown"`). The
bundle now succeeds, so the header is sent again and `debug-command.ts:157`
/`debug-report.ts:1605` report `1.11.0` instead of `unknown`. The value pairs
the **provider's** `activeProfile().packageName` with the **core's**
`package.json` version (`<provider>@<core version>`); `attribution.ts:46`
still comments "npm scope without the `@`", stale wording. Evidence for the
intent: the module header says the header "says this package (and its exact
version) is serving the models"; it was introduced in `c58b5bb6` and never
covered by a test; README documents the opt-out. Decide: (a) send
`<provider>@<core version>` as now; (b) send `<provider>@<provider version>`
(core only knows the provider's name, not its version — would need a profile
field); (c) make attribution resolve `packageVersion` from the core and keep
the header as is; or (d) keep main's effective behavior (header omitted) by
not resolving the manifest in the bundle. The fix here only makes the value
well-formed if it is sent.

### M2 — golden baseline was not formatter-stable

`bun fmt` rewrote `bench/snapshot.json` (2-space indent, collapsed short
arrays, trailing newline) — 2,575,567 byte positions differ — so a routine
`bun fmt` per AGENTS.md would silently break `bench:check`. A formatter-stable
generator is not a small change (bun fmt also collapses arrays), so the
smallest correct fix is a formatter ignore: `.prettierignore` (read by
`bun fmt` by default) lists `bench/snapshot.json` with the reason. The
changeset fragment is formatted (`bun fmt` added its trailing newline).

- RED → GREEN: new contract test in `test/bench-check.test.ts` runs
  `bun fmt --check bench/snapshot.json`; without `.prettierignore` it exits 1
  (file needs formatting); with it exit 0.
- Proof required by the task: `bun fmt` with no arguments (which formats the
  8 pre-existing unformatted docs — reverted here as unrelated) leaves
  `bench/snapshot.json` byte-identical (sha256 `055d6892…` before and after),
  and `bun run bench:check` right after reports `snapshot: identical`.
- Remaining repo-wide note: `bun fmt --check` still lists those 8 pre-existing
  unformatted docs; they are outside this unit.

### M3 — manifest scanner missed static imports in the minified dist

`runtimeSpecifiers` / `staticHostValueImports` used regexes requiring
whitespace after `from`/`import`; minified bundles write `from"typebox"`,
`from"react"`, `import"…"`, so the dist agreement held only for dynamic
imports. Simply loosening to `\s*` was tested and rejected: minified string
literals then report bogus specifiers (`","`,
`,g.resumeFrom);else{if(g.model)…`) that are not declared, breaking the
suite. The scanner now uses Bun's own parser:
`Bun.Transpiler({ loader }).scanImports(source)`.

- It reports static imports, re-exports and dynamic imports with their kind,
  and erases type-only imports the same way the runtime does (so `import type`
  of a pi peer is not a value import).
- `runtimeSpecifiers` filters relative, `node:` and `bun:` specifiers;
  `staticHostValueImports` keeps `kind === "import-statement"` of
  `@earendil-works/*` (dynamic `import()` stays allowed).
- RED → GREEN: new test "the dist scanner sees static imports in minified
  bundles" asserts the scanned dist includes `typebox`, `react` and the
  dynamic `@earendil-works/pi-ai`; RED with the old regexes (typebox false),
  GREEN after the parser swap (9 pass, 26 expects).

### M1 — Bun + jiti mixed resolution: one module instance per condition

The earlier "one module instance across entries" phrasing was too broad and
is corrected above. What is true: within one target bundle, splitting keeps a
single instance across `./`, `./core`, `./pi`, `./pi-roam` (pinned by
`test/dual-target-bundle.test.ts` for native imports in node and in bun).

What the verifier measured (jiti 2.7.0, branch tarball):

- jiti resolves with conditions `[node, import]` / `[node, require]` and never
  offers `"bun"`; Bun's native `import`/`require` take the `"bun"` condition.
- **Node 22.19+**: jiti and native import both resolve `dist/` → same
  functions, one profile state; profile activated through jiti is read back
  through native import.
- **Bun 1.5.0**: jiti resolves `dist/` (node/import), native import/`require`
  resolve `dist-bun/`. Activating a profile through the jiti-loaded
  `./core` and reading it from native `import("pi-provider-core")` throws
  `ERROR [pi-provider-core] no provider profile active`. Pi's
  binary-embedding loader options (`createJiti(url, { moduleCache: false,
tryNative: false })`) behave the same way.
- Impact: the `bun` export condition is bypassed by the loader pi uses. Under
  Node — the declared host for Pi extensions — there is one instance. The
  failure needs one Bun process that loads the package through both a
  jiti-style loader (node conditions) and a native import (bun condition).

Not redesigned here (the twin target is the owner's decision). Question for
the owner, with the options:

1. **Keep `dist-bun/` + the `bun` condition and accept the boundary**: native
   Bun consumers get the bun target; a Bun process mixing jiti and native
   import gets two profile states. Documented, no code change.
2. **Drop `dist-bun/` and the `bun` condition**: publish only `dist/` (one
   target, one instance everywhere); the tarball loses its 11 `dist-bun/`
   files and no loader in use today takes the `bun` condition anyway.
3. **Keep `dist-bun/` only when every Bun loader goes native**: requires pi's
   loader to stop offering node conditions under Bun — outside this repo.

### L1 — minified function and class names

Do exported names reach users or logs? Yes, enough to keep them:
`Function.name` is public and observable to consumers, and stack traces and
logs show function and class names. Error _instances_ were already stable
(every error class sets `this.name = "<Class>"` in its constructor), but the
exported functions (`activateProfile.name` → `"$t"`) and the class statics
(`RequestSizeLimitError.name` → `"or"`) became minified identifiers.

Fix: `bun build --keep-names` (supported by the repo's bun 1.5.0), added to
the per-target build flags. RED → GREEN: `test/bundle-runtime-contract.test.ts`
now asserts `activateProfile.name`, `withStreamIdleGuard.name`,
`providerAttributionHeaderValue.name`, `RequestSizeLimitError.name` and an
error instance's `name`/`instanceof`; RED before the flag (`"activateProfile"`
received `"$t"` in both runtimes), GREEN after (2 pass, 36 expects).

Measured size cost of the flag: JS per target 289,239 → 308,605 bytes (node)
and 289,472 → 308,838 bytes (bun) — **+19.4 KB per target (+6.7%)**; build
summary `dist-bun/` 282.7 KB → 301.6 KB, `dist/` 650.2 KB → 669.2 KB
(including the `.d.ts` tree).

### L2 — bench workflow pin, triggers

`.github/workflows/bench.yml` now pins the toolchain:
`oven-sh/setup-bun@v2` with `bun-version: "1.5.0"` — the version the
baseline was generated and measured with (the other repo workflows use the
same action, unpinned, and are outside this unit). Triggers stay
`pull_request` + `workflow_dispatch` as issue #26 asked (own workflow, no
push to main); a baseline that drifts on `main` after merge is caught by the
next PR or a manual dispatch, not by a post-merge push run.

### L3 — parallel `dist/` rebuild race

`bun test` runs test files in parallel and four suites invoke
`scripts/build.ts` (`publication`, `manifest-contract`, `dual-target`,
`bundle-runtime`); each build removed `dist/` and `dist-bun/` while another
file could be importing them (pre-existing between publication and
manifest-contract; this branch had added two more callers).

Fix in `scripts/build.ts`: a cross-process lock (`.build.lock`, created with
`O_EXCL`, stale after 30 s, 60 s wait timeout) plus a freshness stamp
(`.build-stamp.json`: sha256 over `src/**`, `package.json`, both tsconfigs and
`scripts/build.ts`, plus the bun version). A caller that finds a matching
stamp and both targets' entries skips and prints `build: up to date (<hash>)`;
the first caller after a source change holds the lock, rebuilds and writes the
stamp. Both files are gitignored, so a fresh checkout always builds. `fail()`
now throws so `finally` releases the lock instead of `process.exit` skipping
it.

Proof: from a cold tree (no `dist/`, no stamp) three concurrent builds →
one built (`dist/` 669.2 KB + `dist-bun/` 301.6 KB), two printed
`build: up to date`, all exit 0, every entry present, lock removed
(385 ms total). Suite test: two concurrent builds from the fresh state exit
0 and report fresh; `test/bundle-runtime-contract.test.ts` 3 pass, 42 expects.

### L4 — changeset type evidence

The fragment landed as `breaking` (filed at commit `5f0363e3` as
`.changesets/2026-12-26-breaking-abd4a8b1.md`) pending the owner; evidence,
reproduced on the corrected branch:

- `bun run release -- --auto --dry-run` → `release: 26 pending fragment(s)` /
  `release: v1.11.0 -> v2.0.0 (auto: inferred from the fragment types)`.
- `origin/main` alone: 25 pending fragments and `v1.11.0 -> v2.0.0` — the
  rename fragment `2026-12-24-breaking-afa699f3.md` is already `breaking`
  there. So switching this fragment to `feature` does **not** change the next
  version; both labels give 2.0.0 today. (The verifier dry-ran the `feature`
  swap in a copy and confirmed the same v2.0.0.)
- Nothing in this branch breaks consumers: same exported names
  (407/407/20/71), Node still resolves `dist/`, `exports` gains conditions
  (a superset), deep `./dist/...` subpaths were already blocked by `exports`.

Owner decision (2026-12-26): relabel to `perf` — no provider version has
been released from any of these branches yet, so the unit takes the PATCH
cadence. The fragment is now
`.changesets/2026-12-26-perf-abd4a8b1.md`; the `breaking` label never
shipped in a release.

### L5 — report figures that vary by machine

The verifier's numbers differ from the author's only on machine-dependent
measurements; the committed artifacts match exactly:

- `bun run build` wall: author 0.32 s (tsc per-file) → 0.49 s (twin target);
  verifier saw declarations 1018 ms / bundles 78 ms on its machine. Same
  output sizes: `dist/` 836 KB and `dist-bun/` 300 KB by `du -sh` before
  `--keep-names`; byte sums 665,850 B / 94 files (11 node JS + 83 `.d.ts`) and
  289,472 B / 11 files. After `--keep-names`: JS 308,605 B (node) / 308,838 B
  (bun).
- Tarball bytes and file count, test counts, export counts, expected names:
  identical on both machines.
- Report claim corrected: "`bun fmt --check` clean on every file the branch
  changed" was false (M2). At the corrected head the changeset fragment is
  formatted and `bench/snapshot.json` is ignored by the formatter.

## Final verification at the corrected head

Run by the author on bun 1.5.0 / macOS arm64, Node v26.7.0 and Node v22.19.0
(downloaded by the verifier to `/tmp/v26-nodes`, used read-only here):

- `bun test` → **411 tests / 43 files, 409 pass, 2 fail, 1 error**; the two
  failures are the pre-existing `origin/main` ones (`test/widget-page.test.tsx`
  `registerHooks`, `core-completion-corrections` `/var` vs `/private/var`).
  Time 4.55 s (was 6.38 s before the correction; the build freshness stamp
  removes repeated rebuilds).
- Real typecheck `node_modules/.bin/tsc -p tsconfig.json --noEmit --jsx
react-jsx` → exit 0. (`bun run typecheck` is shadowed on bun 1.5.0 by the
  package `check` script — pre-existing, see P8 findings.)
- `bun run bench:check` → `snapshot: identical` (2,775,298 bytes).
- `npm pack` → 324,475 bytes, 108 files (11 `dist-bun/`). Installed into a
  temp project with peers linked; probe run under **Node v22.19.0**, **Node
  v26.7.0** and **bun 1.5.0**: node resolves `dist/`, bun resolves
  `dist-bun/`; exports 407/407/20/71 in all three; `X-Pi-Provider` header and
  `providerAttributionHeaderValue()` = `pi-provider-core@1.11.0`;
  `packageVersion()` = `1.11.0`; `activateProfile.name` = `"activateProfile"`,
  `RequestSizeLimitError.name` / instance name = `"RequestSizeLimitError"`;
  cross-entry profile activation through `./core` read back from `./` and
  `./pi` in all three runtimes.
- Commits: all 15 commits from `origin/main` to the corrected head are
  authored and committed by
  `Cristian David Quiroz Salas <73349840+cristian055@users.noreply.github.com>`;
  no AI stamp in committed files.
