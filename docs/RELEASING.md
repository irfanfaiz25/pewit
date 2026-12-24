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
- Every GitHub Release has: the notes (the matching `CHANGELOG.md` section, copied; Pewit shows its `###` groups and `- ` lines in the update card, D-141, so keep each change one line that reads well by itself), the signed and
  notarized `Pewit_X.Y.Z_aarch64.dmg` (and the Intel one when there is one) and its SHA-256, and,
  for the updater, the signed update bundle with `latest.json`.
- The updater feed reads only the stable releases. Beta testers install the beta DMG by hand.

## Steps for a release

1. All planned work is merged and `main` is green (CI, Native, Audit).
2. Open a PR `chore(release): vX.Y.Z` that sets the version in the three files, runs `cargo update -p
pewit` if needed, and turns `## [Unreleased]` in `CHANGELOG.md` into `## [X.Y.Z] - YYYY-MM-DD`
   (a new empty `Unreleased` above it). Merge it.
   Wait for Native to be green on the merge commit: the release then does not repeat the Rust tests (D-145).
3. Tag the merge commit: `git tag -a vX.Y.Z -m "Pewit X.Y.Z"` and `git push origin vX.Y.Z`.
4. The `Release` workflow (`.github/workflows/release.yml`) starts on the tag: on Linux it checks that the
   tag is on `main` and equals the app version, and runs the page tests; on a Mac it runs the Rust tests (unless
   Native is green for exactly this commit), builds the DMG, writes its SHA-256 and creates a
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

**Until the Apple account exists** (the betas, D-050) the DMG is unsigned: on first open macOS shows a warning for a
file downloaded in a browser, and the person confirms with right click, Open (or System Settings, Privacy and
Security, Open Anyway). The install command and Homebrew do not show it. The Screen Recording permission is tied to
the code signature (KI-026), so with unsigned builds it may be asked again after an update.

**`1.0.0` is signed and notarized** (D-056). The `Release` workflow enforces it:

| Secrets       | Tag with a `-` (beta) | Tag without (stable) |
| ------------- | --------------------- | -------------------- |
| none          | builds unsigned       | **refused**          |
| all six       | signed and notarized  | signed and notarized |
| some, not all | **refused**           | **refused**          |

A signed build is checked by `scripts/check-signing.sh` (Developer ID, hardened runtime, Gatekeeper accepts it as
notarized, ticket stapled) before the release is made, and the release notes say whether it is signed. Run the
same script on a downloaded DMG: `scripts/check-signing.sh Pewit_X.Y.Z_aarch64.dmg`.

### Setting it up (the author, once)

1. **Enroll** in the Apple Developer Program as an individual (US$99 a year) at developer.apple.com/programs. The
   approval can take a few days, so do it about the second week of the beta.
2. **Certificate:** in Xcode, Settings, Accounts, Manage Certificates, add **Developer ID Application**
   (or create it at developer.apple.com, Certificates). In Keychain Access export it with its private key as a
   `.p12` file with a password.
3. **App-specific password** for notarization: appleid.apple.com, Sign-In and Security, App-Specific Passwords.
4. **Team ID:** developer.apple.com, Membership details.
5. **Repository secrets** (Settings, Secrets and variables, Actions), exactly these six names:

   | Secret                       | Value                                                                                       |
   | ---------------------------- | ------------------------------------------------------------------------------------------- |
   | `APPLE_CERTIFICATE`          | the `.p12` file as base64: `base64 -i cert.p12 \| pbcopy`                                   |
   | `APPLE_CERTIFICATE_PASSWORD` | the password of the `.p12`                                                                  |
   | `APPLE_SIGNING_IDENTITY`     | `Developer ID Application: Your Name (TEAMID)` (`security find-identity -v -p codesigning`) |
   | `APPLE_ID`                   | the Apple ID email                                                                          |
   | `APPLE_PASSWORD`             | the app-specific password                                                                   |
   | `APPLE_TEAM_ID`              | the Team ID                                                                                 |

6. **Try it on a beta:** push a tag such as `v1.0.0-beta.N`; the log must say "Apple signing is set up", the check
   step must pass, and the DMG must open on a clean Mac with no warning. Delete the `.p12` file from the Mac
   afterwards (keep it in a password manager).

## Updater key

The in-app updater (D-061) uses its own key pair (Tauri's minisign key, not Apple's). It works for betas and needs no
Apple account. **You** generate it; nobody else, and no tool of the project, ever reads the private key.

1. Generate the pair with a password: `pnpm --filter desktop tauri signer generate -w ~/.ssh/pewit-updater.key`
   (then `chmod 600 ~/.ssh/pewit-updater.key`). It writes the private key and `pewit-updater.key.pub`.
