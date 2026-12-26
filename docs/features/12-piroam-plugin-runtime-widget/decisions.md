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
  the nan harness's layout settled NOW? — **"Decide for me"**: treat the
  harness as NOT yet settled; the lane reviews the harness and builds the
  machinery here in parametric form now (the issue orders moving machinery
  regardless), while any harness-side copy-over (its adoption PR) waits for
  the owner's explicit call, recorded in this ledger when it comes. Reason:
  the issue orders the machinery into `./pi-roam` unconditionally ("this
  package owns the pi-roam plugin machinery"); only the harness sync is
  timing-gated, and the settled-check is the owner's call, not the lane's
  invention. Seated in Non-goals ("the harness's own migration lane").
