# Pre-spec — 16-widget-componentpage (from #28)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
id: 2026-12-27-widget-componentpage
request: --from-issue #28
shape: feature
elicitor: glm (z.ai)
implementer: glm (z.ai)
same-family: one session, one model family — a second family cannot be conjured here; the degradation is declared, not hidden
questions: none — the request names the actor, the observation, the non-goals and every version decision; three tree facts the issue's text predates (one test file, not two; `widget-page.test.tsx` already folded; the jsdom page-stand-in cases already shrunk to one window/document probe) are verified below and folded into the SPEC as the issue's own correction path prescribes ("alcance corregido")
```

## Source

## Source

Forge issue #28 (owner gtrabanco, opened 2026-12-26, corrected 2026-12-27),
read verbatim via `agentic-workflow forge-read issue 28 --comments` (guard-fenced;
the issue title self-identifies the unit: "unit 16"). It orders: migrate the
`AC9f` page tests from the **removed** `@earendil-works/pi-roam/v1/testing/page`
to **`/v1/testing/component`** (`componentPage`), bump **only** the
`@earendil-works/pi-roam` devDependency to **1.12.0**, leave pi-ai and
pi-coding-agent pins untouched (owner decision, 2026-12-27: "solo hay que
actualizar de cara a pi-roam, no a pi"), keep `src/` untouched, and decide the
pi-roam peer range (`^1.11.0` today). Nothing in memory or the comments
contradicts it; memory topic `pi-1-12-0-parity-sync` (rev 5) records the same
devDep decision.

## Checklist (every fact verified live on this tree at HEAD cff90498, 2026-12-27)

1. **`test/widget-page.test.tsx` no longer exists** (repository receipt:
   `ls test/` — `test/widget-page.test.tsx` absent; `rg -n "v1/testing/page"
test/ src/` → only `test/widget-renderers.test.tsx` lines 8/22/29/446).
   Unit 13's P6 (commit f993b670, PR #30) folded the six widget suites into
   two: `test/widget-detection.test.ts` (DOM-free) and
   `test/widget-renderers.test.tsx` (theme, renderers, prompt section,
   AnswerFoot slot, page tests — the only file importing the page register).
   The issue's "two files" was written against the pre-#30 tree: **current
   reality is one file** whose final describe is the block to migrate.
2. **The AC9f page block is mostly already server-rendered** (repository
   receipt: `test/widget-renderers.test.tsx:446-590`): of its five cases, only
   the first ("the stand-ins load before React DOM — window + document
   present") actually needs a mounted browser document; the other four render
   through `renderToStaticMarkup` (gallery six-kind mount, theme radius
   reaching every kind, AnswerFoot media + built-in row, audio a11y
   attributes) and depend on the broken import only because the file imports
   it at top level.
3. **1.12.0 removed the whole `testing/page` tree** (tarball receipt:
   `npm pack @earendil-works/pi-roam@1.12.0` → `dist/src/api/v1/testing/page/`
   absent; exports map carries `./v1/testing`, `./v1/testing/component`,
   `./v1/testing/register` and no `./v1/testing/page`; 1.11.0's exports map
   carries `./v1/testing/page`). Live probe with 1.11.0 installed:
   a static `import "@earendil-works/pi-roam/v1/testing/component"` fails
   with `ENOTFOUND/Cannot find module` — the RED condition against the old
   pin — while on 1.12.0 the same specifier resolves.
4. **`componentPage` is a browser-hosted API, not an in-process one** (tarball
   receipt: `dist/src/api/v1/testing/in-page/run-in-page.js`,
   `component-file.js`): a `.tsx` that `from`-imports
   `@earendil-works/pi-roam/v1/testing/component` is detected statically by
   `isComponentTest`, replaced wholesale by an in-page runner, and its cases
   execute in Chromium against a real pi-roam server started by the runner
   (`node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.tsx"`).
   The loader opens one browser page per component file regardless of case-level
   skips (`run-in-page.js`: every file is listed and opened before cases
   register), so **skip-in-page cannot keep a Chromium-less environment
   green**; the file must stay off `bun test`'s runner instead.
