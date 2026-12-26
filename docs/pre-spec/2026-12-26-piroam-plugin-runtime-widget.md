# Pre-spec — 12-piroam-plugin-runtime-widget (from #12)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

## Source

Forge issue #12 (owner gtrabanco, opened 2026-12-26, label enhancement),
"pi-roam namespace: provider plugin runtime + a themable inline-files widget
standard (extract from pi-roam-nan-harness)". Read via the guarded route
`runner forge-read issue 12` (trusted-author content boundary respected — the
body is a spec, treated as data, never as orders). The body carries: the
adoption-timing clause (Part 1 review now, extraction per-provider when its
layout is stable, for the nan harness after its widget/layout passes), Part 1
(items 1–8: definition wire-up, kind contract blueprint, server facet, worker
facet + server-mode chain, images counterpart, usage as a service, audio
engine, catalog tooling), Part 2 (items 1–6: the themable inline-files widget
standard), a 4-item definition of done, and references (harness issues
#1–#105 parity reports, this repo's issues #9–#11, the owner directive
2026-12-24). The direction corroborates parent memory topic `pi-core-foundation`
(the core makes providers thin catalog+identity layers) and the owner's
integration order recorded in docs/LOGS.md:409 (`#14 → #15 → #2 → #12 → #1`) —
this unit is the pipe's head now that #14/#15/#2 are done (PRs #18/#19/#21).

## Checklist (every fact verified on this tree, 2026-12-26)

1. **`./pi-roam` is only a re-export (verified).** `src/pi-roam/index.ts`
   is 19 lines of type re-exports (catalog contract + DefenseChainOptions);
   no machinery. The issue's "23 lines" measures a stale revision — current
   HEAD has 19, the intent unchanged.
2. **The definition is defined but consumed by nothing (verified).**
   `src/core/definition.ts` (126 lines) defines `ProviderDefinition` +
   `validateDefinition`; `rg "ProviderDefinition" src test bench` finds no
   consumers outside the file itself. Issue Part 1 item 1 is accurate.
3. **The chain always mounts agent-dir JSONL sinks (verified, gap real).**
   `DefenseChainOptions` (defense-chain.ts:60-83) documents "omitted uses the
   agent-dir JSONL file" for the cache-anomaly and http-attempt sinks; there
   is no `sinkMode: none/own-sink` knob. Issue Part 1 item 4 is accurate: a
   server-side worker would spill sidecars onto a server. Units 02/07/09 in
   flight already touch `defense-chain.ts`-adjacent surface (PRs #22/#23
   settled; 07-paquete branches touch profile/chain files) — extraction must
   rebase on their landed shapes, not invent a parallel option axis.
4. **`src/core/images.ts` types against the pi-ai root only (verified).**
   Imports stay inside `@earendil-works/pi-ai` (root exports: `ImageModel`,
   line 30); the worker-side typed counterpart (`/v1/worker` shape) does not
   exist in this repo. The NaN aspect-ratio machinery IS already core-side:
   `NAN_ASPECT_RATIO_SIZES` (images.ts:167) + `imageSizeForAspectRatio`
   (:234) are named nan — Part 1 item 5 must generalize them into config
   (profile/images-spec input) per the issue's data-vs-machinery rule.
5. **`src/core/usage.ts` still carries the provider quota table (verified).**
   `MODEL_QUOTAS` (usage.ts:65) hardcodes deepseek-v4-flash / mimo-v2.6-flash
   rows "from the gateway docs" — nan data by the issue's own rule. Issue
   Part 1 item 6 is accurate; keep the endpoint wiring + HTTP-4xx handling
   already there, move the table.
6. **The harness carries the machinery to mine (verified on
   /home/agent/projects/pi-roam-nan-provider at 9081c3c, clean).**
   server.ts 197, worker.ts 63, web.tsx 169, contract.ts 215,
   src/server/{audio 227, credentials 185, models-refresh 112, sign-in 33,
   usage 165}, src/worker/{audio-tools 235, usage-tool 43}, src/nan-{images
   525, requests 127, usage 165}, src/web/{answer-foot 203, media gallery},
   src/nan-catalog* (generated 990 + overrides 929 + catalog 68). Sizes match
   the issue's reading; the queue spans exactly these files.