2. Keep the private key in a **password manager** (the real backup), with its password. `~/.ssh` is fine as a local copy.
   If it is lost, installed copies cannot take any update and must be reinstalled by hand. Never commit it.
3. Put the public key in the app: `bash scripts/set-updater-key.sh ~/.ssh/pewit-updater.key.pub`, then commit
   `apps/desktop/src-tauri/updater.pub`. Until then the build says "cannot update itself".
4. Add the repository secrets `TAURI_SIGNING_PRIVATE_KEY` (the content of the private key file) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
5. The first release with the key must already be installed by hand; later ones are taken by the updater.

How it runs: the **Release** workflow builds `Pewit-<version>.app.tar.gz` and its `.sig` when the key secret is set
(and refuses if `updater.pub` is not a real key) and attaches them to the draft. When you **publish** the release, the
**Update feed** workflow checks the signature with minisign against `updater.pub` and writes `latest-beta.json` (and
`latest.json` for a version without `-`) to the `updater-feed` release. Publishing is the approval; to take a version
back, edit or delete those two files in the `updater-feed` release. Tests: `bash scripts/make-update-feed.test.sh`.
It runs on Linux. To check a published release without touching the feed:
`gh workflow run update-feed.yml -f tag=vX.Y.Z -f dry_run=true`.

## On your own Mac

The GitHub macOS runner is sometimes queued for a quarter of an hour and then cancelled; the run is started again by
itself, up to 3 times (D-145). When that takes too long, a release can be built on
your Mac with the same result:

1. Merge the release PR, tag the merge commit and push the tag (steps 2 and 3 above), then be on `main` (or on the tag).
2. `bash scripts/build-release.sh` in your own terminal. It asks for the updater key's password (nothing else sees
   it), builds with the same flags as the workflow, checks that the app bundle is sealed, and prints the four files:
   the DMG and its `.sha256`, `Pewit-X.Y.Z.app.tar.gz` and its `.sig`.
3. `gh release create vX.Y.Z --prerelease --title Pewit-X.Y.Z --notes-file notes.md <the four files>` (the notes are
   the changelog section plus the unsigned-build paragraph of the workflow). Cancel the queued Release run, or it will
   try to create the same release.
4. Publishing the release starts the **Update feed** workflow. For a release published before its update files were
   attached, upload them with `gh release upload` and start it by hand: `gh workflow run "Update feed" -f tag=vX.Y.Z`.
5. Update the Homebrew cask (`scripts/make-cask.sh`).

An app bundle built without `APPLE_SIGNING_IDENTITY=-` is only "linker-signed" and a copy downloaded in a browser is
reported as damaged: beta.6 and beta.7 were built that way, beta.8 was rebuilt with the seal.

## The share service (D-078, D-086)

It is deployed apart from the app and needs no app release.

- **By hand from the Mac** (today): `pnpm --filter share deploy:dev` or `deploy:production`, then
  `node services/share/scripts/smoke.mjs <https://share-dev.pewit.my.id or https://share.pewit.my.id>`.
- **From GitHub** (once the author adds two repository secrets): a merge to `main` that touches `services/share/**`
  deploys dev, and running **Share service deploy** by hand with `production` deploys production. Both run the tests
  first and the smoke test after. Without the secrets the workflow stops with a notice and deploys nothing.
  1. Cloudflare dashboard, My Profile, API Tokens, Create Token, custom token, named "pewit-share-ci". Permissions:
     Account / Workers Scripts / Edit; Account / Workers R2 Storage / Edit; Zone / Workers Routes / Edit and
     Zone / DNS / Edit. Zone resources: only `pewit.my.id`. Account resources: only the Pewit account.
  2. GitHub, Settings, Secrets and variables, Actions: add `CLOUDFLARE_API_TOKEN` (the token) and
     `CLOUDFLARE_ACCOUNT_ID` (shown in the dashboard sidebar).
  3. Optional: Settings, Environments, `production`, add yourself as a required reviewer so a production run waits for
     a click.
  4. Run **Share service deploy** with `dev` once and read the smoke test.
     The R2 permission is account-wide, so this token can technically reach the account's other R2 buckets. They are
     not Pewit's: nothing in this repository names them, and the Worker is bound only to `pewit-shares-dev` and
     `pewit-shares`. If that is not acceptable, keep deploying by hand from the Mac.
- **Health:** add an uptime monitor on `/healthz` of each host (APX Uptime, or any other), every minute, alerting on
  anything but `200`.

## Two tracks

- **Direct (first):** the open source repository, the DMG on GitHub Releases, the updater.
- **Mac App Store (a later, separate project):** it needs the notch layer rewritten without private
  API and the App Sandbox adopted (D-011, D-048). If it happens it gets its own plan and, probably,
  its own version line; the direct track does not wait for it.
