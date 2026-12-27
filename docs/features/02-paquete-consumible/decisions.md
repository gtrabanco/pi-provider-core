# Decisions — 02-paquete-consumible

open-questions@1
id | date | type | question | blocks | search-receipt | options | route

## Legacy decision log (pre `open-questions@1` tabular grammar)

| id | stage | question | status | decision |
| --- | --- | --- | --- | --- |
| — | design | Publish dist/ JS+.d.ts vs documented jiti/Bun-only contract (asked in #13 as an either/or)? | decided | Owner's suggested fix named in the issue: publish dist/ JS + .d.ts; the "solo jiti/Bun" branch is discarded (Node consumers are the point of #4)
| D2 | design | Build tool: bun build vs tsc emit | decided | tsc emit (Route B): per-file .js + .d.ts mirroring src/ 1:1; bun build (Route A) probed and disqualified with evidence — peer packages unresolvable from an external copy, splitting inlines peer chunks, declaration emit is API-only
| D3 | design | Emitted module shape | decided | ESM-only (non-goal: no CJS), imports rewritten .ts→.js via rewriteRelativeImportExtensions, NodeNext module for emit
| D4 | design | Keep a fixed "Usage: /nan-usage…" line inside pi | decided | usage-line handles profile-driven rendering; root-import contract test pins no-throw before activateProfile()
| D5 | plan | S3 fix shape at stream-idle-guard.ts:213 | decided | Definedness guard before enqueue; fail closed (error the stream) rather than enqueue undefined
| D6 | plan | Node 26.13.0 present on this machine | decided | AC2's real-Node probe is available: test/publication.test.ts runs the Node import probe; honest skip-with-reason only if absent on a leg's runner