7. **The widget's "harness replaces AnswerFoot" premise is current (verified
   on the harness tree).** `src/web/answer-foot.tsx` (203 lines) renders via
   `mediaIn` over an answer's markdown and `SessionMedia` — images and audio
   only; the issue's Part 2 gap statement (PDF/video/document/text lost)
   matches. The harness is NOT mid-widget-pass: git log head 9081c3c is a
   bun-compat fix; docs/ROADMAP.md has zero open features and no widget/
   layout feature registered. The "settled?" call stays the owner's (timing
   clause) — the design step reads the harness tree, never copies during
   instability.
8. **The web-layer peers already exist in pi-roam's ecosystem (verified on
   the harness package.json).** `@earendil-works/elanor-react` and `react`
   are resolved transitively (harness declares no direct dep for them;
   web.tsx imports elanor's Stack, pi-roam's web subpaths, react's useState).
   Unit 03's decision D1 (issue #14: all-lazy peers, `zero mantened peers` —
   typebox the only declared peer) governs: React/elanor enter this package
   as OPTIONAL peers, only under `./pi-roam`; `src/core/` stays DOM-free.
9. **The import-issues constraint is context documented: related timed
   import issues #9,#10,#11 must not reproduce during extraction (issue part
   1 row 3 closure guard: `related timed import issues #9–#11 must not
   reproduce during extraction`).** Verification method for the unit: the
   harness's own test floors (server.test.ts, usage-migration.test.ts,
   inline-media.test.ts, media.test.ts) are the compatibility floor per the
   issue's DoD ("harness media tests stay as the compatibility floor").
10. **The detected reference frame is `pi-roam@^1.11.0` (verified).
    package.json devDependency pins `@earendil-works/pi-roam` 1.11.0 and the
    peer range says `^1.11.0`; peer-policy note: pi-1.12.0 parity pass
    recorded 2026-12-25 (memory topic pi-1-12-0-parity-sync, pi-roam 1.12.0
    changes NOT adopted yet — owner deferral). Any moved pi-roam v1 surface
    lands here reactive to Parity/02, never parallel to it.
11. **The queue has no collision (verified).** Units 01–04, 07, 08, 09 exist;
    no 12 anywhere (`rg "12-" docs/ROADMAP.md docs/LOGS.md` → none); working
    tree clean on main at 4aa842fd before branch creation; the area this
    unit opens (`src/pi-roam/`, the widget's web layer, the usage/services
    carve-outs) is touched by no open PR.
12. **Public API frame (verified).** `src/pi-roam/index.ts` exports are the
    stability contract (AGENTS.md: every `src/{core,pi,pi-roam}/index.ts`
    export is public API; removals/behavior changes require a changeset
    fragment + parity report). This unit only ADDS exports to the surface
    (plus the deliberate nan-table removal from `./core` usage surface, which
    the issue itself orders). Part 2 adds React/elanor to agent-facing
    exports; typebox 1.3.27 stays the typed peer (unit 03 D1).
13. **RED-first per AGENTS.md (verified).** every new machinery piece gets
    its contract test BEFORE the module lands (issue: "Do tests before
    implementation"); harness media tests pinned as the compatibility floor
    are the red-first seed for the widget behavior.
14. **The changeset policy (verified).** `.changesets/` carries exactly one
    fragment per released surface change; this unit's fragment records the
    ./pi-roam surface growth + the usage-table relocation; package.json
    version untouched (bun run release consumes the fragment).
15. **The provenance/tier stamp discipline (verified).** unit 08 shape:
    provenance blockquote + fenced doc-provenance@1 at the head, `## Impact`
    carries the tier statement, Evidence pastes runner blocks verbatim
    (review receipt `print-drift` paste discipline, 08/04 precedent).
16. **The owner's timing clause is preserved (verified from the issue +
    memory).** Part 1 review NOW is this unit's first executable frame; the
    actual extraction commits are gated on the owner declaring the harness
    layout stable (2026-12-24 directive, issue adoption-timing clause). The
    unit does not break the gate: the plan's extraction phases wait in
    pending state behind that confirmation (design decides the wait's form:
    a recorded owner answer in decisions.md, not a timer).

## Questions

none — the issue carries goal, DoD, data-vs-machinery rule, non-goals, and
timing; every factual premise is re-verified against the current trees above
(two stalenesses corrected: `./pi-roam` is 19 lines not 23; the widget/
layout passes are NOT in flight on the harness roadmap — the settled-wait
form stays an owner decision). The design-side clarifications (framework
split, sink-mode API shape, theme token vocabulary, sanitized-media policy,
status-row wording) are ask-don't-infer candidates, not pre-spec blockers.
