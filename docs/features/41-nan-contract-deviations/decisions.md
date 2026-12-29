# Decisions — 41-nan-contract-deviations

Recorded per the unit's obligations; the log carries revisions.

open-questions@1 — none

none — no questions: every claim was settled by provenance or research.

Search receipts: `rg 'NO_ATTRIBUTION|packageName|gpuShellBlocked|defaultHttpAttemptPath|createServedSetComposer|NAN_GENERATED' src/ docs/`; reads at the eight seam files (receipts per row in the SPEC's Planning evidence); the vendor oracle read in full (`pi-nan-provider/docs/features/138-pi-provider-core-import-sweep/decisions.md` D-138-01..08, `src/nan-{sanitizer,attribution,sidecar}.ts`, `src/served-set.ts`, `test/issue-65-served-set-pipeline.test.ts`); probe scripts measured all eight reproducers on this tree and the installed tarball (receipts in sources.md). The vendor contracts fix the expected behaviour byte-for-byte; nothing scope-, stack- or architecture-level is open.

## Design-scan notes (assumptions carried, correctable)

- A-D1 (2026-12-29): deviation 8's literal measurement ("25/25 rebuilt") does
  not reproduce on this tree's composer with an empty overlay — the tree
  already carries #65's same-array fast path. The surviving defects are the
  registry coupling (throws without install — measured) and the mixed-world
  rebuild path. Fix scope = registry decoupling + keeping the #65 contract
  exactly; the vendor mixedSet semantics (`not.toBe(base)`) stay authoritative.
- A-D2 (2026-12-29): the GPU key identity is derived from the profile's
  `settingsFile` (`nan-provider.json` → `nanGpuShellBlocked`), keeping the
  vendor's raw writes readable. A generic core profile keeps `gpuShellBlocked`.
- A-D3 (2026-12-29): sync agent-dir resolution derives from
  `PI_CODING_AGENT_DIR` (tilde-expanded) or `~/.pi/agent`, matching pi's own
  sync logic, with `cacheAgentDir(dir)` as the entrypoint pre-seed hook; the
  async lazy import remains the correctness backstop (it invalidates the seed
  when the env moves after load).
