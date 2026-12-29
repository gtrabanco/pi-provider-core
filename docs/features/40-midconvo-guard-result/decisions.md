open-questions@1 — none

none — no questions: every claim was settled by provenance or research.

Search receipts: `rg '\.result\(\)' src/core` (wrapper census); reads at
`src/core/mid-convo-system.ts:222-281,325-421`, `src/core/reasoning-only-stream-guard.ts:536-558`,
`node_modules/@earendil-works/pi-ai/dist/api/lazy.js:22-37`,
`node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js:20-119`,
`/home/agent/.pi/agent/npm/node_modules/@gtrabanco/pi-nan-provider/src/mid-convo-system.ts:236-306`;
forge issue #40 read via the guarded `forge-read` route. The fix shape is
owner-prescribed in the issue (two options) and pinned by the in-tree sibling
pattern; nothing scope-, stack- or architecture-level is open. The relay-vs-inline
execution question is the lane's own hand-off gate (route: unit-lane), not a
design fact — it is asked at the §4 hand-off, per SKILL.md §4.
