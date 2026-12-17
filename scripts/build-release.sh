#!/usr/bin/env bash
# Builds a release on this Mac the way the Release workflow does (docs/RELEASING.md, "On your own Mac"):
# the DMG with its SHA-256, and the signed update archive (`.app.tar.gz` and `.sig`) the in-app updater reads.
#
#   scripts/build-release.sh [path-to-updater-private-key]
#
# Run it yourself in a terminal: it asks for the key's password and passes it to the build only. Neither the key
# nor the password is read by anything else, written anywhere or logged. It refuses to run unless the app's code
# (everything under apps/) is exactly that of the tag of its version, so what is built is what was released; docs and
# scripts may be newer than the tag, which is how this script runs for a tag that does not contain it yet.
set -euo pipefail

cd "$(dirname "$0")/.."
version=$(node -p "require('./apps/desktop/package.json').version")
tag="v$version"
key="${1:-$HOME/.ssh/pewit-updater.key}"

git rev-parse -q --verify "refs/tags/$tag" >/dev/null || { echo "error: there is no tag $tag" >&2; exit 1; }
git diff --quiet "$tag" HEAD -- apps pnpm-lock.yaml \
  || { echo "error: apps/ differs from the tag $tag (git checkout $tag, or main right after it)" >&2; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "error: the working tree is not clean" >&2; exit 1; }
[ -f "$key" ] || { echo "error: no key at $key" >&2; exit 1; }
head -c 24 apps/desktop/src-tauri/updater.pub | grep -q '^dW50cnVzdGVkIGNvbW1lbnQ6' \
  || { echo "error: apps/desktop/src-tauri/updater.pub is not a public key" >&2; exit 1; }

printf 'Password of the updater key: '
read -rs password
echo
# Tauri 2 reads the key from this variable; it takes the path of the key file or its content.
export TAURI_SIGNING_PRIVATE_KEY="$key"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$password"
# "-" is an ad-hoc signature: it seals the whole bundle. Without it a copy downloaded in a browser is
# "damaged and can't be opened" instead of the usual unidentified developer window.
export APPLE_SIGNING_IDENTITY=-

bundle=apps/desktop/src-tauri/target/release/bundle
rm -rf "$bundle/dmg" "$bundle/macos"
pnpm --filter desktop tauri build --bundles app,dmg --config '{"bundle":{"createUpdaterArtifacts":true}}'
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD password

archive=$(ls "$bundle"/macos/*.app.tar.gz)
mv "$archive" "$bundle/macos/Pewit-$version.app.tar.gz"
mv "$archive.sig" "$bundle/macos/Pewit-$version.app.tar.gz.sig"

dmg="$bundle/dmg/Pewit_${version}_aarch64.dmg"
mount=$(mktemp -d)
hdiutil attach -nobrowse -readonly -quiet -mountpoint "$mount" "$dmg"
trap 'hdiutil detach "$mount" -quiet -force' EXIT
codesign --verify --deep --strict "$mount/Pewit.app" || { echo "error: the app bundle is not sealed" >&2; exit 1; }
(cd "$bundle/dmg" && shasum -a 256 "$(basename "$dmg")" > "$(basename "$dmg").sha256")

echo
echo "Done. Files for the GitHub Release $tag:"
ls -1 "$dmg" "$dmg.sha256" "$bundle/macos/Pewit-$version.app.tar.gz" "$bundle/macos/Pewit-$version.app.tar.gz.sig"
