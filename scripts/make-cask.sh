#!/usr/bin/env bash
# Prints the Homebrew cask of a Pewit release (for the tap repository, docs/RELEASING.md).
#
#   scripts/make-cask.sh 1.0.0-beta.1 > Casks/pewit.rb
#   scripts/make-cask.sh 1.0.0-beta.1 path/to/Pewit_1.0.0-beta.1_aarch64.dmg.sha256 > Casks/pewit.rb
#
# Without a second argument the SHA-256 file is read from the GitHub Release.
set -euo pipefail

REPO="${PEWIT_REPO:-irfanfaiz25/pewit}"
version="${1:-}"
version="${version#v}"
case "$version" in
  [0-9]*.[0-9]*.[0-9]*) ;;
  *) echo "usage: make-cask.sh X.Y.Z[-beta.N] [sha256-file]" >&2; exit 1 ;;
esac

file="Pewit_${version}_aarch64.dmg"
if [ -n "${2:-}" ]; then
  line="$(cat "$2")"
else
  line="$(curl -fsSL "https://github.com/$REPO/releases/download/v$version/$file.sha256")"
fi
sha="${line%% *}"
case "$sha" in
  *[!0-9a-f]* | "") echo "could not read a SHA-256 for $file" >&2; exit 1 ;;
esac
[ "${#sha}" -eq 64 ] || { echo "the SHA-256 for $file has the wrong length" >&2; exit 1; }

cat <<CASK
cask "pewit" do
  version "$version"
  sha256 "$sha"

  url "https://github.com/$REPO/releases/download/v#{version}/Pewit_#{version}_aarch64.dmg"
  name "Pewit"
  desc "Quiet companion in the notch: todos, notes, docs, reminders and a screen reader"
  homepage "https://github.com/$REPO"

  depends_on arch: :arm64
  depends_on macos: ">= :sonoma"

  app "Pewit.app"

  # Pewit is not signed with an Apple Developer ID yet (D-050): without this macOS blocks the first
  # launch. The checksum above is what proves the download is the release.
  postflight do
    system_command "/usr/bin/xattr",
                   args: ["-dr", "com.apple.quarantine", "#{appdir}/Pewit.app"]
  end

  # "brew uninstall --zap" also removes the data and the caches (not your docs folder).
  zap trash: [
    "~/Library/Application Support/app.pewit.desktop",
    "~/Library/Caches/app.pewit.desktop",
    "~/Library/Preferences/app.pewit.desktop.plist",
    "~/Library/WebKit/app.pewit.desktop",
  ]
end
CASK
