# Provider parity notices (the poster)

The parity pass (skill `pi-parity-sync`, Half 2) ends by reporting to every
consumer repo. The publish workflow automates the mechanical part of that
report: after a release lands, it drafts one notice per host surface from the
items the PR settled and posts it where `PROVIDER_REPOS.md` says the repo
lives.

## Who gets notified

`PROVIDER_REPOS.md` is the authority: one row per consumer repo, with its
**host surface** (`pi coding-agent`, `pi-roam`, …) and notes. Rows whose notes
say `planned` are skipped with a warning — never posted. A new repo is one row;
nothing else changes.

The notice body is per **host surface**, not per repo: the two pi-host repos
receive the same text, and the pi-roam repo receives its own. The notice
announces this package's release (its npm version, dedup marker keyed to it)
and the pi line it was verified against; it never names a module path — it
talks about the published core package, the pi sdk line and the repo it is
addressed to.

## The secret

The poster acts with `FAMILY_TOKEN`: a fine-grained personal access token with
`issues: write` on each consumer repo and `metadata: read`, stored as a
repository secret. It is the only secret the publish workflow adds.

- Absent, the poster step refuses to run and the job fails with a message
  naming the missing secret. A release that cannot notify its consumers is a
  release that needs a human.
- The token is never printed: it is read from the environment by
  `scripts/parity-poster.ts` and never interpolated into a script body.
- Rotating it is one secret update here; nothing else in CI changes.

`scripts/parity-notice.ts` renders `skills/pi-parity-sync/references/ISSUE_TEMPLATE.md`
from an items file the parity pass writes (the PR's drafted notice). The
workflow reads the published core version and the release's pi line, renders
one row per repo, and attaches
the result as the `parity-notice` artifact. An items file that is absent
renders the bare template: the verification block and the adoption checklist
are still there, and no adoption item is invented in CI.

## Dedup and resume

Every rendered body opens with a marker:
`<!-- parity-dedup: <repo>:<pi-version>:<host-surface> -->`.

The poster lists the open `parity-monitor` issues of the target repo and
**updates** the one carrying the marker; it **creates** an issue only when no
marker-matched issue exists — a re-run never duplicates a notice.

A failed post fails the job. The remaining rows still post; the next run
carries the same marker, so the rows that already landed are updated in place
and only the missing ones are created — a resume that posts exactly the gap.

## Universalize tracking issues

Items marked **universalize** in the item file are not per-repo adoptions:
they are pi surfaces every provider will need. The notice lists them, and the
poster opens one tracking issue **in this repo** per item (title
`pi <version> parity — universalize: <item>`, deduped by title, default
`GITHUB_TOKEN` — never `FAMILY_TOKEN`, which has `issues:write` on the
provider repos only). A tracking post that fails fails the job and the next
run opens only the missing one.

## The delivered archive

Consumed fragments are not deleted silently: the stamp copies each consumed
fragment to `.changesets/delivered/<version>/` (the released version) before
deleting it from the pending tree. The archive is the immutable record of what
shipped in that version; `collectFragments` never reads it as pending, and a
split's breaking fragments (left on disk) are not archived until the release
that consumes them archives them.
