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

## The two seams (the whole integration surface)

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
