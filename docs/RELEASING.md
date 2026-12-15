# Releasing

How a version of Pewit gets a number, a tag and a GitHub Release. The decisions behind it are
D-048 (license, name, two tracks) and D-049 (versioning).

## Version numbers

[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`.

- `PATCH`: fixes only. `MINOR`: new features that keep working data and settings. `MAJOR`: a
  change that needs the person to do something (a data format that cannot be read back, a removed
  feature).
- The app has **one** version. It lives in three files that must agree: `apps/desktop/package.json`,
  `apps/desktop/src-tauri/tauri.conf.json` and `apps/desktop/src-tauri/Cargo.toml`
  (`src/lib/version.test.ts` fails if they differ). The root `package.json` is private and stays `0.0.0`.
- Before the first release the number stays `0.1.0` and every change lands under `## [Unreleased]`
  in `CHANGELOG.md`.
- The beta is `1.0.0-beta.1`, `1.0.0-beta.2` and so on; the release candidate, if one is needed, is
  `1.0.0-rc.1`; the release is `1.0.0`. After that `1.0.1`, `1.1.0`, and so on.
- The data folder has its own format version (the migrations, append-only, rule 12). A new migration
  is at least a `MINOR`; one that cannot be undone by installing the older app is a `MAJOR`.

## Git tags and GitHub Releases

- A release is a tag `vX.Y.Z` (or `vX.Y.Z-beta.N`) on a commit of `main`. Never tag a branch.
- A beta or release candidate is published as a **pre-release** on GitHub, so it does not become
  "latest". The stable release is marked latest.
- Every GitHub Release has: the notes (the matching `CHANGELOG.md` section, copied), the signed and
  notarized `Pewit_X.Y.Z_aarch64.dmg` (and the Intel one when there is one) and its SHA-256, and,
  for the updater, the signed update bundle with `latest.json`.
- The updater feed reads only the stable releases. Beta testers install the beta DMG by hand.

## Steps for a release

1. All planned work is merged and `main` is green (CI, Native, Audit).
2. Open a PR `chore(release): vX.Y.Z` that sets the version in the three files, runs `cargo update -p
pewit` if needed, and turns `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD`
   (a new empty `Unreleased` above it). Merge it.
3. Tag the merge commit: `git tag -a vX.Y.Z -m "Pewit X.Y.Z"` and `git push origin vX.Y.Z`.
4. The `Release` workflow (`.github/workflows/release.yml`) starts on the tag: it checks that the tag is on
   `main` and equals the app version, runs the tests, builds the DMG, writes its SHA-256 and creates a
   **draft** GitHub Release (a pre-release for a tag with `-`). Read the notes, then publish it. It can
   also be started by hand for an existing tag.
5. Smoke test the downloaded DMG on a clean Mac (`TESTING.md`, release checklist).

## Install by command

Two ways to install without a browser, both reading the GitHub Release (D-055):

- **`scripts/install.sh`**, run with `curl ... | bash` from the raw file on `main`. It finds the latest stable
  release (or the newest beta while there is none), downloads the DMG and its `.sha256`, refuses a wrong
  checksum, copies the app, and can update (run again), pick a version (`--version`) or remove the app
  (`--uninstall`). It is tested by `bash scripts/install.test.sh` (a fake release, no network).
- **A Homebrew tap**, the repository `irfanfaiz25/homebrew-pewit` with one file, `Casks/pewit.rb`.
  After a release is published, make the new cask and push it:
  `scripts/make-cask.sh X.Y.Z > Casks/pewit.rb` (it reads the `.sha256` of the release), commit, push.
  Until the workflow can do that with a token, this is a manual step of the release.

Both need the repository, and so the releases, to be public.

## Signing

Until there is an Apple Developer account the DMG is **unsigned**: on first open macOS shows a warning, and the person
confirms with right click, Open (or System Settings, Privacy and Security, Open Anyway). The
Screen Recording permission is tied to the code signature (KI-026), so with unsigned builds it may
be asked again after an update. The workflow signs and notarizes by itself once these repository
secrets exist: `APPLE_CERTIFICATE` (the Developer ID certificate, base64), `APPLE_CERTIFICATE_PASSWORD`,
`APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID`.
The updater needs its own key pair (Tauri's, not Apple's) and is added with the first signed release.

## Two tracks

- **Direct (first):** the open source repository, the DMG on GitHub Releases, the updater.
- **Mac App Store (a later, separate project):** it needs the notch layer rewritten without private
  API and the App Sandbox adopted (D-011, D-048). If it happens it gets its own plan and, probably,
  its own version line; the direct track does not wait for it.
