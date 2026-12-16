#!/usr/bin/env bash
# Prints the update feed (Tauri updater "static JSON") of one release on stdout.
#
#   make-update-feed.sh <version> <archive-url> <signature-file> <notes-file> <pub-date>
#
# The Mac app is built for Apple silicon and Intel as one bundle, so both targets point at the
# same archive. Refuses an empty signature: a feed without a real signature must never be served.
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "usage: $0 <version> <archive-url> <signature-file> <notes-file> <pub-date>" >&2
  exit 2
fi
version="${1#v}"; url="$2"; sigfile="$3"; notes="$4"; date="$5"

[ -s "$sigfile" ] || { echo "error: the signature file '$sigfile' is missing or empty" >&2; exit 1; }
case "$url" in https://*) ;; *) echo "error: the archive URL must be https" >&2; exit 1 ;; esac
command -v jq >/dev/null || { echo "error: jq is required" >&2; exit 1; }

signature=$(tr -d '\n' < "$sigfile")
jq -n --arg version "$version" --arg url "$url" --arg signature "$signature" \
  --rawfile notes "$notes" --arg date "$date" '
  { version: $version, notes: $notes, pub_date: $date,
    platforms: {
      "darwin-aarch64": { signature: $signature, url: $url },
      "darwin-x86_64":  { signature: $signature, url: $url }
    } }'
