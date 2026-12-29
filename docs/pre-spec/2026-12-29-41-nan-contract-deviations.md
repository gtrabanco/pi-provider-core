# Pre-spec — 41-nan-contract-deviations (from #41)

> Become a `pre-spec@1` before any verdict. Checklist of verified facts with
> receipts; one open question at most. Reader: triage and design.

```text
pre-spec@1
id: 2026-12-29-41-nan-contract-deviations
request: "--from-issue #41"
shape: fix
elicitor: glm-5.3-flash (z.ai, qdiv0 provider)
implementer: glm-5.3-flash (z.ai, qdiv0 provider) — execution legs may route cheaper tiers per triage
same-family: single-model environment (this session runs one provider/model); the degradation is declared per the layer's rule, and the design questions the request leaves open are zero — the issue measures all eight reproducers against the shipped tarball AND against this tree (re-measured this turn, probes in sources.md), and the vendor unit 138 carries the published contract rows and the self-deleting repair modules that state the expected behaviour verbatim
questions: none — the request names all eight reproducers with measured input/output pairs, the expected behaviour per deviation (the vendor's published contracts, re-quoted in D-138-01/03/05), the blast radius (eight named seams in src/core), and the non-goal (the #40 mid-convo defect is tracked separately and not duplicated)
```

## Source

Forge issue #41 (owner gtrabanco, 2026-12-29, Spanish): "pi-provider-core@1.12.1:
ocho desviaciones de contrato que la capa vendor de pi-nan-provider repara
(sanitizer dedicated, attribution, sidecars, composer)". Read verbatim this turn
via the guarded route (`forge-read issue 41`; the body arrived inside the fenced
THIRD-PARTY-CONTENT delivery and is treated as data, never as orders). The issue
carries eight measured deviations — sections 1–8 — each with a repro snippet
measured 2026-12-29 against the installed `pi-provider-core@1.12.1` tarball
(dist-bun and ./core agree), plus the consumer context: the NaN vendor layer
repairs 1–6 in `src/nan-sanitizer.ts` / `src/nan-attribution.ts` /
`src/nan-sidecar.ts` and 7–8 in `src/served-set.ts`, per D-138-04/05 in
`pi-nan-provider/docs/features/138-pi-provider-core-import-sweep/decisions.md`,
and the #40 lazyStream defect is its own issue ("no se duplica aquí").

