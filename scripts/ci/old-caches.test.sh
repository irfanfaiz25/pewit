#!/usr/bin/env bash
# Tests for old-caches.sh (no network). Run: bash scripts/ci/old-caches.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; fail=1; fi; }

cat > "$tmp/caches.json" <<'J'
[
  {"id":1,"key":"v0-rust-macos-Darwin-arm64-5711143c-aaaaaaaa","ref":"refs/heads/main","createdAt":"2026-12-20T00:00:00Z","sizeInBytes":1048576},
  {"id":2,"key":"v0-rust-macos-Darwin-arm64-99999999-bbbbbbbb","ref":"refs/heads/main","createdAt":"2026-12-24T00:00:00Z","sizeInBytes":1048576},
  {"id":3,"key":"node-cache-Linux-x64-pnpm-24a4a5db435b","ref":"refs/heads/main","createdAt":"2026-12-23T00:00:00Z","sizeInBytes":1048576},
  {"id":4,"key":"node-cache-macOS-arm64-pnpm-24a4a5db435b","ref":"refs/heads/main","createdAt":"2026-12-22T00:00:00Z","sizeInBytes":1048576},
  {"id":5,"key":"node-cache-Linux-x64-pnpm-24a4a5db435b","ref":"refs/pull/7/merge","createdAt":"2026-12-22T00:00:00Z","sizeInBytes":1048576},
  {"id":6,"key":"node-cache-Linux-x64-pnpm-24a4a5db435b","ref":"refs/pull/8/merge","createdAt":"2026-12-22T00:00:00Z","sizeInBytes":2097152}
]
J
echo '[{"number":7}]' > "$tmp/open.json"; echo '[]' > "$tmp/none.json"
ids() { bash "$here/old-caches.sh" "$1" "$2" | cut -f1 | sort -n | tr '\n' ' '; }
check "an older one of a kind, and a closed pull request" "1 6 " "$(ids "$tmp/caches.json" "$tmp/open.json")"
check "no pull request is open" "1 5 6 " "$(ids "$tmp/caches.json" "$tmp/none.json")"
check "no caches" "" "$(ids "$tmp/none.json" "$tmp/none.json")"
bash "$here/old-caches.sh" >/dev/null 2>&1; check "missing arguments are refused" "2" "$?"
exit "$fail"