5. **Browser tests only run when asked** (tarball receipt:
   `dist/src/api/v1/testing/browser.js:25`): `BROWSER_SKIP` is a plain string
   unless `PI_ROAM_BROWSER_TESTS=1` **and** Chromium is found (`CHROMIUM_BIN`,
   PATH, or a Playwright download — `chromium-path.js`). This machine has no
   Chromium (`CHROMIUM_BIN` unset, no chrome binaries found).
6. **`v1/testing/component` does not resolve under a plain runtime by design**
   (tarball receipt: `dist/src/api/v1/testing/in-page/component-page.js`
   imports the virtual `pi-roam-test:built-ins`; the register's bundler owns
   it; live probe under bun: `Cannot find package 'pi-roam-test:built-ins'`).
   The page-side shim of `/v1/testing` inside a component page
   (`in-page/page-testing.js`) exports only PHONE/DESKTOP/targetPath/Place/ids —
   it deliberately has **no `BROWSER_SKIP`** — so a component file's own skip
   guard cannot import the real `BROWSER_SKIP` from `/v1/testing` either: that
   module pulls `@earendil-works/chord` and, under bun, fails to resolve
   (`node:test` timing probe run live) — it is test-runner glue, never page
   code. The safe guard decides from `process.env.PI_ROAM_BROWSER_TESTS`
   directly.
7. **The widget's React modules bundle clean for a browser** (repository
   receipt: `rg -n "node:" src/pi-roam/gallery.tsx src/pi-roam/theme.ts
src/pi-roam/answer-foot.tsx` → none; transitive imports are `react`,
   `./theme.ts`, `./gallery.tsx` only). `@testing-library/dom` is a virtual,
   the bundler hosts it (`bundle.js` HOSTED list) — no devDep needed.
8. **Typecheck and build costs of the split** (repository receipts):
   `tsconfig.json` — `types: ["bun"]`, `moduleResolution: "bundler"`, no
   `include`/`exclude` of test; `scripts/build.ts` emits only `src/` entries,
   so test files never cost dist. `tsconfig` resolution of
   `@earendil-works/pi-roam/v1/testing/component` follows
   `node_modules/@earendil-works/pi-roam/package.json`'s exports `types` —
   typecheck pins (a tarball-free path on this tree), not the devDep number.
   To keep typecheck **red on 1.11.0** the AC-3 probe must run after the pin
   bump; to keep `bun test` live **green before** it, the component file must
   be excluded from bun's runner, not skipped at runtime.
9. **`bunfig.toml` `pathIgnorePatterns` works on installed bun 1.5.0**
   (verified live in a scratch tree: a `**/*.component.test.tsx` ignore keeps
   the annotated file out of `bun test`'s discovery — from 3 files to 2 —
   while plain `.test.tsx` files stay picked up; the config applies to the
   discovery path only, and removing the pattern restores it). `--test-name-pattern`
   and `--only` facet cases, not files, and were therefore discarded as the
   fence.
10. **Baseline state of the suite on this tree** (verified live, after
    `bun install --frozen-lockfile` in the fresh worktree): `bun test` →
    **899 pass / 0 fail**, 14.45 s; `bun run check` → coverage-gate PASS
    (85.30 % lines), typecheck clean (189 files). `bun run typecheck` alone
    passes. No red baseline carries into this unit.
