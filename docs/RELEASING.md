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
4. The release workflow (Phase 9) builds, signs, notarizes and attaches the files to a draft
   GitHub Release. Read the notes, then publish it.
5. Smoke test the downloaded DMG on a clean Mac (`TESTING.md`, release checklist).

## Two tracks

- **Direct (first):** the open source repository, the DMG on GitHub Releases, the updater.
- **Mac App Store (later):** a variant of the same code, built with the App Sandbox and without the
  updater, under the same version number. It is only started after the feasibility check in D-048
  says the notch panel passes review; the direct track does not wait for it.
