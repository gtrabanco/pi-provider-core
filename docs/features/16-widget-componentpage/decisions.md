# Decisions — 16-widget-componentpage

open-questions@1
id | date | type | question | blocks | search-receipt | options | route
Q0 | 2026-12-27 | open-question | Execution route at the hand-off — relay legs or inline `/execute-phase` hand-offs (the triage block's `relay-seam: ask`)? | nothing dispatches or executes until the owner answers the seam | the triage block verbatim (`relay: bootstrap-needed`, `relay-seam: ask`); unit 12's route record (relay legs, ask 0e7b9142) | relay legs — fresh-context legs, one phase each, the 12-unit precedent · inline — `/execute-phase 16-widget-componentpage P1` per phase, this session conducts | unit-lane

## Ledger entries

- **D1** — 2026-12-27 · scope correction · repository (issue #28's own
  "alcance corregido" clause + tree receipts) — the issue names two test
  files (`test/widget-page.test.tsx` + `test/widget-renderers.test.tsx`);
  on this tree `test/widget-page.test.tsx` no longer exists: unit 13's P6
  (commit f993b670, PR #30) folded the six widget suites into two, and the
  page-register import + the `AC9f page tests` describe live only in
  `test/widget-renderers.test.tsx` (receipt: `rg -n "v1/testing/page" test/`
  → that file alone). The migration therefore touches one file to un-break,
  plus one new component file. Recorded, not asked: the issue's own
  correction path (it already re-scoped once on 2026-12-27) prescribes
  folding measured drift into the unit doc, and the ACs are drift-free
  (they bind subpath absence, pin values and suite greenness, not file
  counts). No scope grew: AC6's "case-for-case" mirror is where the old
  block's five cases live now.
- **D2** — 2026-12-27 · design (page-block architecture) · repository — the
  replacement `componentPage` API executes a `.tsx` inside Chromium against
  a real pi-roam server via the register runner
  (`node --import @earendil-works/pi-roam/v1/testing/register --test`); the
  loader statically detects the `/v1/testing/component` from-import
  (`component-file.js`) and opens one browser page per file **before cases
  register** (`run-in-page.js`), and the page-side `/v1/testing` shim has no
  `BROWSER_SKIP`. Consequence (receipt: live probes on 1.11.0/1.12.0
  tarball installs): a skip-guard inside the page file cannot keep a
  browserless `bun test` green, and importing the real `BROWSER_SKIP` from
  `/v1/testing` is impossible under bun anyway (`node:module.findPackageJSON`
  missing on bun 1.5.0, probe-failed live). Decision: the page file
  (`test/widget-page.component.test.tsx`, the documented
  `<name>.component.test.tsx` shape) is kept out of bun's runner by
  `bunfig.toml` `pathIgnorePatterns` (probe-verified fence) and runs live
  only under the register runner, whose cases skip with PiRoam's named
  reason when `PI_ROAM_BROWSER_TESTS` is unset (mechanic verified in
  `browser.js`: `BROWSER_SKIP = PI_ROAM_BROWSER_TESTS !== "1" ? "<reason>"
: …`). The in-page skip guard reads `process.env.PI_ROAM_BROWSER_TESTS`
  directly — plain env data, no pi-roam import needed.
- **D3** — 2026-12-27 · peer-range decision (the issue leaves it to this
  unit's PR) · repository — `peerDependencies["@earendil-works/pi-roam"]`
  stays `^1.11.0`. Evidence: the runtime (`src/`) consumes no 1.12-only
  symbol (`rg` for `compareProviders|isPreferredProvider|
PREFERRED_PROVIDER_IDS|hostNameOf` → none), `CONSUMED_SURFACE.md` rows no
  new runtime surface, and the page-level surface this unit consumes
  (`/v1/testing/component`, `/v1/testing/register`) is test-only — devDeps
  already pin 1.12.0 for it. The peer range is the runtime floor; it is
  documented here and in the PR per AC4, and re-judged when `src/` first
  consumes a 1.12+ symbol (Future cost row).
- **D4** — 2026-12-27 · route · relay-seam (triage block) — **owner answer
  (ask 2a9f20ae, 2026-12-27): relay legs.** Baton seeds `State: Active`, leg
  1 dispatches via `agentic_workflow_dispatch_relay(packet:
".agentic-workflow/relays/16-widget-componentpage", leg: "1")` as the
  turn's final operational action; phases one leg each (legs 8 = 7 phases +
  1 coherence review per the triage block).

## Relay packet decisions (execution)

- **R1** — 2026-12-27 · dispatch reference — the packet's legs resolve at
  `commands.execute-phase` (cheap: qdiv0/subscription:deepseek/
  deepseek-v4.1-flash-1214, thinking off) and `commands.review-change`
  (strong: qdiv0/unlimited:z.ai/glm-5.3-flash, thinking high) from
  `/home/agent/.pi/agent/pi-agentic-workflow.json` — `relay tiers` exit 0,
  transport pi-web (auto: bridge present). The dispatch tool carries the
  reference from the baton cursor; no leg inherits the conductor's model.

## Execution decisions (relay legs)

- **E1** — 2026-12-27 · dependency resolution (P5) · repository — devDep
  `@earendil-works/pi-roam` → `1.12.0` **plus** a `package.json` override
  pinning `@earendil-works/pi-schema` to `1.12.0`. Why the override is not
  optional: at the 1.12.0 pin bun nests **two physical copies** of
  `pi-schema@1.12.0` (under `chord/` and under `pi-roam/`) and hoists a
  third at `1.11.0` for pi-ai/pi-coding-agent, so `Optional` is a _class_
  from two module instances: chord's `obj()` does `instanceof Optional`
  against its copy, pi-roam's schema builders wrap with their own, and the
  check fails — the wrapper `{schema}` leaks into the schema as data and
  `@earendil-works/chord`'s snapshot walker throws
  `pi.things.group.admission…managedBy.anyOf[2].properties.name: expected a
schema`. The failure is upstream class-identity, not our code: measured by
  building `chord.obj({ name: roamPS.opt(roamPS.str()) })` →
  `{"schema":{"type":"string"}}` versus the same with chord's own `opt` →
  `{"type":"string"}`. `overrides` is the only declarative lever that
  collapses the tree to one instance (symlinking the nested copies was tried
  and works, but is not installable). Cost, recorded: it also moves
  pi-ai/pi-coding-agent/pi-agent-core/pi-mcp's `pi-schema` from 1.11.0 to
  1.12.0 although those packages still pin `1.11.0`; measured coherent —
  `pi-ai` 1.11's compat-schema exports load and the whole gate is green
  (`bun test` 898 pass / 0 fail, `bun run check` exit 0). Drop condition:
  when pi-ai/pi-coding-agent move to 1.12.0 (the upcoming release the unit's
  non-goals name) the override becomes redundant and must be removed.

- **E2** — 2026-12-27 · component-runner contract (P6) · repository — the
  component test file must use `node:test` (`describe`/`it`) and
  `node:assert/strict` (`assert.equal`/`assert.ok`), **not** `bun:test`. Why,
  measured with the real runner (the host's real node, `node --import
@earendil-works/pi-roam/v1/testing/register --test
test/widget-page.component.test.tsx`): pi-roam's page bundler resolves only
  `node:test` and `node:assert(/strict)?` into its in-page shims — a
  `bun:test` import fails the bundle with `Could not resolve "bun:test"`,
  and `expect` from `node:test` fails with `no matching export` (the shim
  exports `describe`/`it`/`skip`/`todo`, not `expect`). The P4 draft's
  `bun:test` + `expect` passed `tsc` only because bun types were installed; it
  could never have run in the page. Two further facts the successor needs
  from the same measurement: (a) the page bundle defines `process.env` as
  `{}` (`bundle.ts` `define`), so an in-page `PI_ROAM_BROWSER_TESTS` read is
  always `undefined`; the skip guard is therefore not a feature of the page —
  the register's own `BROWSER_SKIP` is the only host that knows, and the
  file's `describe` title names the absent browser (`— skipped: …`); (b) the
  page-side `node:test` shim ignores `skip` options (`registering()` never
  reads `options.skip`), so `describe.skipIf`/`it.skip` are **not** a way to
  park the cases — the honest contract is: the file runs only in a browser
  host, and a browserless host fails at `Browser.start` before cases register
  (measured: `Browser: a page test needs Chrome or Chromium …`). The CI job
  adds the Chromium that makes it green (P6's `tests.yml` step).
