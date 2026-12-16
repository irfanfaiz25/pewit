#!/usr/bin/env bash
# Tests for make-update-feed.sh. Run: bash scripts/make-update-feed.test.sh
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
printf 'SIGNATURE-BASE64\n' > "$tmp/sig"; printf '## Added\n- Check-ins\n' > "$tmp/notes"; : > "$tmp/empty"
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: expected '$2', got '$3'"; fail=1; fi; }

out=$("$here/make-update-feed.sh" v1.0.0-beta.4 https://example.com/Pewit.app.tar.gz "$tmp/sig" "$tmp/notes" 2026-12-16T10:00:00Z)
check "version loses the v" "1.0.0-beta.4" "$(echo "$out" | jq -r .version)"
check "signature has no newline" "SIGNATURE-BASE64" "$(echo "$out" | jq -r '.platforms["darwin-aarch64"].signature')"
check "both Macs get the archive" "https://example.com/Pewit.app.tar.gz" "$(echo "$out" | jq -r '.platforms["darwin-x86_64"].url')"
check "notes are kept" "yes" "$(echo "$out" | jq -r 'if (.notes | contains("Check-ins")) then "yes" else "no" end')"

"$here/make-update-feed.sh" 1.0.0 https://x/a "$tmp/empty" "$tmp/notes" d >/dev/null 2>&1
check "an empty signature is refused" "1" "$?"
"$here/make-update-feed.sh" 1.0.0 http://x/a "$tmp/sig" "$tmp/notes" d >/dev/null 2>&1
check "a plain http URL is refused" "1" "$?"
"$here/make-update-feed.sh" 1.0.0 >/dev/null 2>&1
check "missing arguments are refused" "2" "$?"
exit "$fail"
