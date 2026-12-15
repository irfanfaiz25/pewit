#!/usr/bin/env bash
# Checks that a Pewit.app, or the Pewit.app inside a DMG, is what a release must be (D-056):
# signed with a Developer ID, with the hardened runtime, notarized by Apple and stapled.
#
#   scripts/check-signing.sh path/to/Pewit.app
#   scripts/check-signing.sh path/to/Pewit_1.0.0_aarch64.dmg
#
# Prints a line per check and exits 1 when any of them fails. Run by the release workflow after a
# signed build, and by hand on a downloaded release.
set -uo pipefail

target="${1:-}"
if [ -z "$target" ] || [ ! -e "$target" ]; then
  echo "usage: check-signing.sh <Pewit.app | Pewit_X.Y.Z_aarch64.dmg>" >&2
  exit 2
fi

failed=0
pass() { printf '  ok    %s\n' "$1"; }
miss() { printf '  FAIL  %s\n' "$1"; failed=1; }

mount_point=""
cleanup() { [ -z "$mount_point" ] || hdiutil detach "$mount_point" -quiet -force >/dev/null 2>&1; [ -z "$mount_point" ] || rm -rf "$mount_point"; }
trap cleanup EXIT

app="$target"
case "$target" in
  *.dmg)
    mount_point="$(mktemp -d)"
    hdiutil attach -nobrowse -readonly -quiet -mountpoint "$mount_point" "$target" || { echo "could not open $target" >&2; exit 2; }
    app="$mount_point/Pewit.app"
    [ -d "$app" ] || { echo "no Pewit.app in $target" >&2; exit 2; }
    ;;
esac

echo "Checking $target"

if codesign --verify --deep --strict "$app" >/dev/null 2>&1; then
  pass "the signature is valid and covers the whole bundle"
else
  miss "the signature is missing or broken (codesign --verify --deep --strict)"
fi

details="$(codesign -dvv "$app" 2>&1 || true)"
if printf '%s' "$details" | grep -q "Authority=Developer ID Application"; then
  pass "signed with a Developer ID Application certificate"
else
  miss "not signed with a Developer ID Application certificate"
fi
if printf '%s' "$details" | grep -E "flags=" | grep -q "runtime"; then
  pass "the hardened runtime is on"
else
  miss "the hardened runtime is off"
fi
if printf '%s' "$details" | grep -q "TeamIdentifier=" && ! printf '%s' "$details" | grep -q "TeamIdentifier=not set"; then
  pass "has a team identifier"
else
  miss "has no team identifier"
fi

if spctl --assess --type execute -vv "$app" 2>&1 | grep -q "source=Notarized Developer ID"; then
  pass "Gatekeeper accepts it as a notarized Developer ID app"
else
  miss "Gatekeeper does not accept it as a notarized Developer ID app (spctl --assess)"
fi

if xcrun stapler validate "$app" >/dev/null 2>&1; then
  pass "the notarization ticket is stapled (works offline)"
else
  miss "no stapled notarization ticket"
fi

if [ "$failed" -eq 0 ]; then
  echo "All checks passed."
else
  echo "Some checks failed." >&2
fi
exit "$failed"