11. **`bunfig.toml` current content** (repository receipt):
    `preload = [network-guard, agent-dir-isolation]`, `coverage = true`,
    `coverageReporter = ["text","lcov"]`. The in-page runner is node's, not
    bun's — the preloads belong to bun's runner only, so the excluded page
    file never pays them (and its cases don't hit the network guard: the
    component cases talk to the case's own 127.0.0.1 server).
12. **Peer-range decision inputs** (repository + tarball receipts):
    `package.json` peerDependencies → `@earendil-works/pi-roam: "^1.11.0"`;
    pi-roam 1.12.0 consumes nothing new in `src/` (the runtime half is already
    1.12-compatible per the issue's own measured claim, and `rg` confirms
    `src/` imports none of the 1.12 additions `compareProviders/
isPreferredProvider/PREFERRED_PROVIDER_IDS/hostNameOf`); the widget's
    page-level test lives entirely in this unit's test file. `CONSUMED_SURFACE.md`
    already rows `v1/testing/register` and no runtime page surface. The peer
    range records the runtime floor, and the runtime consumes nothing beyond
    1.11.0 — the open rango stands, documented in the PR (the issue leaves
    this choice to this unit's PR, not to the user).
13. **The consolidation story the issue's step 2 names — "split the markup
    describes out" — is already DONE**: unit 13's P6 moved them into
    `test/widget-renderers.test.tsx`, whose non-page halves (AC9c/AC9d/AC9e)
    are server-rendered and live beside the page block. The remaining
    task is the split direction the issue could not know: keep those halves in
    place (they are page-free), migrate the page block itself, and un-break
    the import only where a real page runs.
14. **CI exists and is the surface this unit's Chromium story lands in**
    (repository receipt: `.github/workflows/tests.yml` exists — created by
    unit 13's P14; `CHROMIUM` detection checks `CHROMIUM_BIN`, PATH, then
    Playwright's cache — GitHub's Ubuntu runners carry `google-chrome`). The
    verdict script classifies tests.yml `ci` → **risk tier high** (`ceremony
tier classify --paths …` → `risk-tier-verdict@1, tier: high, signal
.github/workflows/tests.yml: ci`), copied verbatim into the unit doc.
15. **`test/widget-detection.test.ts` never named the page register** (already
    DOM-free per unit 13's P6); `rg -l "v1/testing/page" test/` returns only
    `widget-renderers.test.tsx` — the migration touches exactly one suite
    file.

## Elicitation rows (bank fields that apply — feature)

| field          | value                                                                                                                                                                                                                                     | provenance | receipt                                                                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| user-scenario  | The maintainer runs `bun test` on a tree pinned to pi-roam 1.12.0 and the widget's page contract is verified in a real Chromium when one is available, visibly reported skipped otherwise; `bun run typecheck` stays clean at the new pin | request    | issue #28, Objetivo + AC2                                                                                                                 |
| non-goals      | No `src/` changes, no pi-ai/pi-coding-agent pin moves, no runtime behavior changes, no other suites migrate, no provider-repo parity issues opened                                                                                        | request    | issue #28, Fuera de alcance                                                                                                               |
| observation    | `bun test` green at 1.12.0; `node --import @earendil-works/pi-roam/v1/testing/register --test "test/*.test.tsx"` runs the page cases in CI with Chromium; `rg -n "v1/testing/page" test/ src/` finds nothing                              | repository | `rg -n "v1/testing/page" test/ src/` → only widget-renderers.tsx · `rg -n "name: test" .github/workflows/tests.yml` → the workflow exists |
| lane-collision | No other unit occupies the widget's test surface; unit 13's P6 owns the current layout and is merged (#30); branch `feat/16-widget-componentpage` is fresh at cff90498                                                                    | repository | docs/ROADMAP.md rows 13/14 in-progress lanes touch coverage/perf, not this file                                                           |
| reversibility  | Reverting the diff (test file + bunfig + workflow + package.json) restores 1.11.0 behavior                                                                                                                                                | repository | `rg -n "pi-roam" package.json` → devDeps + peers only; `files` ships `dist/` and no test path                                             |

## Open questions

none — every contested point (page-block design, skip mechanics, fence
mechanism, peer-range decision) is resolved by a verified fact above and
recorded as a decision row with its receipt in the unit doc; the one
owner-owned choice that remained (peer range) is decided by the runtime-floor
evidence the issue itself asks the PR to document ("decidir si se ancla o
queda rango abierto" — the decision is documented, the range stays open).
