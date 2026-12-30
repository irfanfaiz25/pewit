# Engineering standards

How we build Pewit so it stays fast, safe and easy to change. These apply to people and to AI
agents alike. `AGENTS.md` holds the short rules; this file explains them and adds detail.
If a rule here is wrong or in the way, change it through a decision in `DECISIONS.md`.

## 1. Working agreements

- **Small, reviewable changes.** One concern per branch and PR; aim for under about 400 changed
  lines excluding generated files and lockfiles.
- **Branches** from an up to date `main`: `feat/<scope>-<name>`, `fix/...`, `docs/...`, `chore/...`.
- **Commits**: Conventional Commits in English (`feat(notch): ...`, `fix(reminders): ...`).
  Imperative mood, subject under 72 characters, body explains why. No AI agent or model is listed
  as author or co-author.
- **Pull requests** in English with what, why, how it was tested, screenshots for UI, and known
  gaps. Use `.github/pull_request_template.md`. Squash merge; the PR title becomes the commit.
  The parts of one phase (19A, 19B, ...) go in **one** PR with a commit per part, not one PR each; an urgent fix can go alone.
- **Record the work**: decisions in `DECISIONS.md`, session notes in `WORKLOG.md`, new problems in
  `KNOWN_ISSUES.md`, user visible changes in `CHANGELOG.md`.
- **Definition of done** is in `AGENTS.md`. Nothing is done until `pnpm check` and `pnpm test` pass.

## 2. Architecture rules

- Layers: React UI -> typed IPC -> thin commands -> pure domain -> store -> native (see
  `ARCHITECTURE.md`). Dependencies point one way; no SQL in commands, no business rules in React.
- **Pure core, impure edges.** Time, randomness, file system and the OS are passed in, so domain
  logic is testable without them (for example an injected clock for reminders).
- **Single source of truth.** Geometry and sizes live in Rust and are sent to the UI; design
  values live in `DESIGN.md` and `tokens.css`; strings live in the i18n files.
- Prefer boring, well-known solutions. Add a dependency only with a written reason in the PR.

## 3. Rust

- Edition 2024, `cargo fmt`, `clippy -D warnings`. `unwrap`, `expect` and `panic` are denied outside tests.
- Errors are typed values (`enum`), mapped to a stable code that the UI translates. Never send
  raw error text or file paths to the UI.
- `unsafe` is allowed only inside `src/native/`, with a comment saying why it is sound. Keep
  those modules small and put logic in safe, pure functions (like `layout_from`).
- **macOS threading**: AppKit objects are touched only on the main thread (use
  `MainThreadMarker` and `run_on_main_thread`). Commands run on worker threads and must not hold
  locks across `.await` or block the main thread.
- Never hold a `Mutex` while calling into AppKit or the WebView. Copy the data out first.
- Long work (file IO, SQLite, OCR) runs off the main thread and never blocks the UI.
- Public items get doc comments; write them in English.

## 4. TypeScript and React

- TypeScript `strict` plus `noUncheckedIndexedAccess`. No `any`; prefer `unknown` and narrow it.
- Components are small and presentational; behavior lives in hooks (like `useNotch`) that take
  their dependencies as arguments so tests can fake them.
- State: local state first; Zustand only for state shared across features. Server (Rust) data
  comes through the typed IPC layer, never through ad hoc `invoke` calls in components.
- No raw colors, font sizes or shadows in feature code: use tokens. No inline strings: use i18n.
- Animate `transform` and `opacity`; respect Reduce Motion. Avoid layout thrash in hot paths.
- Lint rules (including `jsx-a11y`) are errors, not suggestions. Do not disable a rule without a comment.

## 5. Error handling and logging

- Every user reachable failure has a friendly, translated message and, when possible, a next step.
- Logs stay on the machine, in the app log directory, with rotation. **No telemetry or crash
  upload.** Never log user content (todo text, notes, doc content, OCR text), tokens or full paths.
- Log levels: `error` for failures the user sees, `warn` for recovered problems, `info` for
  lifecycle, `debug` only in development builds.

## 6. Security and privacy

- Follow `SECURITY.md`. Capabilities per window with the smallest allowlist; CSP stays strict.
- All paths from the UI or from files are validated to stay inside allowed folders.
- Untrusted input (markdown, imports, clipboard, OCR text) is data, never code. Sanitize before render.
- Secrets never enter the repo. Signing keys live only in CI secrets and the keychain.
- macOS permissions are requested at first use with a clear explanation, never at launch.

## 7. Performance

The budget in `PRODUCT.md` is a requirement. Measure before and after any change that touches
startup, the panels or large lists; do not guess.

- Memory means **footprint** (Activity Monitor's Memory column, or `footprint -p <pid>` summed
  over the app and its WebKit helper processes). RSS from `ps` overstates and must not be used for
  the budget. CPU: Activity Monitor or `ps -o pcpu`.
- CPU and memory over a window: `scripts/measure-cpu.sh` (the change in CPU time, not the lifetime average of `ps %cpu`).
- Tools: Activity Monitor and `footprint` for memory and CPU, Instruments (Time Profiler, Allocations)
  for hot spots, Safari Web Inspector for the WebView, `vitest bench` for pure functions.
- Idle means about zero CPU: no polling loops, timers only for the next due event.
- Keep the number of WebViews low; windows are created lazily and destroyed on close.
- Record each measurement in the PR (what, how, the number) and in `WORKLOG.md` when it matters.

## 8. Testing

