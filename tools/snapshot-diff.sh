#!/bin/sh
# snapshot-diff — re-run the golden hot-path snapshot and compare it
# byte-for-byte against the committed baseline (bench/snapshot.json).
#
# The comparator bench/snapshot.ts cites in its header (issue #26, P2): the
# snapshot is the mechanical proof that a hot-path optimization or a build
# change altered no observable output. A single byte of drift is a failure.
#
# Usage: sh tools/snapshot-diff.sh [baseline]
#   baseline defaults to bench/snapshot.json (any alternative path is for
#   drift probes, e.g. a deliberately mutated copy in a test).
#
# Exit codes: 0 identical, 1 drifted (diff printed to stderr), 2 snapshot run
# itself failed.

set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
baseline=${1:-"$root/bench/snapshot.json"}

if [ ! -f "$baseline" ]; then
  echo "snapshot-diff: baseline not found: $baseline" >&2
  exit 2
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/snapshot-diff.XXXXXX")
trap 'rm -rf "$work"' EXIT

current="$work/current.json"
if ! bun run "$root/bench/snapshot.ts" "$current" >/dev/null; then
  echo "snapshot-diff: bench/snapshot.ts failed" >&2
  exit 2
fi

if cmp -s "$baseline" "$current"; then
  echo "snapshot: identical to $baseline ($(wc -c <"$current" | tr -d ' ') bytes)"
  exit 0
fi

# One readable window of the unified diff: the file is ~2.7 MB, so the whole
# diff would drown the terminal and the CI log.
full="$work/full.diff"
diff -u "$baseline" "$current" >"$full" 2>/dev/null || true

echo "snapshot: differs from $baseline" >&2
echo "snapshot: first 60 lines of the unified diff (baseline -> current):" >&2
head -n 60 "$full" >&2
echo "snapshot: $(grep -c '^[-+][^-+]' "$full" || true) diff lines in total" >&2
exit 1
