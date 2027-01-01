open-questions@1
id | date | type | question | blocks | search-receipt | options | route
Q1 | 2027-01-01 | open-question | Execute the #52 rename unit as pi-web relay legs or as the inline per-phase hand-off | the conductor cannot seed the relay packet or print the phase hand-off without the owner's answer | the lane invocation itself names relay legs; `unit-route --triage 52-provider-agnostic-rename` prints `relay-seam: relays` — the owner's global config value (mtime 2027-01-01, `config get relay.seam`) | relay legs — 4 phases + 1 coherence review, sequence continuity on packet .agentic-workflow/relays/52-provider-agnostic-rename | inline per-phase — the session keeps each phase coin, no fresh-context review leg | unit-lane
D1 | 2027-01-01 | decision | Q1 | human-owner | the lane invocation itself ("--from-issue #52 use relay legs to complete the issue feature/fix", chat-stated this session) | relay legs chosen — 4 phases + 1 coherence review on the packet; inline declined (loses the fresh-context coherence review leg the lane owes per RELAY.md §Coherence review) | unit-lane
D2 | 2027-01-01 | decision | Q1 | human-owner | relay.seam: relays read from the unified config, global -homeagent-pi-agent-agentic-workflow.json (the recorded value answers the same question by code for every unit) | relays — dispatches every leg without a question; never, ask and inline stay declined paths | unit-lane

## How the ledger resolved

The invocation named relay legs explicitly and the config's recorded `relay.seam:
relays` executes the same answer by code. No further open question survived the
provenance tier: see sources.md INV-001..012 and CLAIM-001..012 — every fact
carries a `path:line` or the grep that found it, so `questions: none` holds for
the SPEC's own design claims.