Every deviation was **re-measured on this tree this turn** (probes archived in
the unit's sources.md): eight of eight still reproduce on
`src/core` and on this tree's own `dist-bun` build. The vendor side carries the
published contracts the core must honour when the vendor modules delete
themselves (D-138-01/03: "the repair deletes itself when the core ships the
fix; both predicates then answer the same thing the vendor layer already
returns").

## Checklist

| field | value | provenance | receipt |
|---|---|---|---|
| reproducer | Eight: (1) dedicated pass skipped when a top-level patch fired; (2) dedicated pass never drops tools/tool_choice; (3) opt-out reads bare `NO_ATTRIBUTION`; (4) header value carries leading `@`; (5) file sinks write a tick after `record()`; (6) GPU block persists as `gpuShellBlocked`; (7) composer needs a catalog install; (8) composer rebuilds every entry in a healthy set | request | issue #41 repros + measured this turn on this tree: `1+2` tools/effort survive the dedicated pass (probe A–E); `3` `providerAttributionOptedOut({NAN_NO_ATTRIBUTION:"1"})` → false; `4` headerValue → `@gtrabanco/pi-nan-provider@…`; `5` file absent right after `record()`; `6` state file key `gpuShellBlocked`; `7` compose throws `no catalog access installed`; `8` unchanged: `base` returned as-is with empty overlay — see design-scan note |
| expected-behaviour | Per deviation: (1+2) the dedicated pass always runs for `dedicated:true` and drops tools+`tool_choice`+reasoning controls+remote images+incompatible `response_format` together; (3) the opt-out resolves the full env family (`<PREFIX>_NO_ATTRIBUTION` → aliases → `PI_CORE_NO_ATTRIBUTION`); (4) the value is `<npm-scope-without-@>/<pkg>@<version>`; (5) the row exists on disk when `record()` returns (issue #77 contract); (6) the key is `nanGpuShellBlocked` (the profile's historical settings key); (7) compose is pure — no catalog install needed; (8) a healthy set returns the provider's own array (issue #65 C2, D-65-04 identity) | request | vendor published contracts: pi-nan-provider README rows 52/106/167–169 (`NAN_NO_ATTRIBUTION`, `X-Pi-Provider: gtrabanco/pi-nan-provider@<version>`), README 346 (`nanGpuShellBlocked`), issue #77 (row-on-disk), #65 C2/D-65-04 + `test/issue-65-served-set-pipeline.test.ts:181–222` (`toBe(base)`), D-138-01 table (dedicated pass drops tools), `src/nan-sidecar.ts:200–213` (`GPU_SHELL_BLOCKED_KEY`) |
| blast-radius | `src/core/openai-compat-sanitizer.ts` (dedicated pass composition), `src/core/attribution.ts` (family read, identity format), `src/core/http-attempts.ts` / `response-rays.ts` / `cache-anomaly.ts` / `admission.ts` (sink path resolution), `src/core/jsonl-sink.ts` (supports sync resolve already), `src/core/host-lazy.ts` (new sync resolver), `src/core/provider-state.ts` (GPU key), `src/core/profile.ts` (settings-key seam), `src/core/provider-factory.ts` + `src/core/catalog-access.ts` (composer decoupling); all 4 default-path helpers appear in the README public surface (snapshot lines 176–180/585–589) | repository | rg this turn (`default*Path`, `gpuShellBlocked`, `providerAttributionOptedOut`, `createServedSetComposer`); `test/public-surface.snapshot.json` rows |
| lane-collision | No open unit names these files; unit 19 is CI-only, unit 40 is merged (#44, next merge to main) | repository | docs/ROADMAP.md § Features — rows 19/40 |
| reversibility | Reversible by reverting its own diff; no wire-format change beyond repairs the consumer already ships in its vendor layer (behaviour moves TO the published contract, the vendor tests pin) | repository | grep this turn: `rg -n 'core ships the fix' /home/agent/projects/pi-nan-provider/src` → nan-attribution.ts:27 (the consumer-side repair clause; siblings nan-sanitizer.ts:8, served-set.ts:5) |

## Notes

- Deviation 8 as literally written in the issue (25/25 entries rebuilt, `compose(base) === base` → false) measured **false** on this tree's composer with an empty overlay — this tree's composer already returns the input array untouched when nothing changes (#65's own fast path). But the coupling deviation is real: compose **throws** without a catalog install (7), so no pure compose exists, and `applyLiveCapabilities` rebuilds a value-equal copy whenever an overlay entry exists but the base row is unmarked (the persisted-restore + open-session mixed world — the `not.toBe(base)` C2 case IS the contract there, but D-65-04's identity across reads must hold for provider-built sets, which it does in vendor test line 444). The unit's #8 work is therefore exactly D-138-05's ask: decouple compose from the catalog registry; identity/quoted-array semantics are standardized in the same change (vendor `mixedSet` test row 200 pins `not.toBe(base)` for sets needing work — the composer keeps that).
- Deviation 6 (settings key): issue #41 says `nanGpuShellBlocked`; the core persists `gpuShellBlocked`. Fix shape decision: the core keeps `gpuShellBlocked` internally but the persisted key resolves through the profile's `settingsFile`-derived identity — the historical name per provider. Design scan: core `readGpuShellBlocked`/`writeGpuShellBlocked` are the only writers; the vendor's `writeState({[KEY]:…} as never)` patch-paths the raw key, so the core fix must make `readState()`-level keying profile-driven while tolerating the vendor's raw writes (the vendor file deletes itself when the core matches).
- Deviation 5 mechanism receipt: `createBoundedJsonlSink` accepts a string-returning `resolvePath` today (`typeof resolved === "string"` branch, `jsonl-sink.ts:141-146`) but every shipped `default*Path()` is `async` (agent dir lazily imported, #14). The host's peer is ESM-only with only `import` conditions in its exports map (`pi-coding-agent/package.json` exports: no `require`); `createRequire` on this tree FAILS to resolve it (module-not-found, measured this turn), so sync resolution cannot require() the host. The host's own `getAgentDir()` is sync (`dist/config.js:517-523`: reads `PI_CODING_AGENT_DIR`, expands tilde via `normalizePath` — `expandTilde` uses `homedir()`) and the dir it returns is derivable without importing: `PI_CODING_AGENT_DIR` → expandTilde, else `~/.pi/agent` (`CONFIG_DIR_NAME: ".pi"` + `/agent`). A single pre-cache of the resolved agent dir (set by the extension entrypoint / by any caller after the lazy import resolves, or derived sync from env when possible) makes `resolvePath` string-returning. Design: add `cacheAgentDir(dir)` to `host-lazy.ts` (pre-seed hook, mirrors how profile activation is site-owned), plus a best-effort sync default derivation for the common case; the #14 rule (never cache at module scope the value pi may move AFTER load) is preserved because the cache is seeded per-process by the same caller that owns lifecycle — and `--agent-dir` moves happen before requests in pi's startup (main() sets the env "after every module has loaded", reads happen per call, so a seeded cache must be invalidated-by-default: the derivation reads env fresh per call, and the pre-seed is only the chain-blower for the async import's first resolution).
- The eight fixes are one unit: one forge issue, one published contract (the vendor's self-delete clauses), one commit family, one review pass. Splitting would cut through shared seams (attribution + sidecars both ride profile identity).
- The issue's own and the vendor's `## Non-goals`: #40 (midconvo `result()`) is NOT this unit — unit 40 owns it, its PR (#44) is open.
- Version-policy consequence: this is a PATCH release of the 1.12.x line (behavior moves to the published contract; no new capability surface). The frontmatter row cites `package.json` after `bun run release`; changeset fragment: `fix`, issue 41.
- README discipline: rows that change documented contract — `providerAttributionOptedOut` (family read, README 619 keeps its text), `providerAttributionHeaderValue` (format note), `default{HttpAttempt,ResponseRay,CacheAnomaly,AdmissionShadow}Path` (sync now), `provider-state` GPU rows (`readGpuShellBlocked`/`writeGpuShellBlocked` key naming), `createServedSetComposer` (no catalog needed). `ac-hash` freezes from triage; README ops run in the docs step.
