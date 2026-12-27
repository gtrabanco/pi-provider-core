# Decisions — 03-dependencias-host

open-questions@1
id | date | type | question | blocks | search-receipt | options | route
Q1 | 2026-12-24 | open-question | Fix shape for S1 (peers optional but imported): mark the imported peers required (npm auto-installs peers) vs make all 15 static import sites lazy (lazy-proxy per module) vs drop the optional marks only on pi-coding-agent? | nothing proceeds without knowing the declared contract — the manifest IS the deliverable (AC2) | rg value-import scan of src (INV-001/002, 12+4 files); package.json; pi-nan-provider convention (INV-011); #14 owner note names the lazy-by-subpath shape as #12's need, not this manifest fix's | required peers + keep static imports — smallest truthful change, matches the "packages' own deferred import" line in #12's note · all-lazy imports — bigger churn + promise-chain traps, and #12/not this unit owns lazy wiring · Decide for me · Explain the options | design
Q2 | 2026-12-24 | open-question | Fix shape for S2 (typebox undeclared): declare as regular `dependencies` (npm installs it always) vs `peerDependencies` (single copy shared with pi packages, but adds peer contract weight)? | AC1 requires a declared specifier; wrong placement causes duplicate copies or a needless peer contract | rg typebox receipts (INV-003: imported at tools.ts:8, hoisted today, exact pin 1.3.27 by both pi packages); dist/core/tools.js ships the import | peerDependencies, exact 1.3.27 — the only copy in production trees is pi's, single-copy guarantee · dependencies exact 1.3.27 — simpler but can duplicate the copy under some resolvers · Decide for me · Explain the options | design
Q3 | 2026-12-24 | open-question | Fix shape for S3 (peer range `>=1.4.0` vs tested 1.11.0): pin exact `1.11.0` vs `^1.1.0` caret vs documented `>=1.11.0 <2`? | AC3 requires the range to state the tested version; wrong choice forces provider repos to re-resolve | issue #14 (owner: "ajustar rango de peers a la versión probada"); devDependencies 1.11.0; family convention pi-nan-provider `^1.4.0` (INV-011); AGENTS.md version policy ties package version to the pi line | exact 1.11.0 — matches the tested devDep literally; release cadence = pi train (AGENTS.md version policy) · ^1.11.0 caret — allows pi 1.11.x line drift · Decide for me · Explain the options | design
Q4 | 2026-12-24 | open-question | Fix shape for S4 (server-safe `./pi-roam`): remove the host-drawing re-exports and document the `./core` route (publish comment true) vs host-agnostic split (move chain into ./pi-roam without host deps — impossible, chain needs host sinks) vs dynamic import adapter (let host plug in)? | AC4 requires the namespace to import host-free; the chain closure provably needs host packages | INV-005/006/007 (re-export graph + zero in-repo consumers through ./pi-roam); #11 reproduction | remove re-exports + document `./core` composition route — zero in-repo consumers, comment becomes true with a pointer · keep exports + lazy dynamic-import wrappers (async signature change, zero consumers today) · Decide for me · Explain the options | design
relay-vs-inline | 2026-12-24 | open-question | Execution topology: relay legs (fresh-context phase legs + coherence review) vs inline /execute-phase per phase? | the triage block's relay seam asks the owner before any phase hand-off | unit 03's triage relay seam; this unit's tier standard | relay legs — bootstrap the packet and dispatch leg 1 through agentic_workflow_dispatch_relay · inline /execute-phase — conduct here per phase · Decide for me | design
D1 | 2026-12-24 | decision | Q1 | human-owner | chat form answer (ask f7d4a4a8) | all sites lazy-import — the 15 static host import sites become lazy loaders; the invariant is module-evaluation host-freedom, the optional marks stay and become honest | the static-imports+required-peers shape (rejected: it makes the package pull peers at install time when the lazy shape can avoid the load entirely; owner picked the bigger shape deliberately — this is #12's stated first blocker) | unit-only
D2 | 2026-12-24 | decision | Q2 | human-owner | chat form answer | typebox → peerDependencies, exact 1.3.27 (single shared copy with the pi packages) | dependencies exact 1.3.27 (rejected: risks a duplicate typebox copy under some resolvers) | unit-only
D3 | 2026-12-24 | decision | Q3 | human-owner | chat form answer | peer range exact 1.11.0 (matches the tested devDependency and the pi-line version policy) | ^1.11.0 caret (rejected: allows unverified drift) | unit-only
D4 | 2026-12-24 | decision | Q4 | human-owner | chat form answer | remove the two host-drawing value re-exports from `./pi-roam`, keep type-only re-exports, comment rewritten to the true server-safe story pointing at `./core` | lazy dynamic-import wrappers (rejected: changes the unused API shape for no consumer) | unit-only
D5 | 2026-12-24 | decision | relay-vs-inline | human-owner | chat form answer | relay legs — bootstrap the packet and dispatch leg 1 through agentic_workflow_dispatch_relay | inline /execute-phase (rejected: owner wants fresh-context legs) | unit-only

## Decide stage

Decide stage (2026-12-24, owner answers via chat form, 5/5 answered).

Note: D1 supersedes the shape recorded in the pre-spec checklist (static +
required); AC2 was re-cut in this plan repair accordingly (peers stay
optional; the lazy invariant carries the fix). AC2's re-cut is a plan repair,
not an AC move — hash recomputed.

```text
residual-promise@1
surface | consumer | date | owner
unit:docs/features/03-dependencias-host | unit:docs/features/03-dependencias-host | 2026-12-24 | owner
```
