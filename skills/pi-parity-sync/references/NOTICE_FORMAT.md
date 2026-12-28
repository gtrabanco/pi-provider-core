# Parity notice — the drafted items and the poster

`ISSUE_TEMPLATE.md` is the shape of a provider notice. This file is how the
publish workflow instantiates it: what the drafting pass writes, what the
renderer produces, and what the poster does with it.

## The item file (written by the parity pass, not by CI)

The parity pass settles the adoption content in the PR. Its machine face is
`.github/parity-notice-items.json` (JSON; every list may be empty):

```jsonc
{
  "summary": "one line on what the core release ships",
  "verificationBlock": "the `bun run check-latest --report` output verbatim",
  "adoptNow": [
    {
      "surface": "the pi API name (compat key, ExtensionAPI method, facet)",
      "what": "what it enables for THIS repo's models/users",
      "how": "the compat key / hook / setting to change",
      "measurement": "no probe needed | probe needed? ask filed? adopted upstream",
    },
  ],
  "adoptLater": [{ "item": "…", "waitingOn": "…" }],
  "notApplicable": [{ "item": "…", "reason": "…" }],
  "workaroundsObsolete": [
    {
      "symptom": "…",
      "behavior": "…",
      "verifyWith": "the local test that pins it",
    },
  ],
  "wireBehavior": "No request payloads change in this migration.",
  "registryNote": "only when the registry disagrees with the named version",
  "signOff": "the repo's conversation-language AI line (defaults to English)",
  "universalize": [
    {
      "item": "the pi surface that needs universalizing (e.g. one debug command)",
      "detail": "what the universal version gives every provider",
      "gate": "what must land before a repo can adopt it",
    },
  ],
}
```

CI never writes adoption items and never calls a model: absent the item file
the rendered notice carries the verification block and the adoption checklist
only.

## The rendered notice (`scripts/parity-notice.ts`)

- One body per **host surface** (`pi coding-agent`, `pi-roam`), identical
  within a surface, addressed to one repo.
- The neutral-text rule is enforced at render time: a module path, a
  `scripts/` path or any TypeScript file name in a field throws instead of
  shipping. The core package name is allowed — the notice IS the core's
  release note.
- With `--delivered-dir .changesets/delivered/<version>` the notice gains a
  `### What changed for you` section: the release's delivered fragments,
  grouped by changeset type, only the ones that affect the addressed repo's
  host surface (a fragment without `surface:` affects every surface). The
  fragment summaries travel verbatim — they are the release record already
  reviewed in the release PR. A release with no fragment for the surface says
  so instead of inventing content.
- Every body opens with
  `<!-- parity-dedup: <repo>:<core-version>:<host-surface> -->` — the marker the
  poster keys on (keyed to the core version: a re-run of the same release
  updates instead of duplicating).
- An empty verification block is called out in the body, never rendered blank.

The artifact (`parity-notice.json`) is `{ coreVersion, verifiedAt, rows[],
universalize[] }` with `{ repo, surface, planned, title, marker, body }` per
row and `{ item, detail, gate }` per universalize entry.

## Universalize rows (tracking issues in this repo)

An item the parity pass marks as **universalize** (a pi surface that every
provider needs, not a per-repo adoption) travels in the item file's
`universalize` list. It renders as its own notice section (same neutral-text
rule: pi surfaces only) and the poster additionally opens **one tracking
issue in this repo** per item — title `pi-provider-core <core-version>
universalize: <item>`, deduped by title (an open issue with the same title is updated, never
duplicated), with the default token (`GITHUB_TOKEN`) rather than
`FAMILY_TOKEN`: the provider PAT has `issues:write` on the provider repos
only and never opens issues here. A failed tracking post fails the run and
the next run opens only the missing one.

## The poster (`scripts/parity-poster.ts`)

- Reads the target list from `PROVIDER_REPOS.md` (repo, host surface, notes).
  A row whose notes start with `planned` is skipped with a warning.
- Lists the open `parity-monitor` issues of the repo: a marker-matched issue
  is **updated**, a missing one is **created** (never duplicated).
- Act with `FAMILY_TOKEN` (fine-grained PAT, `issues:write` on the provider
  repos, `metadata:read`), read from the environment and never printed. Absent,
  the job fails closed naming the secret.
- One row failing does not stop the others; the job exits non-zero when any
  row is missing, and the next run posts only the rows that did not land.
- The universalize tracking rows open in this repo (`--tracking-repo`,
  default `gtrabanco/pi-provider-core`) with the default token, deduped by
  title; they count toward the same resume report.
