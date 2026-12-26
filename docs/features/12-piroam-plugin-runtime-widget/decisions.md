# Decisions — 12-piroam-plugin-runtime-widget

```text
open-questions@1
Unit: 12-piroam-plugin-runtime-widget
Open questions: 0
Pending: none
Route back: none
Continuation: none
Decision: none
```

## Ledger entries

- **D1** — 2026-12-26 · Q · owner — the issue's adoption-timing clause: the
  nan harness "will keep experimenting until its layout/plugin surface is
  settled"; extraction is gated on the harness's widget/layout passes. Is
  the nan harness's layout settled NOW? — **Owner answer (ask 0e7b9142,
  2026-12-26): SETTLED.** The harness is accepted as-is as the extraction
  source: the review step mines it for the nan-exclusive data list now, and
  the lane builds the machinery here in parametric form the issue orders.
  Still nothing harness-side: the harness's own copy-over/adoption PR stays
  its repo's lane (Non-goals unchanged) — "settled" unblocks the review
  side, it does not open a harness-side work item in this unit.
- **D2** — 2026-12-26 · route · owner — execution route for unit 12: **relay
  legs** (owner answer to the triage block's `relay-seam: ask`, ask
  0e7b9142, 2026-12-26). Baton seeds `State: Active`, leg 1 dispatches via
  `agentic_workflow_dispatch_relay` as the turn's final operational action;
  phases one leg each (23 = 22 phases + 1 coherence review per triage).
