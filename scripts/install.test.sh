#!/usr/bin/env bash
# Tests scripts/install.sh on a Mac, with a tiny fake release in a temporary folder (no network).
# Run: bash scripts/install.test.sh
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
pass=0
ok() { pass=$((pass + 1)); printf '  ok  %s\n' "$1"; }
bad() { printf 'FAIL  %s\n' "$1" >&2; exit 1; }

VERSION="9.9.9-test.1"
FILE="Pewit_${VERSION}_aarch64.dmg"
REL="$WORK/site/v$VERSION"
mkdir -p "$REL" "$WORK/src/Pewit.app/Contents"
cat > "$WORK/src/Pewit.app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>$VERSION</string></dict></plist>
PLIST
hdiutil create -quiet -srcfolder "$WORK/src" -volname Pewit -format UDZO "$REL/$FILE"
(cd "$REL" && shasum -a 256 "$FILE" > "$FILE.sha256")

run() { PEWIT_DOWNLOAD_BASE="file://$WORK/site" bash "$HERE/install.sh" "$@"; }

# 1. A good install puts the app in the folder, with the version of the release.
run --version "$VERSION" --dir "$WORK/apps" --no-open >/dev/null
[ -d "$WORK/apps/Pewit.app" ] || bad "the app was not installed"
grep -q "$VERSION" "$WORK/apps/Pewit.app/Contents/Info.plist" || bad "wrong version installed"
ok "installs the app from a release"

# 2. A leading v is accepted, and installing again replaces the app.
echo old > "$WORK/apps/Pewit.app/marker"
run --version "v$VERSION" --dir "$WORK/apps" --no-open >/dev/null
[ ! -e "$WORK/apps/Pewit.app/marker" ] || bad "the old app was not replaced"
ok "replaces an installed app"

# 3. A checksum that does not match stops the install and leaves nothing behind.
rm -rf "$WORK/apps"
echo "0000000000000000000000000000000000000000000000000000000000000000  $FILE" > "$REL/$FILE.sha256"
if run --version "$VERSION" --dir "$WORK/apps" --no-open >/dev/null 2>&1; then bad "a wrong checksum was accepted"; fi
[ ! -e "$WORK/apps/Pewit.app" ] || bad "an app was installed despite the wrong checksum"
ok "refuses a wrong checksum"
(cd "$REL" && shasum -a 256 "$FILE" > "$FILE.sha256")

# 4. A version that does not exist fails, and so do a bad version and a bad option.
if run --version 0.0.1 --dir "$WORK/apps" --no-open >/dev/null 2>&1; then bad "a missing version was accepted"; fi
ok "fails for a version that does not exist"
if run --version "not-a-version" --dir "$WORK/apps" --no-open >/dev/null 2>&1; then bad "a bad version was accepted"; fi
ok "fails for text that is not a version"
if run --frobnicate >/dev/null 2>&1; then bad "an unknown option was accepted"; fi
ok "fails for an unknown option"

# 5. Uninstalling removes the app, and complains when there is none.
run --version "$VERSION" --dir "$WORK/apps" --no-open >/dev/null
run --uninstall --dir "$WORK/apps" >/dev/null
[ ! -e "$WORK/apps/Pewit.app" ] || bad "the app was not removed"
if run --uninstall --dir "$WORK/apps" >/dev/null 2>&1; then bad "uninstall of nothing was accepted"; fi
ok "uninstalls"

# 6. Nothing is left mounted.
if mount | grep -q "$WORK"; then bad "a disk image was left mounted"; fi
ok "leaves nothing mounted"

printf '%s checks passed\n' "$pass"