- Follow `TESTING.md`. New logic needs tests; a bug fix starts with a failing test.
- Tests are deterministic and isolated: temporary directories and databases, fake clocks, no
  network, never the real app data or docs folder, never real user data.
- Name tests by behavior ("collapses on Escape"), not by function. One reason to fail per test.
- Native behavior that CI cannot reach (hover, full-screen apps, displays) is covered by the
  manual checklist and recorded per release.

## 9. Accessibility and internationalization

- Every action works with the keyboard; every control has an accessible name; focus is visible.
- Contrast meets WCAG AA in both themes; honor Reduce Motion, Reduce Transparency and Increase Contrast.
- English and Indonesian ship together. Keys are structured, plurals use i18n plural forms,
  and no string is built by concatenation.

## 10. Dependencies and supply chain

- Commit lockfiles; CI installs with `--frozen-lockfile`.
- Dependabot opens weekly PRs; merge them one at a time after CI is green. Majors need a note.
- Before release: `cargo audit` or `cargo deny` (advisories and licenses) and `pnpm audit` (see KI-018).
- Prefer maintained crates and packages with a clear license (MIT or Apache-2.0 compatible).

## 11. Data safety

- SQLite in WAL mode, migrations append-only and transactional, backup before a migration.
- Docs are plain files, written atomically (temp file, fsync, rename).
- Export and import must round-trip without loss; test it.

## 12. Releases

- **SemVer**. `0.x` until v1.0. Keep `CHANGELOG.md` (Keep a Changelog format) up to date in each PR.
- Releases are built by CI from a tag, Developer ID signed and notarized, with signed update
  metadata. Never build a release on a laptop.
- Each release: green CI, manual native checklist done, `KNOWN_ISSUES.md` reviewed, no open `high` item.

## 13. Code review checklist

Correctness and edge cases; tests that fail without the change; security and privacy impact;
performance against the budget; accessibility and both themes; i18n (EN and ID); docs and
changelog updated; no stray debug code, secrets or unrelated changes.

## 14. When CI runs

The repository is public, so standard runners cost nothing. What costs time is GitHub's queue for macOS machines (KI-020):
a job can wait 15 minutes and then be cancelled. So whatever can run on Linux does, and a Mac is used only when what it
checks can have changed (D-145).

| Workflow              | Runner | Runs when                                                                                                                                                                 | Does                                                                                                                                                                                                            |
| --------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`              | both   | every PR push (not for docs-only changes), push to `main`, by hand                                                                                                        | format, types, lint, Vitest, the production build of the page, `cargo fmt`, script tests, the share service and its page in real browsers. macOS, not on a draft: the app's editor and layout in WebKit (D-196) |
| `native.yml`          | macOS  | PR that is not a draft, and push to `main`, when `src-tauri/`, the generated IPC types, `build-mcp.mjs`, the share vectors or the toolchain change; every Monday; by hand | clippy, `cargo test`, IPC types up to date; the app bundle too, except on a PR                                                                                                                                  |
| `audit.yml`           | Linux  | every Monday, PR that changes a dependency, by hand                                                                                                                       | advisories, licenses and sources of the Rust and JavaScript dependencies                                                                                                                                        |
| `release.yml`         | both   | a version tag, by hand                                                                                                                                                    | Linux: the tag, the version, the page tests. macOS: the Rust tests unless Native is green for that commit, the DMG, the draft release                                                                           |
| `update-feed.yml`     | Linux  | a release is published, by hand                                                                                                                                           | checks the signature of the update and writes the feed; by hand with `dry_run` it uploads nothing                                                                                                               |
| `share-deploy.yml`    | Linux  | push to `main` that touches the share service (dev), by hand (production)                                                                                                 | tests, deploys and smoke tests the share service                                                                                                                                                                |
| `retry-no-runner.yml` | Linux  | CI, Native, Release or Update feed did not succeed, by hand                                                                                                               | starts the run again, at most 3 times, only when every job that did not succeed never got a machine                                                                                                             |
| `caches.yml`          | Linux  | every day, by hand                                                                                                                                                        | removes caches of closed PRs and all but the newest of each kind, to stay under GitHub's 10 GB                                                                                                                  |

Rules for these files:

- **Pin every action to a commit**, with its version in a comment; Dependabot moves both. A tool that is downloaded is
  checked against a checksum in the file. Prefer what the runner already has (`rustup`, `gh`, `jq`) to another action.
- **`contents: read` for the workflow**; a job that needs more asks for it itself, with the reason.
- Logic longer than a few lines goes in `scripts/ci/` with a test that `ci.yml` runs.
- Native outside a pull request must always run all the Rust tests, because Release relies on it.
- A new file outside `src-tauri/` that Rust reads (`include_str!`) goes in the paths of `native.yml`.

Working habits:

- **Check locally first**: `pnpm check` and `pnpm test` before every push. CI is the final gate, not the first one.
- **Open PRs as drafts** while work is in progress; the Mac waits until the PR is ready (`gh pr ready <n>`).
- **Docs-only changes** skip `ci.yml`; run `pnpm format:check` yourself.
- Run a check by hand when needed: `gh workflow run native.yml --ref <branch>`.

## 15. Repository hygiene

Recommended settings once the repo has collaborators or goes public (tracked as KI-019):
branch protection on `main` (PR required, CI required, no force push), secret scanning and push
protection, Dependabot alerts, signed commits optional, `SECURITY.md` with a reporting address,
issue and PR templates, CODEOWNERS. With branch protection, required checks and path filters
must be designed together (a skipped required check blocks the merge).
