#!/usr/bin/env bash
# Installs (or updates, or removes) Pewit from its GitHub Releases. See docs/RELEASING.md.
#
#   curl -fsSL https://raw.githubusercontent.com/irfanfaiz25/pewit/main/scripts/install.sh | bash
#   ... | bash -s -- --version 1.0.0-beta.1      # a given version (a beta, for example)
#   ... | bash -s -- --uninstall                 # remove the app (your data stays)
#
# What it does: finds the version, downloads the DMG and its SHA-256 file over HTTPS, refuses to go
# on when the checksum differs, copies Pewit.app to /Applications (or --dir), and opens it. A file
# downloaded with curl is not quarantined, so macOS does not show the "unidentified developer"
# warning for it. Pewit is not signed with an Apple Developer ID yet (D-050).
set -euo pipefail

REPO="${PEWIT_REPO:-irfanfaiz25/pewit}"
BUNDLE_ID="app.pewit.desktop"
# Where the release files are; the tests point it at a local folder.
DOWNLOAD_BASE="${PEWIT_DOWNLOAD_BASE:-https://github.com/$REPO/releases/download}"
VERSION="${PEWIT_VERSION:-}"
INSTALL_DIR="${PEWIT_INSTALL_DIR:-/Applications}"
OPEN_AFTER=1
UNINSTALL=0

say() { printf '%s\n' "$*"; }
fail() { printf 'Pewit install: %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'USAGE'
Usage: install.sh [--version X.Y.Z[-beta.N]] [--dir FOLDER] [--no-open] [--uninstall]

  --version   install this version (default: the latest stable release, or the newest beta
              while there is no stable release yet)
  --dir       install in this folder (default: /Applications)
  --no-open   do not open Pewit afterwards
  --uninstall remove Pewit.app from the folder; your data is left alone
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) [ $# -ge 2 ] || fail "--version needs a value"; VERSION="${2#v}"; shift 2 ;;
    --dir) [ $# -ge 2 ] || fail "--dir needs a value"; INSTALL_DIR="$2"; shift 2 ;;
    --no-open) OPEN_AFTER=0; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h | --help) usage; exit 0 ;;
    *) usage >&2; fail "unknown option: $1" ;;
  esac
done

[ "$(uname -s)" = "Darwin" ] || fail "Pewit is a macOS app."

quit_running() {
  if pgrep -x pewit >/dev/null 2>&1; then
    say "Quitting the running Pewit..."
    osascript -e "tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1 || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      pgrep -x pewit >/dev/null 2>&1 || return 0
      sleep 0.5
    done
    fail "Pewit is still running; quit it and run this again."
  fi
}

if [ "$UNINSTALL" -eq 1 ]; then
  [ -d "$INSTALL_DIR/Pewit.app" ] || fail "no Pewit.app in $INSTALL_DIR"
  quit_running
  rm -rf "$INSTALL_DIR/Pewit.app"
  say "Removed $INSTALL_DIR/Pewit.app. Your data in ~/Library/Application Support/$BUNDLE_ID and your docs folder were not touched."
  exit 0
fi

[ "$(uname -m)" = "arm64" ] || fail "this release is for Apple silicon (arm64) Macs only."
major="$(sw_vers -productVersion | cut -d. -f1)"
[ "$major" -ge 14 ] || fail "Pewit needs macOS 14 (Sonoma) or later; this Mac has $(sw_vers -productVersion)."

# The version: the latest stable release; when there is none, the newest release of any kind.
resolve_version() {
  local url tag
  if url="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest" 2>/dev/null)"; then
    tag="${url##*/}"
    case "$tag" in v[0-9]*) printf '%s' "${tag#v}"; return 0 ;; esac
  fi
  tag="$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=5" 2>/dev/null \
    | grep -m1 '"tag_name"' | sed -E 's/.*"tag_name" *: *"v?([^"]+)".*/\1/')" || true
  [ -n "$tag" ] || fail "could not find a release of $REPO (is the repository public?)."
  printf '%s' "$tag"
}

[ -n "$VERSION" ] || VERSION="$(resolve_version)"
case "$VERSION" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) fail "that does not look like a version: $VERSION" ;;
esac
say "Installing Pewit $VERSION..."

FILE="Pewit_${VERSION}_aarch64.dmg"
WORK="$(mktemp -d)"
MOUNT="$WORK/mount"
cleanup() {
  hdiutil detach "$MOUNT" -quiet -force >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

if [ -t 2 ]; then progress="--progress-bar"; else progress="-sS"; fi
curl -fL "$progress" -o "$WORK/$FILE" "$DOWNLOAD_BASE/v$VERSION/$FILE" || fail "could not download $FILE (does version $VERSION exist?)."
curl -fsSL -o "$WORK/$FILE.sha256" "$DOWNLOAD_BASE/v$VERSION/$FILE.sha256" || fail "could not download the checksum of $FILE."
(cd "$WORK" && shasum -a 256 -c "$FILE.sha256" >/dev/null 2>&1) || fail "the checksum of $FILE does not match. Nothing was installed."
say "Checksum ok."

mkdir -p "$MOUNT"
hdiutil attach -nobrowse -readonly -quiet -mountpoint "$MOUNT" "$WORK/$FILE" || fail "could not open the disk image."
[ -d "$MOUNT/Pewit.app" ] || fail "Pewit.app is not in the disk image."

mkdir -p "$INSTALL_DIR" 2>/dev/null || true
[ -w "$INSTALL_DIR" ] || fail "$INSTALL_DIR is not writable. Run again with --dir \"\$HOME/Applications\"."
quit_running
rm -rf "$INSTALL_DIR/Pewit.app"
ditto "$MOUNT/Pewit.app" "$INSTALL_DIR/Pewit.app"
say "Installed $INSTALL_DIR/Pewit.app"

if [ "$OPEN_AFTER" -eq 1 ]; then
  open "$INSTALL_DIR/Pewit.app"
  say "Pewit is open. Press Control+Option+Space from any app."
fi
