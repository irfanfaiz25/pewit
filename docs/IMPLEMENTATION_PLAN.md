# Implementation plan (MVP v1.0)

Each phase ends with exit criteria. Do not start a phase until the previous one exits,
except where marked as parallel. Tick tasks as they land.

Risk is front-loaded: the notch panel and the OCR bridge are spiked first because they are the
only parts that might change the stack.

## Phase 0: Foundation (2-3 days)

- [x] Install toolchain: Rust stable (`rustup`), Xcode CLT, Node 22 LTS, pnpm.
- [x] `git init`, `.gitignore`, `.editorconfig`, Conventional Commits.
- [x] Scaffold Tauri v2 + React + TS + Vite in `apps/desktop` (pnpm workspace root).
- [x] Tooling: ESLint (flat config), Prettier, TypeScript strict, `cargo fmt`, `clippy -D warnings`.
- [x] Scripts: `dev`, `check`, `test`, `build`.
- [x] CI (GitHub Actions, macOS runner): check + test + unsigned build on PRs. (green on the first push)
- [x] `tokens.css` + Tailwind theme (hand-mirrored from `DESIGN.md`, parity covered by `tokens.test.ts`).
- [x] i18n setup (EN + ID) with one translated string end to end.

**Exit:** a blank app runs with `pnpm dev`; CI is green; tokens render in light/dark.
**Status (2026-12-14):** done locally. `pnpm check` and `pnpm test` pass, the unsigned `Pewit.app`
builds (3 MB) and launches. CI is green on the first push (macOS runner, about 3 minutes).

## Phase 1: Risk spikes (2-4 days)

- [~] **Notch spike**: notch-sized non-activating panel above the menu bar, hover peek,
  expand/collapse with content animation, works over full-screen apps and across Desktops,
  does not block menu bar clicks when collapsed.
  Done on the author's Mac (MacBook Pro with notch, macOS 26): panel sits exactly on the notch
  (221 x 38 pt) at window level 26; native hover peeks (420 x 40) even while Pewit is inactive;
  the first click expands (560 x 440); Esc and click-away collapse; native resize takes about 1 ms.
  **Still to verify by hand (KI-003):** over a full-screen app, on another Desktop, on an external
  display, and that menu bar items beside the notch stay clickable when collapsed.
- [x] **Sticky spike**: floating, draggable, resizable, remembers position (D-021).
      Done on the author's Mac with real input: drag by the header, resize with the grip (limits
      300 x 320 to 720 x 900 enforced natively, also with the arrow keys), pin above other windows,
      Esc hides, the frame is saved per display and pulled back on screen after a restart or after a
      resize past an edge. A Mac without a notch gets it automatically (tested by forcing "no notch"
      in a debug build; the real hardware case is covered by unit tests). Not checked by a screenshot:
      the look (tape, tilt, shadow); needs the author's eye (KI-033).
- [x] **OCR/QR spike**: `screencapture -i` -> Apple Vision -> text + QR, copied to the clipboard.
      Done on the author's Mac with real input: a region drawn on screen is read, copied and shown in a
      result card; English, Indonesian and QR all work; Esc cancels cleanly; the screenshot is deleted
      on every path. Vision is called from Rust with `objc2-vision`, so no Swift package is needed
      (D-020). Measured in the release app: 145 ms for a QR code, 212 ms for three lines of Indonesian,
      640 ms for the first read in a process (model warm-up). Left for Phase 5: global shortcut, setting
      to turn auto-copy off, tests for Screen Recording permission with a signed build (KI-026).
- [x] Measure: shortcut-to-visible latency and idle memory.
      Shortcut (Control+Option+Space) to the first painted frame of the open panel, release build,
      14 runs: min 5 ms, median 13 ms, max 24 ms (budget 100 ms). Debug build: 6 to 22 ms.
      Memory (footprint): about 106 MB with the foundation window open and about 75 MB with only
      the notch panel, inside the budget. The earlier 263 MB was RSS, the wrong metric (D-015).
- [x] Record outcomes in `DECISIONS.md` (keep stack, or switch notch layer to native SwiftUI): the stack
      is kept, see D-022.

**Exit:** all three spikes work on the author's Mac; budget numbers measured; decision recorded.
**Status (2026-12-15):** met on this Mac. Still open before Phase 2 is comfortable: the manual native
checks (KI-003: full-screen apps, other Desktops, external display) and a look at the sticky panel.

## Phase 2: Data core (3-4 days)

- [x] SQLite setup: WAL, foreign keys, migration runner (checksums), pre-migration backup.
- [x] Migrations for `spaces`, `todos`, `notes`, `settings`, FTS5. (`docs` and `reminders` tables come with their phases.)
- [x] Repositories + domain services for Spaces, Todos, Notes (CRUD, reorder, soft delete, undo).
- [x] Natural date parser (EN + ID) in `domain/` with table-driven tests.
- [x] Typed IPC (`ts-rs` instead of `tauri-specta`, D-023); `items:changed` event.
- [x] Error model `AppError` + i18n mapping.
- [x] Both panels show the real todos of the active Space with quick add and undo.

**Exit:** domain and repository tests pass (155 Rust tests, 77 UI tests); IPC callable from UI. Met.
Left for Phase 3: Space management UI, notes UI, search UI, settings migration (KI-035).

## Phase 3: Shell + Spaces + Todos + Notes UI (5-7 days)

