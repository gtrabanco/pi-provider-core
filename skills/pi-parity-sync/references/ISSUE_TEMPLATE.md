# Provider parity issue template (neutral, self-contained)

Fill the placeholders and post one issue per consumer repo after a core
release. The issue talks about **pi** and **that repo** only — never about
`pi-provider-core`, its exports, or any internal module path. A
reader who has never heard of the shared core must find every line true and
actionable.

Rules behind the template:

- **pi API names, not core exports** — tag the adoption items with the
  upstream surface the repo adopts (a compat key, an ExtensionAPI method, a
  pi-roam facet), not with the core module that implements it.
- **Explicit, fresh version verification** — the issue states HOW each
  version was verified to still be `latest` at posting time, with the exact
  npm commands AND their outputs (publish time, dist-tags). Versions are
  re-verified in the same session the issue is posted — never copied from a
  previous report or from memory. The check is also a soft guard the repo
  itself can run (a version pinned in its `package.json` scripts).
- **Symptom-phrased workarounds** — "pi now normalizes X, so the local
  rewrite of Y is no longer needed". The repo finds its own file with
  ripgrep; naming our file would leak internals AND go stale here.
- **Independent checklist** — every step runs inside that repo with its own
  commands and gate.
- **Wire note** — explicitly "no request-payload changes" unless the parity
  pass measured one; providers' users ask this first.
- **Sign-off** — the AI line in the repo's conversation language (family
  rule).

---

````markdown
## pi-provider-core <CORE.X.Y.Z> release — updates for <repo>

Verified against pi <X.Y> (the sdk line this release was built for).

**Verified latest at posting** (<date, UTC>):

```text
$ npm view @earendil-works/pi-ai dist-tags.latest version time.modified
-> latest=<X.Y.Z> time.modified=<YYYY-MM-DDTHH:MM:SSZ>
$ npm view @earendil-works/pi-coding-agent dist-tags.latest version time.modified
-> latest=<X.Y.Z> time.modified=<...>
$ npm view @earendil-works/pi-roam dist-tags.latest version time.modified
-> latest=<X.Y.Z> time.modified=<...>
```
````

<One line on what the core release ships. The sdk versions in the block are
the pi line the core release was verified against — the consumer does not
bump them; it bumps the core package. If a named sdk version is NOT what the
registry returns (E404 or a different latest), the registryNote says so
explicitly right here — the report fixes itself to the registry's answer,
never to a claim.>

### Adopt now

1. <pi-surface> — <what it enables for THIS repo's models/users>.
   How to adopt: <compat key on the catalog entries / registered hook / setting>.
   Measurement gate: <probe needed? ask filed? adopted upstream — cite the pi
   issue/PR>.
2. ...

### Adopt later

- <item> — waiting on <measured quota approval / provider docs / pi release
  note>. Re-evaluate next release.

### Not applicable

- <item> — <one-line reason, so the next reader does not re-derive it>.

### Workarounds likely obsolete (verify before deleting)

- <symptom>: pi-ai now <behavior>; this repo's <symptom description> should
  be covered upstream. Verify with <the local test that pins it>, then delete.

### Adoption checklist

- [ ] re-run the verification block above right before applying (a newer release may have landed in the meantime)
- [ ] bump `pi-provider-core` to <CORE.X.Y.Z> in devDependencies (the pi sdk pins this core was verified against are listed above — no direct bump needed)
- [ ] `bun install` then the repo's gate (`bun test` + typecheck) with `src/` untouched
- [ ] measured probes only with approved quota budget (default: none)
- [ ] changeset fragment for the released surface
- [ ] version decision: pi MINOR → repo MINOR, else PATCH (per repo policy)

### Wire behavior

<No request payloads change in this migration. | Field X changes because ...>

_Issued by <repo>'s parity automation._
_Automatically written using AI_

```

---

## Worked example (short)

See the pi 1.12 sample in the skill that wrote this template: three adopt-now
items, two symptom-phrased workaround removals, the independent checklist and
the wire note. Reproduce the shape, not the numbers.
```
