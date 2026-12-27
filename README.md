# pi-provider-core

Shared provider core for [pi](https://github.com/earendil-works/pi) and pi-roam:
the defensive request chain, evidence sidecars, catalog seams and host adapters
that `@gtrabanco/pi-nan-provider`, `pi-qdiv0-unlimited`,
`pi-roam-nan-provider` (and future provider packages) consume instead of
re-implementing.

**Goal:** one focus of bugs. The providers become thin catalog + identity
layers on top of a mature engine; every pi release is absorbed once, here.

## Layout

```text
src/core/       host-agnostic machinery (the engine)
src/pi/         pi coding-agent adapters (commands, tools wiring)
src/pi-roam/    pi-roam adapters (worker composition, server facets)
skills/         the internal skills that run this repo (see below)
```

## The pi-roam namespace (unit 12, #12)

`pi-provider-core/pi-roam` is the provider-plugin runtime plus the themable
inline-files widget standard. A provider builds one definition and a theme
object and gets a working pi-roam plugin — no harness code is copied.

| surface                                                | what it owns                                                                                                   |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `plugin-kit.ts`                                        | `defineRoamProviderPlugin(profile, definition)` — the wire-up, the three facet names, validation at build time |
| `contract-schemas.ts` / `contract-blueprint.ts`        | the kind contract in the pi-roam `obj/str/oneOf` grammar                                                       |
| `server-facet.ts`                                      | guards, authorisation, catalogue rows, the facet `<plugin>.server`                                             |
| `worker-facet.ts` + `composeDefenseChain`'s `sinkMode` | request composition with the server-mode defense chain (no agent-dir sidecars)                                 |
| `images.ts`                                            | the typed images counterpart; the canvas envelope is injected, never a provider table                          |
| `usage.ts`                                             | usage as a service; the quota table is the provider's input (`buildStaticUsageMessage(quotas)`)                |
| `audio.ts` / `audio-tools.ts`                          | transcription + speech and the two worker tools; voices, paths and caps injected                               |
| `catalog-tooling.ts`                                   | the snapshot+overrides generator/validator, so a catalog update is a data PR                                   |

### Inline-files widget

`file-kinds.ts` (ext→kind over the eight kinds), `files-in.ts` (the markdown
walk: image tokens and code spans, in order, one entry per path, nothing
remote or `data:`), `load.ts` (the 25 MiB cap checked before any download,
object URLs revoked on abort and decode failure), `gallery.tsx` +
`theme.ts` (per-kind renderers and the theme slot — `DEFAULT_WIDGET_THEME` is
neutral, `widgetTheme(overrides)` mixes a consumer's tokens on top),
`prompt-section.ts` (the agent-facing artifact convention) and
`answer-foot.tsx` / `widget-contract.ts` (the `AnswerFoot` `componentOf`
slot). React enters as an optional peer only, reached through the lazy doors
`loadWidgetGallery()` / `loadAnswerFoot()`, so importing `./pi-roam` resolves
neither React nor any `@earendil-works/*`.

### Debt and provider data

A provider supplies its own catalog, quotas, voices, endpoints and brand; the
core ships none of them. The installation seams are `setImageModels`,
`setAspectRatioSizes`, `setCatalogAccess` and `CatalogAdapter.measuredPins`.
`src/core` stays DOM-free and names no provider; `src/pi-roam` reaches a browser
global only through the widget drawing layer.

## The two seams (the pi namespace)

A provider package does two things at extension load and gains the engine:

1. **Install its profile** — identity, env namespace, sidecar names, gateway
   signals:

   ```ts
   import { activateProfile } from "pi-provider-core";

   activateProfile({
     id: "nan",
     name: "NaN",
     envPrefix: "NAN",
     sidecarPrefix: "nan",
     logTag: "[pi-roam-nan-provider]",
     settingsFile: "nan-provider.json",
     packageName: "@gtrabanco/pi-nan-provider",
     defaultBaseUrl: "https://api.nan.builders/v1",
     signals: {
       genericBadRequest: "Invalid request. Check your request parameters.",
       coldCacheCeilingTokens: 200_000,
       truncationMarker: "nan_truncation",
     },
   });
   ```

2. **Install its catalog access** — the generated snapshot and live rows:

   ```ts
   import { setCatalogAccess, setCatalogMeta } from "pi-provider-core";

   setCatalogAccess({
     generatedModels: NAN_GENERATED_MODELS,
     nonChatModelIds: NON_CHAT_MODEL_IDS,
     isDedicatedModelId,
     responsesTwinBaseId,
     chatCompletionsToolPolicyFor,
   });
   setCatalogMeta(GENERATED_CATALOG_META);
   ```

Everything else — sanitizer, guards, classifier, admission, attempts/rays
sidecars, debug/usage/gpu/image surfaces — is inherited.

## Env model (no breaking changes)

Both namespaces work, provider-first:

| family                | historical (wins)                                                    | generic core knob         |
| --------------------- | -------------------------------------------------------------------- | ------------------------- |
| base URL              | `NAN_BASE_URL` / `QDIV0_BASE_URL`                                    | `PI_CORE_BASE_URL`        |
| API key               | `NAN_API_KEY` / `QDIV0_API_KEY`                                      | `PI_CORE_API_KEY`         |
| admission             | `NAN_ADMISSION_MODE`, `..._RPM`, `..._MAX_WAIT_MS`, `..._MAX_QUEUED` | `PI_CORE_ADMISSION_*`     |
| media tools           | `NAN_MEDIA_MCP`                                                      | `PI_CORE_MEDIA_MCP`       |
| mid-convo kill switch | `NAN_MIDCONVO_SYSTEM`                                                | `PI_CORE_MIDCONVO_SYSTEM` |
| attribution opt-out   | `NAN_NO_ATTRIBUTION`                                                 | `PI_CORE_NO_ATTRIBUTION`  |

Sidecar names keep their per-provider history
(`nan-cache-anomalies.jsonl`, `qdiv0-response-rays.jsonl`, …) so existing
installs gain no evidence discontinuity.

## Capabilities

Optional surfaces register through the definition (`CapabilitySpec`), declared
even when a provider ships them disabled — the engine stays wired for when the
provider adopts them:

- `media-tools`, `gpu-tools` (kill-switch gated, engine included)
- `platform-tools` (gateway-side `web_search`/vector DB), `paranoid-mode`
- `report-endpoint` (feedback), `usage-command`, `debug-command`
- guards beyond the default chain (`cold-jump-retry`, `stream-idle-guard`,
  `request-size-guard`, `context-ceiling-guard`)
- `request-size-guard` — **tool-result media pruning**: an oversize request
  whose bulk is already-read tool-result media is pruned (every tool-result
  image replaced by a short marker) and shipped instead of failing; only a
  still-oversize pruned request fails fast. Pruning **never touches
  user-attached images** and **never runs when the request fits** (the
  under-limit payload passes through as the same object).

## Consuming it

The published package ships compiled JavaScript plus declarations under
`dist/` (`main` and every `exports` entry point), so plain Node 22/24/26 and
strict TypeScript toolchains can import it with no loader:

```bash
npm i pi-provider-core
```

```ts
import { activateProfile } from "pi-provider-core"; // importing never reads the profile
```

`bun run build` emits `dist/` from `src/` (`tsc -p tsconfig.build.json`, ESM
only). The publish workflow runs it before publishing; `dist/` is not tracked.

The published build targets Node `>=22.19.0` (`engines.node` in
`package.json`). The `./pi-roam` namespace additionally requires pi-roam
`>=26.15.1`, the first pi-roam release that carries the provider-plugin
runtime and the inline-files widget standard this package composes against.

## Version policy (identical to the providers')

MAJOR and MINOR match the pi release line this release is verified against;
PATCH is this package's own cadence. pi 1.11.0 verified → `1.11.0`.

Verify with:

```bash
bun run check   # bun test + bun check (typecheck)
bun run build   # emit dist/ (JS + .d.ts) for publication
bun fmt         # formatter before committing
```

Tests never touch the network (`test/network-guard.ts`) nor the developer's
real agent dir (`test/agent-dir-isolation.ts`).

## Golden snapshot + bench CI (unit 14, #26)

The hot path is pinned by a golden-output snapshot: `bench/snapshot.json` is
the committed baseline and `bun run bench:check` (POSIX sh wrapper over
`tools/snapshot-diff.sh`) re-runs `bench/snapshot.ts` and compares the result
byte-for-byte against it — an exit 1 prints a bounded unified diff of the
drift, an exit 2 means the snapshot run itself failed. The comparison lives
in its own workflow, `.github/workflows/bench.yml` (PR + dispatch, strict),
on purpose: the default gate must not pay the snapshot cost, and the bench is
a separate signal from the test suite. After any intentional change to the
hot path, regenerate the baseline (`bun bench/snapshot.ts >
bench/snapshot.json`), verify the diff explains exactly the intended change,
and commit it with the change.

## Two-speed testing (opt-in pre-push hook)

```bash
bun run setup:hooks          # install the blocking pre-push hook in this clone
bun run setup:hooks --check  # report whether it is installed
```

The hook is selective by design: affected tests only
(`bun test --changed=<merge-base with main>`) plus the typecheck gate. It
never runs coverage and never the full suite — the on-demand CI is the merge
guarantee, the hook is the fast local loop. It is opt-in per clone
(`.git/hooks` is not versioned) and never overwrites a foreign `pre-push`
hook. `bun run setup:hooks` exits 0 installed, 1 skipped, 2 outside a git
repository.

The full gate lives in `.github/workflows/tests.yml` and only runs on demand:
label the PR `ci:full` or dispatch the workflow with its `pr` input. It runs
`bun run check` plus `bun run tools/doc-sweeps.ts`, per-PR concurrency with
`cancel-in-progress`, and it never reacts to a new push — ask again after one
(remove/re-add the label, re-run, or re-dispatch).

The required check is the merge guarantee, the hook is only the local loop:
the owner's branch-protection rule on `main` must require the `Full gate` job
of this workflow before merging (forge-side setting, documented in the unit doc
as `## Adoption checklist (owner's manual step)`). A clone that skips
`bun run setup:hooks` still gates at merge time; a clone that installs it
gates locally first.

## Release freshness (soft guard)

```bash
bun run check-latest           # pinned sdk deps vs registry latest
bun run check-latest --report  # the issue-ready verification block
```

Exit 0 = the pinned `@earendil-works/*` devDependencies are still the
registry's `latest`; 1 = an update exists; 2 = registry error (a failure is
never reported as "fresh"). The parity reports embed `--report`'s block so
every consumer issue states explicitly which versions were verified latest at
posting time and how to re-check.

## Provider parity notices

After a release the publish workflow drafts one parity notice per host surface
and posts it to the consumer repos listed in
`skills/pi-parity-sync/references/PROVIDER_REPOS.md` (planned rows skipped):
deduplicated by a body marker, resumable after a failed post, and failing
closed when the `FAMILY_TOKEN` repository secret is missing. The drafted items
and the poster contract live in `skills/pi-parity-sync/references/NOTICE_FORMAT.md`
and `.github/PARITY_NOTICES.md`.

## License

MIT — see [LICENSE](LICENSE).

## Skills (the method of work, in-repo)

- `skills/pi-parity-sync/SKILL.md` — after each pi release, run the parity
  pass (resolve from npm → tarball diff → probe trigger → gate → three
  proposal lists) and **report to the provider repos** so they adopt.
- `skills/api-facts-ledger/SKILL.md` — the ledger of consumed APIs, modified
  behavior, bugs needing workarounds; pruned each release when upstream
  removes the need.

Read them before touching `src/core/`.