- [x] Design-system primitives used so far (Checkbox, Switch, SegmentedControl, Icon, IconButton, KeyHint); the rest of the DESIGN.md inventory is added when a feature needs it.
- [x] Notch panel layout: tabs (Todos, Notes), list, quick-input bar. Space picker: step 2.
- [x] Sticky panel shares the same feature components.
- [x] Spaces management (create, rename, color, reorder, archive, `⌘1..9`).
- [x] Todos: quick add with date parsing, complete, edit, delete + undo toast, reorder, views (Open, Today, Upcoming, Done).
- [x] Notes: create, edit, pin, delete + undo (step 1). [x] search (FTS, across Spaces); [x] promote to Doc (Phase 4 step 5).
- [x] Panel mode setting (Automatic, Notch, Sticky, Both; applies at next start, D-026).
- [x] Menu bar icon + menu; global shortcut (configurable); launch at login; preferences in SQLite (step 3).
- [x] Keyboard map (`docs/PRODUCT.md`) and VoiceOver labels for everything above (tab pattern, landmarks, list names, move announcements). Manual VoiceOver pass: see `docs/TESTING.md`.

**Exit:** F1 to F4 acceptance criteria pass; author uses it daily for todos/notes.

## Phase 4: Docs (4-5 days) (can run parallel to Phase 5)

- [x] Docs folder setup + per-Space sub-folders; atomic writes (step 1: storage, commands, Docs tab with list, create, delete + undo).
- [x] Editor window: CodeMirror 6 markdown, live styling, autosave (debounced 500 ms) (step 2; conflict prompt included, the file watcher is step 3).
- [x] File watcher + external-change conflict prompt (step 3: `notify`, index reconcile, editor reloads or asks).
- [x] Export `.md`, PDF, copy as Markdown / rich text; sanitized rendering (step 4: Export menu in the editor, reading view window, `markdown-it` + DOMPurify, PDF straight to a file, D-031).
- [x] Doc list in panel (with when each doc was edited); promote note to doc (one transaction, undoable, D-032).
- [ ] Stretch: macOS share sheet.

**Exit:** F5 criteria pass; editing the same file in another editor never loses data. Met in code and tests (file hash on every save, watcher, conflict prompt, atomic writes, no overwrite); the manual checks of `docs/TESTING.md` (editor, watcher, export, reading view) are left to a person at the screen. Open: share sheet (stretch), docs in search (KI-038).

## Phase 5: Capture (2-3 days) (parallel with Phase 4)

- [ ] Production version of the OCR/QR bridge with typed errors.
- [ ] Result card: Copy, Save as note, Open link; auto-copy setting.
- [ ] Screen Recording permission flow (just-in-time, deep link to System Settings).
- [ ] Temp file cleanup guaranteed (also on error).
- [ ] Stretch: clipboard -> QR.

**Exit:** F6 criteria pass on English and Indonesian sample screenshots and 10 QR samples.

## Phase 6: Reminders (3-4 days)

- [ ] Recurrence subset + next-due computation (unit-tested across DST/time zone changes).
- [ ] Single-timer scheduler; wake, clock and timezone change handling; missed reminders.
- [ ] Notification delivery + click routing; snooze from panel.
- [ ] Reminder UI on todos/notes and standalone; peek line shows the next reminder.

**Exit:** F7 criteria pass, including sleep/wake and app-restart scenarios.

## Phase 7: Data safety, settings, onboarding (3 days)

- [ ] Export all / import all (JSON + `.md`), with validation and a dry-run summary.
- [ ] Daily automatic backup, keep 7, restore from Settings.
- [ ] Settings windows (all sections in F9).
- [ ] 3-step onboarding; mode auto-suggested based on notch presence.

**Exit:** F8 and F9 criteria pass; export -> wipe -> import round-trip is lossless.

## Phase 8: Hardening (4-5 days)

- [ ] E2E suite for core flows (see `TESTING.md`).
- [ ] Performance pass against the budget in `PRODUCT.md`; fix regressions.
- [ ] Accessibility audit (keyboard, VoiceOver, contrast, Reduce Motion/Transparency).
- [ ] Security checklist in `SECURITY.md`; `cargo audit`, `pnpm audit`.
- [ ] Crash safety: panic hook writes a local log; no data loss on force quit.
- [ ] EN/ID copy review.

**Exit:** all checklists green; zero known P0/P1 bugs.

## Phase 9: Beta and release (2 weeks beta + 2 days release)

- [ ] Author dogfoods daily for 2 weeks; log issues as GitHub issues.
- [ ] Choose final name, icon and license (`DECISIONS.md`).
- [ ] Apple Developer account; Developer ID signing + notarization in CI.
- [ ] Signed updater feed (GitHub Releases); DMG with drag-to-Applications.
- [ ] README, CHANGELOG, privacy statement, landing page (optional).
- [ ] Tag `v1.0.0`.

**Exit:** release acceptance in `PRODUCT.md` met.

## After v1.0

Write the roadmap only after release, using real usage. Candidate backlog (unprioritized):
context auto-detection (git repo/branch, active app, URL), context-based reminders, MCP server
for AI agents, AI quick actions, share links, shelf (drag and drop), dev glance (ports, CI, PRs),
focus timer + worklog, sync, iOS companion.

## Estimate

About 6 to 8 weeks of part-time work to v1.0 including the 2-week beta.
