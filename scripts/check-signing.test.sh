#!/usr/bin/env bash
# Tests scripts/check-signing.sh on a Mac, without an Apple account: an unsigned and an ad-hoc
# signed app must both FAIL, and a missing path must be refused. Run: bash scripts/check-signing.test.sh
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0
ok() { pass=$((pass + 1)); printf '  ok  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1" >&2; exit 1; }

# A tiny app: a shell script as the executable, so it can be signed ad hoc.
app="$WORK/Pewit.app"
mkdir -p "$app/Contents/MacOS"
printf '#!/bin/sh\nexit 0\n' > "$app/Contents/MacOS/pewit"
chmod +x "$app/Contents/MacOS/pewit"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>pewit</string>
<key>CFBundleIdentifier</key><string>app.pewit.test</string>
<key>CFBundlePackageType</key><string>APPL</string>
</dict></plist>
PLIST

# 1. Not signed at all: fails and says why.
if out="$(bash "$HERE/check-signing.sh" "$app" 2>&1)"; then bad "an unsigned app passed"; fi
printf '%s' "$out" | grep -q "FAIL  not signed with a Developer ID" || bad "no clear reason for an unsigned app"
ok "an unsigned app fails"

# 2. Signed ad hoc (what a development build is): valid signature, but still not a release.
codesign --force --deep -s - "$app" >/dev/null 2>&1
if out="$(bash "$HERE/check-signing.sh" "$app" 2>&1)"; then bad "an ad-hoc signed app passed"; fi
printf '%s' "$out" | grep -q "ok    the signature is valid" || bad "the valid ad-hoc signature was not noticed"
printf '%s' "$out" | grep -q "FAIL  not signed with a Developer ID" || bad "ad-hoc was taken for a Developer ID"
printf '%s' "$out" | grep -q "FAIL  no stapled" || bad "a missing ticket was not noticed"
ok "an ad-hoc signed app fails on the Developer ID, the team and the ticket"

# 3. A path that does not exist is a usage error, not a pass.
if bash "$HERE/check-signing.sh" "$WORK/nothing.app" >/dev/null 2>&1; then bad "a missing path passed"; fi
if bash "$HERE/check-signing.sh" >/dev/null 2>&1; then bad "no argument passed"; fi
ok "refuses a missing path and no argument"

# 4. A DMG without Pewit.app in it is refused, and nothing stays mounted.
mkdir "$WORK/empty"
hdiutil create -quiet -srcfolder "$WORK/empty" -volname X -format UDZO "$WORK/empty.dmg"
if bash "$HERE/check-signing.sh" "$WORK/empty.dmg" >/dev/null 2>&1; then bad "a DMG without the app passed"; fi
mount | grep -q "$WORK" && bad "a disk image was left mounted"
ok "refuses a DMG without the app, leaves nothing mounted"

printf '%s checks passed\n' "$pass"
