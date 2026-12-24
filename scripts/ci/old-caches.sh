#!/usr/bin/env bash
# Prints the Actions caches nobody needs any more, one per line: id, size in MB, key (tab separated).
#
#   old-caches.sh <caches.json> <open-pull-requests.json>
#
# The files come from `gh cache list --json id,key,ref,createdAt,sizeInBytes` and `gh pr list --json number`.
# Old means: a cache of a pull request that is closed, or one with a newer cache of the same kind on the same branch.
# The kind is the key without the hashes at its end. The newest of every kind always stays.
set -euo pipefail
[ "$#" -eq 2 ] || { echo "usage: $0 <caches.json> <open-pull-requests.json>" >&2; exit 2; }

jq -r --slurpfile open "$2" '
  ($open[0] | map("refs/pull/\(.number)/merge")) as $live
  | def closed: (.ref | startswith("refs/pull/")) and (.ref as $r | $live | index($r) == null);
  (map(select(closed)))
  + (map(select(closed | not))
     | group_by([.ref, (.key | sub("(-[0-9a-f]{8,})+$"; ""))])
     | map(sort_by(.createdAt) | .[:-1]) | add // [])
  | .[] | [.id, (.sizeInBytes / 1048576 | floor), .key] | @tsv' "$1"
