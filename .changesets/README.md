# Changesets (lightweight)

One markdown fragment per PR that changes code. The version is NEVER bumped
in a PR; `bun run release` consumes the pending fragments, stamps
`CHANGELOG.md` and moves `package.json` per the AGENTS.md version policy:
MAJOR.MINOR follow the pi line (`x.y.0` of pi's MAJOR.MINOR, read from npm
authority), PATCH is the package's own cadence. `--mode auto` (default) lands
a split PATCH when the pi line did not move and a breaking backlog is pending
(consume the non-breaking fragments, leave the breaking ones for the next
pi-align); `manual-patch`, `pi-align`, `forced` and `republish` stay
explicit.

Consumed fragments are deleted from the pending list and their final copy is
archived under `.changesets/delivered/<version>/` by the stamp itself — the
delivered record stays with the release it shipped (and `collectFragments`
never reads the archive as pending).

The delivered archive is **append-only**: no housekeeping commit, stamp or
script ever deletes or rewrites a delivered version tree. Versions accumulate
under `.changesets/delivered/<version>/` forever; `1.12.0` lives there even
though it was once deleted by housekeeping and restored from git history.

Create one:

    bun run changeset --type fix --issue 123 --text "One sentence for the changelog."

Types: feature, fix, perf, refactor, docs, breaking.

## When NOT to leave a fragment

A fragment exists for the released package: `src/`, `scripts/` shipped in
`files` (`models.generated.ts`), catalog data, or the public docs a user
reads. Changes that never reach the npm tarball and change no runtime or
catalog behaviour — CI workflows, release tooling itself, editor config,
journal/log ledger updates — carry NO fragment and NO version bump; they are
just commits on the current line. The npm diff gate (`publish.yml`) is the
arbiter: if nothing the user consumes changed after `bun run release`, there
is no release yet, and the pending fragments simply wait for the next real
change.
