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

| Phase | Deliverable             | Evidence                                                                                                                                                                                                                                                                                                                                                                            | Commit        |
| ----- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| P1    | RED contract + baseline | `bun test test/bench-check.test.ts` → 4 fail (script, tool, baseline missing); `bench/snapshot.json` generated from HEAD (2,774,945 bytes, sha256 `be099407…`)                                                                                                                                                                                                                      | `e1e6175e`    |
| P2    | Comparator              | `tools/snapshot-diff.sh` (POSIX sh): exit 0 identical, 1 drifted with 60-line unified diff, 2 snapshot failed; `bun run bench:check` → identical; contract suite 4 pass; drift probe: 1 changed line → exit 1, bounded diff                                                                                                                                                         | `28db6409`    |
| P3    | Wire-up + corpus        | `package.json` `bench:check` (landed in P2 with the tool so P2 could go green), `.github/workflows/bench.yml` (own workflow, PR + dispatch, strict), corpus gained the deterministic `jsonlSink` section (append + compaction rewrite), baseline regenerated (2,775,298 bytes, sha256 `055d6892…`) and the three original sections verified byte-equal to the pre-refactor baseline | (this commit) |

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
