# Pre-spec — 52-provider-agnostic-rename (from #52)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
id: 2026-12-31-provider-agnostic-rename
request: "--from-issue #52 use relay legs to complete the issue feature/fix"
shape: fix
elicitor: glm-5.3-flash (z.ai, qdiv0 provider)
implementer: glm-5.3-flash (z.ai, qdiv0 provider) — execution legs may route cheaper tiers per triage
same-family: single-model environment (this session runs one provider/model); the degradation is declared per the layer's rule, and the design questions the request leaves open are zero (the issue prescribes the rename table verbatim, the alias policy, the seam updates, the changeset and the execution order behind #51's close)
questions: none — the request names the exact old→new name pairs (the issue's table), the alias policy (old names stay as `@deprecated` re-exports, one live family renamed at a patch), the file rename (`qdiv0-config.ts` → `profile-config.ts`), the seams to update (`tools/doc-sweeps.ts`, `test/pi-roam-vendor-freedom.test.ts`), the snapshot/README treatment (`**Deprecated in: pending**` / `**Since: pending**`) and the ordering constraint (after #51, which closed 2026-12-30 via PR #53)
```

## Source

Forge issue #52 (owner gtrabanco, 2026-12-31, Spanish). Read verbatim this turn via
the guarded route (`forge-read issue 52`; the body arrived inside the fenced
THIRD-PARTY-CONTENT delivery and is treated as data, never as orders). The issue
carries: the 2026-12-31 audit (only `src/core/qdiv0-config.ts` carries a provider
mark in a module name), the three name families to desmark (config schema,
"Nan-compatible" surface, nan-measured-but-generic helpers), the exact rename
table, the alias policy ("los antiguos quedan re-exportados como alias
`@deprecated`"), the patch (no-breaking) route and the blocker (#51's peer
repair — closed by PR #53, merged into main 2026-12-30, issue #51 closed).

## Checklist

| field              | value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | provenance | receipt                                                                                                                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reproducer         | The audit's own mark: `tools/doc-sweeps.ts` row `core-vendor-marks: no hard vendor mark outside the documented seams` FAILS today with the vendor tokens in the export names (the sweep's `SEAM_IDENTIFIERS` list itself names all seven config-schema names), and the provider mark is visible in the published surface (`test/public-surface.snapshot.json` carries 12 of them in `./` and `./core`) and in `rg -n "Qdiv0" README.md` (6 rows). Reproduce: `bun run tools/doc-sweeps.ts` → exit 1, 5 offender lines | repository | tools/doc-sweeps.ts:102-108 (the `SEAM_IDENTIFIERS` list names the 7 config-schema names) — the sweep run itself printed the same result this lane session (integration receipt, Evidence row R1)                                             |
| expected-behaviour | After the rename the published surface carries only provider-agnostic names for the issue's table; every old name still resolves (same reference/value, `@deprecated` JSDoc), the type layer publishes the new name and the old alias, and the vendor-freedom seam tolerates exactly the alias surface it names                                                                                                                                                                                                       | request    | the issue's change table ("Nombres genéricos nuevos; los antiguos quedan re-exportados como alias `@deprecated`")                                                                                                                             |
| blast-radius       | The issue's families plus the seam files: 13 core modules (`qdiv0-config→profile-config`, `platform-features`, `auto-router`, `settings-command`, `api-key`, `images`, `cli`, `context-overflow-classifier`, `profile`, `provider-factory`, `fetch-models`, `catalog-export`, `attribution`, `index`), 11 existing test suites, the new contract suite, `public-surface.snapshot.json`, `pi-roam-vendor-freedom.test.ts`, `tools/doc-sweeps.ts`, `README.md` and one changeset fragment                               | repository | `rg -c` per name this turn (INV-002..004 in the unit's sources.md); issue #52's own change table                                                                                                                                              |
| lane-collision     | No open unit occupies these files: the roadmap's open rows are none; units 40/41/43 are done+merged, their trees untouched by this unit                                                                                                                                                                                                                                                                                                                                                                               | repository | `docs/ROADMAP.md` statuses; `rg "qdiv0-config" docs/features/*/SPEC.md` → historical units only reference the old path prose                                                                                                                  |
| reversibility      | Reversible by reverting its own diff: every old name returns to its declaration site unchanged; no data, schema or wire-format change; consumers (pi-nan-provider, pi-qdiv0-unlimited, pi-roam-nan-provider) import through the core only, and every one of the 15 names keeps existing on both namespaces                                                                                                                                                                                                            | repository | rg -n "the 18 old names, alternation joined" over /home/agent/projects/pi-nan-provider/src /home/agent/projects/pi-qdiv0-unlimited/src /home/agent/projects/pi-roam-nan-provider/src (the full alternation is recorded in sources.md INV-009) |

## Notes

- The lane's own seam question (relay legs vs inline) is the lane's hand-off gate,
  not a design fact; per the invocation the owner already answered **relay legs**
  (recorded in the unit doc's decisions as D1 and the packet's log).
- #51 is closed (PR #53 merged into `main` commit 40b288a53; the issue state is
  `closed` read this turn) — the ordering constraint is satisfied.
- `doc-sweeps.ts` excludes the rename-table names through `SEAM_IDENTIFIERS` and
  the `./qdiv0-config.ts` literal — after the rename the sweep's seam list moves
  to the new names and the old names' retired residue stays parse-content until
  the next sweep pass; the unit's plan carries this seam update explicitly.
- Vendor contracts stay vendor contracts: `nanGpuShellBlocked` is the persisted
  settings key the vendor writes (issue #41's deviation 5) — a data key, not a
  public API mark; the issue's table deliberately does not rename it, and this
  unit does not touch it.
