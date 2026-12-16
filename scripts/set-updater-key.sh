#!/usr/bin/env bash
# Writes the PUBLIC updater key into the app (apps/desktop/src-tauri/updater.pub).
#
#   scripts/set-updater-key.sh ~/.ssh/pewit-updater.key.pub
#
# Generate the pair yourself first (docs/RELEASING.md, "Updater key"). Pass only the .pub file.
# This script refuses anything that is not a minisign public key, so a private key cannot end up
# in the repository by mistake.
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: $0 <path-to-public-key-file>" >&2; exit 2; }
file="$1"
[ -f "$file" ] || { echo "error: $file not found" >&2; exit 1; }
text=$(tr -d '\n' < "$file")
# The file is the base64 of "untrusted comment: minisign public key: ...".
if ! printf '%s' "$text" | base64 -d 2>/dev/null | head -c 40 | grep -q "minisign public key"; then
  echo "error: this is not a Pewit/Tauri public key (it must be the .pub file)." >&2
  exit 1
fi
printf '%s\n' "$text" > "$(cd "$(dirname "$0")/.." && pwd)/apps/desktop/src-tauri/updater.pub"
echo "Public key written. Commit apps/desktop/src-tauri/updater.pub."
