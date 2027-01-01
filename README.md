# pi-provider-core

Shared provider core for [pi](https://github.com/earendil-works/pi) and pi-roam:
the defensive request chain, evidence sidecars, catalog seams and host adapters
that `@gtrabanco/pi-nan-provider`, `pi-qdiv0-unlimited`, `pi-roam-nan-provider`
(and every future provider package) consume instead of re-implementing.

**Goal:** one focus of bugs. A provider is a thin catalog + identity layer on
top of a mature engine; every pi release is absorbed once, here.

This README is the package's public API reference and the recipe for building a
provider on it. It is written to be read by a person _and_ by an agent that is
about to write provider code.

## Contents

- [Install and entry points](#install-and-entry-points)
- [The provider recipe for pi](#the-provider-recipe-for-pi)
- [The defense chain](#the-defense-chain)
- [Env model](#env-model-no-breaking-changes)
- [Sidecars and agent-dir files](#sidecars-and-agent-dir-files)
- [Capabilities](#capabilities)
- [The pi-roam namespace](#the-pi-roam-namespace)
- [API reference](#api-reference)
  - [root and core namespace](#api-root-and-core-namespace)
  - [pi namespace](#api-pi-namespace)
  - [pi-roam namespace](#api-pi-roam-namespace)
- [Repository workflow](#repository-workflow)
- [Version policy](#version-policy-identical-to-the-providers)
- [README discipline](#readme-discipline)

## Install and entry points

```bash
npm i pi-provider-core
```

Four published namespaces; the root (`.`) re-exports `./core` verbatim. A
provider plugin imports the core from the bare specifier and must also import
`pi-provider-core/pi`, which connects the core to Pi.

| specifier                  | resolves to             | what it carries                                                              |
| -------------------------- | ----------------------- | ---------------------------------------------------------------------------- |
| `pi-provider-core`         | `dist/index.js`         | everything in `./core` — the default import for a provider package           |
| `pi-provider-core/core`    | `dist/core/index.js`    | the host-agnostic engine: profile, definition, chain, catalog, sidecars, GPU |
| `pi-provider-core/pi`      | `dist/pi/index.js`      | pi coding-agent adapters: `register*Command`, the menu framework, tool gates |
| `pi-provider-core/pi-roam` | `dist/pi-roam/index.js` | pi-roam plugin kit: facets, contract, images, audio, usage, widget           |

- `main` / `types` point at `./dist/index.js` / `./dist/index.d.ts`; every
  subpath has its `types`, `node`, `import` and `bun` conditions. The `bun`
  condition resolves the twin `dist-bun/` build.
- Published build targets Node `>=22.19.0` (`engines.node`). The `./pi-roam`
  namespace additionally requires pi-roam `>=26.15.1`, the first pi-roam with
  the provider-plugin runtime and the inline-files widget standard.
- Peer deps are **optional** (`peerDependenciesMeta`): `@earendil-works/pi-ai`,
  `@earendil-works/pi-coding-agent`, `@earendil-works/pi-roam`, `react`,
  `typebox`. The root, `./core` and `./pi-roam` namespaces resolve no
  `@earendil-works/*` host at module evaluation — `./pi-roam` is server-safe (a
  host-free worker can import it), and React is reached only through the lazy
  doors `loadWidgetGallery()` / `loadAnswerFoot()`. The `./pi` entry is the Pi
  adapter and needs Pi's packages at load time; a provider plugin must import
  it so the core can reach Pi's packages through Pi's extension loader.
- `bun run build` emits `dist/` from `src/` (`tsc -p tsconfig.build.json`, ESM
  only). `dist/` is not tracked; the publish workflow builds before publishing.
- **Import rule for provider packages:** import the bare `pi-provider-core`
  root and `pi-provider-core/pi` (plus `pi-provider-core/pi-roam` when you need
  that adapter), never a
  `@earendil-works/pi-ai` subpath — pi's extension loader aliases the bare
  root, and a subpath fails to load the extension entirely.

## The provider recipe for pi

Everything the core needs from a provider is installed at **extension load**
in two seams — identity and catalog — plus one optional definition object. The
order below is the order a provider package runs it.

### 0. Mental model

```text
your package          pi-provider-core                 pi
─────────────         ─────────────────                ──
activateProfile()  →  env families, sidecar names,
                      log tag, signals
setCatalogAccess() →  generated models, pins,    →     provider registration
setCatalogMeta()      tool policies, twins
ProviderDefinition →  validation, capabilities,
                      command routing
createOpenAICompatibleProvider() → the full defense chain + evidence sidecars
register*Command() →  `/debug`, `/usage`, `/<id>-settings`, your own menus
```

Nothing else is required. Sanitizer, guards, overflow classifier, admission,
attempts/rays sidecars, debug/usage/gpu/image surfaces are inherited.

### 1. Install the profile — `activateProfile(profile)`

`src/core/profile.ts` is the single parameter surface of the core: the core
never hard-codes a provider. Calling a core module that reads env or a sidecar
without an active profile throws a loud error by design.

```ts
import { activateProfile } from "pi-provider-core";

activateProfile({
  id: "nan", // provider id registered in pi/pi-ai
  name: "NaN", // display name in /login and the model selector
  envPrefix: "NAN", // historical env namespace, no trailing underscore
  sidecarPrefix: "nan", // evidence sidecars: `nan-<name>.jsonl`
  logTag: "[pi-roam-nan-provider]",
  settingsFile: "nan-provider.json", // persisted settings in the agent dir
  packageName: "@gtrabanco/pi-nan-provider",
  packageVersion: "1.12.0", // your package's own version: header + debug reports
  defaultBaseUrl: "https://api.nan.builders/v1",
  signals: {
    // measured facts about YOUR gateway; `signals: {}` is a valid answer
    genericBadRequest: "Invalid request. Check your request parameters.",
    coldCacheCeilingTokens: 200_000,
    truncationMarker: "nan_truncation",
  },
});
```

| field                           | meaning                                                                                                                                                     |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`                    | runtime id and display name                                                                                                                                 |
| `envPrefix`                     | provider-historical env namespace; wins over `PI_CORE_*`                                                                                                    |
| `envAliases`                    | extra names per family suffix, e.g. `{ API_KEY: ["NAN_GPU_KEY"] }`                                                                                          |
| `sidecarPrefix`                 | prefix of every `<prefix>-<name>.jsonl` evidence file                                                                                                       |
| `logTag`, `settingsFile`        | warning prefix; persisted settings file name                                                                                                                |
| `defaultBaseUrl`, `packageName` | documented OpenAI-compatible base URL; package for debug reports                                                                                            |
| `packageVersion`                | **Since: pending** — provider package version for `X-Pi-Provider`, `versions.provider` and `--report` drafts; trimmed, blank or unset uses the core version |
| `signals`                       | measured gateway facts the classifiers key on (see below)                                                                                                   |
| `defaults`                      | optional overrides: `feedbackModel`, `gpuCliBin`                                                                                                            |

`signals` entries are **measurements of your own gateway**; an absent signal
means "unmeasured" and switches its classifier off — never invent a sentinel.
An empty string is rejected loudly by `activateProfile` because it would match
every error (`genericBadRequest`, `truncationMarker`).

### 2. Install the catalog — `setCatalogAccess` + `setCatalogMeta`

```ts
import { setCatalogAccess, setCatalogMeta } from "pi-provider-core";

setCatalogAccess({
  generatedModels: NAN_GENERATED_MODELS, // the committed snapshot rows
  nonChatModelIds: NON_CHAT_MODEL_IDS, // whisper/kokoro/rerank ids: not chat
  isDedicatedModelId, // `dedicated/<uuid>` routing
  responsesTwinBaseId, // `<base>-responses` → base id
  chatCompletionsToolPolicyFor, // per-id chat tool policy
  measuredPins, // optional measured capability pins over the snapshot
});
setCatalogMeta(GENERATED_CATALOG_META);
```

`generatedModels` (the snapshot rows) and the three required `CatalogAdapter`
answers — `isDedicatedModelId(id)`, `responsesTwinBaseId(modelId)`,
`chatCompletionsToolPolicyFor(id)` — are mandatory; they are measured facts
about your gateway and can be honest trivial implementations while you have
nothing measured yet. `nonChatModelIds?()` and `measuredPins?` are optional:
leave them out and the core degrades to the generic behavior. The core reads
all of it through `catalogRegistry()` and never imports your data. Tests
install an in-memory adapter; `clearCatalogAccess()` restores the seam.

### 3. Describe the provider — `ProviderDefinition`

```ts
import { validateDefinition, type ProviderDefinition } from "pi-provider-core";

const definition: ProviderDefinition = {
  profile, // the CoreProfile above
  auth: "stored-credential-env", // pi stored credential (auth.json) → env
  defaultBaseUrl: "https://api.example/v1",
  apiKeyEnvSuffix: "API_KEY",
  catalog: {
    baseline: GENERATED_MODELS,
    loadBaseline: () => GENERATED_MODELS,
  },
  capabilities: [
    { id: "media-tools", envSuffix: "MEDIA_MCP", defaultEnabled: false },
    { id: "debug-command", envSuffix: "DEBUG", defaultEnabled: true },
  ],
  commands: [myCommandSpec], // provider-specific; debug/usage/settings come from the core
  tools: [myToolSpec], // deferred tools register at first use
  reportEndpoint: { envSuffix: "FEEDBACK", path: "/feedback" },
};

const errors = validateDefinition(definition); // empty array = the definition is sound
```

`validateDefinition(def): readonly string[]` returns every problem it can see
(empty `profile.id` / `envPrefix` / `apiKeyEnvSuffix`, a non-array
`catalog.baseline`, a missing `loadBaseline`, duplicate capability ids). Call
it at load time and fail loudly — a wrong definition otherwise breaks at first
use.

### 4. Build the provider — `createOpenAICompatibleProvider(config, options?)`

```ts
import { createOpenAICompatibleProvider } from "pi-provider-core";

const provider = await createOpenAICompatibleProvider(
  {
    id: "acme",
    name: "Acme",
    baseUrl: "https://api.acme.example/v1",
    envVars: ["ACME_API_KEY"], // consulted in order when no credential is stored
  },
  {
    timeoutMs: 3_000, // live /models fetch
    fetchImpl, // injectable in tests
    // every evidence sink is injectable: cacheAnomalySink, responseRaySink,
    // httpAttemptSink, midConvoSink, admissionShadowSink, admissionConfig
  },
);
```

What one call gives you:

- **auth** — stored credential wins, then the first set env var; `/login <id>`
  prompts for the key (pi's `envApiKeyAuth` semantics).
- **models** — generated chat snapshot + your installed image models, so every
  model exists with zero network; `fetchModels` merges the live `/models` ids
  and modes over the snapshot, `filterModels` hides ids your key cannot call.
- **api** — the openai-completions (and openai-responses) streaming
  implementation resolved lazily, wrapped in the full chain below.
- **images** — a `ProviderImages` implementation behind `<apiId>-images`, so
  pi's model registry routes `generateImages()` through your gateway.
- **read-time overlay** — `getModels()` / `getAllModels()` re-apply the
  generated catalog, the mid-conversation kill-switch and the attribution gate
  on every read, so a stale persisted store never serves wrong capabilities.

### 5. Register commands on the pi host — `pi-provider-core/pi`

```ts
import {
  registerDebugCommand,
  registerUsageCommand,
  registerSettingsCommand,
  registerMenuCommand,
} from "pi-provider-core/pi";

registerDebugCommand(pi, `${id}-debug`, deps?); // redacted evidence report + zip
registerUsageCommand(pi, options?); // `/usage` over the provider endpoint
registerSettingsCommand(pi, options?); // `/<id>-settings` platform + admission toggles
registerMenuCommand(pi, menu, options?); // your own parametric menu command
```

Every `register*Command` no-ops on hosts without `pi.registerCommand`, so the
same package loads on a reduced host. The GPU family ships the same way:
`registerGpuCommand(pi, deps?)`, `registerGpuShellGuard(pi)` and the
`gpuToolsEnabled()` / `mediaToolsEnabled()` gates.

The parametric menu framework (`defineMenu`, `runMenu`, `menuStatus`,
`menuCompletions`, …) takes a declarative option table — `{ value, label,
description, accepts, apply, show }` — and derives the usage line, the shell
completions, the state render (with the env-override note) and the
read-modify-write persistence (`<command>-menu.json`) from it.

### 5b. Optional System One decider hooks — `registerDeciderHooks(pi)`

If your generated catalog carries a `type: "classifier"` entry (a System One
model such as the Clef rows), the core resolves it from the host registry with
zero configuration:

```ts
import {
  registerDeciderHooks,
  baselineClassifierModels,
} from "pi-provider-core";

registerDeciderHooks(pi); // tool_call prefilter + session_before_compact decision
```

`baselineClassifierModels(source)` converts the installed catalog's classifier
rows into pi-ai `ClassifierModel`s in `DECIDER_MODEL_CANDIDATES` order and
returns `[]` when none is catalogued. `resolveDecider(registry, ctx?)` applies
the availability order (explicit `router.decider` pin, then the active profile's
candidate ids, then any available classifier) and the five typed helpers
(`decideComplexity`, `decideRetry`, `decideBlock`, `decideContinue`,
`decideCompaction`) all fail soft to `undefined`: every hook keeps its existing
deterministic fallback and spends no credit when no classifier is present. The
overflow classifier, cold-jump retry and mid-conversation guard pick the same
decider up once a hook captures `ctx.modelRegistry` (or via the explicit
`decideRetry` / `decideContinue` options).

### 6. Images (declared via capabilities; engine included)

```ts
import { setImageModels, setAspectRatioSizes } from "pi-provider-core";

setImageModels(IMAGE_MODEL_DEFINITIONS); // installed at boot; core ships none
setAspectRatioSizes({ "16:9": "1536x864", "1:1": "1024x1024" }, "auto");
```

The core ships **no provider image table**: the baseline is installed by the
provider at boot and `baselineImageModels(source)` maps it to pi-ai's
`ImageModel`s. With no installation it answers an empty list rather than
inheriting someone else's catalog.

### 7. Testing a provider (zero network, no real agent dir)

The suite is guarded by two preloads: `test/network-guard.ts` throws on any
un-injected `fetch`, and `test/agent-dir-isolation.ts` keeps tests out of the
developer's real agent dir. The reference recipe lives in
`test/dummy-provider/`:

```ts
import { withDummyProvider } from "./dummy-provider/index.ts";

const provider = withDummyProvider({
  sinks: { httpAttempts: recordDummySink() }, // every sink injectable
  admission: { mode: "shadow", rpm: 60, maxWaitMs: 30_000, maxQueued: 32 },
  fetch: createDummyFetch(() => new Response(sseBody, { status: 200 })),
});
const result = await provider.run([{ role: "user", content: "hello" }]);
provider.dispose(); // restores the catalog adapter and deactivates the profile
```

`withDummyProvider()` activates a vendor-free profile, installs the catalog
adapter and composes the real chain — factory → sanitizer → guards →
classifier → admission → sidecars — around a fixture streaming api. Read
`test/dummy-provider/index.ts` and `fixtures.ts` before porting a new
provider: they are deliberately provider-free.

## The defense chain

`composeDefenseChain(api, options?)` wraps one streaming api in the exact order
the provider factory uses (pinned by `test/defense-chain.test.ts`), outermost
first:

1. `withHttpAttemptCapture` — every attempt, including retries pi-ai hides
2. `withCacheAnomalyCapture` + response-ray sidecar
3. `withAdmissionLayer` — rate-limit admission, shadow evidence
4. `withContextOverflowClassification` — an opaque generic 400 over the window
   is rewritten as a context overflow
5. `withMidConvoSystemGuard` — mid-conversation system-message repair
6. `withReasoningOnlyStreamGuard` — reasoning-only cut streams, bounded breaker
7. `wrapApiForStrictSanitization` — strict OpenAI-compatible payload (innermost)

The size guard (`withRequestSizeGuard`) and the request-spill/prune behavior
are configured through the same options (`maxRequestBytes`, `spillDir`,
`pruneUserMedia`, `sessionId`).

```ts
const api = composeDefenseChain(rawApi, {
  sinkMode: "agent-dir", // "agent-dir" (default) | "none" | "own-sink"
  sinks: { httpAttempts, admissionShadow }, // used with sinkMode: "own-sink"
  admissionConfig, // omit to resolve env/persisted per POST
  maxRequestBytes,
  spillDir,
  pruneUserMedia,
  sessionId,
});
```

`sinkMode` decides where evidence lands: `agent-dir` (the pi agent dir JSONL
sidecars, today's default), `none` (nothing persisted — a server-side worker
owns no agent dir) or `own-sink` (only the sinks you pass, never a file you did
not ask for).

Two guards are deliberately **not** composed by the chain; wrap them yourself
when you own the stream lifecycle:

- `withStreamIdleGuard(api, { timeoutMs })` — a hung SSE body
- `withColdJumpRetry(api, options?)` — capacity 400 bounded retries

`withDefenseChain(provider, options?)` is the provider-level seam: it keeps the
pi-ai `Provider` type and takes the same options, but today it returns the
provider unchanged on both branches — the chain is composed around the
_streaming api_, not around the provider object. Compose the raw api yourself
with `composeDefenseChain`, or let `createOpenAICompatibleProvider` do it.

## Env model (no breaking changes)

Every env family resolves provider-historical first, then documented aliases,
then the generic core knob — through `resolveEnv` / `resolveEnvPrefix` /
`envFamilyName` only (never `process.env[...]` directly in a module):

| family                | historical (wins)                                                    | generic core knob         |
| --------------------- | -------------------------------------------------------------------- | ------------------------- |
| base URL              | `NAN_BASE_URL` / `QDIV0_BASE_URL`                                    | `PI_CORE_BASE_URL`        |
| API key               | `NAN_API_KEY` / `QDIV0_API_KEY`                                      | `PI_CORE_API_KEY`         |
| admission             | `NAN_ADMISSION_MODE`, `..._RPM`, `..._MAX_WAIT_MS`, `..._MAX_QUEUED` | `PI_CORE_ADMISSION_*`     |
| media tools           | `NAN_MEDIA_MCP`                                                      | `PI_CORE_MEDIA_MCP`       |
| mid-convo kill switch | `NAN_MIDCONVO_SYSTEM`                                                | `PI_CORE_MIDCONVO_SYSTEM` |
| attribution opt-out   | `NAN_NO_ATTRIBUTION`                                                 | `PI_CORE_NO_ATTRIBUTION`  |

A family resolves historical name → profile aliases → documented bare-suffix
alias (the name the core read before the family existed, e.g. `NO_ATTRIBUTION`)
→ the generic core knob. A family that today has only `NAN_*` names gains the
`PI_CORE_*` alias for free, and tests pin both. An operator who always used
`NAN_BASE_URL` keeps working; a generic deployment sets one `PI_CORE_BASE_URL`
for whichever provider is active.

## Sidecars and agent-dir files

Sidecar names derive from `sidecarFile(name)` → `<sidecarPrefix>-<name>.jsonl`,
keeping each provider's on-disk history intact (`nan-http-attempts.jsonl` never
becomes `pi-provider-core-http-attempts.jsonl`). The bounded JSONL writer
(`createBoundedJsonlSink` + `sidecarCompactionPlan`) keeps every file capped.

| sidecar key        | module                | what it records                               |
| ------------------ | --------------------- | --------------------------------------------- |
| `http-attempts`    | `http-attempts.ts`    | request params + response headers per attempt |
| `cache-anomalies`  | `cache-anomaly.ts`    | duplicate-id anomaly evidence                 |
| `response-rays`    | `response-rays.ts`    | per-response gateway ray                      |
| `mid-convo-system` | `mid-convo-system.ts` | mid-conversation system-message repairs       |
| admission shadow   | `admission.ts`        | posts and 429 classifications                 |
| `feedback-sends`   | `feedback-flow.ts`    | feedback POSTs and rate limiting              |
| watchdog incidents | `idle-watchdog.ts`    | abort → kick → report ladder events           |
| debug report       | `debug-report.ts`     | redacted evidence bundle / zip                |

## Capabilities

Optional surfaces register through the definition (`CapabilitySpec`), declared
even when a provider ships them disabled — the engine stays wired for when the
provider adopts them:

- `media-tools`, `gpu-tools` (kill-switch gated, engine included)
- `platform-tools` (gateway-side `web_search`/vector DB), `paranoid-mode`
- `report-endpoint` (feedback), `usage-command`, `debug-command`
- guards beyond the default chain (`cold-jump-retry`, `stream-idle-guard`,
  `request-size-guard`, `context-ceiling-guard`, `idle-watchdog`)
- `request-size-guard` — **tool-result media pruning**: an oversize request
  whose bulk is already-read tool-result media is pruned (every tool-result
  image replaced by a short marker) and shipped instead of failing; only a
  still-oversize pruned request fails fast. Pruning **never touches
  user-attached images** and **never runs when the request fits** (the
  under-limit payload passes through as the same object).

## The pi-roam namespace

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
`theme.ts` (per-kind renderers and the widget theme slot —
`DEFAULT_WIDGET_THEME` is neutral, `widgetTheme(overrides)` mixes a consumer's
tokens on top), `prompt-section.ts` (the agent-facing artifact convention) and
`answer-foot.tsx` / `widget-contract.ts` (the `AnswerFoot` `componentOf`
slot). React enters as an optional peer only, reached through the lazy doors
`loadWidgetGallery()` / `loadAnswerFoot()`, so importing `./pi-roam` resolves
neither React nor any `@earendil-works/*`.

### Provider data

A provider supplies its own catalog, quotas, voices, endpoints and brand; the
core ships none of them. The installation seams are `setImageModels`,
`setAspectRatioSizes`, `setCatalogAccess` and `CatalogAdapter.measuredPins`.
`src/core` stays DOM-free and names no provider; `src/pi-roam` reaches a
browser global only through the widget drawing layer.

## API reference

Complete export lists of the four published namespaces, grouped by defining
module. The machine twin of this section is
`test/public-surface.snapshot.json` — 407 names in `./`, 407 in `./core`
(identical to `.`), 20 in `./pi` and 71 in `./pi-roam`, re-derived on every
test run so a silent removal, rename or accidental export turns the suite red
instead of reaching a provider package.

**Baseline:** the tables below document the surface of **v1.12.0**, the
released version this README ships with. Rows added, changed or removed after
that carry their release inline, using exactly these markers:

| marker                    | meaning                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `**Since x.y.z**`         | the release that first shipped the export (written as `**Since: pending**` until it is released) |
| `**Changed in x.y.z**`    | the release that changed behavior, signature or default — with what a consumer must do           |
| `**Deprecated in x.y.z**` | still exported and functional; the row names its replacement and the removal release             |
| `**Removed in x.y.z**`    | no longer exported; the row stays in the Removed table with a migration note                     |

No export has been removed yet, so there is no Removed table below; the first
removal adds it, under this reference, with the migration note.

Removing or renaming an export is breaking: it needs a `breaking` changeset
fragment, never a silent snapshot update. `test/readme-api-surface.test.ts`
fails the gate when an export of the snapshot is not backticked here.

## API root and core namespace

Published as `pi-provider-core` (the root, `./`) and `pi-provider-core/core` —
identical export lists, 407 names. Modules are listed in the order the
namespace groups them.

### `src/core/admission.ts`

In-process admission layer for the gateway's per-minute 429 burst: it postpones POSTs before they happen (shadow by default, bounded FIFO wait in enforce) and never retries, rewrites or hides a 429. One exact 60 s sliding window per hashed API-key fingerprint; credentials are fingerprinted, never stored.

| Export                          | Kind           | Description                                                                                                                                                                                                 |
| ------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADMISSION_ATTEMPT_STATE`       | const          | Symbol key carrying per-stream `admissionWaitMs` shared with the HTTP-attempt tap.                                                                                                                          |
| `ADMISSION_MAX_QUEUED_SUFFIX`   | const          | Env suffix of the admission queue-cap family (`<PREFIX>_ADMISSION_MAX_QUEUED`).                                                                                                                             |
| `ADMISSION_MAX_WAIT_MS_SUFFIX`  | const          | Env suffix of the admission wait-budget family (`<PREFIX>_ADMISSION_MAX_WAIT_MS`).                                                                                                                          |
| `ADMISSION_MODES`               | const          | The three admission modes: `off` is a no-op, `shadow` records only, `enforce` queues.                                                                                                                       |
| `ADMISSION_MODE_SUFFIX`         | const          | Env suffix of the admission mode family (`<PREFIX>_ADMISSION_MODE`).                                                                                                                                        |
| `ADMISSION_QUEUE_FULL_CODE`     | const          | Refusal code token for a full admission queue (`"admission_queue_full"`).                                                                                                                                   |
| `ADMISSION_RPM_SUFFIX`          | const          | Env suffix of the admission rate family (`<PREFIX>_ADMISSION_RPM`).                                                                                                                                         |
| `ADMISSION_SHADOW_MAX_LINES`    | const          | Rows kept in the admission shadow sidecar after a compact (50 000, newest kept).                                                                                                                            |
| `ADMISSION_WAIT_EXCEEDED_CODE`  | const          | Refusal code token for a wait-budget overrun before any request was sent.                                                                                                                                   |
| `ADMISSION_WINDOW_MS`           | const          | Exact admission sliding-window length: the previous 60 000 ms.                                                                                                                                              |
| `AdmissionConfigError`          | error class    | Thrown when an admission mode or numeric env value is invalid, naming variable and value.                                                                                                                   |
| `AdmissionWaitError`            | error class    | Thrown by the enforce gate when the wait budget or queue cap is hit; carries `code`, `waitedMs`, `wouldWaitMs`.                                                                                             |
| `DEFAULT_ADMISSION_MAX_QUEUED`  | const          | Default enforce-phase queue cap: 32 waiting requests.                                                                                                                                                       |
| `DEFAULT_ADMISSION_MAX_WAIT_MS` | const          | Default enforce-phase wait budget: 30 000 ms.                                                                                                                                                               |
| `DEFAULT_ADMISSION_MODE`        | const          | Default admission mode `"shadow"`: zero behaviour change, evidence only.                                                                                                                                    |
| `DEFAULT_ADMISSION_RPM`         | const          | Default requests-per-minute limit per key fingerprint (60).                                                                                                                                                 |
| `QUOTA_RETRY_AFTER_SECONDS`     | const          | Retry-After above this (300 s) means quota horizon, not a burst.                                                                                                                                            |
| `admissionShadowFile`           | function       | Shadow sidecar file name for the active profile (`<sidecarPrefix>-admission-shadow.jsonl`).                                                                                                                 |
| `classifyAdmission429`          | function       | Classify a 429 as throttle vs quota (uncertain defaults to throttle). `classifyAdmission429(input, nowMs?): Admission429Decision`                                                                           |
| `createAdmissionShadowFileSink` | function       | Bounded best-effort JSONL sink for shadow evidence; never throws. `createAdmissionShadowFileSink(filePath?, options?): AdmissionSink`                                                                       |
| `defaultAdmissionShadowPath`    | function       | **Changed in: pending** — now sync (`string`, not a promise): the row lands when `record()` returns (#77). The shadow sidecar file path in the current pi agent dir. `defaultAdmissionShadowPath(): string` |
| `fingerprintApiKey`             | function       | Stable SHA-256 prefix of an API key; the raw key is never stored or logged. `fingerprintApiKey(apiKey: string \| null \| undefined): string`                                                                |
| `readAdmissionShadow`           | async function | Read shadow sidecar rows; malformed lines are skipped. `readAdmissionShadow(filePath?): Promise<AdmissionShadowRecord[]>`                                                                                   |
| `resetAdmissionState`           | function       | Test seam: clear the process-wide admission windows and queues. `resetAdmissionState(): void`                                                                                                               |
| `resolveAdmissionConfig`        | async function | Config: env → persisted mode → defaults; invalid values throw. `resolveAdmissionConfig(env?, persistedMode?): Promise<AdmissionConfig>`                                                                     |
| `withAdmissionLayer`            | function       | Wrap an api so each POST passes the admission window/queue before fetch. `withAdmissionLayer(api, options?): ProviderStreams`                                                                               |

### `src/core/api-key.ts`

Shared provider credential resolution for provider, media tools, usage and debug surfaces: pi's stored credential (auth.json) wins, then env fallback. Keys are never logged or embedded beyond the Authorization header.

| Export                                | Kind           | Description                                                                                                                                                                             |
| ------------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `API_KEY_SUFFIX`                      | const          | Env suffix of the provider API-key family (`<PREFIX>_API_KEY`, alias `PI_CORE_API_KEY`).                                                                                                |
| `MEDIA_MCP_SUFFIX`                    | const          | Env suffix of the media-surface gate family (`<PREFIX>_MEDIA_MCP`).                                                                                                                     |
| `mediaMcpEnvExplicit`                 | function       | Whether the media gate env var is set to any non-blank value (one-session override). `mediaMcpEnvExplicit(): boolean`                                                                   |
| `mediaMcpEnvName`                     | function       | Documented env var name of the media gate — the provider's historical name first. `mediaMcpEnvName(): string`                                                                           |
| `mediaMcpEnvTruthy`                   | function       | Whether the media gate env var is set to a truthy token (`1`, `true`, `on`). `mediaMcpEnvTruthy(): boolean`                                                                             |
| `resolveGpuApiKey`                    | function       | GPU key: registry → stored → same `API_KEY` env; no dedicated GPU var exists. `resolveGpuApiKey(registryKey?, stored?): string \| undefined`                                            |
| `resolveNanApiKey`                    | const          | **Deprecated in: pending** — use `resolveProviderApiKey`. Historical alias of `resolveProviderApiKey`, kept for provider packages. `resolveNanApiKey(registryKey): string \| undefined` |
| `resolveProviderApiKey`               | function       | API key from a caught registry lookup, else the env family fallback. `resolveProviderApiKey(registryKey): string \| undefined`                                                          |
| `resolveProviderApiKeyFromRegistry`   | async function | Host key resolution: registry → stored credential → env. `resolveProviderApiKeyFromRegistry(modelRegistry?): Promise<string \| undefined>`                                              |
| `resolveStoredProviderApiKey`         | async function | Read the stored credential (auth.json), `api_key` only; errors → undefined. `resolveStoredProviderApiKey(): Promise<string \| undefined>`                                               |
| `tryResolveProviderApiKeyViaRegistry` | async function | Registry lookup that swallows errors for an env fallback. `tryResolveProviderApiKeyViaRegistry(modelRegistry?): Promise<string \| undefined>`                                           |

### `src/core/base-url.ts`

The one base-URL resolution for every provider surface (chat, models, usage, tools): profile env read, documented default, validated once so a Bearer key never travels over plain http except to a loopback host.

| Export                    | Kind     | Description                                                                                                                                |
| ------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `BASE_URL_ENV_SUFFIX`     | const    | Env suffix of the base-URL family, read live through the profile (`<PREFIX>_BASE_URL`).                                                    |
| `DEFAULT_BASE_URL`        | const    | Documented provider inference base from the active profile. `DEFAULT_BASE_URL(): string`                                                   |
| `envFamilyName`           | function | Documented env var name of a family — first candidate wins (the provider's historical name). `envFamilyName(suffix: string): string`       |
| `resolveValidatedBaseUrl` | function | Resolve and validate a surface base URL; throws on invalid URL or non-loopback plain http. `resolveValidatedBaseUrl(raw?: string): string` |

### `src/core/context-overflow-classifier.ts`

Provider-aware context-overflow classification: re-checks request size on the way out and rewrites the gateway's generic 400 and over-ceiling Cloudflare 524 into a pi-recognizable overflow so auto-compaction runs instead of the session wedging.

| Export                              | Kind     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COLD_CACHE_CEILING_SUFFIX`         | const    | Env suffix of the cold-cache ceiling family (`<PREFIX>_COLD_CACHE_CEILING_TOKENS`).                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ESTIMATED_BYTES_PER_TOKEN`         | const    | Byte divisor of the token estimate (3.47, deliberately over-estimating ~11 %).                                                                                                                                                                                                                                                                                                                                                                                                                |
| `classifyContextOverflowError`      | function | Rewrites a terminal error as context overflow when a generic 400 or over-ceiling 524 matches an oversized request.                                                                                                                                                                                                                                                                                                                                                                            |
| `classifyStreamContextOverflow`     | function | Proxy a stream so `result()` and iterator errors are both size-classified. `classifyStreamContextOverflow(stream, model, estimate)`                                                                                                                                                                                                                                                                                                                                                           |
| `coldCacheCeilingTokens`            | function | Cold-cache ceiling in tokens: env override → measured signal → `Infinity` (branch off). `coldCacheCeilingTokens(): number`                                                                                                                                                                                                                                                                                                                                                                    |
| `estimateRequestTokens`             | function | Estimate input tokens from UTF-8 size of system prompt, tools and messages; 0 if unserializable. `estimateRequestTokens(context): number`                                                                                                                                                                                                                                                                                                                                                     |
| `genericBadRequest`                 | function | The profile's measured generic 400 body, or `undefined` when unmeasured (classifier off). `genericBadRequest(): string \| undefined`                                                                                                                                                                                                                                                                                                                                                          |
| `isGenericBadRequest`               | function | **Since: pending** — Whether a terminal error carries the gateway's measured generic-400 marker. `isGenericBadRequest(message): boolean`                                                                                                                                                                                                                                                                                                                                                      |
| `isGenericNanBadRequest`            | function | **Deprecated in: pending** — use `isGenericBadRequest`. Whether a terminal error carries the gateway's measured generic-400 marker. `isGenericNanBadRequest(message): boolean`                                                                                                                                                                                                                                                                                                                |
| `memoizedRequestTokens`             | function | `estimateRequestTokens` memoized per request context so two layers share one serialization. `memoizedRequestTokens(context): number`                                                                                                                                                                                                                                                                                                                                                          |
| `withContextOverflowClassification` | function | Wrap `stream`/`streamSimple` so over-window 400/524 errors surface as overflow. **Changed in: pending** — accepts optional `{ decideRetry }`; with a present decider its `abort` keeps the gateway error verbatim, `fallbackModel`/`retry` still apply the rewrite (the overflow path needs compaction, not a model switch — pi's model layer owns switching), and a missing/undefined result keeps the existing rewrite. `withContextOverflowClassification(api, options?): ProviderStreams` |

### `src/core/decider.ts`

Shared System One decider primitive: resolves a catalog `classifier` model from the host registry in availability order (config pin → profile candidates → any available classifier), cached per profile id, and exposes five typed decision helpers on top of `registry.classify()` with the calibrated 20 s timeout and silent soft fallback (a non-positive `timeoutMs` is a fail-fast budget: `undefined` with zero classify spend). Also carries the pi hook registration (`registerDeciderHooks`), the tool-policy prefilter, the runtime seam captured from hook contexts, and the classifier catalog conversion/exclusion contract.

| Export                       | Kind     | Description                                                                                                                                                                                                                                                                   |
| ---------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPLEXITY_QUESTION`        | const    | **Since: pending** — The byte-stable complexity choice question (`complex` vs `standard`) shared with the decision router.                                                                                                                                                    |
| `DECIDER_API`                | const    | **Since: pending** — The System One classifier API id: `"typesafe-system-one"`.                                                                                                                                                                                               |
| `DECIDER_BLOCK_THRESHOLD`    | const    | **Since: pending** — `decideBlock` probability at or above which a call is blocked (`0.75`).                                                                                                                                                                                  |
| `DECIDER_ESCALATE_THRESHOLD` | const    | **Since: pending** — `decideBlock` probability at or above which the gray band escalates to a human (`0.35`).                                                                                                                                                                 |
| `DECIDER_FALLBACK_MODEL_ID`  | const    | **Since: pending** — The fallback classifier id (`subscription:cloudflare/clef-flash`).                                                                                                                                                                                       |
| `DECIDER_MODEL_CANDIDATES`   | const    | **Since: pending** — The classifier ids the resolver probes in availability order (preferred first).                                                                                                                                                                          |
| `DECIDER_MODEL_ID`           | const    | **Since: pending** — The preferred physical classifier id (`public:clef-2`).                                                                                                                                                                                                  |
| `DECIDER_TOOL_TIMEOUT_MS`    | const    | **Since: pending** — Default tighter budget for the tool-policy prefilter (`1_500` ms).                                                                                                                                                                                       |
| `DEFAULT_DECIDER_TIMEOUT_MS` | const    | **Since: pending** — Calibrated default classify deadline (`20_000` ms).                                                                                                                                                                                                      |
| `activeDeciderRuntime`       | function | **Since: pending** — The host registry slice captured from the latest hook context, or undefined before any hook runs. `activeDeciderRuntime(): DeciderRuntimeOptions \| undefined`                                                                                           |
| `baselineClassifierModels`   | function | **Since: pending** — Converts generated catalog rows with `type: "classifier"` into `ClassifierModel`s, candidates first, `[]` when none exists. `baselineClassifierModels(source, generated?): ClassifierModel<ClassifierApi>[]`                                             |
| `clearDeciderCache`          | function | **Since: pending** — Test/refresh hook: drop the per-registry resolution cache. `clearDeciderCache(registry?): void`                                                                                                                                                          |
| `decideBlock`                | function | **Since: pending** — Typed tool-call decision: `allow \| block \| escalate`, threshold-pinned, soft `undefined` on failure. `decideBlock(call, options?): Promise<BlockDecision \| undefined>`                                                                                |
| `decideCompaction`           | function | **Since: pending** — Typed compaction-boundary decision: `compact \| defer \| cancel`, soft `undefined`. `decideCompaction(preparation, options?): Promise<CompactionDecision \| undefined>`                                                                                  |
| `decideComplexity`           | function | **Since: pending** — Typed complexity phase decision: `complex \| standard`, soft `undefined`. `decideComplexity(prompt, options?): Promise<ComplexityDecision \| undefined>`                                                                                                 |
| `decideContinue`             | function | **Since: pending** — Typed continue/stop decision, soft `undefined`. `decideContinue(outcome, options?): Promise<ContinueDecision \| undefined>`                                                                                                                              |
| `decideRetry`                | function | **Since: pending** — Typed retry decision: `retry \| fallbackModel \| abort`, soft `undefined`. `decideRetry(failure, options?): Promise<RetryDecision \| undefined>`                                                                                                         |
| `deciderProviderPin`         | function | **Since: pending** — The config-pin value naming the active profile's provider. `deciderProviderPin(): string`                                                                                                                                                                |
| `deciderProviderPrecedence`  | function | **Since: pending** — Provider ids probed for a decider, in precedence order. `deciderProviderPrecedence(): readonly string[]`                                                                                                                                                 |
| `evaluateDeciderToolPolicy`  | function | **Since: pending** — One `tool_call` policy evaluation: block, allow, or escalate the gray band through `ui.confirm`; cheap definitive tools skip classification. `evaluateDeciderToolPolicy(event, ctx, options?): Promise<{ block: boolean; reason: string } \| undefined>` |
| `registerDeciderHooks`       | function | **Since: pending** — Registers the `tool_call` prefilter and `session_before_compact` decision hooks on a pi API, capturing `ctx.modelRegistry` for the stream-layer call sites. `registerDeciderHooks(pi, options?): () => void`                                             |
| `resolveDecider`             | function | **Since: pending** — Resolves a `ClassifierModel` in availability order (pin → profile candidates → any available classifier) or `undefined`; cached per profile id. `resolveDecider(registry, ctx?): ClassifierModel<ClassifierApi> \| undefined`                            |
| `setDeciderRuntime`          | function | **Since: pending** — Installs or clears the host registry slice used by stream-layer integrations. `setDeciderRuntime(runtime): void`                                                                                                                                         |

### `src/core/profile.ts`

Provider runtime profile — the single parameter surface of the core: every env family, sidecar name, settings file and log tag resolves through the active profile, installed once by the provider package at extension load. Precedence is provider-historical first, then `PI_CORE_*`.

| Export                  | Kind     | Description                                                                                                                                                                                  |
| ----------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CORE_ENV_PREFIX`       | const    | The generic core env namespace (`PI_CORE`), consulted after the provider's historical names.                                                                                                 |
| `activateProfile`       | function | Install the provider profile for this process; rejects empty string signals loudly. `activateProfile(profile: CoreProfile): void`                                                            |
| `activeProfile`         | function | The installed profile; throws when env or sidecars are read before activation. `activeProfile(): CoreProfile`                                                                                |
| `deactivateProfile`     | function | Test hook: forget the active profile. `deactivateProfile(): void`                                                                                                                            |
| `envCandidates`         | function | Candidate env names of a family in resolution order, for docs and gates. `envCandidates(suffix: string): readonly string[]`                                                                  |
| `resolveEnv`            | function | First set value of an env family: historical `<PREFIX>_` → aliases → `PI_CORE_`. `resolveEnv(suffix: string): string \| undefined`                                                           |
| `resolveEnvFlag`        | function | Boolean env flag: truthy/falsy tokens parsed, otherwise the fallback. `resolveEnvFlag(suffix: string, fallback: boolean): boolean`                                                           |
| `resolveEnvPrefix`      | function | Resolve `<PREFIX>_<FAMILY><KEY>`, falling back only within the same key. `resolveEnvPrefix(prefixFamily, key): string \| undefined`                                                          |
| `sidecarFile`           | function | Sidecar file name in pi's agent dir: `<sidecarPrefix>-<name>.jsonl`. `sidecarFile(name: string): string`                                                                                     |
| `settingsKey`           | function | **Since: pending** — persisted settings key for the profile: its historical identity (`nan-provider.json` → `nanGpuShellBlocked`) or the bare `gpuShellBlocked`. `settingsKey(name): string` |
| `settingsKeyCandidates` | function | **Since: pending** — every key a persisted setting is read from: the declared historical identity first, then the core name. `settingsKeyCandidates(name): string[]`                         |

### `src/core/provider-state.ts`

Persisted toggles for this package's runtime surfaces, stored in pi's agent dir so toggle and threshold changes survive across sessions: media tools, reasoning breaker, feedback model, admission mode and GPU shell block. Reads are mtime-cached and writes are crash-consistent.

| Export                               | Kind           | Description                                                                                                                                                                        |
| ------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_FEEDBACK_MODEL`             | const          | Default feedback-drafting model from the profile, else `qwen4-35b-a3b`. `DEFAULT_FEEDBACK_MODEL(): string`                                                                         |
| `FEEDBACK_MODEL_INHERIT`             | const          | Setting value meaning "draft feedback with the session's current model" (`"inherit"`).                                                                                             |
| `REASONING_BREAKER_THRESHOLD_SUFFIX` | const          | Env suffix of the breaker-threshold family (`<PREFIX>_REASONING_BREAKER_THRESHOLD`).                                                                                               |
| `bridgeSource`                       | function       | Where an effective toggle value comes from: env, persisted or default. `bridgeSource(bridge, envExplicit): Promise<BridgeSource>`                                                  |
| `readAdmissionModeSetting`           | async function | Persisted admission mode (off/shadow/enforce), or undefined when unset or blank. `readAdmissionModeSetting(): Promise<string \| undefined>`                                        |
| `readBridgeState`                    | async function | Persisted boolean for a toggle; undefined when never persisted (default applies). `readBridgeState(bridge): Promise<boolean \| undefined>`                                         |
| `readFeedbackModelSetting`           | async function | Persisted feedback model (catalog id or `inherit`), falling back to the default. `readFeedbackModelSetting(): Promise<string>`                                                     |
| `readGpuShellBlocked`                | async function | **Changed in: pending** — reads the profile's historical key then `gpuShellBlocked`; undefined = not persisted. `readGpuShellBlocked(): Promise<boolean \| undefined>`             |
| `readState`                          | async function | Read persisted settings; missing or corrupt file yields empty state, never throws. `readState(): Promise<ProviderState>`                                                           |
| `reasoningBreakerThresholdEnv`       | function       | Documented env name of the breaker-threshold family (historical name first). `reasoningBreakerThresholdEnv(): string`                                                              |
| `resetProviderStateCache`            | function       | Test/refresh hook: forget the read-through cache of the settings file. `resetProviderStateCache(): void`                                                                           |
| `resolveBridgeEnabled`               | async function | Effective toggle: explicit env → persisted → default. `resolveBridgeEnabled(bridge, envExplicit, envTruthy, defaultValue): Promise<boolean>`                                       |
| `resolveReasoningBreakerThreshold`   | async function | Breaker threshold: env → persisted → caller default. `resolveReasoningBreakerThreshold(defaultThreshold, env?): Promise<number>`                                                   |
| `stateFile`                          | function       | Persisted-settings file name inside pi's agent dir, from the active profile. `stateFile(): string`                                                                                 |
| `writeAdmissionModeSetting`          | async function | Persist the admission mode setting (off, shadow or enforce). `writeAdmissionModeSetting(value: string): Promise<void>`                                                             |
| `writeBridgeState`                   | async function | Persist a toggle's value over the current state (atomic rename). `writeBridgeState(bridge: BridgeKey, enabled: boolean): Promise<void>`                                            |
| `writeFeedbackModelSetting`          | async function | Persist the feedback model setting (catalog id or `inherit`). `writeFeedbackModelSetting(value: string): Promise<void>`                                                            |
| `writeGpuShellBlocked`               | async function | **Changed in: pending** — persists the profile's key (`nanGpuShellBlocked` on the nan profile, `gpuShellBlocked` generic). `writeGpuShellBlocked(blocked: boolean): Promise<void>` |
| `writeState`                         | async function | Persist a patch merged over current state via temp file + atomic rename. `writeState(patch: Partial<ProviderState>): Promise<void>`                                                |

### `src/core/mid-convo-system.ts`

Mid-conversation system messages: a read-time env kill-switch for the catalog compat flag plus a self-repairing guard that collapses mid-transcript system messages into the head and retries exactly once on the gateway's opaque 400, recording evidence in a bounded sidecar.

| Export                             | Kind           | Description                                                                                                                                                                                                                                                     |
| ---------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MIDCONVO_SYSTEM_SUFFIX`           | const          | Read-time kill-switch env suffix (`0/false/no` off, `1/true/yes` on).                                                                                                                                                                                           |
| `MID_CONVO_SYSTEM_LOG_MAX_LINES`   | const          | Rows kept in the mid-convo repair sidecar after a compact (5 000).                                                                                                                                                                                              |
| `MID_CONVO_SYSTEM_SIDECAR`         | const          | Sidecar name of the mid-conversation repair evidence (`"mid-convo-system"`).                                                                                                                                                                                    |
| `applyMidConvoSystemSetting`       | function       | Apply the kill-switch to one chat model's `compat`; unset returns the model untouched. `applyMidConvoSystemSetting<T>(model, setting?): T`                                                                                                                      |
| `createMidConvoCollapseFileSink`   | function       | Bounded JSONL sink with one line per repair; never throws. `createMidConvoCollapseFileSink(filePath?, options?): MidConvoCollapseSink`                                                                                                                          |
| `defaultMidConvoCollapsePath`      | async function | Sidecar path for the current pi agent dir. `defaultMidConvoCollapsePath(): Promise<string>`                                                                                                                                                                     |
| `hasMidConversationSystemMessages` | function       | Whether the transcript has a system message after the leading system run. `hasMidConversationSystemMessages(context): boolean`                                                                                                                                  |
| `midConvoRepairApplies`            | function       | Whether a terminal error is repairable: generic 400, in-place, not over-window. `midConvoRepairApplies(message, model, context): boolean`                                                                                                                       |
| `midConvoSystemLogFile`            | function       | Sidecar file name for the active profile (`<sidecarPrefix>-mid-convo-system.jsonl`). `midConvoSystemLogFile(): string`                                                                                                                                          |
| `resolveMidConvoSystemSetting`     | function       | Parse the kill-switch env value; `undefined` leaves the catalog value in place. `resolveMidConvoSystemSetting(env?): boolean \| undefined`                                                                                                                      |
| `withMidConvoSystemGuard`          | function       | Wrap a stream so mid-convo system messages collapse and retry once on opaque 400s. **Changed in: pending** — options gain `decideContinue`; a `stop` surfaces the gateway error instead of repairing. `withMidConvoSystemGuard(api, options?): ProviderStreams` |

### `src/core/attribution.ts`

Provider attribution: an `X-Pi-Provider` identity header carrying this package and its exact version on every outgoing request. The header is additive and best-effort (missing version omits it), behind a privacy gate re-evaluated on every read.

The value is `<identity>@<version>` where identity is the profile's package name without the leading npm scope `@` (`gtrabanco/pi-nan-provider@<version>`) and version is the profile's `packageVersion`, else the core's.

| Export                               | Kind     | Description                                                                                                                                                |
| ------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PROVIDER_ATTRIBUTION_HEADER`        | const    | Header added to every model registered by this package's providers (`X-Pi-Provider`).                                                                      |
| `PROVIDER_ATTRIBUTION_OPTOUT_SUFFIX` | const    | Env suffix that turns the attribution header off on truthy values (`NO_ATTRIBUTION`).                                                                      |
| `configureProviderAttribution`       | function | Install the enablement gate, evaluated fresh on every read. `configureProviderAttribution(isEnabled: () => boolean): void`                                 |
| `providerAttributionEnabled`         | function | Current enablement; a throwing gate falls back to enabled (pi's shipped default). `providerAttributionEnabled(): boolean`                                  |
| `providerAttributionHeaderValue`     | function | Profile `packageVersion` or core fallback; undefined if unreadable. `providerAttributionHeaderValue(): string \| undefined` **Changed in: pending**        |
| `providerAttributionOptedOut`        | function | Opt-out: family `<PREFIX>_NO_ATTRIBUTION` → bare `NO_ATTRIBUTION` alias → `PI_CORE_`. `providerAttributionOptedOut(env?): boolean` **Changed in: pending** |
| `resolveProviderAttributionEnabled`  | function | Host gate: package opt-out first, then legacy `enableInstallTelemetry: false`. `resolveProviderAttributionEnabled(settings, env?): boolean`                |
| `stripProviderAttribution`           | function | Remove the baked header on read paths so a gate flip applies without a catalog rebuild. `stripProviderAttribution<T>(model: T): T`                         |
| `withProviderAttribution`            | function | Attach the attribution header to a model's `headers`, preserving existing ones; no-op when off. `withProviderAttribution<T>(model: T): T`                  |

### `src/core/reasoning-only-stream-guard.ts`

Reasoning-only stream guard: watches raw stream chunks for the gateway's truncation marker and rewrites the silent `length` cut into an error, retryable for the first N consecutive cuts per model and non-retryable after — with a matching breaker for `/v1/responses` streams that close without a terminal event.

| Export                                            | Kind     | Description                                                                                                                                 |
| ------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `REASONING_ONLY_BREAKER_THRESHOLD`                | const    | Default consecutive reasoning-only cuts allowed before the breaker stops retrying (2; 0 disables).                                          |
| `REASONING_ONLY_STREAM_REASON`                    | const    | Marker `reason` value when the gateway closes a reasoning-only stream (`reasoning_only_stream`).                                            |
| `RESPONSES_STREAM_WITHOUT_TERMINAL_EVENT_MESSAGE` | const    | Exact pi-ai error text when `/v1/responses` closes without a terminal event.                                                                |
| `isReasoningOnlyStreamChunk`                      | function | Whether a raw stream chunk carries the profile's reasoning-only truncation marker. `isReasoningOnlyStreamChunk(chunk: unknown): boolean`    |
| `isResponsesStreamWithoutTerminalEventError`      | function | Whether a message string is pi-ai's responses-without-terminal-event error. `isResponsesStreamWithoutTerminalEventError(message): boolean`  |
| `resetReasoningOnlyStreamBreaker`                 | function | Test seam: forget the process-wide consecutive-cut breaker counters. `resetReasoningOnlyStreamBreaker(): void`                              |
| `truncationMarker`                                | function | The profile's truncation-marker key, or `undefined` when unmeasured (detection off). `truncationMarker(): string \| undefined`              |
| `withReasoningOnlyStreamGuard`                    | function | Wrap streams so marker `length` cuts become errors, retryable up to a limit. `withReasoningOnlyStreamGuard(api, options?): ProviderStreams` |

### `src/core/defense-chain.ts`

The defensive request chain, composed once from the core's modules in the provider factory's exact order: strict sanitizer, size guard, reasoning-only guard, mid-convo repair, overflow classifier, admission layer, then the evidence taps.

| Export                         | Kind     | Description                                                                                                                                |
| ------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `composeDefenseChain`          | function | Compose the full wrapper chain around one streaming api in the pinned factory order. `composeDefenseChain(api, options?): ProviderStreams` |
| `modelToolDropOptions`         | function | Tool-drop policy for a model from its live row/catalog pin: dedicated and responses models keep tools.                                     |
| `withDefenseChain`             | function | Convenience hook that returns the provider unchanged; the factory composes the chain. `withDefenseChain<P>(provider, options?): P`         |
| `wrapApiForStrictSanitization` | function | Wrap an api so every outgoing payload is sanitized before the caller's `onPayload`. `wrapApiForStrictSanitization(api): ProviderStreams`   |

### `src/core/media-gate.ts`

Media-surface gate: the media MCP env var plus the persisted toggle that gate the native media tools. Read live on every check so a mid-session env or settings change applies without a restart.

| Export              | Kind           | Description                                                                                                             |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `mediaToolsEnabled` | async function | Whether media tools are enabled: explicit env → persisted toggle → default on. `mediaToolsEnabled(): Promise<boolean>`  |
| `mediaToolsSource`  | async function | Where the effective media enablement comes from: env, persisted or default. `mediaToolsSource(): Promise<BridgeSource>` |

### `src/core/openai-compat-sanitizer.ts`

Strict OpenAI Chat Completions schema conformance for OpenAI-compatible providers: rewrites the outgoing payload so it always matches the gateway's published schema, whatever pi-ai version or history constructed it. Copy-on-change keeps clean payloads byte-identical.

| Export                        | Kind     | Description                                                                                                                                                                                                                                                                                 |
| ----------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sanitizeOpenAICompatPayload` | function | Rewrite a chat payload (or responses reasoning items) to the strict schema. `sanitizeOpenAICompatPayload(payload, options?): unknown` **Changed in: pending** — `dedicated: true` composes the dedicated deletions after a strict patch and drops `tools` + `tool_choice` itself (D-138-01) |

### `src/core/definition.ts`

The common language between the core and its consumer provider packages: one `ProviderDefinition` is the whole integration surface — profile, auth, catalog, capabilities, commands and tools — with declared-but-disabled capabilities kept engine-ready.

| Export               | Kind     | Description                                                                                                                               |
| -------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `validateDefinition` | function | Collect the errors a wrong definition would break on at runtime; an empty array means valid. `validateDefinition(def): readonly string[]` |

### `src/core/cache-anomaly.ts`

Gateway cache-anomaly evidence capture: it reads `cf-ray` from pi-ai's `onResponse` hook and the raw gateway `id`/`created` pair from stream chunks, then records a duplicate pair per model. Records carry no prompt, response content or credentials — local-only JSONL evidence.

| Export                       | Kind     | Description                                                                                                                                                                                                                                                                                 |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CACHE_ANOMALY_KIND`         | const    | The only anomaly kind captured here (`"duplicate_id_created"`, the issue #17 duplicate `id`+`created` signature).                                                                                                                                                                           |
| `CACHE_ANOMALY_SIDECAR`      | const    | Sidecar base name (no extension) resolved per active provider: `"cache-anomalies"`.                                                                                                                                                                                                         |
| `cacheAnomalyFile`           | function | Sidecar file name for the active provider (`<sidecarPrefix>-cache-anomalies.jsonl`). `cacheAnomalyFile(): string`                                                                                                                                                                           |
| `createCacheAnomalyFileSink` | function | File sink appending one JSON line per anomaly, creating the agent dir if needed; never throws (warns once, then stays quiet). `createCacheAnomalyFileSink(filePath?: string): CacheAnomalySink`                                                                                             |
| `defaultCacheAnomalyPath`    | function | **Changed in: pending** — now sync (`string`, not a promise): the row lands when `record()` returns (#77). The anomaly file path in the current pi agent dir. `defaultCacheAnomalyPath(): string`                                                                                           |
| `fingerprintPayload`         | function | SHA-256 of the serialized request payload, `null` when it cannot be serialized; hashed lazily, only when a duplicate is detected. `fingerprintPayload(payload: unknown): string                                                                                                    \| null` |
| `gatewayPairFromChunk`       | function | Extracts the gateway `id`/`created` pair from a raw openai-completions chunk, for pairwise stream comparison. `gatewayPairFromChunk(chunk: unknown): { id?: string; created?: number }`                                                                                                     |
| `withCacheAnomalyCapture`    | function | Wraps a `ProviderStreams` api so completed streams are compared pairwise per model and duplicate `id`+`created` pairs are persisted; caller hooks are preserved and chained. `withCacheAnomalyCapture(api: ProviderStreams, options: CacheAnomalyCaptureOptions): ProviderStreams`          |

### `src/core/fetch-models.ts`

Runtime model catalog for provider-compatible gateways: a committed generated snapshot composed at every read with the live `GET /models` fetch, where live rows win over the snapshot. It merges ids, modes, capability flags and token limits, degrading to the generated fallback when the fetch fails.

`GeneratedModelEntry` accepts `type: "classifier"` (with the per-model `inputLimits` measurement) for System One decision models; classifier rows are excluded from every chat surface (`baselineModels`, `resolveCatalog`, `mergeLiveWithGenerated`, overlays) and converted by `baselineClassifierModels` in `src/core/decider.ts`.

| Export                             | Kind           | Description                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_MODELS_TIMEOUT_MS`        | const          | Timeout for the live `/models` fetch: `3_000` ms, matching the pi-synthetic-provider precedent.                                                                                                                                                                                                                                                                                                                       |
| `applyOverlay`                     | function       | Applies the combined chat+image overlay to one model: returns the overlaid entry when the id is present, otherwise the input unchanged. `applyOverlay<T>(model: T, overlay: Map<string, OverlayEntry>): T`                                                                                                                                                                                                            |
| `baselineModels`                   | function       | The generated fallback catalog as pi-ai Models for the given provider (non-chat ids excluded, live caps applied). `baselineModels(source: CatalogSource): Model<"openai-completions">[]`                                                                                                                                                                                                                              |
| `buildOverlayMap`                  | function       | Builds the combined overlay keyed by model id: every generated chat entry plus every baseline image model. `buildOverlayMap(source: CatalogSource, generated?: readonly GeneratedModelEntry[], imageModels?: ImageModel<string>[]): Map<string, OverlayEntry>`                                                                                                                                                        |
| `generatedCatalogMeta`             | function       | Metadata of the generated fallback catalog (source, fetchedAt, modelCount) for diagnostics and docs. `generatedCatalogMeta(): CatalogMeta`                                                                                                                                                                                                                                                                            |
| `overlayGeneratedCapabilities`     | function       | Overlays generated-catalog capability data onto a restored chat model when its id matches (O(1) lookup); other ids pass through unchanged. `overlayGeneratedCapabilities(model: Model<string>                                                                  \| ImageModel<string>, generatedOrPrebuilt?: readonly GeneratedModelEntry[] \| Map<string, GeneratedModelEntry>): Model<string> \| ImageModel<string>` |
| `resolveCatalog`                   | async function | Resolves the effective catalog: live `/models` ids × generated capability data, degrading to the generated fallback when the fetch fails. `resolveCatalog(source: CatalogSource, options?: FetchModelsOptions): Promise<ResolvedCatalog>`                                                                                                                                                                             |
| `toModel`                          | function       | Converts a generated catalog entry into a pi-ai Model for the given provider (id, api, reasoning, cost, context window, compat). `toModel(entry: GeneratedModelEntry, source: CatalogSource): Model<"openai-completions">`                                                                                                                                                                                            |
| `DEDICATED_MODEL_PREFIX`           | const          | **Since: pending** — Route prefix for dedicated GPU endpoint ids: `"dedicated/"`.                                                                                                                                                                                                                                                                                                                                     |
| `NAN_COMPAT_API`                   | const          | **Deprecated in: pending** — use `OPENAI_COMPAT_API`. pi-ai streaming API used for every OpenAI-compatible provider: `"openai-completions"`.                                                                                                                                                                                                                                                                          |
| `OPENAI_COMPAT_API`                | const          | **Since: pending** — pi-ai streaming API used for every OpenAI-compatible provider: `"openai-completions"`.                                                                                                                                                                                                                                                                                                           |
| `NON_CHAT_MODEL_IDS`               | function       | **Since: pending** — The installed non-chat table through the catalog access seam (loud when no catalog access is installed). `NON_CHAT_MODEL_IDS(): Readonly<Record<string, string>>`                                                                                                                                                                                                                                |
| `NON_CHAT_MODES`                   | const          | **Since: pending** — Live `mode` values that are never chat models: `ReadonlySet<string>` (`embedding`, `rerank`, `audio_speech`, `audio_transcription`, `image_generation`, `video_generation`).                                                                                                                                                                                                                     |
| `UNKNOWN_MODEL_LIMITS`             | const          | **Since: pending** — Conservative limits for live IDs with no generated capability match: `{ contextWindow: 128_000, maxTokens: 4_096 }`.                                                                                                                                                                                                                                                                             |
| `applyLiveCapabilities`            | function       | **Since: pending** — Apply the endpoint's measured values to a chat model (wire values then the provider's measured pin; non-chat modes pass through). `applyLiveCapabilities<T extends { id: string; api?: string }>(model: T): T`                                                                                                                                                                                   |
| `buildGeneratedCatalogMap`         | function       | **Since: pending** — Build a lookup map from model id to generated catalog entry. `buildGeneratedCatalogMap(generated?: readonly GeneratedModelEntry[]): Map<string, GeneratedModelEntry>`                                                                                                                                                                                                                            |
| `catalogToolPolicyNeverOnChatPins` | function       | **Since: pending** — Catalog ids whose chat function tools are rejected at every effort (`toolsNeverOnChat`). `catalogToolPolicyNeverOnChatPins(): ReadonlySet<string>`                                                                                                                                                                                                                                               |
| `catalogToolPolicyPins`            | function       | **Since: pending** — Catalog ids whose chat function tools are accepted only at effort `none` (`toolsRequireEffortNone`). `catalogToolPolicyPins(): ReadonlySet<string>`                                                                                                                                                                                                                                              |
| `chatCompletionsToolsFor`          | function       | **Since: pending** — Whether the live row says `/v1/chat/completions` accepts function tools; `undefined` when the row published no endpoint list. `chatCompletionsToolsFor(modelId: string): boolean \| undefined`                                                                                                                                                                                                   |
| `fetchNanCompatibleModels`         | async function | **Deprecated in: pending** — use `fetchOpenAICompatibleModels`. `fetchModels` implementation for pi-ai's `createProvider`: live ids × generated capabilities, falling back to the generated catalog on any fetch failure. `fetchNanCompatibleModels(source: CatalogSource, options?: FetchModelsOptions): Promise<readonly Model<"openai-completions">[]>`                                                            |
| `fetchOpenAICompatibleModels`      | async function | **Since: pending** — `fetchModels` implementation for pi-ai's `createProvider`: live ids × generated capabilities, falling back to the generated catalog on any fetch failure. `fetchOpenAICompatibleModels(source: CatalogSource, options?: FetchModelsOptions): Promise<readonly Model<"openai-completions">[]>`                                                                                                    |
| `generatedCatalogMap`              | function       | **Since: pending** — Memoized lookup map from model id to generated chat-catalog entry, built on first read. `generatedCatalogMap(): Map<string, GeneratedModelEntry>`                                                                                                                                                                                                                                                |
| `isCatalogCurrent`                 | function       | **Since: pending** — True when a model was built from the catalog under the live-caps generation still in force. `isCatalogCurrent(model: object): boolean`                                                                                                                                                                                                                                                           |
| `listLiveModelIds`                 | async function | **Since: pending** — Fetch live model ids from `{baseUrl}/models`; `undefined` on any failure so callers fall back to the generated catalog. `listLiveModelIds(options: LiveModelListOptions): Promise<string[] \| undefined>`                                                                                                                                                                                        |
| `listLiveModels`                   | async function | **Since: pending** — Fetch `{baseUrl}/models` and keep every capability field the endpoint reports; `undefined` on failure, timeout, malformed or empty body. `listLiveModels(options: LiveModelListOptions): Promise<LiveModelCapabilities[] \| undefined>`                                                                                                                                                          |
| `measuredPinFor`                   | function       | **Since: pending** — The provider's measured ceiling for one id from the installed adapter's `measuredPins`; `undefined` when none is installed. `measuredPinFor(modelId: string): { contextWindow?: number; maxTokens?: number } \| undefined`                                                                                                                                                                       |
| `mergeLiveWithGenerated`           | function       | **Since: pending** — Merge live model ids with the generated capability catalog into matched/unknown/nonChat/dedicated buckets. `mergeLiveWithGenerated(liveIds: readonly string[], source: CatalogSource, generated?: readonly GeneratedModelEntry[], liveCaps?: readonly LiveModelCapabilities[], dedicated?: readonly { id: string; base_model?: string }[]): MergedCatalog`                                       |
| `resetLiveCapabilities`            | function       | **Since: pending** — Drop the discovered capabilities and bump the catalog generation (refresh failed, or a test boundary). `resetLiveCapabilities(): void`                                                                                                                                                                                                                                                           |
| `setLiveCapabilities`              | function       | **Since: pending** — Replace the discovered capability map (one wholesale swap per refresh). `setLiveCapabilities(models: readonly LiveModelCapabilities[]): void`                                                                                                                                                                                                                                                    |

### `src/core/http-attempts.ts`

Provider-level HTTP attempt evidence: one `attempt` record per fetch call and one `response` record per completed logical request, written to a bounded JSONL sidecar. It captures status, timing, counters, payload size and whitelisted headers — never prompt or response content.

| Export                      | Kind           | Description                                                                                                                                                                                                                                                 |
| --------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HTTP_ATTEMPTS_MAX_LINES`   | const          | Lines kept after a compact: `50_000`.                                                                                                                                                                                                                       |
| `HTTP_ATTEMPTS_SIDECAR`     | const          | Sidecar base name (no extension) resolved per active provider: `"http-attempts"`.                                                                                                                                                                           |
| `createHttpAttemptFileSink` | function       | File sink appending one JSON line per record, bounded by `maxLines`; never throws (warns once, then stays quiet). `createHttpAttemptFileSink(filePath?: string, options?: { maxLines?: number }): HttpAttemptSink`                                          |
| `defaultHttpAttemptPath`    | function       | **Changed in: pending** — now sync (`string`, not a promise): the row lands when `record()` returns (#77). The attempts file path in the current pi agent dir. `defaultHttpAttemptPath(): string`                                                           |
| `httpAttemptsFile`          | function       | Sidecar file name for the active provider (`<sidecarPrefix>-http-attempts.jsonl`). `httpAttemptsFile(): string`                                                                                                                                             |
| `pickResponseHeaders`       | function       | Keeps only the whitelisted response headers, lowercased, value-capped and sorted; accepts a `Headers` instance or a plain record. `pickResponseHeaders(headers: unknown): Record<string, string>`                                                           |
| `readHttpAttempts`          | async function | Reads the sidecar; malformed lines and structurally incomplete rows are skipped, a missing file yields an empty list. `readHttpAttempts(filePath?: string): Promise<HttpAttemptEntry[]>`                                                                    |
| `withHttpAttemptCapture`    | function       | Wraps a `ProviderStreams` api injecting a `fetch` option so every HTTP attempt of a logical request is observed and recorded; caller hooks are chained. `withHttpAttemptCapture(api: ProviderStreams, options: HttpAttemptCaptureOptions): ProviderStreams` |

### `src/core/pi-ai-loader.ts`

Resolves the `openai-completions`/`openai-responses` streaming API factory from the same `@earendil-works/pi-ai` package instance the host resolved for this extension — never from a bare subpath specifier. The anchor is the host process entrypoint, and an unresolvable factory fails loudly instead of binding a stale copy.

| Export                              | Kind           | Description                                                                                                                                                                                                                                                           |
| ----------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OPENAI_COMPLETIONS_FACTORY_EXPORT` | const          | Export name of the openai-completions lazy factory on compat/lazy entrypoints: `"openAICompletionsApi"`.                                                                                                                                                              |
| `OPENAI_COMPLETIONS_LAZY_ENTRY`     | const          | Package-relative path of pi-ai's lazy openai-completions entrypoint: `"api/openai-completions.lazy.js"`.                                                                                                                                                              |
| `OPENAI_RESPONSES_FACTORY_EXPORT`   | const          | Export name of the openai-responses lazy factory on compat/lazy entrypoints: `"openAIResponsesApi"`.                                                                                                                                                                  |
| `OPENAI_RESPONSES_LAZY_ENTRY`       | const          | Package-relative path of pi-ai's lazy openai-responses entrypoint: `"api/openai-responses.lazy.js"`.                                                                                                                                                                  |
| `PI_AI_COMPAT_ENTRY`                | const          | Package-relative path of pi-ai's compat entrypoint, the secondary candidate: `"compat.js"`.                                                                                                                                                                           |
| `PI_AI_PACKAGE_SPECIFIER`           | const          | The only pi-ai specifier this package may import: `"@earendil-works/pi-ai"`.                                                                                                                                                                                          |
| `PiAiStreamingApiResolutionError`   | error class    | Thrown when a streaming API factory cannot be bound to the host-resolved pi-ai instance; carries root, attempted URLs and anchor.                                                                                                                                     |
| `hostAnchorUrl`                     | function       | File URL of the host process entrypoint (`process.argv[1]`), the parent used to resolve pi-ai from the host's module graph. `hostAnchorUrl(entry: string                                                                          \| undefined): string \| undefined` |
| `openAICompletionsApiFrom`          | function       | Extracts the openai-completions factory from a module namespace, or `undefined` when absent or not a function. `openAICompletionsApiFrom(namespace: unknown): OpenAICompletionsApiFactory                                         \| undefined`                       |
| `openAIResponsesApiFrom`            | function       | Extracts the openai-responses factory from a module namespace, or `undefined` when absent or not a function. `openAIResponsesApiFrom(namespace: unknown): OpenAICompletionsApiFactory                                             \| undefined`                       |
| `resolveOpenAICompletionsApi`       | async function | Resolves the openai-completions streaming API factory from the host's pi-ai instance: compat root first, then host-anchored file URLs. `resolveOpenAICompletionsApi(host?: PiAiLoaderHost): Promise<OpenAICompletionsApiFactory>`                                     |
| `resolveOpenAIResponsesApi`         | async function | Same anchor contract as `resolveOpenAICompletionsApi`, but for the `openai-responses` streaming API factory. `resolveOpenAIResponsesApi(host?: PiAiLoaderHost): Promise<OpenAICompletionsApiFactory>`                                                                 |
| `resolvePiAiSpecifier`              | function       | Resolves a pi-ai specifier the way the host runtime does; with an anchor, failure throws instead of retrying extension-relative. `resolvePiAiSpecifier(specifier: string, options?: PiAiSpecifierResolution): string`                                                 |

| `TYPESAFE_SYSTEM_ONE_FACTORY_EXPORT` | const | **Since: pending** — Export name of the System One classifier factory on its lazy entrypoint: `"typesafeSystemOneApi"`. |
| `TYPESAFE_SYSTEM_ONE_LAZY_ENTRY` | const | **Since: pending** — Package-relative path of pi-ai's System One classifier entrypoint: `"api/typesafe-system-one.lazy.js"`. |
| `resolveTypesafeSystemOneApi` | async function | **Since: pending** — Resolves the System One classifier factory from the host pi-ai instance; answers `undefined` softly when the build has none. `resolveTypesafeSystemOneApi(host?): Promise<TypesafeSystemOneApiFactory \| undefined>` |
| `typesafeSystemOneApiFrom` | function | **Since: pending** — Extracts the `typesafeSystemOneApi` factory from a module namespace. `typesafeSystemOneApiFrom(namespace): TypesafeSystemOneApiFactory \| undefined` |

### `src/core/response-rays.ts`

Persistent per-response `cf-ray` capture: every stream that produced a gateway `id` and saw a `cf-ray` response header appends one JSONL record, success or failure, so the debug report can join `cf_ray` onto any turn without waiting for an anomaly recurrence.

| Export                      | Kind           | Description                                                                                                                                                                                                                    |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RESPONSE_RAYS_MAX_LINES`   | const          | Lines kept after a compact: `50_000`.                                                                                                                                                                                          |
| `RESPONSE_RAYS_SIDECAR`     | const          | Sidecar base name (no extension) resolved per active provider: `"response-rays"`.                                                                                                                                              |
| `createResponseRayFileSink` | function       | File sink appending one JSON line per response ray, bounded by `maxLines`; never throws (warns once, then stays quiet). `createResponseRayFileSink(filePath?: string, options?: { maxLines?: number }): ResponseRaySink`       |
| `defaultResponseRayPath`    | function       | **Changed in: pending** — now sync (`string`, not a promise): the row lands when `record()` returns (#77). The response-ray file path in the current pi agent dir. `defaultResponseRayPath(): string`                          |
| `readResponseRays`          | async function | Reads the sidecar into a `response_id → cf_ray` map for the report join; later lines win, malformed lines are skipped, a missing file yields an empty map. `readResponseRays(filePath?: string): Promise<Map<string, string>>` |
| `responseRaysFile`          | function       | Sidecar file name for the active provider (`<sidecarPrefix>-response-rays.jsonl`). `responseRaysFile(): string`                                                                                                                |

### `src/core/catalog-registry.ts`

The seam between the core and a provider's generated snapshot: instead of importing a generated file, the provider package installs a thin `CatalogAdapter` at extension load and every core read goes through it. It answers per-model questions such as chat-tool policy, `-responses` twins and dedicated endpoints.

| Export                         | Kind     | Description                                                                                                                                                                                       |
| ------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogAdapter`               | function | Returns the active adapter, failing loudly when none is installed; an explicit adapter wins over the installed catalog access. `catalogAdapter(): CatalogAdapter`                                 |
| `chatCompletionsToolPolicyFor` | function | Passthrough: chat tool policy for the id (live row → catalog pin → keep). `chatCompletionsToolPolicyFor(modelId: string): ChatCompletionsToolPolicy`                                              |
| `clearCatalogAdapter`          | function | Test hook: clears the installed adapter. `clearCatalogAdapter(): void`                                                                                                                            |
| `isDedicatedModelId`           | function | Passthrough: true when the id addresses a dedicated GPU endpoint (`dedicated/<uuid>`). `isDedicatedModelId(id: string): boolean`                                                                  |
| `registerAccessResolver`       | function | Registers the resolver wired by catalog-access at module evaluation, so adapter passthroughs resolve adapter → access. `registerAccessResolver(resolver: () => CatalogAccess \| undefined): void` |
| `responsesTwinBaseId`          | function | Passthrough: the base id of a `-responses` twin alias, or `undefined` when the id is not a twin. `responsesTwinBaseId(modelId: string): string                               \| undefined`        |
| `setCatalogAdapter`            | function | Installs the catalog adapter; provider packages call this at extension load. `setCatalogAdapter(adapter: CatalogAdapter): void`                                                                   |

### `src/core/catalog-meta.ts`

Catalog metadata registry: the provider package installs the generated snapshot's source block (source, fetchedAt, modelCount) at extension load, and the debug report renders it from here. The core never imports a generated snapshot.

| Export           | Kind     | Description                                                                                                                                               |
| ---------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogMeta`    | function | The installed catalog meta, or a loud error when the provider never installed it — the report stays honest about its origin. `catalogMeta(): CatalogMeta` |
| `setCatalogMeta` | function | Installs the catalog meta; provider package, at extension load. `setCatalogMeta(meta: CatalogMeta): void`                                                 |

### `src/core/catalog-access.ts`

The one import surface for a provider's generated-model data: the provider package installs the typed rows plus live-capability accessors through `setCatalogAccess` at extension load, and the factory reads them here. This keeps the core free of generated snapshots.

| Export                     | Kind     | Description                                                                                                                                                                                                                                  |
| -------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `catalogRegistry`          | function | The installed catalog access (frozen), failing loudly when absent — a provider must install it. `catalogRegistry(): CatalogAccess`                                                                                                           |
| `clearCatalogAccess`       | function | Test hook: clears the installed catalog access. `clearCatalogAccess(): void`                                                                                                                                                                 |
| `generatedModels`          | function | The generated chat catalog snapshot (id → entry) as installed by the provider package. `generatedModels(): readonly GeneratedModelEntry[]`                                                                                                   |
| `installedNonChatModelIds` | function | **Since: pending** — The installed non-chat table, `{}` when no access is installed: the lenient twin of `NON_CHAT_MODEL_IDS()` that compose reads without a catalog install. `installedNonChatModelIds(): Readonly<Record<string, string>>` |
| `setCatalogAccess`         | function | Installs the provider's catalog access (frozen); called from the provider package at extension load. `setCatalogAccess(access: CatalogAccess): void`                                                                                         |

### `src/core/jsonl-sink.ts`

Bounded, best-effort JSONL sidecar writer shared by the evidence sidecars: it appends one JSON line per record, keeps a hard line cap and compacts with a 10 % watermark so rewrites amortize instead of running on every append. The first write failure warns once and later failures stay quiet.

| Export                   | Kind     | Description                                                                                                                                                                                                                    |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createBoundedJsonlSink` | function | Creates the bounded best-effort sink: appends one line per record, compacts past the watermark, and never throws past the caller's single `warn`. `createBoundedJsonlSink(options: BoundedJsonlSinkOptions): BoundedJsonlSink` |
| `sidecarCompactionPlan`  | function | Computes `compactAt`/`keepAfterCompact` for a cap so a compact trims 10 % of the rows and buys that many appends before the next rewrite. `sidecarCompactionPlan(maxLines: number): SidecarCompactionPlan`                     |

### `src/core/provider-factory.ts`

Shared factory for OpenAI-compatible providers registered from this package: one implementation, N provider configs, following pi-ai's built-in provider shape with a `fetchModels` overlay merging the live `/models` listing into the committed catalog snapshot.

| Export                           | Kind           | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createNanCompatibleProvider`    | async function | **Deprecated in: pending** — use `createOpenAICompatibleProvider`. Builds a complete pi-ai Provider: stored-key auth, baseline chat+image models, live `fetchModels` overlay, image API and the host-resolved streaming APIs. **Changed in: pending** — classifier catalog rows are registered with the lazy System One classifier factory when present (no-op when absent). `createNanCompatibleProvider(config: OpenAICompatibleProviderConfig, options?: NanCompatibleProviderOptions): Promise<Provider<"openai-completions">>` |
| `createOpenAICompatibleProvider` | async function | **Since: pending** — Builds a complete pi-ai Provider: stored-key auth, baseline chat+image models, live `fetchModels` overlay, image API and the host-resolved streaming APIs. `createOpenAICompatibleProvider(config: OpenAICompatibleProviderConfig, options?: OpenAICompatibleProviderOptions): Promise<Provider<"openai-completions">>`                                                                                                                                                                                        |
| `createServedSetComposer`        | function       | Builds the read-time composer for one served set: controls resolved once, then stale-id filter, overlay, kill-switch and attribution strip. **Changed in: pending** — composes without a catalog install; the stale-id filter reads the table from `deps.nonChatModelIds` (default: the installed access, `{}` when none). `createServedSetComposer(overlayMap: Map<string, OverlayEntry>, deps?: ServedSetDeps): <T extends ServedModel>(base: readonly T[]) => T[]`                                                               |

### `src/core/policy.ts`

Pure deterministic policy for Dedicated GPU operations: integer micros, the consent matrix, quote/approval validation, capabilities gating, error/recovery classification, resume rules, funding cutoff, publication preconditions and safe tar inspection. No I/O, no network, no credentials — the CLI wrapper and operation glue call these functions around every action.

| Export                         | Kind        | Description                                                                                                                                  |
| ------------------------------ | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `CUSTOM_WORKLOAD_KINDS`        | const       | Custom workload kinds always refused before any upload or quote: python, docker and isolated. `["python", "docker", "isolated"] as const`    |
| `GpuPolicyError`               | error class | Thrown when input or state fails a deterministic policy rule; carries a stable machine `code`. `new GpuPolicyError(code, message)`           |
| `MANAGED_JOB_KINDS`            | const       | The managed job kinds the CLI supports: train, finetune, abliterate, simulation, quantize, tensor.                                           |
| `MAX_EUR_DECIMALS`             | const       | Fractional digits accepted in an EUR `--max-eur` amount (6), the scale for exact micros parsing and formatting.                              |
| `MICROS_PER_EUR`               | const       | Micros per euro (1_000_000): the integer unit every GPU money value uses so no float rounding is possible.                                   |
| `RESUMABLE_JOB_KINDS`          | const       | Job kinds eligible for resume: train, finetune and simulation only.                                                                          |
| `RESUME_MIN_REMAINING_MS`      | const       | Minimum checkpoint/dataset lifetime (3 hours) that must remain for a resume to be allowed.                                                   |
| `assertManagedCapabilities`    | function    | Asserts CLI capabilities back a managed request (kind, availability, spot/on-demand mode). `assertManagedCapabilities(raw, req)`             |
| `buildGpuApprovalRecord`       | function    | Builds an approval from a cached quote; rejects expired quotes, wrong caps and consent mismatch. `buildGpuApprovalRecord(input)`             |
| `canResumeGpuJob`              | function    | Decides whether a job may resume: resumable kind, terminal state, checkpoint present and >3 h left. `canResumeGpuJob(job, now?)`             |
| `classifyDedicatedChatError`   | function    | Maps dedicated-chat HTTP statuses to one action: 503 retries once after Retry-After, 409 paused resumes, 410 terminal, 429 retryable.        |
| `classifyGpuError`             | function    | Maps a CLI/gateway error code to recovery guidance: verify state before retry, terminal stop or plain report — never a blind retry.          |
| `classifyGpuFunding`           | function    | Classifies balance micros as available/zero/cutoff (negative = account shut down) with warnings and whether a new rental may start.          |
| `formatMicrosAsEur`            | function    | Renders micros as the canonical CLI `--max-eur` decimal: ungrouped, trailing zeros trimmed. `formatMicrosAsEur(micros)`                      |
| `formatMicrosSpanish`          | function    | Renders micros as human Spanish currency: thousands dot, decimal comma and trailing `€` (e.g. `1.234,56 €`).                                 |
| `inspectGpuArtifactBytes`      | function    | Parses tar bytes without extracting: lists entries, refuses traversal/links/oversize, and returns `report.json` content when present.        |
| `inspectGpuArtifactFile`       | function    | Reads a downloaded artifact (regular file only, size cap) and inspects its tar bytes; throws GpuPolicyError on a missing or invalid archive. |
| `isGpuRentalReleased`          | function    | Verifies a rental is released: terminal stopped/failed status plus a valid `billing_ended_at`; also reports whether it was billed.           |
| `isQuoteExpired`               | function    | True when a quote's `expires_at` is unparseable or in the past; checked before approving or launching. `isQuoteExpired(quote, now?)`         |
| `parseMaxEurToMicros`          | function    | Parses an EUR amount (≤6 decimals) into exact integer micros with string arithmetic; rejects signs, grouping and exponents, never rounds.    |
| `quoteConsentFlags`            | function    | Derives the required consent flags from the quote's compatibility/restricted matrix; throws GpuPolicyError on malformed fields.              |
| `refuseCustomWorkload`         | function    | Throws the always-STOP error for custom workloads (python/docker/isolated), naming the supported kinds. `refuseCustomWorkload(kind)`         |
| `shouldRetryDedicatedChatOnce` | function    | True only for the 503+Retry-After case and only when no retry has been used yet: the single-retry rule.                                      |
| `validateCheckImageResult`     | function    | Validates the CLI check-image result: local_only=true, hosted_execution=false, profile app-v1 and a matching sha256 manifest digest.         |
| `validateGpuLaunchApproval`    | function    | Validates a launch against its approval: fresh quote, matching unexpired record, cap ≥ quote max, consent flags equal.                       |
| `validateGpuQuote`             | function    | Validates a raw quote (non-empty id, integer `max_cost_micros`, valid `expires_at`, consent fields) and returns a normalized `GpuQuote`.     |
| `validatePreparePythonResult`  | function    | Validates the prepare-python receipt: local_only=true, integer `output_bytes` and a 64-hex sha256 of the produced job.json.                  |
| `validatePublishPreconditions` | function    | Checks private publication preconditions: job done, artifact present, OWNER/NAME repo, confirm=true, HF_TOKEN set and `--wait` supported.    |

### `src/core/dedicated.ts`

REST transport for the provider's Dedicated GPU endpoints: `GET /dedicated/v1/models` lists only the account's active dedicated endpoints using the personal key, so the endpoint list works without the GPU CLI.

| Export                        | Kind           | Description                                                                                                                            |
| ----------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DEDICATED_MODELS_TIMEOUT_MS` | const          | Default timeout (10 s) for the dedicated-endpoints REST call.                                                                          |
| `dedicatedModelsUrl`          | function       | Derives `GET /dedicated/v1/models` from the validated inference base URL. `dedicatedModelsUrl(baseUrl?)`                               |
| `fetchDedicatedEndpoints`     | async function | Reads the account's active dedicated endpoints; never throws — 401/403 and transport errors return structured `{ ok: false }` results. |

### `src/core/gate.ts`

GPU-tools gate: the provider's settings command persists `gpuTools` in the profile settings file, and the resolved `GPU_TOOLS` env name (legacy alias `GPU_MCP`) overrides it for one session; the gate is enabled by default.

| Export               | Kind           | Description                                                                                                                               |
| -------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `GPU_MCP_SUFFIX`     | const          | Legacy env suffix (`GPU_MCP`) for the GPU-tools gate; profile-resolved and, when set, overrides the persisted toggle for one session.     |
| `GPU_TOOLS_SUFFIX`   | const          | Primary env suffix (`GPU_TOOLS`) for the GPU-tools gate; profile-resolved and overrides the persisted `gpuTools` setting for one session. |
| `gpuGateBlockReason` | async function | Why the gate blocked (env name or persisted setting) for the status/gpu commands; undefined when the tools are enabled.                   |
| `gpuToolsEnabled`    | async function | Whether the GPU tools load: explicit env override first, then the persisted `gpuTools` setting, default enabled.                          |
| `gpuToolsEnvNames`   | function       | The profile-resolved env names that override the GPU-tools gate, primary first and legacy alias second. `gpuToolsEnvNames(): string[]`    |
| `gpuToolsSource`     | async function | Which layer decided the gate: `"env"`, `"persisted"` settings, or `"default"`. `gpuToolsSource(): Promise<BridgeSource>`                  |

### `src/core/cli.ts`

Injectable wrapper for the provider's GPU CLI: version gate before any operation, capabilities check before hosted managed-job operations, separated stdout/stderr with the exit code checked first, loud JSON validation, and explicit outcome-unknown errors for mutations. It never reads or prints credential files.

| Export                | Kind        | Description                                                                                                                                                             |
| --------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GPU_MIN_CLI_VERSION` | const       | Minimum GPU CLI version enforced before any operation: `"0.2.14"`.                                                                                                      |
| `GpuCliError`         | error class | Thrown for missing/old CLI, exec failure, timeout, non-zero exit or invalid JSON; `outcomeUnknown` marks mutations to verify.                                           |
| `ProviderGpuCli`      | class       | Injectable GPU CLI client (spawn, no shell): version gate, cached capabilities, validated JSON output, outcome-unknown mutation errors.                                 |
| `compareSemver`       | function    | Numeric `a.b.c` comparison returning -1/0/1 with missing parts treated as 0; backs the minimum-version gate. `compareSemver(a, b)`                                      |
| `createNodeGpuExec`   | function    | Default executor: `spawn` without a shell, separate stdout/stderr, timeout kill and abort-signal support. `createNodeGpuExec(bin?): GpuExec`                            |
| `gpuCliBin`           | function    | The CLI binary name for the active profile (profile `gpuCliBin` default, else the provider id). `gpuCliBin(): string`                                                   |
| `parseCliVersion`     | function    | **Since: pending** — Extracts `x.y.z` from CLI `--version` output; undefined when the output is unreadable. `parseCliVersion(output)`                                   |
| `parseNanCliVersion`  | function    | **Deprecated in: pending** — use `parseCliVersion`. Extracts `x.y.z` from CLI `--version` output; undefined when the output is unreadable. `parseNanCliVersion(output)` |

### `src/core/tools.ts`

Deferred `<provider>_gpu_*` tools, one tool per step with a small TypeBox schema, an outputSchema for codemode structured content, and annotations that let permission hooks separate read-only inspection from spending or destructive actions.

| Export           | Kind     | Description                                                                                                                                  |
| ---------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `GPU_TOOL_NAMES` | const    | Deferred GPU tool names (12): status, check, check_image, check_tensor, prepare_python, quote, launch, jobs, show, stop, download, publish.  |
| `gpuTools`       | function | Builds the deferred GPU tool definitions wired to the operation glue, with schemas, structured output and read-only vs spending annotations. |

### `src/core/images.ts`

Provider image generation API — custom API id, model definitions, and a `ProviderImages` implementation talking to the provider's OpenAI-compatible image endpoints (`/v1/images/generations` and `/v1/images/edits`), both gated by inference-tier membership.

| Export                      | Kind     | Description                                                                                                                                                                                           |
| --------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IMAGE_SIZE_RULE`           | const    | The gateway's documented output-size envelope as one rule string: WxH, sides divisible by 16, 256–1536, aspect ratio 1:3–3:1.                                                                         |
| `baselineImageModels`       | function | Maps the installed image-model definitions to pi-ai `ImageModel`s (custom API id, zero token cost) for the provider's boot catalog.                                                                   |
| `createProviderImagesApi`   | function | Builds `ProviderImages` for both image endpoints (b64_json, MIME sniffing); never throws — failures become a stopReason error result.                                                                 |
| `imageApiId`                | function | The custom image API id for the active provider (e.g. `acme-images`) routing `generateImages` through our implementation.                                                                             |
| `imageModels`               | function | The image-model definitions the provider installed, in declared order. `imageModels(): readonly ProviderImageModelDefinition[]`                                                                       |
| `imageSizeConfig`           | function | The installed size envelope (rule text plus aspect-ratio table) the size resolvers run against. `imageSizeConfig(): ProviderImageSizeConfig`                                                          |
| `imageSizeForAspectRatio`   | function | Resolves pi's provider-neutral `aspectRatio` (e.g. `16:9`) to a concrete canvas from the installed table; throws when unsupported.                                                                    |
| `resolveProviderImageSize`  | function | **Since: pending** — Picks the outgoing `size` field: `options.size` > `options.aspectRatio` > `metadata.size`, each validated against the envelope.                                                  |
| `resolveNanImageSize`       | function | **Deprecated in: pending** — use `resolveProviderImageSize`. Picks the outgoing `size` field: `options.size` > `options.aspectRatio` > `metadata.size`, each validated against the envelope.          |
| `setAspectRatioSizes`       | function | Installs the provider's aspect-ratio → canvas table (and optional rule text) for the size resolvers; the core ships no defaults.                                                                      |
| `setImageModels`            | function | Installs the provider's own image-model definitions for the core baseline; a boot that installs none answers an empty baseline.                                                                       |
| `validateProviderImageSize` | function | **Since: pending** — Validates a `WxH` size string (or `auto`) against the envelope, throwing an error naming the broken rule. `validateProviderImageSize(value)`                                     |
| `validateNanImageSize`      | function | **Deprecated in: pending** — use `validateProviderImageSize`. Validates a `WxH` size string (or `auto`) against the envelope, throwing an error naming the broken rule. `validateNanImageSize(value)` |

### `src/core/operations.ts`

Thin operation glue shared by the `<provider>_gpu_*` tools and the human `<provider>-gpu` command: it wires `ProviderGpuCli`, the deterministic policy, the local quote/approval store and the dedicated REST reader, owning no policy of its own.

| Export                   | Kind           | Description                                                                                                                                  |
| ------------------------ | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `approveGpu`             | async function | Binds a human approval to a cached quote: unknown ids and policy violations throw; this record is what launch later validates.               |
| `cachedQuotes`           | async function | Returns the validated cached quotes from the agent-dir store without another CLI call. `cachedQuotes(agentDir?): Promise<GpuQuote[]>`        |
| `checkGpu`               | async function | Runs the CLI pre-flight check for a request (inference model, managed job or tensor file); custom workload kinds are refused first.          |
| `downloadGpu`            | async function | Downloads a job artifact and inspects the tar safely; inspection policy failures come back as `inspectionError` instead of throwing.         |
| `formatCapabilitiesText` | function       | Renders CLI capabilities as text, noting custom Python/Docker/isolated workloads are ALWAYS STOP regardless of the response.                 |
| `formatDownloadText`     | function       | Renders a download result: path, tar entries, `report.json` content and any inspection error.                                                |
| `formatGpuError`         | function       | Formats a CLI or policy error for humans, appending recovery guidance when state must be verified before a retry.                            |
| `formatPublishText`      | function       | Renders a publish result: job id, private repo, commit sha and wait flag.                                                                    |
| `formatQuoteSummary`     | function       | One line per quote: id, model, GPU, region, spot, hourly price, expiry, max and the exact `--max-eur` plus consent flags to approve it.      |
| `formatQuotesText`       | function       | Renders a quote list with compare-and-approve guidance and the note that startup and release are included in `max_cost_micros`.              |
| `formatShowText`         | function       | Renders a show result: job state, rental status, release verification, artifact bytes, failure code and checkpoint info.                     |
| `formatStatusText`       | function       | Renders status text: balance and funding state, active jobs, deployments, dedicated endpoints and any CLI error guidance.                    |
| `formatStopText`         | function       | Renders a stop result with release verification (status, `billing_ended_at` and any unverified reason).                                      |
| `getGpuStatus`           | async function | Read-only status: best-effort dedicated endpoints via REST plus best-effort CLI balance/jobs; throws only when neither source could answer.  |
| `launchGpu`              | async function | Launches an approved quote: validates the human approval first, then starts the deployment; a missing deployment id is outcome-unknown.      |
| `preparePythonGpu`       | function       | Runs prepare-python and verifies the produced job.json against the receipt (size and sha256) before it may be uploaded; returns a Promise.   |
| `publishGpu`             | async function | Publishes a finished job's artifact to a new private repo once preconditions (done, artifact, confirm, HF_TOKEN, `--wait` support) pass.     |
| `quoteGpu`               | async function | Requests CLI quotes for a kind, validates and caches them locally; resume quotes are gated by `canResumeGpuJob` and empty quote lists throw. |
| `showGpu`                | async function | Shows a job together with its rental release verification. `showGpu(jobId, deps?): Promise<ShowGpuResult>`                                   |
| `stopGpu`                | async function | Stops a job or inference deployment and then verifies release; verification failures are reported in the result instead of thrown.           |

### `src/core/settings-command.ts`

`<provider>-settings` slash command: view and toggle the gateway-side platform features (web search, vector-database retrieval, paranoid mode) and the admission mode, persisted in the profile's config file read-modify-write with parse-failure protection and symlink refusal.

| Export                    | Kind     | Description                                                                                                                             |
| ------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `buildSettingsMessage`    | function | Renders the `show` status line: effective file values plus notes for every env var overriding a key. `buildSettingsMessage(resolved)`   |
| `registerSettingsCommand` | function | Registers `<id>-settings` over the parametric menu framework (handler dispatch and completions); no-ops without host `registerCommand`. |
| `resolveSettingsFile`     | function | Resolves the config file to operate on (workspace root, then agent dir), refusing symlinks and paths outside the roots.                 |
| `settingsCommandName`     | function | The command name for the active profile: `<id>-settings`. `settingsCommandName(): string`                                               |
| `settingsLine`            | function | The usage line the settings command's `help` prints. `settingsLine(): string`                                                           |
| `writeSetting`            | function | Validates and persists one settings key read-modify-write; never throws — failures return `{ ok: false, message }`.                     |

### `src/core/approvals.ts`

Local agent-dir persistence for GPU quotes and human approvals: quotes are cached so the approve command can bind an approval to the actual quote terms, and only the human slash command writes approval records. Writes are crash-consistent (temp file plus rename) at mode 0600.

| Export                | Kind           | Description                                                                                                                       |
| --------------------- | -------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `cacheGpuQuotes`      | async function | Merges validated quotes into the local quotes sidecar (capped at 200, atomic 0600 write) so approvals can bind to real terms.     |
| `findCachedGpuQuote`  | async function | Finds one cached quote by id. `findCachedGpuQuote(quoteId, options?): Promise<CachedGpuQuote \| undefined>`                       |
| `gpuApprovalsFile`    | function       | Sidecar file name for human approval records, derived from the active profile. `gpuApprovalsFile(): string`                       |
| `gpuQuotesFile`       | function       | Sidecar file name for cached quotes, derived from the active profile. `gpuQuotesFile(): string`                                   |
| `readCachedGpuQuotes` | async function | Reads all cached quotes from the sidecar, dropping malformed entries. `readCachedGpuQuotes(agentDir?): Promise<CachedGpuQuote[]>` |
| `readGpuApproval`     | async function | Reads the human approval record bound to one quote id, if any. `readGpuApproval(quoteId, agentDir?)`                              |
| `readGpuApprovals`    | async function | Reads all human approval records, dropping malformed entries. `readGpuApprovals(agentDir?): Promise<GpuApprovalRecord[]>`         |
| `writeGpuApproval`    | async function | Appends or replaces the approval for its quote id in the approvals sidecar (atomic, mode 0600, capped at 200 records).            |

### `src/core/menu-command.ts`

Parametric menu command — the host-agnostic half of the settings surface: a provider declares a menu by name, description and its own option table, and the usage line, completions, status render, prefix dispatch and read-modify-write persistence all derive from that table.

| Export            | Kind           | Description                                                                                                                                 |
| ----------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineMenu`      | function       | Validates a menu declaration (name, description, unique option values, apply/show functions) and returns it. `defineMenu(spec)`             |
| `menuCompletions` | function       | Completion items for a menu: `status`, `help` and one item per option, filtered by the typed prefix.                                        |
| `menuFileName`    | function       | The default menu file name for a menu: `<name>-menu.json`. `menuFileName(menu)`                                                             |
| `menuHelp`        | function       | The `help` render: the usage line plus every option with its accepted values and description.                                               |
| `menuLine`        | function       | The usage line: show status, set one value with `<option> <value>`, `help` for the option list.                                             |
| `menuStatus`      | function       | The `show` render: header, config path, each option's effective value and active env-override notes.                                        |
| `menuWord`        | function       | Normalizes an option word: trimmed and lowercased, for keys and values alike. `menuWord(value): string`                                     |
| `resolveMenuFile` | function       | Resolves the menu file to read (workspace first, agent dir fallback), refusing symlinks and paths escaping the roots.                       |
| `runMenu`         | async function | Dispatches one argument string: `status`/`show`, `help`, or `<option> <value>` persisted through the option's own validation; never throws. |
| `setMenuValue`    | function       | Validates `key value` against the option table and persists it in the menu's store; failures return `{ ok: false, message }`.               |

### `src/core/shell-guard.ts`

GPU shell block guard: while the persisted block is on, a `tool_call` hook rejects shell invocations of the GPU CLI so the model cannot bypass the GPU tool gate by running the CLI directly. Unrelated shell work and the human slash command stay untouched.

| Export                  | Kind           | Description                                                                                                                                                                                                                                                                        |
| ----------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gpuShellBlockReason`   | function       | The block reason phrased from the active profile, pointing to the slash command or the settings command.                                                                                                                                                                           |
| `gpuShellBlocked`       | async function | Whether the persisted gpuShell block is on. `gpuShellBlocked(): Promise<boolean>`                                                                                                                                                                                                  |
| `isGpuShellInvocation`  | function       | Detects whether a shell string invokes the GPU CLI `gpu` subcommand across quotes, wrappers and nested shells; ignores `--version`.                                                                                                                                                |
| `registerGpuShellGuard` | function       | Registers the `tool_call` hook that blocks shell commands invoking the GPU CLI while the persisted block is on. **Changed in: pending** — registers the decider `tool_call` prefilter first; a missing classifier keeps the guard unchanged. `registerGpuShellGuard(pi, options?)` |

### `src/core/payload-bytes.ts`

Shared outgoing-payload byte measurement: the request-size guard and the HTTP-attempt tap each need the serialized payload size, and this module measures it once, caching the number in a WeakMap keyed on the payload object so sibling layers reuse it for free.

| Export                   | Kind     | Description                                                                                                                            |
| ------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `readSharedMeasurement`  | function | Returns the cached byte measurement for a payload object, or undefined when it was never measured (WeakMap keys die with the payload). |
| `requestPayloadBytes`    | function | The utf8 byte length of the serialized payload (one JSON.stringify walk), or null when unserializable. `requestPayloadBytes(payload)`  |
| `storeSharedMeasurement` | function | Caches a payload's byte measurement so a sibling layer measuring the same object reuses it instead of re-stringifying.                 |

### `src/core/debug-command.ts`

The provider's debug command — deterministic, redacted evidence collection: parse, collect, write the redacted report locally, then notify a preview. The shareable zip is written only with the explicit `--emit` confirmation.

| Export                 | Kind     | Description                                                                                                                      |
| ---------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `registerDebugCommand` | function | Registers the redacted evidence/debug slash command: local report write, optional `--emit` zip and the `--report` feedback flow. |

### `src/core/command.ts`

`<provider>-gpu` — a human, deterministic command over the GPU CLI: status, capabilities, quote, approve, show, stop and download. The model keeps its judgment via the deferred `<provider>_gpu_*` tools, and this command is the only route that can write a spending approval record.

| Export               | Kind     | Description                                                                                                                               |
| -------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `registerGpuCommand` | function | Registers the human `<id>-gpu` slash command; the only surface that can write a spending approval record. `registerGpuCommand(pi, deps?)` |

### `src/core/cold-jump-retry.ts`

Retry guard for the gateway's cold-request capacity 400: the first request of a fresh big session can be rejected instantly while the same model serves warm requests. The guard re-invokes the inner stream with identical arguments and lets only the final attempt reach consumers.

| Export                        | Kind     | Description                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COLD_JUMP_MAX_RETRIES`       | const    | Bounded re-invocations the cold-jump guard performs; the total turn retry budget stays pi's own.                                                                                                                                                                                                                                                                                                                        |
| `NO_PUBLIC_DIAGNOSTIC_SIGNAL` | const    | The gateway body of a rejected cold request; the marker a cold-jump terminal error carries.                                                                                                                                                                                                                                                                                                                             |
| `isColdJump400Message`        | function | True when a terminal message has the measured signature: that body with all-zero token usage. `isColdJump400Message(message)`                                                                                                                                                                                                                                                                                           |
| `withColdJumpRetry`           | function | Retries the cold-jump 400 at the stream layer; downstream consumers only observe the last attempt. **Changed in: pending** — options gain `decideRetry`; `abort`/`fallbackModel` stop retrying (the wrapper cannot switch models itself — `fallbackModel` means "hand the choice to pi's model layer" with the last attempt surfaced) and a missing decider keeps the existing loop. `withColdJumpRetry(api, options?)` |

### `src/core/context-ceiling-guard.ts`

Config-gated, real-token context-ceiling guard: it measures the gateway-reported usage of the newest usage-bearing turn plus the trailing messages, never the chars/3.47 estimate. Off by default; once a threshold is configured it throws before any socket and leaves the payload unchanged.

| Export                            | Kind        | Description                                                                                                                                 |
| --------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPACT_THRESHOLD_PCT_SUFFIX`    | const       | Env family suffix of the ceiling, per profile (`<envPrefix>_COMPACT_THRESHOLD_PCT`).                                                        |
| `CONTEXT_CEILING_ERROR_TYPE`      | const       | The sidecar `error_type` this guard's error maps to (`context_ceiling`).                                                                    |
| `ContextCeilingError`             | error class | Thrown by the guard when real context tokens exceed the ceiling, before any socket opens; wording triggers compact-and-retry.               |
| `DEFAULT_COMPACT_THRESHOLD_PCT`   | const       | There is no default ceiling: `null`, so the guard stays off until configured.                                                               |
| `MAX_COMPACT_THRESHOLD_PCT`       | const       | The hard maximum threshold (100): the whole window, whatever configuration asks for.                                                        |
| `contextCeilingGuardErrorMessage` | function    | Builds the terminal message pi compacts on, never blind-retries. `contextCeilingGuardErrorMessage(estimatedTokens, ceilingTokens)`          |
| `contextCeilingTokens`            | function    | The ceiling in tokens for a model window at a threshold percent; null when unusable. `contextCeilingTokens(contextWindow, thresholdPct)`    |
| `contextTokensFromUsage`          | function    | The context share pi reports: `totalTokens`, else input plus output plus cache read/write; 0 when unusable. `contextTokensFromUsage(usage)` |
| `isContextCeilingMessage`         | function    | True when a terminal error message is this package's ceiling signal (its fixed marker). `isContextCeilingMessage(message)`                  |
| `parseCompactThresholdPct`        | function    | Parses one threshold string: a positive number truncated to an integer, clamped 1..100, else null. `parseCompactThresholdPct(raw)`          |
| `realContextTokens`               | function    | REAL tokens: newest usage-bearing turn plus a trailing-message estimate; null when no usage exists. `realContextTokens(context)`            |
| `resolveCompactThresholdPct`      | function    | Resolution order: explicit option, env, then disabled; positive clamps to 1..100, 0 disables. `resolveCompactThresholdPct(options?)`        |
| `withContextCeilingGuard`         | function    | Installs the guard; a pass-through until configured, then it throws before any socket or retry. `withContextCeilingGuard(api, options?)`    |

### `src/core/debug-report.ts`

`/<id>-debug` — deterministic, redacted evidence collector. It reads pi's session JSONL plus the cache-anomaly, response-ray and HTTP-attempt sidecars and renders a shareable report with no LLM and no network unless `--window` explicitly asks for `/v1/usage`.

| Export                      | Kind           | Description                                                                                                                                  |
| --------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEBUG_FEEDBACK_REPORTERS`  | const          | The reporters the provider's `POST /v1/feedback` accepts (`human`, `agent`).                                                                 |
| `DEBUG_FEEDBACK_TYPES`      | const          | The feedback types the provider's `POST /v1/feedback` schema accepts (bug, feature, model_quality, docs, billing, other).                    |
| `DEFAULT_DEBUG_WINDOW_DAYS` | const          | Default `--window` day count (7) when neither `--window` nor `--interval` is given.                                                          |
| `MAX_DEBUG_WINDOW_DAYS`     | const          | Maximum evidence window the usage endpoint accepts (90 inclusive days).                                                                      |
| `buildDebugReport`          | async function | Collects the redacted report for a window from sessions and sidecars; prompts opt-in. `buildDebugReport(options?): Promise<DebugReport>`     |
| `classifyErrorMessage`      | function       | Reduces a terminal error message to one of the six fixed `DebugErrorClass` values. `classifyErrorMessage(message)`                           |
| `classifyErrorSubtype`      | function       | Additive subtype for transport-local failures: silent-close stream and admission wait or queue. `classifyErrorSubtype(message)`              |
| `debugCommandName`          | function       | The command name the debug adapter registers for the active profile. `debugCommandName(): string`                                            |
| `debugReportDirName`        | function       | Default report directory name with a UTC stamp; `:` separator swapped for `-` on Windows. `debugReportDirName(now, platform?)`               |
| `debugReportPrefix`         | const          | Prefix of the default report directory and zip names, derived from the profile sidecar prefix. `debugReportPrefix(): string`                 |
| `debugReportZipName`        | function       | Default zip name: the same stamp with `-` separators, since zip readers and Windows dislike `:`. `debugReportZipName(now: Date): string`     |
| `debugUsageLine`            | function       | Renders the `/<id>-debug` usage, feedback and content-flag help line on demand. `debugUsageLine(): string`                                   |
| `fetchDebugUsageWindow`     | async function | Default `--window` usage source: the same endpoint and key, returning the report or an error object. `fetchDebugUsageWindow(window, apiKey)` |
| `findTerminalAttempt`       | function       | Correlates an errored turn with the terminal attempt of the same model. `findTerminalAttempt(attempts, model, turnEndMs, durationMs)`        |
| `packageVersion`            | function       | Profile `packageVersion` or this package's version; `unknown` when unreadable. `packageVersion(): string` **Changed in: pending**            |
| `parseDebugArgs`            | function       | Parses `/<id>-debug` arguments deterministically, with no filesystem or clock access. `parseDebugArgs(input: string): ParseDebugArgsResult`  |
| `parseFlexibleTime`         | function       | Converts a freeform `--interval` description into a window: relative spans, ranges and single points. `parseFlexibleTime(input, now)`        |
| `parseGatewayError`         | function       | Extracts type, code, param and message from a gateway error body; local exception text never counts. `parseGatewayError(message)`            |
| `renderDebugReport`         | function       | Renders a report into artifact files plus a preview; content flags stay opt-in. `renderDebugReport(report, sessionsDir?, options?)`          |
| `scrubHome`                 | function       | Replaces the user's home directory with `~` so a free-text fragment cannot leak the account path. `scrubHome(text, home?)`                   |
| `summarizeAttempts`         | function       | CSV-style aggregates over the window's attempts: per-model and per-hour counts plus the longest 429 streak. `summarizeAttempts(attempts)`    |
| `writeDebugReport`          | function       | Writes the rendered artifact files into the report directory, creating parent directories. `writeDebugReport(files, outDir): void`           |
| `writeDebugZip`             | function       | Writes the artifact files as a deterministic zip; `usage_window.json` only with `--all`. `writeDebugZip(files, zipPath, options?)`           |

### `src/core/idle-watchdog.ts`

Idle-turn watchdog — best-effort recovery for the inter-turn park where the host's event chain stops producing events. A module-level timer runs an escalation ladder (abort, kick, report) once per silence window, with sidecar, env and log identity derived from the active profile.

| Export                            | Kind     | Description                                                                                                                                 |
| --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_IDLE_ABORT_AFTER_MS`     | const    | Level 1: abort the parked run after this much silence inside a run (300 s).                                                                 |
| `DEFAULT_IDLE_KICK_AFTER_MS`      | const    | Level 2: send a steering kick after this much silence (600 s).                                                                              |
| `DEFAULT_IDLE_REPORT_AFTER_MS`    | const    | Level 3: warn and write a sidecar row after this much silence (900 s).                                                                      |
| `DEFAULT_IDLE_TICK_MS`            | const    | How often the watchdog timer samples silence (30 s).                                                                                        |
| `DEFAULT_IDLE_WATCHDOG_WINDOW_MS` | const    | Silence window that arms the ladder (15 min); env override, 0 = off.                                                                        |
| `IDLE_ABORT_LEVEL`                | const    | Escalation level identifier for the abort step, as written to the sidecar.                                                                  |
| `IDLE_KICK_LEVEL`                 | const    | Escalation level identifier for the kick step, as written to the sidecar.                                                                   |
| `IDLE_REPORT_LEVEL`               | const    | Escalation level identifier for the report step, as written to the sidecar.                                                                 |
| `createIdleWatchdog`              | function | Creates the watchdog (timer and ladder only) without registering it; `tick()` runs one sample. `createIdleWatchdog(options?)`               |
| `createIdleWatchdogFileSink`      | function | Bounded sidecar sink over the profile's watchdog file; never throws. `createIdleWatchdogFileSink(filePath?, profile?)`                      |
| `idleKickMessage`                 | function | The single kick content: neutral, self-describing and profile-tagged, resolved per read. `idleKickMessage(profile?): string`                |
| `idleWatchdogProfile`             | function | The profile this module renders identity from, exported for diagnostics. `idleWatchdogProfile(): CoreProfile`                               |
| `idleWatchdogWindowEnvName`       | function | The resolved env name for the arming window: profile prefix first, generic core alias next. `idleWatchdogWindowEnvName(): string`           |
| `parseIdleWatchdogWindowMs`       | function | Reads the arming window from the profile env family with the documented default; 0 disables. `parseIdleWatchdogWindowMs(envValue?): number` |
| `registerIdleWatchdog`            | function | Wires the activity taps, one interval and the escalation hooks on a host API; undefined when off. `registerIdleWatchdog(pi, options?)`      |
| `resolveIdleWatchdogOptions`      | function | Resolves the ladder config: thresholds clamp into the window, 0 disables a level or the watchdog. `resolveIdleWatchdogOptions(options?)`    |
| `watchdogSidecarFileName`         | function | The incident sidecar file name, derived from the active profile. `watchdogSidecarFileName(): string`                                        |

### `src/core/request-size-guard.ts`

Request-size guard — the deterministic-503 fix for oversized `/chat/completions` payloads. It measures the fully serialized request after the strict sanitizer and platform extensions, throws `RequestSizeLimitError` before the OpenAI client is built, and can spill or prune media to recover the turn.

| Export                            | Kind        | Description                                                                                                                                  |
| --------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_MAX_REQUEST_BYTES`       | const       | Default request-size threshold (4.5 MB), safely under the measured ~5 MB gateway limit.                                                      |
| `MAX_REQUEST_BYTES_SUFFIX`        | const       | Env family suffix of the size threshold, per profile (`<envPrefix>_MAX_REQUEST_BYTES`).                                                      |
| `PRUNE_USER_MEDIA_SUFFIX`         | const       | Env family suffix of the opt-in oldest-user-media fallback (`<envPrefix>_PRUNE_USER_MEDIA`).                                                 |
| `REQUEST_SIZE_LIMIT_ERROR_TYPE`   | const       | The `error_type` recorded in evidence sidecars and error rows for a size-limit failure.                                                      |
| `RequestSizeLimitError`           | error class | Thrown before any network I/O when the serialized payload exceeds the limit. `new RequestSizeLimitError(payloadBytes, limitBytes, spill?)`   |
| `WITHOUT_MEDIA_LIMIT_MARKER`      | const       | The text left in place of a pruned, already-read tool-result image in the trimmed history.                                                   |
| `WITHOUT_USER_MEDIA_LIMIT_MARKER` | const       | The text replacing a user-attached image pruned by the opt-in oldest-media fallback.                                                         |
| `defaultSpillDir`                 | function    | Default spill location `<workspace>/.<id>/spill/`; falls back to the OS temp dir at spill time. `defaultSpillDir(): string`                  |
| `isRequestSizeLimitMessage`       | function    | True when a terminal message carries this package's size-limit marker, legacy shapes included. `isRequestSizeLimitMessage(message)`          |
| `pruneOldestUserMedia`            | function    | Opt-in fallback: replaces oldest user images with a marker until the payload fits; pure. `pruneOldestUserMedia(payload, limitBytes)`         |
| `pruneToolResultMedia`            | function    | Replaces images of already-read tool results with the marker; user attachments are never pruned. `pruneToolResultMedia(payload, context?)`   |
| `requestSizeLimitErrorMessage`    | function    | The terminal, non-retryable size error; it speaks of bytes, never statuses. `requestSizeLimitErrorMessage(payloadBytes, limitBytes, spill?)` |
| `requestSizeLimitMarkerText`      | function    | The marker text every size-limit error message carries for the active profile. `requestSizeLimitMarkerText(): string`                        |
| `resolveMaxRequestBytes`          | function    | Resolution order: explicit option, then env when finite and non-negative, then default. `resolveMaxRequestBytes(options?): number`           |
| `resolvePruneUserMedia`           | function    | Resolution order: explicit option, then env flag, then disabled; off by default. `resolvePruneUserMedia(options?): boolean`                  |
| `spillOversizeUserMessage`        | function    | Writes the largest user message to a hashed spill file; returns its pointer, never throws. `spillOversizeUserMessage(text, sessionId, dir?)` |
| `withRequestSizeGuard`            | function    | Wraps `onPayload` to measure the final payload, so an oversize request throws before any socket. `withRequestSizeGuard(api, options?)`       |

### `src/core/profile-config.ts`

The profile's config file (`configFileName()` → `pi-<id>-config.json`) — file-based configuration for the core's policy surfaces: the decision router, the platform features and the admission layer. Searched from the session workspace up to the filesystem root and then in pi's agent dir; the first file found wins.

| Export                           | Kind     | Description                                                                                                                                                                                      |
| -------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DEFAULT_MODEL_AUTO`             | const    | Keyword value of the `defaultModel` field: recommend the `<id>/auto` router when it is available.                                                                                                |
| `DEFAULT_MODEL_OFF`              | const    | Keyword value of `defaultModel`: recommend no default model at all.                                                                                                                              |
| `DEFAULT_ROUTER_CONFIG`          | const    | Baseline router config: default policy, auto decider, no credit-priced targets, 20 s classify timeout.                                                                                           |
| `PARANOID_MODE_VALUES`           | const    | The `platform.paranoid` values the config accepts: `off`, `mask` and `redacted`.                                                                                                                 |
| `PROFILE_CONFIG_FILE`            | const    | **Since: pending** — The config file this package reads (`configFileName()` value).                                                                                                              |
| `QDIV0_CONFIG_FILE`              | const    | **Deprecated in: pending** — use `PROFILE_CONFIG_FILE`. Historical alias of `configFileName()` kept for existing callers.                                                                        |
| `configFileName`                 | function | The config file name resolved from the workspace upward, profile-derived. `configFileName(): string`                                                                                             |
| `configSearchPaths`              | function | Candidate paths in order: workspace ancestors upward to the root, then pi's agent dir. `configSearchPaths(workspaceRoot, agentDir?)`                                                             |
| `loadProfileConfig`              | function | **Since: pending** — Reads the first config file on the search path; a bad file falls back to defaults. `loadProfileConfig(workspaceRoot, agentDir?)`                                            |
| `loadQdiv0Config`                | function | **Deprecated in: pending** — use `loadProfileConfig`. Reads the first config file on the search path; a bad file falls back to defaults. `loadQdiv0Config(workspaceRoot, agentDir?)`             |
| `parseAdmissionConfig`           | function | Prunes the parsed `admission` section field by field; invalid shapes fall back to env and defaults. `parseAdmissionConfig(raw)`                                                                  |
| `parsePlatformConfig`            | function | Prunes the parsed `platform` section field by field; unknown shapes are dropped, never an error. `parsePlatformConfig(raw)`                                                                      |
| `parseProfileConfig`             | function | **Since: pending** — Parses one file's JSON into a config, ignoring unknown fields and wrong-typed values; undefined when unparsable. `parseProfileConfig(text)`                                 |
| `parseQdiv0Config`               | function | **Deprecated in: pending** — use `parseProfileConfig`. Parses one file's JSON into a config, ignoring unknown fields and wrong-typed values; undefined when unparsable. `parseQdiv0Config(text)` |
| `resolveRecommendedDefaultModel` | function | Resolves `defaultModel`: `auto` needs the router; `off` or absent recommends nothing. `resolveRecommendedDefaultModel(config, options)`                                                          |
| `resolveRouterConfig`            | function | Merges the config's `router` section over `DEFAULT_ROUTER_CONFIG`, validating every field. `resolveRouterConfig(config?)`                                                                        |

### `src/core/stream-idle-guard.ts`

Streaming idle guard — the wedge fix for a gateway that opens a 200 SSE response and then never emits a byte. It rides the forwarded `fetch`, resets a timer on every chunk and aborts the response when the idle window elapses, with wording pi-ai retries.

| Export                           | Kind     | Description                                                                                                                         |
| -------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_STREAM_IDLE_TIMEOUT_MS` | const    | Default inactivity window (90 s): a healthy stream never gaps this long.                                                            |
| `STREAM_IDLE_TIMEOUT_MS_SUFFIX`  | const    | Env family suffix of the idle window, per profile (`<envPrefix>_STREAM_IDLE_TIMEOUT_MS`).                                           |
| `streamIdleAbortMessage`         | function | The error every idle abort produces; carries `timed out` so pi-ai retries instead of wedging. `streamIdleAbortMessage(): string`    |
| `streamIdleTimeoutEnvName`       | function | The documented env override name for the active profile's idle window. `streamIdleTimeoutEnvName(): string`                         |
| `withStreamIdleGuard`            | function | Wraps an api's fetch so body silence past the window fails as a retryable timeout; 0 disables. `withStreamIdleGuard(api, options?)` |

### `src/core/feedback-types.ts`

Feedback-sidecar naming — the send receipts of the provider's report endpoint. The send flow itself is provider territory; the debug report joins these receipts, so the file name resolves through the profile.

| Export             | Kind     | Description                                                                                                      |
| ------------------ | -------- | ---------------------------------------------------------------------------------------------------------------- |
| `FEEDBACK_SIDECAR` | const    | Sidecar base name for feedback-send receipts (`feedback-sends`).                                                 |
| `feedbackFile`     | function | The sidecar file name for the active provider (`<sidecarPrefix>-feedback-sends.jsonl`). `feedbackFile(): string` |

### `src/core/text-cap.ts`

Small shared text utilities for the GPU tools. It caps remote text incorporated into a tool result on a UTF-8 boundary so a half character is never left behind.

| Export                  | Kind     | Description                                                                                                     |
| ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------- |
| `MAX_REMOTE_TEXT_BYTES` | const    | Default cap for remote text incorporated into a tool result (8 KiB).                                            |
| `capText`               | function | Caps text at `maxBytes` on a UTF-8 boundary and appends a total-size marker. `capText(text, maxBytes?): string` |

### `src/core/usage.ts`

`<provider>-usage` — slash command: provider token usage merged with the documented quota limits. It reads `GET /v1/usage` with the same personal API key used for chat; the quota table arrives injected at registration, so the core ships no row of its own.

| Export                    | Kind           | Description                                                                                                                              |
| ------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `MAX_USAGE_WINDOW_DAYS`   | const          | Widest window `/v1/usage` accepts: 90 inclusive days (400 beyond).                                                                       |
| `USAGE_PATH`              | const          | The gateway's usage endpoint path, API-key authed (`/usage`).                                                                            |
| `USAGE_TIMEOUT_MS`        | const          | Request timeout for the usage endpoint (10 s).                                                                                           |
| `buildGpuUsageSection`    | function       | Dedicated GPU section for the usage command: endpoints and optional CLI balance and jobs. `buildGpuUsageSection(endpoints?, gpuStatus?)` |
| `buildStaticUsageMessage` | function       | Static quota table shown when no API key resolves; rendered from the injected quotas only. `buildStaticUsageMessage(quotas, now?)`       |
| `buildUsageMessage`       | function       | Renders the fetched usage report as a credits-first message. `buildUsageMessage(report, options)`                                        |
| `currentMonthWindow`      | function       | Default window: the current UTC month, so usage lines up with the monthly caps. `currentMonthWindow(now?): UsageWindow`                  |
| `fetchUsageReport`        | async function | `GET /v1/usage` for one window; never throws, failures return `{ ok: false }`. `fetchUsageReport(options): Promise<FetchUsageResult>`    |
| `formatCount`             | function       | Locale-independent thousands separator for request counts, truncated. `formatCount(n: number): string`                                   |
| `formatTokens`            | function       | Compacts token counts to K, M or B notation. `formatTokens(n: number): string`                                                           |
| `formatUsageError`        | function       | Maps an endpoint or transport failure to an actionable, status-specific message. `formatUsageError(error: UsageFetchError): string`      |
| `parseUsageArgs`          | function       | Parses the optional `<provider>-usage [days]` argument into a window, help or invalid result. `parseUsageArgs(tokens, now?)`             |
| `registerUsageCommand`    | function       | Registers the `<provider>-usage` slash command on pi with injected quotas and transport. `registerUsageCommand(pi, options?)`            |
| `rollingWindow`           | function       | Rolling window of `days` inclusive days ending today (UTC), clamped to 1–90. `rollingWindow(days, now?): UsageWindow`                    |
| `usageLine`               | function       | Renders the usage line on demand from the active profile, keeping the package root importable. `usageLine(): string`                     |

### `src/core/images.ts`

Provider image generation API — custom API id, model definitions and a ProviderImages implementation talking to the provider's OpenAI-compatible image endpoints. The custom id lets pi's model registry route generateImages calls through this implementation.

| Export          | Kind      | Description                                                                                                                  |
| --------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `NAN_IMAGE_API` | re-export | Re-export alias of `imageApiId()`: the provider's custom image API id (e.g. `acme-images`) pi routes generateImages through. |

### `src/core/auto-router.ts`

`<provider>/auto` — the decision router virtual model. Registers the virtual model under the active profile's provider id, routing every turn to a physical chat model chosen by ONE System One decision; credit-free by default.

| Export                      | Kind           | Description                                                                                                                                                                                                                                                    |
| --------------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `registerProfileAutoRouter` | async function | **Since: pending** — Registers the `<id>/auto` virtual model under the active profile's provider id and returns the resolved config. `registerProfileAutoRouter(pi, deps?): Promise<ResolvedRouterConfig \| undefined>`                                        |
| `registerQdiv0AutoRouter`   | async function | **Deprecated in: pending** — use `registerProfileAutoRouter`. Registers the `<id>/auto` virtual model under the active profile's provider id and returns the resolved config. `registerQdiv0AutoRouter(pi, deps?): Promise<ResolvedRouterConfig \| undefined>` |

### `src/core/platform-features.ts`

Platform features: server-side tools and paranoid mode. Both are off by default and resolved per request from env gates and the config file's `platform` section, then injected on the request path through `onPayload` hooks and stream headers.

| Export                        | Kind     | Description                                                                                                                                                                                              |
| ----------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appendPlatformTools`         | function | Appends the enabled gateway tools to an outgoing payload, de-duplicated by type and database. `appendPlatformTools(payload, config)`                                                                     |
| `appendStagedAttachments`     | function | Drains staged document attachments into the last user message as gateway `file` parts. `appendStagedAttachments(payload)`                                                                                |
| `resolveParanoidHeaders`      | function | The `x-paranoid` headers from env or config file; `undefined` means off, unrecognised values ignored. `resolveParanoidHeaders(env?)`                                                                     |
| `resolvePlatformToolConfig`   | function | Resolves the platform tools the environment asks for; an empty array is the default (off). `resolvePlatformToolConfig(env?)`                                                                             |
| `withProfilePlatformFeatures` | function | **Since: pending** — Wraps an api so every request carries the enabled platform tools and paranoid headers. `withProfilePlatformFeatures(api): ProviderStreams`                                          |
| `withQdiv0PlatformFeatures`   | function | **Deprecated in: pending** — use `withProfilePlatformFeatures`. Wraps an api so every request carries the enabled platform tools and paranoid headers. `withQdiv0PlatformFeatures(api): ProviderStreams` |

### `src/core/zip.ts`

Minimal deterministic ZIP writer (store method, no compression) behind `/<id>-debug --emit`. Sorted entries, fixed 1980 timestamps and `node:buffer` only keep the archive byte-identical from the same inputs and readable by any unzip tool.

| Export      | Kind     | Description                                                                                                                               |
| ----------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `crc32`     | function | CRC-32 (IEEE 802.3) checksum, as required by the ZIP container. `crc32(data: Uint8Array): number`                                         |
| `createZip` | function | Builds a store-method zip from the given entries, sorted by name so output never depends on insertion order. `createZip(entries): Buffer` |

### `src/core/value-utils.ts`

Value helpers shared by more than one module. It is a dependency-free leaf module, so importing it can never create a cycle.

| Export            | Kind     | Description                                                                                                                             |
| ----------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `formatThousands` | function | Locale-independent thousands separators for an integer; the caller owns the rounding. `formatThousands(value: number): string`          |
| `isObject`        | function | Non-null object guard: arrays and class instances pass, primitives do not. `isObject(value: unknown): value is Record<string, unknown>` |

### `src/core/pi-web-host.ts`

PI WEB host detection for this package. Detection uses the host's documented `PI_WEB_SESSION=1` marker, because the daemon's throwing virtual-model stubs are not observable inside the extension factory.

| Export        | Kind     | Description                                                                              |
| ------------- | -------- | ---------------------------------------------------------------------------------------- |
| `isPiWebHost` | function | Whether the current process runs under a PI WEB session daemon. `isPiWebHost(): boolean` |

## API pi namespace

Published as `pi-provider-core/pi` (22 names): the pi coding-agent adapters.

### `src/core/gate.ts`

GPU-tools gate: the provider's settings command persists `gpuTools` in the profile settings file, and the resolved `GPU_TOOLS` name (primary) or the legacy alias `GPU_MCP` overrides it for one session. Default enabled; hiding applies on the next extension load or `/reload`, the same contract as media tools.

| Export             | Kind           | Description                                                                                                                   |
| ------------------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GPU_MCP_SUFFIX`   | const          | Legacy env suffix for the GPU-tools gate; the profile resolves it into the family's env name.                                 |
| `GPU_TOOLS_SUFFIX` | const          | Primary env suffix for the GPU-tools gate; the profile resolves it into the family's env name.                                |
| `gpuToolsEnabled`  | async function | Whether GPU tools are on this session: env override, else the persisted `gpuTools` toggle, defaulting on. `gpuToolsEnabled()` |
| `gpuToolsEnvNames` | function       | The profile-resolved env names the GPU-tools gate reads, primary first and legacy alias second. `gpuToolsEnvNames()`          |

### `src/core/menu-command.ts`

Parametric menu command — the host-agnostic half of the settings surface: a provider declares a menu by its name, a description and only its own options, and everything a menu needs is derived from that table. The framework owns its own `<command>-menu.json` state file, the prefix dispatch and read-modify-write persistence with parse-failure protection.

| Export            | Kind           | Description                                                                                                                                  |
| ----------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineMenu`      | function       | Validate a menu declaration (a name, a description, unique options) and return it for registration. `defineMenu(spec)`                       |
| `menuCompletions` | function       | Completion items for a menu: the control words plus one per option, filtered by the argument prefix. `menuCompletions(menu, argumentPrefix)` |
| `menuFileName`    | function       | The menu's own state file name, `<name>-menu.json`. `menuFileName(menu)`                                                                     |
| `menuHelp`        | function       | The `help` render: the usage line plus the option list with each option's accepted values. `menuHelp(menu)`                                  |
| `menuLine`        | function       | The usage line for a menu: status, the `<option> <value>` setter and help. `menuLine(menu)`                                                  |
| `menuStatus`      | function       | The status render: header, each option's effective value, config path and env overrides. `menuStatus(menu, persisted, path?, exists?)`       |
| `resolveMenuFile` | function       | Resolve a menu's state file: workspace first, agent dir fallback; no outside-root symlinks. `resolveMenuFile(menu, workspaceRoot, agentDir)` |
| `runMenu`         | async function | Dispatch one menu argument: status/help render, or `<option> <value>` persisted through its own validation. `runMenu(menu, args, options?)`  |
| `setMenuValue`    | function       | Validate `key value` against the option table and persist it; never throws. `setMenuValue(menu, workspaceRoot, agentDir, key, value)`        |

### `src/core/media-gate.ts`

Media-surface gate — env plus persisted toggle, now gating the native media tools. Read live on every check so a mid-session env change applies without a restart.

| Export              | Kind           | Description                                                                                                        |
| ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `mediaToolsEnabled` | async function | Whether the media surface is enabled by gate: env, then the persisted toggle, defaulting on. `mediaToolsEnabled()` |

### `src/core/debug-command.ts`

The provider's debug command — deterministic, redacted evidence collection: parse, collect, write the redacted report locally, notify a preview. The shareable zip is written only with `--emit`, and `/v1/usage` is consulted only with `--window`.

| Export                 | Kind     | Description                                                                                                                                 |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `registerDebugCommand` | function | Register the debug command: local redacted report; `--emit` zips, `--report` sends feedback. `registerDebugCommand(pi, commandName, deps?)` |

### `src/core/command.ts`

`<provider>-gpu` — a human, deterministic command over the GPU CLI: status, capabilities, quote, approve, show, stop and download. The model keeps the judgment via the deferred GPU tools; this command is the only route that can write a spending approval record.

| Export               | Kind     | Description                                                                                                                              |
| -------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `registerGpuCommand` | function | Register `<provider>-gpu`: deterministic status/quote/approve/show/stop/download steps over the GPU CLI. `registerGpuCommand(pi, deps?)` |

### `src/core/shell-guard.ts`

`<provider>-settings` gpuShell block guard. When the persisted block is on, a `tool_call` hook rejects shell tool invocations of the GPU CLI so the model cannot bypass the GPU tool gate by running the CLI directly.

| Export                  | Kind     | Description                                                                                                                                                                                                                                            |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `registerGpuShellGuard` | function | Install the `tool_call` hook that blocks shell invocations of the GPU CLI while the gpuShell block is on. **Changed in: pending** — runs the decider prefilter first; no classifier keeps the existing behavior. `registerGpuShellGuard(pi, options?)` |

### `src/core/decider.ts` (pi adapter re-exports)

The pi hook adapters for the System One decider; every hook is a no-op when the catalog carries no `classifier` entry.

| Export                      | Kind     | Description                                                                                                                                                                |
| --------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evaluateDeciderToolPolicy` | function | **Since: pending** — Run one `tool_call` policy decision (block, allow, or escalate the gray band through `ui.confirm`). `evaluateDeciderToolPolicy(event, ctx, options?)` |
| `registerDeciderHooks`      | function | **Since: pending** — Register the `tool_call` prefilter and `session_before_compact` decider hooks on pi. `registerDeciderHooks(pi, options?): () => void`                 |

### `src/pi/menu-command.ts`

The pi coding-agent adapter for the parametric menu framework: `pi.registerCommand` plus `getArgumentCompletions` over the host-agnostic half in `src/core/menu-command.ts`. Everything the adapter knows about a menu is what the provider declared in its `MenuSpec`.

| Export                | Kind     | Description                                                                                                                             |
| --------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `registerMenuCommand` | function | Register a menu command with the framework's completions and dispatch; no-ops on other hosts. `registerMenuCommand(pi, menu, options?)` |

### `src/core/settings-command.ts`

`<provider>-settings` — slash command: view and toggle the gateway-side platform features (web search, vector-database retrieval, paranoid mode) and the admission mode, persisted in the profile's config file. It is a `MenuSpec` of the parametric menu framework; this module owns only the settings vocabulary and the config-file store.

| Export                    | Kind     | Description                                                                                                                             |
| ------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `registerSettingsCommand` | function | Register `<provider>-settings`: toggle platform features and admission mode in the config file. `registerSettingsCommand(pi, options?)` |

### `src/core/usage.ts`

`<provider>-usage` — slash command: provider token usage merged with the documented quota limits, read from the provider's `GET /v1/usage` with the same personal API key used for chat. The endpoint reports consumption, never caps; documented quotas are merged with the returned per-model totals.

| Export                 | Kind     | Description                                                                                                                           |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `registerUsageCommand` | function | Register `<provider>-usage`: token usage vs documented caps, window totals and time until reset. `registerUsageCommand(pi, options?)` |

## API pi-roam namespace

Published as `pi-provider-core/pi-roam` (71 names): the pi-roam plugin runtime.

### `src/pi-roam/audio.ts`

The pi-roam audio engine: a provider's two media calls — a transcription and a speech — parametric in everything that makes them one provider's own. Endpoint paths, model names, voice catalog, accepted formats, byte cap and attribution headers all arrive injected, so a second provider reuses the module with its data.

| Export                  | Kind           | Description                                                                                                                                 |
| ----------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUDIO_TIMEOUT_MS`      | const          | The transcription's default abort: a long clip needs a long call (120 s).                                                                   |
| `MAX_AUDIO_BYTES`       | const          | The largest audio upload any provider's transcription endpoint takes (25 MiB).                                                              |
| `SPEECH_SPEED_MAX`      | const          | Upper bound of the speech speed range the endpoints accept (4.0).                                                                           |
| `SPEECH_SPEED_MIN`      | const          | Lower bound of the speech speed range the endpoints accept (0.25).                                                                          |
| `defineRoamAudioEngine` | function       | Build the provider's audio engine — the `transcribe` and `speak` methods a `ModelProvider` answers. `defineRoamAudioEngine(config)`         |
| `isAudioContainer`      | function       | Whether bytes open with a recognised audio container: wav, mp3, ogg, flac, mp4, mkv or aiff/caf. `isAudioContainer(bytes)`                  |
| `knownVoice`            | function       | Whether a voice is one the injected catalog lists under any language. `knownVoice(config, voice)`                                           |
| `sniffSpeechMimeType`   | function       | Which speech container these bytes are by their opening bytes, falling back to `pcm`. `sniffSpeechMimeType(bytes)`                          |
| `speakAudio`            | async function | POST the speech endpoint with the injected model, validating voice, format and speed; answers bytes and container. `speakAudio(options)`    |
| `speechFileName`        | function       | The file name for a spoken text: `<tts>-<voice>-<hash><ext>`, so words never become a filename. `speechFileName(text, voice, format)`       |
| `transcribeAudio`       | async function | POST the transcription endpoint with the audio as multipart `file`; over-cap and unknown containers are refused. `transcribeAudio(options)` |

### `src/pi-roam/audio-tools.ts`

The worker audio tools: a provider's two code-mode tools over the injected engine configuration. `transcribe` reads an audio file of the session's machine; `speak` speaks text into the session's uploads folder — both close over nothing but the caller's source and the provider's configuration.

| Export           | Kind        | Description                                                                                                                                  |
| ---------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `AudioToolError` | error class | The exception a worker audio tool raises when the session works on no machine or the file is unreadable.                                     |
| `audioTools`     | function    | The `transcribe` and `speak` code-mode tools over the session's machine and the provider's configuration. `audioTools(source, config, host)` |

### `src/pi-roam/usage.ts`

Usage as a service: the `GET /v1/usage` read and the snapshot a pi-roam provider kind keeps per thing, provider-parametric. The endpoint path, abort timeout, window rule and quota table arrive injected, so a second provider reuses the module without inheriting a table that was never its own.

| Export                  | Kind           | Description                                                                                                                                 |
| ----------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `BY_MODEL_MAX`          | const          | The per-model breakdown's cap: the heaviest rows survive, the rest are folded by the reader.                                                |
| `DEFAULT_USAGE_DAYS`    | const          | The snapshot's window length in days when the caller names none (30).                                                                       |
| `MAX_USAGE_WINDOW_DAYS` | const          | The widest window the usage endpoint serves; wider requests are rejected with 400 (90 inclusive days).                                      |
| `USAGE_PATH`            | const          | The usage endpoint path this provider serves by default (`/usage`).                                                                         |
| `USAGE_TIMEOUT_MS`      | const          | The read's abort: the cold usage aggregation runs ~10 s, well past a plain request.                                                         |
| `fetchUsageReport`      | async function | GET the usage window with Bearer auth (`limit=1`); never throws — failures come back as `{ ok: false, error }`. `fetchUsageReport(options)` |
| `quotaRows`             | function       | The quota table rows a provider declared, with absent caps defaulted to 0, in declaration order. `quotaRows(table)`                         |
| `usageSnapshotFailure`  | function       | The snapshot of a read that did not land: `noKey` or `failed`, carrying the window it asked for. `usageSnapshotFailure(status, days, at)`   |
| `usageSnapshotOf`       | function       | The report as the snapshot the kind keeps: totals, credits and the heaviest per-model rows capped. `usageSnapshotOf(report, days, at)`      |
| `usageWindow`           | function       | The window ending today (UTC): `days` inclusive days, clamped to the 1..90 the endpoint serves. `usageWindow(days, now?)`                   |

### `src/pi-roam/theme.ts`

The inline-files widget's theme slot: every visual decision the widget makes arrives from the consumer through this object, and there is no palette here — a provider supplies its own brand. A value the consumer leaves out falls back to the neutral default.

| Export                 | Kind     | Description                                                                                                                           |
| ---------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `DEFAULT_WIDGET_THEME` | const    | The neutral default look — greys and the platform's own type scale; a provider overrides what its brand needs.                        |
| `widgetTheme`          | function | The consumer's theme over the neutral default: every field set wins, everything left out keeps the default. `widgetTheme(overrides?)` |

### `src/pi-roam/file-kinds.ts`

The inline-files widget's extension → kind registry: one table answers what an artifact path is, without a DOM. It is the single owner of two security-relevant answers — `svg`/`html` are `text` and never inline-render, and an unknown extension is `unknown`, never guessed.

| Export               | Kind     | Description                                                                                                              |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `EXTENSION_KINDS`    | const    | Extension (lower-case, without the dot) → kind: the single owner of the mapping every renderer reads.                    |
| `FILE_KINDS`         | const    | The eight artifact kinds the widget standard names, in display order.                                                    |
| `extensionOf`        | function | The last extension of a path (no dot, case preserved), or `""` when it has none. `extensionOf(path)`                     |
| `fileKindOf`         | function | The kind of a path read through its last extension; `unknown` when the extension is unlisted. `fileKindOf(path)`         |
| `isInlineRenderable` | function | Whether a path may be drawn inline: a raster picture or a media clip — never `svg` or `html`. `isInlineRenderable(path)` |
| `isTextKind`         | function | Whether a path's bytes are text, safe to preview as a bounded text block. `isTextKind(path)`                             |
| `kindOfPath`         | function | The kind of a path — the alias the widget's loaders call. `kindOfPath(path)`                                             |
| `mimeOfKind`         | function | The MIME type a kind renders as; `undefined` for the file-card kinds. `mimeOfKind(kind)`                                 |

### `src/pi-roam/load.ts`

The widget's per-kind loaders: a reply names files, the widget reads one from the conversation's machine through the Files contract and answers a renderer something it can draw. The 25 MiB cap is checked before any download, an object URL is created only for an ok response and revoked exactly once, and every global it reaches is injectable.

| Export                  | Kind           | Description                                                                                                                                |
| ----------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `MAX_WIDGET_BYTES`      | const          | The largest file an inline preview reads (25 MiB); past it the card says so.                                                               |
| `isOversizedWidgetFile` | function       | Whether an answer is the oversized verdict rather than a drawable file. `isOversizedWidgetFile(answer)`                                    |
| `loadWidgetFile`        | async function | Load a media item through the Files contract: object URL, filename, alt and size, or oversized. `loadWidgetFile(files, item, ctx, hooks?)` |
| `widgetFileName`        | function       | The base name of a path (either separator), for the player's label. `widgetFileName(path)`                                                 |

### `src/pi-roam/contract-blueprint.ts`

The model-provider kind contract blueprint: the backend-free half of a pi-roam provider kind, parametric in the provider's identity. Everything in the declaration is machinery except three strings and the provider's catalogue; the blueprint answers the declaration `plugin().thing(kindLabel, declaration)` takes.

| Export                        | Kind     | Description                                                                                                                             |
| ----------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `MODEL_PROVIDER_METHODS`      | const    | The methods the kind's `ModelProvider` interface asks a server to implement: setConnection, refreshUsage, transcribe, speak.            |
| `MODEL_PROVIDER_VALUES`       | const    | The per-thing values the server facet serves, in declaration order: credential, connection, api, promptCache, usage, refresh.           |
| `defineModelProviderContract` | function | Build the kind contract for one identity: declaration, indexed value specs and schema builders. `defineModelProviderContract(identity)` |

### `src/pi-roam/contract-schemas.ts`

The data schemas a pi-roam provider kind declares: the connection patch a Manage form sends, and the usage snapshot the kind keeps per thing. Both are built in the pi-roam `obj/str/oneOf` grammar and both are parametric in the provider identity; nothing here names a provider.

| Export                | Kind           | Description                                                                                                                         |
| --------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `connectionPatch`     | async function | The connection patch schema: optional fields where an absent field stays and a `null` clears it. `connectionPatch()`                |
| `usageSnapshotSchema` | async function | The snapshot schema the kind keeps per thing; `status`, `at` and `days` always, the rest with an `ok` read. `usageSnapshotSchema()` |

### `src/pi-roam/server-facet.ts`

The server facet machinery: the shape every pi-roam model provider's server facet is, parametric in the provider's identity and its declared catalogue. It owns the guards, the auth read, the contract member values, the catalogue rows and the facet assembly the host's `thingServer` serves.

| Export                  | Kind           | Description                                                                                                                                  |
| ----------------------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `authorizeRequest`      | async function | One request's auth from the stored key, zeroed after the call; refused without one. `authorizeRequest({ thing, row, ctx, secrets })`         |
| `connectionPatchGuard`  | function       | Refuse a connection patch that breaks the TLS rule or names an unknown API; answers the reason or `undefined`. `connectionPatchGuard(patch)` |
| `defineRoamServerFacet` | function       | Assemble the server facet input for one contract and register its shape with the host. `defineRoamServerFacet(definition, contract, host)`   |
| `hasCredentialKey`      | function       | Whether a stored credential row holds a key. `hasCredentialKey(row)`                                                                         |
| `modelRowsConstant`     | function       | The `models` list value: every model once, no page behind (`moreAfter: false`). `modelRowsConstant(rows)`                                    |
| `modelsRefreshedAtOf`   | function       | The contract member's `modelsRefreshedAt` value for a stored stamp and the sign-in state. `modelsRefreshedAtOf(stamp, signedIn)`             |
| `providerInfo`          | function       | The contract member's `info` value: identity, sign-in state and the listed catalogue. `providerInfo(identity, signedIn)`                     |
| `sortedModelRows`       | function       | The model rows of one catalogue: by name then id, each model once, one frozen array. `sortedModelRows(catalogue, identity?)`                 |

### `src/pi-roam/images.ts`

The pi-roam typed images counterpart: a provider's image generation through pi-ai's `ProviderImages` contract, parametric in the provider's own canvas envelope. A provider declares its output-size envelope — rule text, aspect-ratio table, side grid and allowed ratio range — and this module turns it into the three services a worker's image facet needs.

| Export                    | Kind     | Description                                                                                                                                  |
| ------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `imageSizeForAspectRatio` | function | Resolve an `aspectRatio` (e.g. `16:9`) through the injected table, or throw naming the options. `imageSizeForAspectRatio(value, config)`     |
| `imageSizeRule`           | function | The rule text an injected envelope reports; a config carries it verbatim in every size failure. `imageSizeRule(config)`                      |
| `injectableImageConfig`   | function | Complete a provider's injected envelope into a full size config: the rule text derives from the limits. `injectableImageConfig(config)`      |
| `resolveImageSize`        | function | Pick the outgoing `size`: `options.size` over `aspectRatio` over `metadata.size`, each validated. `resolveImageSize(requestOptions, config)` |
| `sniffImageMimeType`      | function | Sniff the MIME type from a base64 image by its magic bytes (PNG, JPEG, WebP); falls back to `image/png`. `sniffImageMimeType(base64)`        |
| `validateImageSize`       | function | Validate a size string against the injected envelope (`auto` allowed), throwing with the rule it broke. `validateImageSize(value, config)`   |
| `defineProviderImages`    | function | Build the `ProviderImages` implementation for the provider's generation and edit endpoints; never throws. `defineProviderImages(options)`    |

### `src/pi-roam/plugin-kit.ts`

The provider-definition wire-up: one `ProviderDefinition` + its profile become the plugin names a pi-roam provider declares. The definition is validated at wire-up time — a broken definition fails where it is built, not at first request — and the kit carries the definition as the single integration surface.

| Export                     | Kind           | Description                                                                                                                                |
| -------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `defineRoamProviderPlugin` | function       | Wire a provider definition into a pi-roam plugin kit: validate, activate, name facets. `defineRoamProviderPlugin(profile, definition)`     |
| `roamPluginMaker`          | async function | Resolve pi-roam's real `plugin()` maker lazily, so a host-free tree imports `./pi-roam` without touching the peer. `roamPluginMaker(name)` |

### `src/pi-roam/catalog-tooling.ts`

Catalog tooling: the snapshot+overrides generator and validator a pi-roam provider runs so a model catalog update is a data PR. The overrides table is the one hand-maintained source; this module turns it into the emitted snapshot and validates either side.

| Export               | Kind     | Description                                                                                                                                  |
| -------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `applyOverrides`     | function | Fold an overrides table over a snapshot: declared fields replace one-for-one, unknown fields refused. `applyOverrides(snapshot, overrides)`  |
| `deriveTwins`        | function | Copy a base entry's capability fields onto its twin, so a derived entry can never drift from its base. `deriveTwins(overrides, twinBases)`   |
| `generateCatalog`    | function | Emit the snapshot source text: byte-stable for the same input, refused when the catalog would not validate. `generateCatalog(input)`         |
| `parseCatalogSource` | function | Read an emitted snapshot source back into entries, without importing the module. `parseCatalogSource(source, name?)`                         |
| `validateCatalog`    | function | Answer every catalog problem at once: missing field, orphan override, no provenance, dup id. `validateCatalog(snapshot, overrides, options)` |

### `src/pi-roam/files-in.ts`

The markdown walk that finds the files a reply names: it walks the token stream of the reply, keeps the order each path first appears and answers one entry per path with the kind the registry gives it. Nothing a renderer could not safely open survives the walk — remote URLs, `data:`/`javascript:` sources and control characters are dropped, never repaired.

| Export    | Kind           | Description                                                                                                                        |
| --------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `filesIn` | async function | The markdown's local files in first-appearance order: image tokens and code spans the registry knows. `filesIn(markdown, parser?)` |

### `src/pi-roam/widget-contract.ts`

The widget's page anchor, lazily: the door `./pi-roam` exports so importing the namespace resolves no `react` and no `@earendil-works/*` at module evaluation. The `AnswerFoot` contribution itself lives in `answer-foot.tsx`.

| Export           | Kind           | Description                                                                                                                           |
| ---------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `loadAnswerFoot` | async function | Resolve the widget's React `AnswerFoot` contribution inside the call, so evaluating `./pi-roam` never names react. `loadAnswerFoot()` |

### `src/pi-roam/widget-gallery.ts`

The inline-files widget's React entry point, lazily: this module keeps the structural types and the one async door, so importing the namespace resolves no React at module evaluation and a consumer that never draws a file never loads the renderer.

| Export              | Kind           | Description                                                                                                                          |
| ------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `loadWidgetGallery` | async function | Resolve the widget's renderers inside the call: `FileCard`, `FileCardMedia`, `renderFile` and `WidgetGallery`. `loadWidgetGallery()` |

### `src/pi-roam/prompt-section.ts`

The widget's agent-facing prompt section: a reply draws its artifacts from the paths it names, so the agent has to know the convention. The section teaches exactly the rules the detection module enforces and the cap the loader applies, and it is provider-parametric.

| Export                | Kind     | Description                                                                                                                            |
| --------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `widgetPromptSection` | function | The artifact-naming convention as a worker prompt section, built per call from the consumer's options. `widgetPromptSection(options?)` |

### `src/pi-roam/worker-facet.ts`

The worker facet machinery: what a pi-roam provider's worker facet declares — the request code its models ride, the prompt sections it teaches the agent, the harness part that carries them — over its own definition. Nothing here knows a provider: the words, tools and APIs are the caller's, the composition is the core's.

| Export                  | Kind     | Description                                                                                                                                 |
| ----------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `requestComposition`    | function | The defense chain over one streaming api, mounted with `sinkMode: "none"` — a worker has no agent dir. `requestComposition(api, options?)`  |
| `workerHarnessPart`     | function | Answer the harness part from a facet's declarations: prompt sections, tools and the one-line description. `workerHarnessPart(declarations)` |
| `defineRoamWorkerFacet` | function | The worker facet input for one definition: its `<plugin>.worker` name plus the harness-part facet. `defineRoamWorkerFacet(definition)`      |

## Repository workflow

```bash
bun run check         # bun test + coverage gate + bun check (typecheck)
bun fmt               # formatter before committing
bun run build         # emit dist/ (JS + .d.ts) for publication
bun run check-latest  # pinned @earendil-works/* devDeps vs registry latest
```

Tests never touch the network (`test/network-guard.ts`) nor the developer's
real agent dir (`test/agent-dir-isolation.ts`).

### Two-speed testing (opt-in pre-push hook)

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

### Golden snapshot + bench CI

The hot path is pinned by a golden-output snapshot: `bench/snapshot.json` is
the committed baseline and `bun run bench:check` (POSIX sh wrapper over
`tools/snapshot-diff.sh`) re-runs `bench/snapshot.ts` and compares the result
byte-for-byte against it — an exit 1 prints a bounded unified diff of the
drift, an exit 2 means the snapshot run itself failed. The comparison lives in
its own workflow, `.github/workflows/bench.yml` (PR + dispatch, strict), on
purpose: the default gate must not pay the snapshot cost. After any
intentional change to the hot path, regenerate the baseline
(`bun bench/snapshot.ts > bench/snapshot.json`), verify the diff explains
exactly the intended change, and commit it with the change.

### Release freshness (soft guard)

```bash
bun run check-latest           # pinned sdk deps vs registry latest
bun run check-latest --report  # the issue-ready verification block
```

Exit 0 = the pinned `@earendil-works/*` devDependencies are still the
registry's `latest`; 1 = an update exists; 2 = registry error (a failure is
never reported as "fresh").

### Provider release notices

After a release the publish workflow drafts one release notice per host
surface and posts it to the consumer repos listed in
`skills/pi-parity-sync/references/PROVIDER_REPOS.md` (planned rows skipped).
The notice announces THIS package's npm release — title
`pi-provider-core <version> release — <repo>`, dedup marker keyed to the core
version — verifies the pi sdk line it was built against (`check-latest`
block), and the adoption checklist tells the consumer to bump
`pi-provider-core`, never the pi sdk pins. It is deduplicated by a body
marker, resumable after a failed post, and failing closed when the
`FAMILY_TOKEN` repository secret is missing. The drafted items
and the poster contract live in
`skills/pi-parity-sync/references/NOTICE_FORMAT.md` and
`.github/PARITY_NOTICES.md`.

## Version policy (identical to the providers')

MAJOR and MINOR match the pi release line this release is verified against;
PATCH is this package's own cadence. pi 1.12.0 verified → `1.12.0`. The npm
`peerDependencies` range stays independent and wider.

Every PR that changes the released surface (`src/`) leaves exactly ONE
changeset fragment under `.changesets/` (`bun run changeset --type …`) and
never touches the `package.json` version; `bun run release` consumes the
fragments, stamps `CHANGELOG.md` and bumps. A PR that only changes docs that
never reach the tarball carries no fragment.

## README discipline

`README.md` and `test/public-surface.snapshot.json` are the two halves of the
public-API contract and move in the same commit:

1. **Trigger** — any export added/renamed/removed, any documented signature,
   option, default, env family, sidecar, capability id or command name, and
   any new seam a provider must call, edits this file in the same commit.
2. **Version citation** — the changed row carries the release that ships it,
   using the markers of the [API reference](#api-reference) table: `Since`,
   `Changed in`, `Deprecated in` (the row is kept, never deleted), `Removed in`
   (with a migration note).
3. **Gate** — `bun test test/readme-api-surface.test.ts` fails when a snapshot
   export is not backticked here; refresh the snapshot deliberately with
   `PI_CORE_UPDATE_SNAPSHOT=1 bun test test/public-surface.test.ts`, review the
   diff (a removal is breaking), then `bun run check` and `bun fmt`.

The full rule lives in `AGENTS.md` under "README discipline".

## Layout

```text
src/core/       host-agnostic machinery (the engine)
src/pi/         pi coding-agent adapters (commands, tools wiring)
src/pi-roam/    pi-roam adapters (worker composition, server facets)
skills/         the internal skills that run this repo (see below)
```

## Skills (the method of work, in-repo)

- `skills/pi-parity-sync/SKILL.md` — after each pi release, run the parity
  pass (resolve from npm → tarball diff → probe trigger → gate → three
  proposal lists) and **report to the provider repos** so they adopt.
- `skills/api-facts-ledger/SKILL.md` — the ledger of consumed APIs, modified
  behavior, bugs needing workarounds; pruned each release when upstream
  removes the need.
- `skills/decider-recommend/SKILL.md` — the shipped recommendation skill: a
  thin codemode `models.classify()` call over the catalog's `classifier` model
  (no configuration beyond `defaultTools: ["+codemode"]`).

Read them before touching `src/core/`.

## License

MIT — see [LICENSE](LICENSE).
