# mediaremote-adapter, vendored

Source of [ungive/mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) at commit
`9e9dcbe4f05e322a35e818c256b3e960c3a74f28`, BSD-3-Clause (`LICENSE`). Unmodified: only the files the build needs are here.

`src-tauri/build.rs` builds it with `clang` into `binaries/MediaRemoteAdapter.framework` and the small test client
`binaries/pewit-nowplaying-test-<target>`. Why it is used and what it may do: D-142 and D-143 in `docs/DECISIONS.md`,
"Now Playing helper" in `docs/SECURITY.md`.

To update: copy `LICENSE`, `bin`, `include` and `src` from the new commit, read the diff (it must have no network code),
change the commit above and run the music checks in `docs/TESTING.md`.
