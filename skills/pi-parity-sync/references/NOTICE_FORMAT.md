# Parity notice — the drafted items and the poster

`ISSUE_TEMPLATE.md` is the shape of a provider notice. This file is how the
publish workflow instantiates it: what the drafting pass writes, what the
renderer produces, and what the poster does with it.

## The item file (written by the parity pass, not by CI)

The parity pass settles the adoption content in the PR. Its machine face is
`.github/parity-notice-items.json` (JSON; every list may be empty):

```jsonc
{
  "summary": "one line on what the pi release is about",
  "verificationBlock": "the `bun run check-latest --report` output verbatim",
  "adoptNow": [
    {
      "surface": "the pi API name (compat key, ExtensionAPI method, facet)",
      "what": "what it enables for THIS repo's models/users",
      "how": "the compat key / hook / setting to change",
      "measurement": "no probe needed | probe needed? ask filed? adopted upstream"
    }
  ],
  "adoptLater": [{ "item": "…", "waitingOn": "…" }],
  "notApplicable": [{ "item": "…", "reason": "…" }],
  "workaroundsObsolete": [
    { "symptom": "…", "behavior": "…", "verifyWith": "the local test that pins it" }
  ],
  "wireBehavior": "No request payloads change in this migration.",
  "registryNote": "only when the registry disagrees with the named version",
  "signOff": "the repo's conversation-language AI line (defaults to English)"
}
```

CI never writes adoption items and never calls a model: absent the item file
the rendered notice carries the verification block and the adoption checklist
only.

## The rendered notice (`scripts/parity-notice.ts`)

- One body per **host surface** (`pi coding-agent`, `pi-roam`), identical
  within a surface, addressed to one repo.
- The neutral-text rule is enforced at render time: a core package name, a
  module path or a `scripts/` path in any field throws instead of shipping.
- Every body opens with
  `<!-- parity-dedup: <repo>:<pi-version>:<host-surface> -->` — the marker the
  poster keys on.
- An empty verification block is called out in the body, never rendered blank.

The artifact (`parity-notice.json`) is `{ piVersion, verifiedAt, rows[] }`
with `{ repo, surface, planned, title, marker, body }` per row.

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
