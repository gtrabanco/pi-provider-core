# Review findings — 41 — nan-contract-deviations

Legacy findings ledger for the unit doc `docs/features/41-nan-contract-deviations/SPEC.md`
(legacy unit-doc shape: `## Evidence` + `## Progress log`, so the findings carrier
is this side file, grammar `findings-ledger@1` — `| id | file:line | axis |
severity | class | route | folded |`). Rows are appended by `review-change`;
`folded: no → yes` is the fold's only flip; marks (`REVIEW-RAN`, `GATE-RAN`,
`VF-`) report runs and verifications, never findings.

| id  | file:line                                | axis        | severity | class  | route | folded |
| --- | ---------------------------------------- | ----------- | -------- | ------ | ----- | ------ |
| F1  | README.md:791                            | api-docs    | WARNING  | source | fold  | yes    |
| F2  | .changesets/2026-12-29-fix-84fde839.md:1 | conventions | WARNING  | source | fold  | yes    |

- **VF-1** — README.md:791 · reviewer review-change · HEAD 3830f6189d75470b78141dc21631f8dc3f8c6d20 · recheck direct read (the `installedNonChatModelIds` row carried no `**Since: pending**` citation while the sibling added rows `settingsKey`/`settingsKeyCandidates` both carry it; AGENTS.md README-discipline row "added → **Since: pending** until released") · confirmed
- **VF-2** — .changesets/2026-12-29-fix-84fde839.md:1 (and the three per-phase fix-41 fragments) · reviewer review-change · HEAD 3830f6189d75470b78141dc21631f8dc3f8c6d20 · recheck direct read (the branch adds four `fix` issue-41 fragments while AGENTS.md version policy demands "exactly ONE changeset fragment under `.changesets/`" per PR that changes `src/`) · confirmed
- **REVIEW-RAN** — HEAD 3830f6189d75470b78141dc21631f8dc3f8c6d20 · n/a · n/a · review-mark · n/a · n/a
- **GATE-RAN** — HEAD 15ed14b40e710e4fb4bf903140618f064f40cd2f · `bun run check` · exit 0 · 1191 pass / 0 fail (80 files), coverage-gate PASS 86.70 % / 88.70 %, typecheck clean 212 files · gate-receipt: absent — this repo has no `scripts/local-gate.ts` handshake (its gate is `bun run check` per AGENTS.md); the declared absence is recorded, never fabricated (gate-producer@1, repo precedent docs/LOGS.md:210)
