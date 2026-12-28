---
name: pi-parity-sync
description: Re-verify pi-provider-core against a new pi/pi-ai release, port novelties into the core, and report to the provider repos (pi-nan-provider, pi-qdiv0-unlimited, pi-roam-nan-provider, pi-roam-qdiv0-provider — list grows) so they adopt on their next release. Use when a pi release lands, when bumping the pinned sdk devDeps, or when asked to sync providers with the core.
---

# pi parity sync (one pass per pi release, both directions)

This package is the single focus of bugs for the provider family. A pi release
is absorbed here once; the provider packages adopt through their own release.
The pass has two halves and both must land in the same session.

Two rules bound everything:

- **npm is the version authority, the web is the narrative.** A version read
  from a changelog is a claim; the registry answer is the fact. `E404` on the
  named version means verify which release actually exists.
- **The gate decides, the diff explains.** The tarball diff says where to look;
  only `bun test` + `bun run typecheck` with the new pins, `src/` untouched,
  proves the tree works. A gate that needs a `src/` edit is a finding.

## Half 1 — core parity (in this repo)

1. **Resolve the release — in the session that will report it.**

   ```bash
   bun run check-latest          # soft guard: pinned vs registry latest
   npm view @earendil-works/pi-ai dist-tags.latest version time.modified
   npm view @earendil-works/pi-coding-agent dist-tags.latest version time.modified
   npm view @earendil-works/pi-roam dist-tags.latest version time.modified
   cat package.json | rg '"@earendil-works'
   ```

   `bun run check-latest` is the repo's soft guard (exit 0 fresh, 1 update
   available, 2 registry error — never "looks same" on failure). Its
   `--report` mode prints the verification block the issue embeds verbatim:
   dist-tags + `time.modified` per package, so a reader can re-run the exact
   commands and either confirm or discover a newer release. Record: old
   pins, new pins, whether the owner's claimed version exists, and the
   registry's `time.modified` for each — a release verified yesterday may
   not be latest today, so the report's verification always runs in the
   session that posts the issue.

2. **Tarball diff on the consumed surface.** `npm pack` both versions into a
   `mktemp -d` scratch dir, extract, and `cmp` every file in
   `skills/pi-parity-sync/references/CONSUMED_SURFACE.md`. The list moves only
   in the PR that makes `src/` consume something new.

3. **Probe trigger.** The live mid-conversation probe fires only when pi-ai
   `utils/transcript.js` or `api/openai-completions.js` changed. If either
   differs, re-read the mechanism first (resolveTranscript collapsing, tool
   mode, getCompat per-model override) and only then propose the battery —
   **permission-gated** on the maintainer's quota, with an approximate token
   cost. Byte-identical ⇒ say "no probe", spend nothing.

4. **New compat keys sweep.** `rg -n "supports[A-Z]"
<extracted>/dist/providers/compat-schema.js` and read the OpenAI-completions
   request build. Each new key is a capability question for the providers
   (measured adoption with provenance, never a guess).

5. **Empirical gate.** Bump the `devDependencies` (`bun install`), then
   `bun test && bun run typecheck` **without touching `src/`**. Record pass
   count and wall time. Revert if it was only a verification.

6. **Breaking changes.** One line each: "applies / does not apply, because…".
   Surfaces `src/` never touches are still recorded — the next reader will ask.

7. **Version decision.** The strict semver, pi-aligned scheme (owner decision
   inherited from pi-nan-provider): a pi MINOR moves this package's MINOR; a
   pi PATCH that broke nothing is an internal PATCH. `bun run release` is the
   only command that moves the version; changesets carry one fragment per
   released-surface PR.

8. **Adopt-now list (the "port novelties" step).** Each item names the
   workaround it removes or the file it lands in:
   - a new pi API that replaces something this core emulates — adopt and
     delete the workaround in the same PR (the guard wrapper order never
     changes silently; pinned by `test/defense-chain.test.ts`);
   - new pi-ai compat keys a provider could adopt (→ measured probe or filed
     ask);
   - new pi-coding-agent ExtensionAPI surfaces (tools/commands/settings) —
     land the adapter in `src/pi/` first, providers opt in via capabilities.

9. **Record.** Tarball findings and gate numbers go in the unit doc / PR; the
   dated compat bullet goes into `AGENTS.md`.

## Half 2 — report to the provider repos (adoption spreads)

Run **after** the core release lands. The target list lives in
`references/PROVIDER_REPOS.md` (add a repo there by default when the family
grows — e.g. `pi-roam-qdiv0-provider`).

**The report is a core release note, provider-facing.** A downstream issue
announces the `pi-provider-core` release (its npm version, the pi line it was
verified against) and what THAT repo should adopt from it — the core package
bump plus the pi-API-named items — in the language of the pi ecosystem alone.
It must NOT mention module paths (`src/`, `scripts/`), any TypeScript file
name, or this repository: the reader consumes the published core package, and
the message stays true and useful either way (see
`references/ISSUE_TEMPLATE.md` for the exact shape).

1. For each repo, check its pinned `pi-provider-core` dependency (its
   package.json + `npm view`).
2. Open one release issue per repo, generated from
   `references/ISSUE_TEMPLATE.md`, stating:
   - the pi-provider-core release announced (its npm version) and the pi line
     the release was verified against (versions, dates);
   - the "adopt now" items that concern that repo, phrased with the pi API
     names (compat keys, ExtensionAPI surfaces, pi-roam facets) — never a
     module path or a TypeScript file name;
   - the workarounds that this release made unnecessary, described by SYMPTOM
     ("the core now normalizes X, so the replay rewrite of Y is no longer
     needed") with the repo-local verification step — never a file path in
     this core;
   - an adoption checklist the repo executes independently (bump
     `pi-provider-core` → gate with `src/` untouched → measured-probe only
     with approved budget → changeset → pi-aligned version decision);
   - the wire-behavior note: explicitly "no wire payload changes" unless the
     parity pass measured otherwise.
3. **Sign every forge text.** Append the AI-assistance sign-off line in the
   conversation language of that repo (family rule; root AGENTS.md).
   The publish workflow posts the notice automatically from the item file
   documented in `references/NOTICE_FORMAT.md` (dedup by marker, planned repos
   skipped, `FAMILY_TOKEN` fails closed when absent); a manual pass reuses the
   same renderer so the bodies stay identical.
4. Record the report per repo in the session log; an issue opened without its
   log row is not a record.

## Exit checklist

- Release numbers from npm, re-verified in the posting session; E404 or a
  different `latest` called out on the issue itself.
- Every issue carries the verification command block with real outputs
  (dist-tags + time.modified) — a reader can re-run it and get the same
  answer or discover a newer release.
- Every consumed-surface file SAME or explained in one line.
- Probe decision explicit; quota spent never silently.
- The gate ran with no `src/` edit; numbers recorded.
- "Adopt now / adopt later / not applicable" lists exist, not applicable is
  not silent.
- Every provider repo got its report; every report got its sign-off and log row.
