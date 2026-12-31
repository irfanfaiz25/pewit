# Decisions

Short ADR-style log. Newest last. To change a decision, add a new entry that supersedes it.

## D-001: MVP first, roadmap after release (2026-12-14, accepted)

Ship a small, tested, secure v1.0 of the core features before planning anything beyond it.
**Why:** real usage should drive the roadmap; avoids scope creep.

## D-002: Tauri v2 + React instead of Electron or pure SwiftUI (2026-12-14, accepted; notch spike passed, see D-012)

**Why:** the app is always on, so memory and size matter (Electron is too heavy); the author
already knows React/TS, so UI work is fast; native gaps (notch panel, Vision) are covered by
`tauri-nspanel` and a small Swift bridge.
**Revisit if:** the notch spike cannot meet the latency budget or feels non-native; then the
notch layer moves to SwiftUI while keeping the rest.

## D-003: Local-first, no network in the MVP (2026-12-14, accepted)

SQLite for structured data, plain `.md` files for docs. No accounts, no sync.
**Why:** privacy, speed, trust for future non-developer users, nothing to host.

## D-004: Spaces are manual in the MVP (2026-12-14, accepted)

Automatic context detection (git repo, branch, active app) comes after v1.0.
**Why:** manual Spaces work for non-developers too; auto-detection is a power feature to add on top.

## D-005: Design direction "Quiet Glass" with amber accent (2026-12-14, superseded by D-006)

Two options were mocked up: A "Quiet Glass" (graphite and amber) and B "Paper & Ink"
(cream, serif titles, terracotta). B was preferred as more distinctive.

## D-006: Design direction "Paper & Ink", two themes (2026-12-14, accepted)

One design language with two themes: Paper (light) and Ink (dark, warm graphite from A).
Same shapes, type and layout; one clay accent; Space pills and pastel note cards; black notch
strip holding the tabs on its flanks. Theme follows the system, overridable in Settings.
See `DESIGN.md`. **Why:** distinctive and approachable for non-developers while staying calm
enough for daily developer use; one language avoids two products in one app.

## D-007: System fonts only (2026-12-14, accepted)

SF Pro (sans), New York via `ui-serif` (titles), SF Mono (details). No bundled font files.
**Why:** lighter installer, no loading flash, native look, no licensing. macOS-only for now;
a fallback serif is needed if other platforms are ever added.

## D-008: Product name is "Pewit" (2026-12-14, accepted)

Another name for the lapwing, a small bird, so it keeps the "perch" feeling. The codename
"Perch" was dropped because at least 6 Mac apps with that name already exist in Productivity and
Developer Tools, overlapping our features (sticky notes, reminders, notch, shelf). Quick checks
found no Mac or iOS App Store app named Pewit. `pewit.dev`, `.io` and `.co` looked free;
`pewit.com` and `pewit.app` are registered. Bundle ID is `app.pewit.desktop`; the repository is
`pewit`. **Not done yet:** trademark search, domain purchase. **Why now:** renaming after a
signed release would make macOS treat it as a different app.

## D-009: Pin TypeScript to 6.0.x, ignore major bumps for now (2026-12-14, accepted)

`typescript-eslint` does not support TypeScript 7 yet, so ESLint crashes with it (Dependabot PR #4
failed CI for this reason and was closed). `dependabot.yml` ignores major `typescript` updates.
**Revisit when:** typescript-eslint supports TypeScript 7 (tracked upstream).

## D-010: Minimum macOS is 14.0 Sonoma (2026-12-14, accepted)

Set in `tauri.conf.json` (`bundle.macOS.minimumSystemVersion`). **Consequence:** the WebView is
the system WebKit, so CSS must work on Safari 17.0: no `light-dark()`, build target `safari16`.

## D-011: Use Tauri's macOS private API, so no Mac App Store (2026-12-14, accepted)

The notch panel needs a transparent WebView (rounded shape on top of the menu bar), which in
Tauri requires the `macos-private-api` feature; `tauri-nspanel` also uses a private selector to
keep the panel non-activating. Apple rejects private API in the Mac App Store, so Pewit ships as
a Developer ID signed and notarized DMG with in-app updates. **Revisit if:** we ever want the Mac
App Store; the notch layer would then need a native (SwiftUI) rewrite (D-048 keeps that as a later, separate project).

## D-012: Notch panel design from the Phase 1 spike (2026-12-14, accepted)

- One `NSPanel` (via `tauri-nspanel`) whose frame Rust changes between collapsed (the notch
  size), peek and expanded. The UI animates its content inside; the shape grows after the window
  and shrinks before it, so nothing is clipped.
- Hover must come from **native tracking areas** (`active_always`), not WebView mouse events:
  the latter stop working while Pewit is not the active app (verified on a real Mac).
- The first click on an inactive panel must act (`accept_first_mouse`).
- Geometry comes from `NSScreen` safe area and auxiliary areas, not from constants.
- This supports D-002: the Tauri + React stack works for the notch. Native resize takes about
  1 ms. **Open risk:** the peek strip covers about 100 pt of menu bar items on each side (consider a
  narrower peek). _Correction:_ the first memory note (263 MB) used RSS; see D-015.

## D-013: Notch panel has concave top corners (2026-12-14, accepted)

The top corners of the peek and expanded body flare outward with a 14 pt inverse radius so the
black blends into the menu bar and looks continuous with the hardware notch, instead of a hard
square edge. The peek and expanded window frames are wider by twice the radius; the collapsed
frame stays exactly the notch size so it never covers menu bar items. Radius comes from Rust
(`NotchLayout.ear`), the single source for geometry. See `DESIGN.md` section 6.

## D-014: Known issues register and engineering standards (2026-12-14, accepted)

Problems that are not fixed now are written to `docs/KNOWN_ISSUES.md` (ID, severity, planned fix,
phase, status) instead of living in chat. `docs/ENGINEERING.md` holds the detailed standards
(branching, commits, Rust and TypeScript rules, performance, testing, supply chain, releases,
review checklist). A release needs a reviewed register and no open `high` item.

## D-015: Memory budget is measured as footprint, not RSS (2026-12-14, accepted)

The first measurement (263 MB) used RSS from `ps`, which counts shared system pages. The real
footprint (what Activity Monitor shows; `footprint -p <pid>` summed over Pewit and its WebKit
helpers) is about 106 MB with the foundation window open and about 75 MB with only the notch
panel. The 120 MB figure was our own target, not an industry rule: typical native menu bar
utilities use about 20 to 60 MB, Tauri apps about 70 to 120 MB, Electron apps 250 MB and more.
Budget: idle (panel only) at most 100 MB, with one window open at most 150 MB. Windows stay lazy.

## D-016: Motion language for the notch and checkboxes (2026-12-14, accepted)

Opening uses a calm ease-out (320 ms), closing is quicker (200 ms), and content follows the shape
with a small stagger (fade and slide, 40 ms steps) so the shape leads and the content settles in.
The ears scale in with the body, the next-reminder dot has a soft pulse, and checking a todo plays
a pop of the fill, a drawn tick, one ring ping and a left to right strikethrough. Only transform,
opacity and a 1 px gradient are animated; Reduce Motion makes everything instant. A spring easing
with `linear()` is not used because macOS 14.0 WebKit does not support it. See `DESIGN.md`.

## D-017: Notch animates a clip-path, with a paint frame and a shrink-echo guard (2026-12-14, accepted)

To make hover and open smoother, the shape is a `clip-path: inset(... round ...)` over content that
is laid out once for the native window, instead of animating width and height (which re-lays out
every frame). The state machine has two states: `windowState` (the native frame) and `visual` (the
shape). Growing: resize the window, paint one frame, then animate. Shrinking: animate, then resize.
A window shrink under a resting pointer makes AppKit report a new pointer enter, so enter events
within 350 ms of a shrink are ignored (fixes the re-peek after Esc, KI-006). Old content fades out
in 90 ms so it never lingers over the new shape.

## D-018: Notch motion v2, modeled on the user's reference video (2026-12-14, accepted)

Reference: a notch app recorded by the user (about 0.25 to 0.4 s per open, frame by frame). It
grows from the center of the notch in width and height together, its content comes into focus
from a blur, and on close the content vanishes at once while the shape shrinks. Pewit now does
the same: peek 340 ms, open 420 ms, close 260 ms; content delay 80 ms, 6 px blur to sharp, items
slide out from the center, 35 ms stagger, 70 ms exit. An expo-out curve was tried and rejected:
the shape looked like it jumped in under 50 ms. The window grows with a synchronous commit plus
forced style recalculation instead of waiting two frames, which removes about 30 ms of lag.
Supersedes the timings in D-016; the rest of D-016 (checkbox, pulse, ears) stays.

## D-019: CI is split by cost and runs less often (2026-12-14, accepted)

The billing page (GitHub Free) showed $2.52 of $12.00 compute used this month, $1.86 of it from this
repo in one day, from about 30 macOS minutes. Each full macOS run cost about $0.22, so frequent
pushes would exhaust the included amount in days. New rules: `ci.yml` runs web checks on Ubuntu
(about 10x cheaper) on every PR push except docs-only changes; `native.yml` runs the macOS Rust
checks only when `src-tauri/` changes and the PR is not a draft, on `main`, or on demand, and builds
the app bundle only on `main`; PRs are opened as drafts; the Rust cache is written only by `main`;
checks run locally before pushing. Keep the Actions budget at $0. Public repos get free runners.

## D-020: Text and QR capture with screencapture and Vision from Rust (2026-12-15, accepted)

The flow is `screencapture -i -x -t png <temp>` (the system crosshair and its built-in permission
handling), then Apple Vision (`VNRecognizeTextRequest` accurate mode with language correction and
automatic language detection, plus `VNDetectBarcodesRequest`), then the clipboard. Vision is called
directly from Rust with the `objc2-vision` crate instead of a Swift package (`swift-rs`), which
avoids a second toolchain and build step; all unsafe code stays in `native/ocr.rs` and
`native/capture.rs`. Rules: the temp file is in a private (0700) folder and deleted on every path
(a drop guard, plus a sweep of old leftovers); Screen Recording is requested only when a capture
starts (`CGPreflightScreenCaptureAccess`); only http(s) links can be opened from a QR code. The
older plan said `swift-rs`; this supersedes it. Indonesian (`id-ID`) is a supported recognition
language on macOS 26; the minimum macOS 14 support for it is not verified.

## D-021: Sticky panel, global shortcut and preferences (2026-12-15, accepted)

- A second panel, the **sticky panel**, floats on the desk: borderless and non-activating, drawn by
  the UI, with Rust owning its frame. `PanelMode` (auto, notch, sticky, both) decides what is shown;
  `auto` is the notch on a Mac with one and the sticky panel otherwise.
- Drag uses `data-tauri-drag-region` (capability `core:window:allow-start-dragging` for this window
  only); resize uses a grip that calls `sticky_resize`, because borderless windows cannot be resized
  by their edges. Limits live in Rust. A resize that ends past a screen edge is settled back on screen.
- The frame is saved per display in `preferences.json` (versioned, atomic write, a broken file is
  kept as `.bak`) after a 400 ms debounce, and fitted to the visible screens on restore.
- **Global shortcut: Control+Option+Space**, registered in Rust only (no JS permission). Option+Space
  was avoided because the ChatGPT desktop app and launchers use it. It toggles the notch, or the
  sticky panel when there is no notch panel. Configurable later (KI-031).
- Latency is measured from the shortcut to the first painted frame (`perf_report_visible`); release
  build: median 13 ms, max 24 ms (budget 100 ms).
- Testing aids in debug builds: `PEWIT_FORCE_NO_NOTCH`, `PEWIT_DATA_DIR`; `PEWIT_PERF_LOG` prints latency
  in any build.
- Pure logic (`domain/placement.rs`) and the preferences store (`store/prefs.rs`) are the first code in
  the `domain/` and `store/` layers described in ARCHITECTURE.

## D-022: Phase 1 outcome: the Tauri + React stack is kept (2026-12-15, accepted)

The three risk spikes work on the author's Mac with real input: the notch panel (D-012), text and QR
capture (D-020) and the sticky panel with the global shortcut (D-021). Numbers: native resize about
1 ms; shortcut to first painted frame median 13 ms; QR read 145 ms, text 210 ms (first read 640 ms);
memory footprint about 75 MB (panel only) and 106 MB (with a window), see D-015. No part needs a
native SwiftUI rewrite, so D-002 stands. Remaining before Phase 2 feels safe: the manual native checks
(KI-003) and a visual check of the sticky panel (KI-033).

## D-023: ts-rs for the IPC types instead of tauri-specta (2026-12-15, accepted)

`tauri-specta` (release candidate) conflicted with the `specta` version Tauri needed and pulled the
Tauri dependency set to versions that need a newer Rust. `ts-rs` is small, stable and does one job:
`cargo test` writes the TypeScript types of the DTOs into `src/lib/ipc/generated/`, and CI checks they
are committed. The client functions are written by hand in `src/lib/ipc/data.ts`, which also keeps the
command names and argument names in one reviewed place. Revisit when `tauri-specta` is stable.

## D-024: Data layer rules (2026-12-15, accepted)

- Layers: commands (thin, async, `spawn_blocking`) -> services (use cases, one transaction per call,
  injected `Clock` and `IdGen`) -> `domain/` (pure) + `store/` (SQL only).
- SQLite: STRICT tables, WAL, foreign keys on, append-only migrations with SHA-256 checksums, a
  `VACUUM INTO` backup (keep 5) before migrating, soft delete with a 30-day purge.
- Order is an integer position with gaps; a move renumbers the list only when a gap is used up.
- Due dates are wall-clock (`due_date`, `due_time`), not UTC instants (see ARCHITECTURE).
- Search is FTS5 over an external-content table; user text is sanitized into a safe query.
- Quick add understands EN and ID dates ("besok jam 9", "due friday") in `domain/dates.rs`.

## D-025: Preferences in SQLite, shortcut and login item (2026-12-15, accepted)

- Preferences live in the `settings` table of the app database. `preferences.json` is read once to
  import, then renamed to `preferences.json.migrated`; it is never written again.
- The default global shortcut is Control+Option+Space, because Option+Space belongs to the ChatGPT
  desktop app. It is configurable; a new shortcut is registered before the old one is released, and a
  shortcut needs at least one modifier.
- Launch at login uses `tauri-plugin-autostart` (LaunchAgent). The system holds the truth, Pewit stores
  nothing, and a debug build never registers itself.
- The menu bar icon is a template image so macOS tints it for light and dark menu bars.

## D-026: The panel mode applies at the next start (2026-12-16, accepted)

The notch and sticky panels are native windows created once in `setup`. Changing the mode saves it at
once and the Settings page says a restart is needed (`restart_needed` compares what the saved mode
would show with what is open). Creating and destroying panels at runtime was rejected: it adds
window-lifecycle risk (focus, levels, shortcut target) for a setting changed rarely. Revisit if users
change it often.

## D-027: Docs are files, indexed by the database (2026-12-16, accepted)

- The text of a doc is a `.md` file in `~/Documents/Pewit/<Space folder>/`; SQLite only indexes it
  (`docs`, `doc_folders`, migration 0002). Any other editor can open the files.
- A Space keeps its folder name for life; a doc's file name follows its title slug (numbered on a
  clash). Renaming a Space moves nothing; renaming a doc moves its file.
- All file access goes through `store/docfiles.rs`: plain names only, no symbolic links, atomic
  replace, no overwrite on create or move.
- A save must quote the hash of the text it started from; a different file on disk is a `Conflict`,
  never overwritten.
- Delete moves the file to `.trash/<id>.md` for 30 days.
- The docs folder is created with the first doc, so macOS asks for access to Documents then, not at
  launch (AGENTS rule 3). Alternative rejected: a folder inside app data (not visible to the user).

## D-028: The Docs editor (2026-12-16, accepted)

- CodeMirror 6 (`@codemirror/state`, `view`, `commands`, `lang-markdown`, `language`; approved by the
  author). No other package: live styling is our own decoration plugin over the markdown syntax tree,
  coloured only with design tokens.
- One normal window per doc (`editor-<id>`, `editor_open` brings an open one to the front), with its own
  capability (`editor.json`: set title, destroy). The window closes only after a final save.
- Autosave 500 ms after the last change, one save at a time, each quoting the hash of the last read or
  save. A `Conflict` pauses saving and asks: "Load their version" or "Keep mine". A missing file keeps
  the text on screen with "Close without saving". Errors retry on the next change.
- The editor owns the text (not React state); the page re-mounts it only when the text is replaced.

## D-029: The docs folder is watched, and only the index follows it (2026-12-16, accepted)

- `notify` (approved by the author) watches `~/Documents/Pewit` recursively; changes settle for 300 ms and
  are reconciled per file. The index is the only thing the sync ever changes.
- A `.md` file added in a Space folder becomes a doc; a file that is gone hides its doc (and the doc comes
  back with the file, because many editors save by delete-and-recreate); a renamed file in Finder is a hidden
  doc plus a new one (no rename guessing).
- An open editor window shows the new text at once when it has no unsaved changes, and shows the
  "Load their version / Keep mine" prompt when it has; saving is paused until the user chooses.
- If the docs folder is missing (drive not mounted, moved) nothing is concluded and no doc is hidden.
- Nothing starts, and nothing is read, until some Space has a docs folder: macOS asks for Documents access
  at the first doc, never at launch.

## D-030: Export and the reading view (2026-12-16, accepted)

- `markdown-it` (raw HTML off, bare addresses linked, task lists as disabled checkboxes) then DOMPurify
  (approved by the author, plus `@types/markdown-it` for development). One module renders, one sanitizes,
  one component (`RenderedMarkdown`) puts HTML on a page, so rule 4 of AGENTS.md has a single place to audit.
- Allowed in rendered output: structure, tables, code, web and mail links (`rel=noopener noreferrer`, no
  `target`), disabled checkboxes, small embedded images (`data:` PNG, JPEG, GIF, WebP). Everything that would
  fetch or run something is removed; a picture from the network is shown as its description.
- Export menu in the editor: save a copy as `.md` (system save dialog, atomic write), copy as Markdown, copy as
  rich text (HTML + plain text on the pasteboard), and the reading view. The reading view is a normal window;
  its "Print or save as PDF" opens the macOS print panel (PDF is "Save as PDF" there). No PDF library, no
  hidden window, no network.
- The exported or copied text is what is on screen (even if not yet saved); the reading view first saves it.

## D-031: PDF export without the print panel (2026-12-16, accepted)

- "Export as PDF…" in the reading view asks where to save (system save dialog) and writes the PDF with a
  print operation of the page's web view set to "save to file" (no print panel). It is written next to the
  target first and moved into place only when it is a finished PDF, so an old file is never half replaced.
  "Print…" keeps the macOS print panel, with the same page setup.
- Found with the author's own doc: the print panel offered 160 pages for a 7-page doc. Cause: the paper size
  was taken from the default printer, and with no printer it was 60 x 40 mm. The paper is now set on purpose
  (A4 where the metric system is used, US Letter elsewhere) and the page is laid out at the width of the paper
  with the margins given by `@page` (16 mm), with zero margin in the print setup so the two never disagree
  (when they did, lines were sliced through at the page seams).
- Development check: `PEWIT_SELFTEST_PDF='<doc id>|/path/out.pdf'` (debug builds only) opens the reading view of
  that doc and saves its PDF a few seconds after launch, so the real output can be looked at (page count,
  pages as images) without clicking.

## D-032: A note becomes a doc in one step, and can go back (2026-12-16, accepted)

- "Turn into a doc" on a note makes a doc in the same Space and deletes the note, in one transaction: the note is
  soft-deleted first and the doc made second, so a failure leaves the note where it was and no file behind.
- The doc is `# Title`, a blank line and the body when the note has a title; a note without one keeps its text and
  is named by its first line; an empty note is "Untitled note". The text is otherwise untouched.
- Undo (a few seconds, with "Open") restores the note and sends the doc to the trash as one step.

## D-033: Reminders keep wall-clock time, not an instant (2026-12-16, accepted)

- A reminder stores `fire_date` + `fire_time` as local text, like todo due dates, plus a repeat. The instant is
  worked out when needed (`domain/zone.rs`), so "every day at 9:00" stays 9:00 across daylight saving time and
  when the Mac changes time zone; the scheduler only has to recompute on a zone change.
- A time the clocks skip fires at the jump; a time that happens twice fires the first time. Never skipped, never twice.
- Alternative rejected: storing a UTC instant plus an RRULE (what ARCHITECTURE first said): it drifts by an hour
  across DST and needs a full recurrence library and a time zone database for a few simple repeats.
- Repeats: none, daily, weekdays, weekly on chosen days. Monthly or custom intervals are later, if asked.

## D-034: A fired reminder waits for the user; missed ones fire once (2026-12-16, accepted)

- Firing marks the reminder _notified_; it stays in the list (attention banner) until the user marks it done or
  snoozes it (10 minutes, 1 hour, tomorrow 09:00). Done on a repeating reminder moves it to its next time after
  now, so a Mac that slept for days gets one notification, not one per missed day.
- A reminder that fires more than 2 minutes after its time is marked late (for the wording of the notification).
- One open reminder per todo, note or doc; a reminder about a todo is hidden while the todo is done or deleted
  and comes back with it (no data is lost).

## D-035: The scheduler looks every 30 seconds, and a notification click only brings Pewit forward (2026-12-16, accepted)

- One thread (`scheduler/`) asks the database what is due: after a change in the app (poke), at the next due
  time, and at least every 30 s while a reminder is waiting (5 min when idle). A timer that runs while the Mac
  sleeps stops with it, and the clock or zone can change, so a long timer is never trusted; a reminder is at
  most about 30 s late after a wake or a zone change, exact otherwise. No system wake or zone observers (they
  would need `unsafe` AppKit code for a gain of seconds).
- Delivery is `tauri-plugin-notification` (approved). On macOS it has no click callback and no permission
  call (`permission_state` is always granted): the system asks the first time a notification is shown, which
  is the first reminder, never at launch. A click only activates Pewit; the reminder waits in the panel (state
  `notified`) until it is done or snoozed. Routing a click to the item needs a notification delegate (KI-039).
- More than three reminders at once (a Mac asleep for days) become three notifications and one summary.
- Reminders that were due while Pewit was closed fire at startup, once each, marked late.

## D-036: How reminders are made and seen (2026-12-16, accepted)

- A todo or a note has at most one reminder, edited in the same form as the item (a bell, a date, a time and a
  repeat); a new one starts from the due date and time of the todo, else the next full hour. Standalone reminders are
  made from the todo line with "remind me ..." / "ingatkan ..." (a day alone is 09:00, a time alone is today or
  tomorrow, no time at all is refused with a hint and nothing is saved); they are listed and deleted (with undo)
  from the list that the "next reminder" line opens.
- The reminders bar sits above the tabs in both panels, in every Space: a fired reminder is Snooze and Done, never
  hidden by switching tabs or Spaces. More than two waiting are summarised.
- The line is read again when Enter is pressed (not trusted from the preview), so a fast typist never gets a todo
  called "remind me ...".
- Not in this step: editing a standalone reminder (delete and add again), a reminder on a doc, a Space for a
  standalone reminder, reminders in search.

## D-037: Capture has its own shortcut, an auto-copy switch and "Save as note" (2026-12-16, accepted)

- A second global shortcut (default Control+Option+C, changeable in Settings, never equal to the panel shortcut)
  brings the primary panel up and starts reading the screen; the panel starts the capture itself, so the result card
  shows where the user is looking. A shortcut pressed during a capture is ignored (one crosshair at a time).
- Auto-copy stays on by default (F6 says the text is copied) and has a switch in Settings (KI-028). With it off the
  card says "Read, not copied" and Copy is one click away. Not done: marking the pasteboard item transient; it would
  hide a deliberate copy from the user's own clipboard history too.
- The card has "Save as note": the text (or the first QR payload) becomes a note in the active Space; "Try again"
  after a failure, including a denied permission.
- Screenshots live only in a private temp folder, are deleted on every path, and leftovers of a crash are swept at
  startup as well as before each capture.
- Still open: verifying the Screen Recording grant with a signed build (KI-026) and clipboard -> QR (stretch).

## D-038: Daily snapshots, and a restore that is applied at the next start (2026-12-16, accepted)

- Pewit takes one snapshot of the database per local day (`VACUUM INTO`, a consistent copy while the app runs) a
  little after launch and re-checks every hour; the newest 7 are kept (by the day in the name). A snapshot is written
  to a temp name, checked (`integrity_check`, schema not newer than this app) and only then renamed into place.
  "Back up now" replaces today's snapshot. Backups live in `backups/daily/`; the copy before a migration stays in
  `backups/` (newest 5) and the database a restore replaced in `backups/restore/` (newest 3).
- A restore never swaps a database that is open. Settings stages it (the backup is checked and copied to
  `restore-pending.sqlite3`) and restarts Pewit; the next start applies it before the database is opened, keeping the
  current database (also a damaged one) in `backups/restore/`. A staged file that fails its check at start is dropped
  and the current data is left alone. The UI sends an id (folder and name), never a path; anything that is not a name
  Pewit makes is refused.
- The backups hold the database (Spaces, todos, notes, reminders, settings and the doc index). Docs are the user's own
  `.md` files and are not copied; the export (next step) includes them.

## D-039: Export is a folder; import is a preview, then a merge that never overwrites (2026-12-16, accepted)

- Export makes a new folder `Pewit export <date>` (then `<date> 2`, ...) inside the folder the user picks, never into an
  existing one: `pewit-export.json` (versioned: `format`, `version`, Spaces including archived ones, todos including done
  ones, notes, open reminders, the doc index) and `docs/<Space folder>/<name>.md` (the docs as they are, byte for byte).
  The JSON is written last, so a folder that has it is whole; a failed export removes its folder. A doc that cannot be
  read is left out and counted, and the user is told.
- Import reads a folder, refuses a file of another kind or from a newer version as a whole, and checks every record on
  its own (the same limits as typing it: titles, dates, repeats, plain doc paths). A damaged record is skipped and counted.
- It is a merge: a record whose id is already here stays as it is ("already here"); a doc whose file name is taken in that
  Space is skipped, so no file and no row is ever overwritten; a todo, note, doc or reminder needs its Space or its item
  (in the file or here); one open reminder per item still holds. Ids and times are kept, so export into an empty Pewit and
  import is lossless (tested, doc text byte for byte, line endings included).
- The preview and the import are the same code: the work runs in a transaction that the preview undoes, so the preview
  cannot promise what the import would not do. Doc files are copied last, inside the transaction's lifetime, and removed
  again if anything fails after them.
- The folder is chosen in the native dialog and kept natively; the page never sends a path.
- Not in the export: preferences and shortcuts (they belong to the Mac), deleted items (they are purged after 30 days),
  and reminders of an item that is done or deleted (hidden with it). Importing into a Pewit that already has items puts
  imported todos among the existing ones by their saved positions.
- Needed `NSOpenPanel` (a feature of the `objc2-app-kit` crate that is already a dependency).

## D-040: Settings in tabs; look and language saved for every window; the docs folder moves by copy, applied at the next start (2026-12-16, accepted)

- Settings is five tabs (General, Shortcuts, Docs, Data, About) with the arrow keys, Home and End as in the WAI-ARIA tabs
  pattern. Language (Mac, English, Indonesia) and look (System, Paper, Ink) are saved in the preferences and applied by
  every window (notch, sticky, editor, reader, Settings) at start and when any window changes them; before this they were
  forgotten at each launch and only touched the Settings window.
- Moving the docs folder is: choose a folder (native dialog), a preview that copies nothing (counts, size, and the files
  that exist there already), then copy, verify each file (size and hash), save the choice, and use it from the next start
  (the docs index and watcher belong to the folder they started with, so no hot swap). The copy never overwrites: any file
  already at the new place blocks the move; a failed copy removes what it made. The old folder is never touched or deleted.
  A folder inside the current one (or containing it, or a link) is refused. "Use the default folder" goes back at the next
  start without copying. The choice is read straight from the database before Pewit starts, as the docs are needed first.
- About shows the version, whether it is a development build, and the two folders; it says Pewit makes no network calls.

## D-041: First-run setup is three skippable steps; the notch follows the displays by looking every 2 seconds (2026-12-16, accepted)

- A fresh install shows a setup in the Settings window instead of the tabs: which panels (Automatic is suggested, and the
  notch choices only appear on a Mac with a notch), the shortcut, and the name of the first Space (the Spaces made for a
  first run stay; it renames the first). Each step uses the calls Settings uses, so there is one way to change each thing.
  It can be skipped at any step and then the defaults stay; either way it is marked done and never comes back. Preferences
  stored before the setup existed count as done, so nobody who already uses Pewit sees it. A setup that cannot be looked up
  is treated as done, so it can never stand in front of Settings. A panel choice applies at the next start, so the last
  screen offers "Restart now" or "Later".
- KI-008: instead of a notification observer (which would need a block-based AppKit API and another crate), a thread asks
  the main thread every 2 seconds to read the displays; when the computed layout differs from the one in use it is stored
  and sent to the notch page, which moves the window in its current state. Plugging a display in or out, a new resolution
  and the lid are all just a different layout. Cost: a few screen reads every 2 seconds, only while the notch panel exists.

## D-042: E2E means journeys on the real logic, plus a contract test; real windows stay on the manual checklists (2026-12-16, accepted)

- `tauri-driver` (WebDriver) does not drive the macOS WebView, and a browser test (Playwright) against a stand-in for the
  native side would test the stand-in, which has to copy the Rust rules and so drifts from them. Neither is worth a new
  dependency here.
- The core flows of `TESTING.md` run as journeys in `services/journeys.rs`: one test per flow, doing what a person does in
  order, against real SQLite, a real docs folder and the `Services` that every IPC command calls (a clock that can be
  moved for dates and reminders). Flows: first run and todo undo; quick add in English and Indonesian into Today and
  Upcoming; note to doc, edit, file on disk, and back; an external edit that is refused instead of overwritten; a reminder
  that fires, waits, is snoozed and is done; export, wipe, import.
- `lib/ipc/contract.test.ts` keeps the two lists of commands equal: everything the page calls is registered in Rust, and
  everything registered is called by the page (or listed with a reason). It found `app_info`, a Phase 0 command nobody
  called, which was removed.
- What a journey cannot see (the window, the dialogs, the notch, notifications, VoiceOver, sleep and wake) is covered by
  the manual checklists, which Phase 8 signs off one by one.

## D-043: Crash reports stay on the Mac; force quit is tested by killing; supply chain is checked weekly (2026-12-16, accepted)

- **Crash reports:** a panic hook writes `logs/crash-<time>.log` in the data folder (time, version, thread, message,
  place, backtrace; the newest 10 are kept) and then lets the normal hook run. Nothing is sent anywhere (SECURITY.md,
  promise 2). About shows how many there are and where, so the author can look at one or attach it to a bug by choice.
  The release build aborts on a panic; the hook runs before the abort.
- **Force quit:** `services/killtest.rs` starts the test binary as a writer that keeps saving a big doc and adding todos,
  kills it with SIGKILL at 16 different moments, then opens the data as Pewit does at start: the database passes
  `integrity_check`, every saved todo is there, and the doc is a complete version that is not older than the last save the
  writer reported. Checked against a deliberate bug (a non-atomic write): the test fails on it.
- **Supply chain:** a weekly (and on-demand, and on-dependency-change) workflow runs `cargo deny` (RustSec advisories,
  yanked crates, licenses, sources; the macOS part of the tree) and `pnpm audit`, and checks the licenses of the shipped
  JavaScript. Allowed licenses are the permissive ones plus MPL-2.0. Two advisories (quick-xml, through Tauri's `plist`,
  which only reads Pewit's own plists) and the unmaintained `chrono` are ignored with their reasons in `deny.toml` and
  tracked in KI-040. The vulnerable `time` was updated, which needed `rust-version` 1.88 (the toolchain in use is the
  latest stable, so this costs nothing).
- **Window permissions:** `core:default` is no longer given to any window; each has only the named permissions it uses
  (listening to events; setting its title, closing itself, dragging, where it does so). The CSP lost `asset:` (nothing
  uses the asset protocol and docs only show embedded images) and gained `form-action 'none'`. A test pins both.
- **Not done, and why:** Pewit's own commands are callable by every window (Tauri's default). Limiting each window to its
  own commands (an app manifest plus a permission per command) is a larger change that can only be proved on a real Mac,
  and a mistake would silently break a window: it is KI-041, to be done with the author's hands-on test. Branch
  protection and secret scanning change the GitHub repository's settings and wait for the author's yes (KI-019).

## D-044: Move from `chrono` to `jiff` after step 8.5 and before the beta; no branch protection for now (2026-12-16, accepted)

- **`jiff` instead of `chrono`.** `chrono` is unmaintained (RUSTSEC-2026-0543, no vulnerability). The replacement is `jiff`: it is maintained, and it models what Pewit does (a wall-clock date and time turned into an instant, with a time that is skipped or happens twice at a daylight saving change, D-033) instead of leaving that to `domain/zone.rs`. `time` was set aside: it is already in the tree, but it is careful about reading the local time zone from several threads on macOS, which the reminder scheduler does.
- **When:** after step 8.5, so the date code has stopped moving and the DST, date-parser, journey and force-quit tests are all there to prove nothing changed; before the beta, so the two weeks of daily use test the final code. One PR of its own, no features mixed in, and adding the `jiff` crate needs the author's yes at that time. Sooner only if the weekly audit finds a real vulnerability in `chrono`.
- **No branch protection on `main` for now.** Everything already goes through a pull request with green CI, only the author and the agent push, and the repository is private (where protection may need a paid plan). It is turned on (PR required, CI required) when another person contributes or the repository becomes public (KI-019). Secret scanning is also left as it is; signing keys and certificates live only in CI secrets (SECURITY.md, release checklist).

## D-045: The Pewit (Settings) window exists only while it is open (2026-12-15, accepted)

- **Why:** idle memory was about 189 MB against a budget of 100 MB. A webview costs 40 to 50 MB, and the Pewit window (first-run setup and Settings) was alive from start though it is rarely used (KI-042).
- **What:** `tauri.conf.json` has no window at start. `native/main_window.rs` makes the window when it is opened and it is destroyed on close. It opens at start only while the first-run setup is not done, and from the menu bar icon ("Open the Pewit window"). The panels are untouched, so shortcut to panel does not change.
- **Cost:** the first open of Settings makes a webview (a short wait, not yet measured). Settings does not keep window state between opens.
- **Panels on screen at start:** with no ordinary window the app is not active after launch and macOS keeps the panels off screen until the first click. `native/panels.rs` activates the app and shows the panels again 300 ms after `Ready` (earlier is ignored by macOS). Checked with the window list of the release build (4 launches out of 4).
- **Settings button:** the notch and the sticky panel each have an "Open Settings" button (`settings_open` command; in the narrow sticky panel it is in the "more" menu). The panels are alive from start, so nothing has to be opened first to see them.
- **Result:** idle about 100 MB with both panels, about 149 MB with Settings open (`PERFORMANCE.md`).

## D-046: Each window may call only the commands of Pewit that its page needs (2026-12-15, accepted)

- **Why:** every window could call all 87 commands (Tauri's default for app commands). The pages only load local files under a strict CSP, but a bug in one page (an injected script) would have had the Settings commands, the data and the file exports (KI-041).
- **How:** `build.rs` registers the commands with the permission system (`AppManifest`). `permissions/*.toml` groups them in named sets (`pewit-data`, `pewit-settings`, `pewit-notch` and so on); each capability in `capabilities/` (`main`, `notch`, `sticky`, `editor`, `reader`) lists the sets or single commands its page uses. A command that is not listed is refused before it runs.
- **What each window gets:** `main` (Settings and setup) the settings commands plus `spaces_list` and `spaces_update`, and no todos, notes or docs; the two panels the data, docs, capture and their own window control; the editor and the reader only the doc commands they use and the exports.
- **Kept honest by tests:** `lib/ipc/permissions.test.ts` resolves the real files to a list of commands per window and compares it with what each page calls; `security.test.ts` still limits the plain window permissions; `contract.test.ts` keeps the page and the command list equal. A new command must be added to `build.rs`, to a set, to a capability and to the test.
- **Proved on a real build:** with the notch's own commands taken out of its capability, the notch no longer opens; with them back it does.

## D-047: Dates and time zones are `jiff`, behind `domain/civil.rs`; `chrono` is gone (2026-12-15, accepted)

- **What:** the wall-clock types are `jiff::civil::{Date, DateTime, Time, Weekday}`. `domain/civil.rs` is the one place that knows how `jiff` spells them: building a date or time without panicking (`None` for 31 February), moving by whole days with saturation, `YYYY-MM-DD` and `HH:MM` in and out, UTC milliseconds, ISO week. `chrono` was removed from `Cargo.toml` and the `deny.toml` exception for RUSTSEC-2026-0543 with it; `cargo deny` is clean.
- **Zones:** `SystemZone` reads the Mac's zone through `jiff`, resetting jiff's cached system zone each time so a change is noticed (as before). A time that happens twice or never is read from `jiff`'s ambiguity result; for a gap the code still steps forward minute by minute to the jump, so the behaviour of D-033 is unchanged.
- **Proof it did not change behaviour:** the existing date-parser, recurrence, reminder, DST and journey tests pass as they were written. Two things the guards caught and fixed: `ISOWeekDate` equality includes the weekday (so "next friday" needs the year and week only, `civil::iso_week`), and the strict civil types turn an impossible date into `None` instead of a panic. New tests compare a real zone database (New York) with the hand-built DST test zone at every edge (gap, fold, the hours around them).
- **Not changed:** stored text is still `YYYY-MM-DD` and `HH:MM`, instants are still UTC milliseconds, no migration of data.

## D-048: Apache-2.0 with a separate brand; direct release first, Mac App Store later (2026-12-15, accepted)

- **License: Apache-2.0.** The source is open from the start. A strong copyleft license (GPL, AGPL) does not fit the Mac App Store terms, and the author plans an App Store release, so it is not used. Apache-2.0 over MIT: the same freedom to use and sell, plus a patent grant and an explicit statement that the name is not licensed. `LICENSE`, `NOTICE`, and the `license` fields of `Cargo.toml` and `package.json` say so.
- **The brand is not licensed.** The name "Pewit", the logo and the app icon stay with the project (`TRADEMARKS.md`): forks are welcome under another name and icon. This is how a paid App Store build is protected from a copy of the code, since the license cannot do it. The name itself still depends on the trademark and domain check (D-008, KI-017).
- **Direct release first:** a DMG on GitHub Releases (signed and notarized once the Apple account exists, with the updater).
- **Mac App Store is a separate, later project, not a variant build** (corrected the same day; D-011 already said so). The notch layer uses Tauri's `macos-private-api` and a `tauri-nspanel` private selector, which Apple rejects, so the App Store needs that layer rewritten natively (SwiftUI/AppKit with public API) and the App Sandbox adopted (the user-chosen docs folder needs security-scoped bookmarks; backups and exports go through system dialogs; Screen Recording and global shortcuts to be checked under the sandbox). It is decided after the direct release has users; nothing in the direct track depends on it.
- **Rejected:** AGPL or open-core now (it blocks the App Store path and needs every contributor to sign a CLA); MIT (no patent grant, nothing about the name); closed source first (it loses the early feedback of open source and does not make an App Store release easier).

## D-049: Semantic Versioning, one app version, `vX.Y.Z` tags and GitHub Releases (2026-12-15, accepted)

- **SemVer** (`MAJOR.MINOR.PATCH`) with one version for the whole app, kept equal in `package.json`, `tauri.conf.json` and `Cargo.toml` (a test checks it). Pre-releases are `1.0.0-beta.N` and `1.0.0-rc.N`; the first release is `1.0.0`.
- **Every release is a tag `vX.Y.Z` on `main` and a GitHub Release** with the changelog section as its notes, the signed and notarized DMG with its SHA-256, and the updater files. Betas are marked pre-release so they never become "latest", and the updater feed only reads stable releases.
- **Changelog:** `CHANGELOG.md` (Keep a Changelog) is the source of the release notes; entries are added in the PR of the change, and the release PR turns `Unreleased` into the version.
- The steps are in `docs/RELEASING.md`.

## D-050: The Apple Developer account waits; the first betas are unsigned (2026-12-15, accepted)

- **Decision:** the paid Apple Developer account is bought a few versions after the first release, when the app has settled. Until then the DMGs on GitHub Releases are **unsigned** and the beta is for people who accept a one-time "open anyway" step. The `Release` workflow already signs and notarizes by itself once the Apple secrets exist (`docs/RELEASING.md`), so nothing has to be rebuilt later.
- **What it costs:** a Gatekeeper warning on first open; the Screen Recording permission is tied to the code signature (KI-026), so it may be asked again after an update; no Mac App Store and no notarized updater yet. None of it blocks the author or the beta.
- **The bundle ID `app.pewit.desktop` and the name must not change** once the first signed build ships, so the name check below is done first.
- **Name check, 2026-12-15 (not legal advice):** no Mac App Store app named Pewit (the store search only finds an unrelated game); `pewit.app` registered 2026-03-10 and `pewit.com` since 2000 (a domain marketplace); `pewit.dev`, `.io`, `.so` and `.sh` show no registration (confirm at a registrar); `getpewit.com`, `usepewit.com` and `pewitapp.com` are free. GitHub has an unrelated organization `pewit-tech` and a few empty repositories named pewit; the `pewit` crate on crates.io is a 2025 placeholder for a PipeWire library (Pewit does not publish crates). A formal trademark search (USPTO, EUIPO, Indonesia DJKI, class 9 and 42) is still to do before the App Store.

## D-051: The logo is a lapwing; the artwork is kept with a script that builds every icon from it (2026-12-15, accepted)

- **Choice:** of three options (a lapwing, a notch, a perched bird) the author chose the lapwing: a black and white bird with one clay-orange crest feather (the accent color) on a paper tile. It is the most recognizable of the three, it carries the name (D-008), and it reads at small sizes.
- **How it is made:** the artwork was generated once (`apps/desktop/branding/lapwing-source.png`); `make_icons.py` cuts the bird out, puts it on a clean transparent macOS tile (824 px tile in a 1024 canvas, superellipse corners, soft shadow) and draws the menu bar icon as a black silhouette (a template image, so macOS tints it for light and dark bars). The silhouette is bold and has no legs: the first version kept the legs and the thin crest and read as a spindly speck beside the other menu bar icons (author's report), so the legs were cut, the gaps closed and the shape thickened. `tauri icon` makes the `.icns`, `.ico` and PNG sizes from the master. Running the script again gives byte-identical files.
- **Brand, not code:** the artwork and the icons are not under the Apache-2.0 license (D-048, `TRADEMARKS.md`).
- **Later:** a hand-drawn vector version would give crisper small sizes and a Dock/Finder 16 px variant; the file names stay the same.

## D-052: One Pewit per data folder, by a lock file (2026-12-15, accepted)

- **Why:** the author saw two Pewit icons in the Dock. Nothing stopped a second copy (the DMG one and a build, or `open -n`): both would open the same database, fight over the global shortcut (the second one reports it as taken) and fire each reminder twice.
- **How:** at start, before the database is opened, Pewit takes a lock on `pewit.lock` in its data folder (`native/instance.rs`, `File::try_lock` from the standard library: no new dependency). If another copy holds it, the new copy says so on stderr and quits at once. The system frees the lock when the process ends in any way (quit, crash, force quit), so there is nothing stale to clean up. If the lock cannot be taken for another reason (a read-only folder) Pewit only logs it and starts.
- **Scope:** per data folder, so a development build with its own `PEWIT_DATA_DIR` still runs beside the real app, while a development build on the real folder and the installed app exclude each other (which protects the data).
- **Needs Rust 1.89** (`File::try_lock` is stable from there): `rust-version` is raised from 1.88; CI uses the stable toolchain.
- **Not done:** the second copy does not bring the first one's panel forward. macOS already activates the running app when the same app is opened again from the same place.
- **Proved:** four unit tests, and on a release build a second copy (by `open -n` and by running the binary) quits at once, leaving one process, and a copy started after the first one quits runs normally.

## D-053: Panels are made without `no_activate`, so the Dock shows one Pewit tile (2026-12-15, accepted)

- **Symptom:** the author saw two identical Pewit icons in the Dock with only one Pewit process running; it appeared after quitting (Cmd+Q) and opening again, and earlier as two `exec` icons with `pnpm dev`. It was not two copies (D-052 does not change it).
- **Cause:** `tauri-nspanel`'s `no_activate(true)` sets the app's activation policy to Prohibited and back to Regular while the panel window is made. Each such flip while the Dock is running leaves an extra tile (it disappears when the Dock restarts, which is why it looked random).
- **Fix:** the notch and the sticky panel are built without `no_activate`. They stay non-activating (the `nonactivating_panel` style mask, which is what stops a click on a panel from taking the focus from the app you are in), and the app is activated once after launch anyway (`native/panels.rs`, D-045).
- **Proved:** with a clean Dock, one tile at the first open and one tile after quit and reopen (two before); both panels are on screen and the app is frontmost.

## D-054: A scan that only copied text ends in a small notice, not in the open panel (2026-12-15, accepted)

- **Why:** after reading text from the screen the panel opened with a result card, though the text was already on the clipboard and the person had nothing to decide. The author asked for a lighter signal.
- **When a notice, when the panel:** a notice when something was copied (text, or a code that is not a web link). The panel (as before) when there is something to do: auto-copy is off or nothing was found, a web link was read (it can be opened), an error, or no permission. `features/capture/notice.ts` decides, in one place, for both panels.
- **On a Mac with a notch (the notch panel):** the strip under the notch opens for about 2 seconds with a check, "Text copied" and the first words; it reuses the notch web view, so it costs no memory. The result card is kept 30 seconds more, so opening the panel still offers "Save as note".
- **Sticky panel, or a Mac without a notch (D-054, `native/toast.rs`):** a small card at the top right of the screen, with the same words. It is a native AppKit panel without a web view (a web view is 40 to 50 MB and the memory budget is full), made on the first use and kept hidden. It never takes the focus, ignores the pointer, fades in and out (not with Reduce Motion), follows the Mac's look or the Paper or Ink chosen in Settings, and is announced to VoiceOver. It is shown only when the scan came from the shortcut while the sticky panel is not in use; when the person used the panel's own button, its card shows the result as before.
- **The sticky panel is no longer shown before a scan** from the shortcut (new `sticky_show` command, the page asks for it when there is something to read).
- **Not added:** a Settings choice between notice and panel; auto-copy off already gives the panel.
- **Rights:** `toast_show` is in `pewit-capture` and `sticky_show` in `pewit-sticky` (D-046), with the test that pins them.

## D-055: The repository is public, with install by command and a Homebrew tap (2026-12-16, accepted)

- **Public now:** the beta needs people to be able to download it, and the plan was open source from the start (D-048). Before it was made public the repository was checked for secrets, keys and private files (none, in the code or the history). The author's name and the email of the commits are in the history and become public with it.
- **Protection of `main` (KI-019, D-044):** a pull request is required (no direct pushes, no force pushes, no deleting), and secret scanning with push protection is on. Required status checks are not set: the CI workflows skip docs-only changes and Native depends on a macOS runner that is sometimes not available (KI-020), so a required check would block merges for reasons that are not the code. The author still reads every check before a merge.
- **Install by command:** `scripts/install.sh` (checksum checked, replaces and updates, `--uninstall`) and a Homebrew tap `irfanfaiz25/homebrew-pewit` with a cask made by `scripts/make-cask.sh`. A file downloaded by curl or Homebrew is not quarantined, so the unsigned app opens without the "unidentified developer" step; the cask removes the quarantine flag itself and the script has the checksum.
- **Update:** by running the command or `brew upgrade` again, for now by hand. The updater inside the app waits for the Apple account (D-050).
- **Not done:** a token that lets the release workflow update the tap by itself.

## D-056: 1.0 is signed and notarized; the Apple Developer account is bought near the end of the beta (2026-12-16, accepted)

- **Decision:** `1.0.0` is a signed (Developer ID) and notarized build, as the release acceptance in `PRODUCT.md` says. The paid Apple Developer Program (US$99 a year; the free Apple ID cannot make a Developer ID certificate or notarize) is bought when the beta starts to settle, about its second week, so the approval is done when the beta ends. Until then the releases are `1.0.0-beta.N` and unsigned (D-050). This replaces the idea of shipping an unsigned 1.0.
- **Why:** the scan feature depends on the Screen Recording permission, which macOS ties to the code signature; unsigned builds risk asking again after every update (KI-026). The audience includes people who are not developers. A signed build also opens the way to the in-app updater and to the official Homebrew cask.
- **Enforced, not only written:** the `Release` workflow stops before building when a tag without a `-` (a stable release) has no Apple secrets, or when the secrets are half set. A signed build is checked by `scripts/check-signing.sh` (Developer ID, hardened runtime, accepted by Gatekeeper as notarized, ticket stapled) before the release is created, and the release notes say whether the build is signed.
- **Steps for the author** are in `docs/RELEASING.md` (Signing).
- **Also decided:** `docs/PRIVACY.md` is the long form of the privacy promises; it is updated in the same change as anything that touches the network (the updater, and later the MCP server).
- **Rejected:** shipping 1.0 unsigned for developers only (it keeps the permission problem and weakens the acceptance criteria); a self-signed certificate (Gatekeeper still refuses it, and its effect on the permission is untested).

## D-057: Unsigned builds are still sealed with an ad-hoc signature (2026-12-16, accepted)

- **Found by the author's request to test the install paths:** a copy of `1.0.0-beta.1` with the quarantine flag (what a browser download has) showed "Pewit is damaged and can't be opened. You should move it to the Trash", with no way around it. The bundle's signature was broken (`code has no resources but signature indicates they must be present`): the Tauri build only left the linker's signature on the executable. The install command and Homebrew did not show it because a file downloaded by curl or the cask has no quarantine flag.
- **Fix:** an unsigned build is built with `APPLE_SIGNING_IDENTITY=-`, an ad-hoc signature that seals the whole bundle (`codesign --verify --deep --strict` passes). A quarantined copy then shows the normal "Not Opened" window with Open Anyway in Privacy and Security. The release workflow checks the seal of every DMG it builds.
- **Not changed:** this is still not a Developer ID signature; D-056 stands (1.0 is signed and notarized). Beta 1's DMG stays as it is (the README says to use the command or Homebrew for it); `beta.2` has the fix.

## D-058: A living roadmap, a repeatable UX review, and the beta split into numbered sub-phases (2026-12-16, accepted)

- **Roadmap:** `docs/ROADMAP.md` holds Now (the beta), Next (to 1.0), Later and Ideas as cards (`R-xxx`) with a problem, a proposal, a size, an `impact × confidence ÷ effort` score, a status and links. Ideas start in Ideas; a move needs one sentence of why; reviewed every two weeks and after each release. Only the next work becomes tasks in `IMPLEMENTATION_PLAN.md`.
- **UX review:** `docs/UX_REVIEW.md` walks ten journeys with five criteria (speed, findability, feedback, recovery, access) and three severities; it is repeated at the end of each beta and its findings become cards or known issues. GitHub issue forms (`bug`, `ux`, `idea`) feed both.
- **Phase 9 split:** 9A polish (`beta.3`), 9B Check-in v1 (`beta.4`), 9C in-app updater (`beta.5`), 9D two weeks of use and the release candidate (the Apple account is bought then), 9E signed `1.0.0`. Check-in and the updater are betas because neither needs the Apple account: the updater has its own Tauri key; only signing (9E) needs Apple (D-056).
- **Why:** the author wants a plan that follows new needs (a daily standup) without losing order, and an evaluation that is evidence, not memory.

## D-059: A todo's time makes a reminder; 9A scope (2026-12-16, accepted)

- **Decision:** a todo with a date and a time also gets an ordinary linked reminder (no new table, no migration). Quick add shows a bell in the preview; it can be switched off for that todo, and the setting "Remind me at a todo's time" (default on, key `todo_time_reminder` in `settings`) sets the default. Editing the time moves the reminder, clearing it removes it, completing the todo silences it (the store already did), and a time that has already passed makes none.
- **Only Pewit's own reminder is touched:** a reminder is moved or removed only when it still fires at the todo's previous due time and does not repeat. A reminder the user set by hand for another moment is never rewritten. A todo that gets a time later gets a reminder only when the setting is on.
- **Postpone:** (2026-12-21: "today" was added, Alt+←, offered while a todo is open and not already due today; it keeps the time.) "tomorrow" and "next week" count from today, not from the old date; next week is the next Monday after today. Carry-over moves open overdue todos to today and keeps their time. Both are pure date logic in `domain/postpone.rs`.
- **Peek (KI-002):** the strip is now the notch width plus 80 pt a side (about 94 pt of menu bar covered per side with the ear, was about 113). A setting to peek only by shortcut is left for later.
- **Sticky (KI-034):** the panel remembers whether it was showing; in Both mode the global shortcut follows the panel used last (kept for the run, not saved).
- **The notch panel on any Mac:** Settings and the first-run setup now offer Notch and Both on a Mac without a notch. The panel is drawn as a 200 × 32 pt pill at the top center of the screen (the fallback the code already had); Automatic still picks the sticky panel there. Not yet seen on a Mac without a notch (see `TESTING.md`).
- **Not done: clicking a reminder notification (KI-039).** It needs an own `UNUserNotificationCenter` delegate, which means a new dependency (rule 11, needs the author's yes) and can only be verified with a notification from a signed build. It stays open and is asked again before 9E.
- **Why:** U-001 was the only S1 of the first UX review: a time that never rings loses trust.

## D-060: Check-in model (2026-12-16, accepted)

- **Decision:** a **template** (name, days of the week, local time, Spaces, sections, copy format) makes a **check-in** draft at its time on its days. The draft is the user's own data: **Done** (todos completed since the end of the template's last _saved_ check-in, so Monday covers Friday and the weekend; the first one looks back to the start of the last day the template runs on, never more than 14 days), **Plan** (open, not blocked todos that are due today, overdue or marked _up next_), **Blockers** (todos marked _blocked_) and **Notes** (free text). Lines are plain text the user edits; the Space is added to a line only when more than one Space contributes.
- **Flow:** the scheduler makes the draft once per occurrence (a missed one once, marked late, like reminders), a notification says it is ready, a banner and the Check-in tab hold it until it is saved or discarded; a newer draft replaces one nobody dealt with. Copy writes Text, Markdown or Slack to the clipboard. Saving stores the text in the history and moves the start of the next period. Nothing leaves the Mac by itself (D-003); sharing is Copy.
- **Data (migration 0005, append-only):** `checkin_templates`, `checkins`, and `up_next` / `blocked` on `todos`. A template without Spaces means all Spaces. Templates are managed in Settings; the panels only read them (least privilege, D-046).
- **Not in v1:** saving a check-in as a doc per day (`Standups/2026-12-17.md`) and including check-ins in the export (KI-043); more templates than the preset (R-016); a template per Space picker in Settings (it takes all Spaces for now).
- **Rejected:** "since yesterday" as the period (Monday would miss the weekend and a skipped day would lose work); asking the user to tick items one by one (the point is a draft that is almost right).

## D-061: In-app updater (2026-12-16, accepted)

- **Decision:** Pewit can update itself with `tauri-plugin-updater`, used as a library from Rust (`native/updater.rs`); the plugin is **not registered**, so no window gets a new capability and the content security policy stays `ipc:` only. The author approved the dependency and this network call.
- **The only network request Pewit makes:** a plain GET of one small JSON file from GitHub Releases (`https://github.com/irfanfaiz25/pewit/releases/download/updater-feed/latest.json`, or `latest-beta.json`). It carries no data about the user or the Mac beyond what any HTTPS request has (IP address, user agent). It happens only when the user presses "Check for updates" or has switched on "Check once a day" (**off by default**; asking in onboarding is left to 9D). The daily check only tells with a notification, once per version.
- **Nothing installs by itself.** The flow is check, show version and notes, "Install and restart". The download is verified against Pewit's own public key (`src-tauri/updater.pub`, compiled in) by the plugin before anything is replaced; a bad signature leaves the app untouched. A build whose key is still the placeholder shows "cannot update itself" and never makes a request.
- **Channels:** Stable (releases only) and Beta (all published versions). A beta build defaults to Beta, a release to Stable; the user can switch. Two feed files because a pre-release is never "latest" on GitHub.
- **Feed:** a rolling release tagged `updater-feed` holds `latest.json` and `latest-beta.json`. They are written by `.github/workflows/update-feed.yml` when a person **publishes** the release (the release workflow only drafts), after the archive's signature is checked with minisign against the repository's public key. A release built without the updater key is skipped. `scripts/make-update-feed.sh` builds the JSON (tested by `scripts/make-update-feed.test.sh`).
- **Keys:** the author generates a Tauri key pair (not Apple's) and keeps the private key outside the repository: a password manager as the real backup, `~/.ssh` (mode 600, with a password) as a local copy, and the GitHub secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Losing it means installed copies cannot update and need a manual install. `scripts/set-updater-key.sh` writes only the public key into the repo and refuses anything else.
- **Known limit:** the app replaces itself in place. Until it is Developer ID signed (9E), macOS may ask for Screen Recording again after an update (KI-026). A copy installed by Homebrew is updated in place too; `brew upgrade` still works.
- **Rejected:** the JavaScript plugin from the webview (needs `connect-src` for GitHub and a capability on a window); checking at every start (a request on each launch); installing without asking; `releases/latest/download` as the feed (a beta is never latest).

## D-062: Beta feedback round 1, scope and budget (2026-12-16, accepted)

- **Decision:** the author's first round of beta feedback becomes Phase 10 (`1.0.0-beta.6`, before 9D), delivered on one branch with one commit per task and **one PR at the end** (the author's choice for this round; an exception to one PR per task).
- **Interpretations confirmed by the author:** "pick a note to pop up" is a note popped out as its own small floating window; "repeat task" is a **series** of dates (chosen dates, weekly or monthly) where only the next open occurrence shows and completing it brings the next; "minimize / maximize" for the sticky is collapse to the title bar and expand to the screen's height, not minimize to the Dock; an unpinned sticky comes to the front while Pewit is active and falls behind when another app is clicked.
- **Added by the plan:** smart paste (a pasted list becomes tasks, with a preview and "N tasks / 1 task with N steps"); "Recently deleted" for 30 days, because bulk delete must be recoverable beyond an undo toast; note checklists to steps or tasks (R-015); steps can become tasks.
- **Memory budget stays** at 100 MB idle and 150 MB with one window (`PRODUCT.md`). Measured last at about 75 MB and 106 MB, so there is room. New tier: **at most +25 MB per popped note, at most three open**; if a WebView per note costs more, pop-outs are drawn inside the sticky panel instead. The rich editor is loaded only while editing.
- **Editor direction:** a live-preview Markdown editor on CodeMirror 6 (already a dependency); notes and docs stay Markdown. To be confirmed by its own decision after the 10G spike.
- **Why:** these are the frictions of real daily use; 9D should run on the feature set 1.0 will have. Raising the memory budget before measuring would remove the pressure that keeps Pewit light.
- **Rejected:** raising the idle budget now; a ProseMirror/Tiptap editor (heavy, a second format); minimize to the Dock for a panel; showing every occurrence of a series in the list.

## D-063: The unpinned sticky floats while Pewit is active; Dock click and sizes (2026-12-16, accepted)

- **Finding (item 13):** the sticky is a non-activating panel at the normal window level when unpinned. Switching to Pewit (Cmd+Tab, Dock) activated an app with no window able to keep the focus, so the full-screen app came back on top at once.
- **Decision:** an observer of `NSApplicationDidBecomeActiveNotification` / `DidResignActiveNotification` (`native/activation.rs`, objc2 only, the `NSNotification` feature of `objc2-foundation`, no new crate) sets the level: floating while pinned **or while Pewit is active**, normal otherwise (`domain::placement::sticky_floats`). On activation a showing sticky is ordered front and made key, so Pewit keeps a key window; when the Settings window is open it keeps the focus and the sticky is only ordered front.
- **Dock click (item 14):** `RunEvent::Reopen` shows the sticky (unfolding a collapsed one) when the sticky exists, otherwise asks the notch to open (`notch://open`, which never closes it).
- **Sizes (item 15):** normal, collapsed (72 pt title row) and expanded (the screen's visible height, same width), computed in `domain/placement.rs` and applied by Rust, which owns the frame. They skip the resize limits on purpose. The size is kept for the run only; while collapsed or expanded the saved placement keeps the normal size at the new spot, so a restart opens at the normal size. Resizing by hand ends a collapsed or expanded size.
- **Not verified yet:** the activation behaviour over a full-screen app needs a person at the screen (`TESTING.md`, Phase 10A).
- **Rejected:** `hidesOnDeactivate` (hides instead of lowering); always floating when unpinned (that is what pin means); minimize to the Dock (a panel has no Dock tile of its own); animating the native frame (costly, and the content already has its own motion).

## D-064: The beta.6 data model and export version 2 (2026-12-16, accepted)

- **Decision:** one migration, `0006_beta6.sql`, holds the data of all of Phase 10: a star and a series link on todos; a colour (`none` or one of the eight note colours of `DESIGN.md`), a popped flag and the popped window's frame on notes; a `todo_steps` table; a `todo_series` table. Indexes for the new sorts per Space.
- **Steps** belong to a todo: a soft-deleted todo keeps its steps (a restore brings them back); purging the todo removes them through `ON DELETE CASCADE`. They are exported only for todos that are not deleted.
- **Series** keep their rule as JSON checked by `validation::series_rule` (chosen dates; weekly days as a bit mask; days of the month; weekly and monthly may end on a date or after a count). `rule_kind` repeats the kind for queries. `todos.series_id` has no foreign key: a todo whose series is gone stays an ordinary todo. Deleted series are purged after 30 days like the rest.
- **`pop_frame` is not part of `Note`:** it is window state for one Mac, read and written by the native side (10G), and is not exported.
- **Export version 2:** adds `steps` and `series`; the new todo and note fields default when absent, so version 1 files import unchanged. Import order is spaces, series, todos, steps, notes, docs, reminders; a step without its todo is skipped and counted, a todo whose series did not come along loses the link and is kept. Pewit beta.5 refuses a version 2 file as "too new" rather than dropping steps and series silently.
- **Only what is used now is in the repositories** (insert and the export's lists); the commands that change stars, steps, series and note colours arrive with their features, so there is no dead code.
- **Rejected:** one migration per feature (the schema would change five times in one beta); a foreign key from `todos.series_id` (a deleted series would block or cascade into the user's todos); keeping export version 1 (an older Pewit would import a new file and lose the steps and series without saying so).

## D-065: Managing tasks: one bulk command, the star, sorts in the UI, Recently deleted (2026-12-16, accepted)

- **The star means important now.** Since 9B the row's star icon meant "up next" for the check-in. The feedback asks for a star like a favourite, so the star becomes `todos.starred` (`S`, the row button, a filled accent star) and "up next" moves to a **sun** icon, shown on the row only while it is on, and to the row menu (Up next / Blocked as checkboxes). The check-in is unchanged.
- **One command for changes to many todos:** `todos_bulk` takes an action (`setDone`, `setStarred`, `delete`, `restore`, `move`, `place`) in one transaction and returns the todos **as they were before**, which is exactly what the undo needs. A todo that is gone or already in that state is skipped, so a list a moment out of date never fails the whole change. One row's "Move to…" uses the same path, so there is one way to move and one way to undo it (`place` puts back the Space and position). The plan's `todos_update` with `space_id` was not built for that reason. At most 10,000 todos per change (raised from 1,000 by D-074).
- **A move takes the series along** (`todo_series.space_id`), so the next occurrence of a repeating task lands in the new Space. Archived Spaces cannot receive todos.
- **Sorting is done by the UI**, because A to Z must follow the user's language (`Intl.Collator`, numeric) and the lists are small; Rust only **remembers** the choice per Space and view (`todo_sorts` in the settings table, at most 500 entries, a damaged value counts as none). Completed todos stay below open ones in every sort. Dragging and `Alt`+arrows are off while sorted or filtered, since a manual move would land somewhere the user cannot see.
- **"Starred only" is a filter for the session**, not remembered: a filter that survives a restart hides todos without the user remembering why.
- **Row menu and shortcuts:** a "⋯" menu holds Star, Up next, Blocked, Move to tomorrow, Move to… (a second level listing the Spaces), Duplicate and Delete, with their keys. `DropdownMenu` gained separators, key hints, checkbox items, a second level and a way for the owner to open it (`M`). Delete left the row (hover ✕) for the menu and `⌫`, which keeps the row calm next to the star.
- **Duplicate** copies title, notes, due, star and the open steps; not the done state, flags, reminder or series. The copy is placed right after the original (renumbering when the gap is used up) and takes the focus.
- **Recently deleted** lists deleted todos, notes and **docs** (docs were already soft-deleted with their file in the trash folder). Restore uses each kind's own restore (a doc whose name was taken gets a numbered one); "Delete now" asks first and removes the row, its reminders and, for a doc, its file. It never touches an item that is not deleted.
- **Purge timing:** at start, and with the hourly check of the backup thread that already exists, instead of the scheduler's next deadline the plan named: the scheduler is about reminders, and a second loop would be a new thread for one cheap query.
- **Dropped:** dragging a row onto a Space in a sidebar (the panels have no sidebar; the menu and `M` do the job).
- **Rejected:** sorting in SQL (no locale collation in SQLite without an extension); remembering sorts in `localStorage` (not in backups or export, and nothing else in Pewit uses it); one command per bulk action (six commands with the same shape); a hover ✕ next to the new star and menu (three hover buttons crowd a narrow row).

## D-066: Lists you can see: All Tasks, hide completed per view, links in plain text (2026-12-16, accepted)

- **"Open" is shown as "All Tasks"** ("Semua Tugas"); the view key stays `open`, so remembered sorts (`<space>/open`) and the code keep working. A rename of the key would need a settings migration for no gain to the user.
- **Show completed is remembered per view, in Rust** (`todo_done_hidden`, a JSON list of view keys, commands `todos_done_hidden_get`/`_set`). Per view because "Today" without what was done today is a different wish from a tidy "All Tasks". Kept in the settings table, like `todo_sorts`, so it is in backups and survives a restart; unknown views are dropped. The Done view cannot hide them. Today and Upcoming now ask for completed todos too (still only the last day's, as All Tasks), so they can be shown or counted; hiding is a filter in the UI, so toggling never reloads.
- **Where the toggle lives:** a checkbox item "Show completed" in the existing sort menu (`⌘⇧H` anywhere in the panel), not a new header button: the header is already full in a narrow sticky (see the header fit). When hidden, a quiet "N completed · Show" line under the list brings them back, and the sort button counts as active. Completed rows are dimmed (70%) as well as struck through.
- **Links without a dependency:** `lib/linkify.ts` finds `http(s)://` and `www.` addresses in plain text (trailing punctuation and unbalanced brackets trimmed, a dotted host required, at most 2,048 characters); markdown-it's linkify is not used because the panel does not load markdown-it and it would pull `linkify-it` into the panel bundle. Docs keep their editor's own Cmd+click (`features/docs/editor/links.ts`).
- **Cmd+click opens a link, Cmd+click elsewhere still selects.** Links are spans inside the title button, not focusable and inert on a plain click, so a click still edits and the row keeps one tab stop. Keyboard and VoiceOver users reach the same links from the row menu ("Open link", or a list when there are several, from the title and the notes) and from a note's link button. A dotted underline marks a link; while Cmd is held (`<html data-meta>`, `lib/metaHint.ts`) it turns into an accent link with a pointer on hover. Opening goes through `open_link`, which checks the scheme natively again.
- **Rejected:** links that open on a plain click (a todo title is a button to edit; a stray click would leave the app); real `<a>` elements inside the title button (nested interactive content); hiding completed in SQL (the counts and the "N completed" line need them anyway, and lists are small).

## D-067: Smart paste: Rust splits, quick add reads each line, one command makes them (2026-12-16, accepted)

- **Splitting is pure Rust** (`domain/paste.rs`): list markers (`-`, `*`, `+`, `•`, `1.`, `1)`) and checkboxes (`[ ]`, `[x]`) are removed only when a space follows, so "-5 degrees" and "3.5 hours" stay whole; up to three digits count as a number, so "2026." is not one. Blank lines and markers alone are dropped. A line indented deeper than the list's outer level is a step of the task above (one level; deeper is still a step). Limits: 100 lines, 1,000 characters a line, with a note in the preview when something was left out.
- **Each line is read by the existing quick-add parser**, both for the preview (`todos_parse_paste`) and again when the tasks are made (`todos_create_many` takes the edited lines, not titles and dates). One parser, so the chips and the result never disagree, and an edited line is read like a typed one.
- **The preview only opens for a list:** a paste with a line break that leaves two lines or more. Anything else pastes as before; Esc on the preview pastes the text as one line where the caret was. The add button has the focus, so paste then Enter makes the tasks. "1 task with N steps" is chosen at first only when every other line is indented.
- **One command, one transaction, one undo:** `todos_create_many` checks every line before the first insert (a bad line saves nothing), places the tasks at the end of the Space in order, adds the steps, and makes reminders for tasks with a time as quick add does (the setting decides). Undo deletes them like any delete (`todos_bulk` delete), so they also stay in Recently deleted for 30 days; a hard delete would be a second kind of delete for one case.
- **"Make tasks" elsewhere** hands the text to the panel session, which switches to Todos and opens the same preview in quick add: from the note editor (the selected text, or the whole note; the note is saved first so nothing typed is lost) and from a scan result with text.
- **Rejected:** parsing in TypeScript (a second date parser); a dialog window for the preview (quick add is where the paste happened); making the tasks straight away with only an undo (a wrong split of a long paste is worse to clean up than one Enter).

## D-068: Steps are their own records, saved as they change (2026-12-16, accepted)

- **Commands per change** (`steps_list`, `steps_counts`, `steps_add`, `steps_rename`, `steps_set_done`, `steps_reorder`, `steps_delete`, `steps_restore`, `steps_to_tasks`; `services/steps.rs`). A step change is saved at once and is not part of the todo editor's Save or Cancel: the steps are a list the user works through, and losing ticks on Esc would be worse than an edit that cannot be cancelled. Each change announces the todo as changed, so "2/3" updates in every window.
- **"2/3" comes from one query per Space** (`steps_counts`, loaded with the todos) instead of new fields on `Todo`, which every todo constructor, the export and the bindings would have had to carry.
- **Reorder sends the whole order** (`steps_reorder` with every id once) and renumbers; a checklist is at most 100 steps, so this is simpler than gap positions and cannot leave two steps on one spot.
- **Delete is for good, with an undo** (`steps_restore` puts the exact steps back, skipping one whose todo is gone or that exists already). Steps of a deleted todo stay (D-064) and are out of reach until it is restored.
- **A step becomes a todo** with its title and its todo's due date and time, right after that todo (several keep their order), in one transaction; the step is removed. The undo deletes the new todos and restores the steps (two calls, each safe to repeat).
- **Completing a todo leaves its steps as they are, and ticking every step does not complete the todo**; the list offers "Complete it too?" in a toast (no dialog) when the last step is ticked on an open todo. The check-in reads todos only, so a step is never a line of its own.
- **Note checklists:** "Make tasks" on a note without a selection takes its `- [ ]` lines (indents kept) when it has any, so the 10E preview can make them tasks or one task with steps.
- **Rejected:** saving steps with the todo's Save (ticks lost on Esc); counts on `Todo`; a confirmation dialog for completing the task.

## D-069: Note colours: the Space tints, a note menu, no reordering (2026-12-16, accepted)

- **The colours are the eight Space pill tints plus none** (`--pill-<name>-bg`), so there are no new tokens. In Ink the tints are see-through, so a coloured note lays the tint over `bg.card` (`features/notes/noteColors.ts`); text stays `ink`, whose contrast on the tints is already checked by `contrast.test.ts`.
- **A note menu ("⋯")** holds Colour (a second level with a swatch per colour, the current one ticked), Turn into a doc and Delete; the pin and the link button stay on the row. Two hover buttons fewer, like the todo row (D-065). `DropdownMenu` items gained an optional `swatch`.
- **A colour change does not touch `updated_at`**, so the note keeps its place in the list (sorted by last change of its words); `notes_set_color` is its own command.
- **Rejected:** a colour row of dots on the card (crowds a narrow sticky); new pastel tokens for notes (two sets of the same colours to keep in step).

## D-070: The note and doc editor: CodeMirror live preview, a toolbar, lazy chunks (2026-12-16, accepted)

- **One editor for notes and docs: the CodeMirror 6 editor docs already had** (`MarkdownEditor`, live preview from `liveMarkdown`: marks hidden off the cursor line, checkboxes, links, table grids). A note opens it in a `compact` look (13px, no side margins, grows to about 12 lines then scrolls).
- **Formatting is pure Markdown edits** (`features/docs/editor/formatting.ts`): bold (`**`), italic (`_`), link (`[text](https://)` with the address selected), and bulleted, numbered and task lists. Each toggles; a list replaces another kind of marker and keeps indents. Keys `⌘B`, `⌘I`, `⌘K`, `⌘⇧7/8/9`, bound before the default keymap; the same commands sit on `EditorToolbar` (an ARIA toolbar: one Tab stop, arrows between buttons, a press keeps the selection). Notes and docs stay plain Markdown on disk.
- **In a note, Cmd+Enter saves** (the owner's `onSubmit` wins over ticking a task; a click still ticks one); in a doc it still ticks the task on the line.
- **Lazy chunks:** the note body editor (`React.lazy`) and the doc editor and reading windows (`main.tsx`) load on first use. The panels' bundle went from 1,181 kB to 500 kB; CodeMirror (522 kB) and `markdown-it` (101 kB) load only when a note is opened for editing or a doc window opens. Reading a note in the list stays plain text.
- **Rejected:** ProseMirror or Tiptap (a new, heavy dependency, and a document model that is not the Markdown on disk); a separate textarea toolbar for notes (two ways to edit Markdown to keep in step).

## D-071: Popped-out notes are real windows, at most three (2026-12-16, accepted)

- **A popped note is a small native window of its own** (`native/note_window.rs`, label `note-<id>`, `?w=note`): a title row it is dragged by with the traffic lights on it (overlay title bar), the window's own pin (always on top), a menu (colour, put back), the live Markdown editor (`pane` look) and the toolbar. Typing saves after 0.6 s; Cmd+Enter and closing save at once. Changes made in the panel show in the window while nothing there is unsaved.
- **At most three out at once** (`pop::MAX_POPPED`, checked in `notes_pop_out`; a fourth says "Up to 3 notes can be out at once"). Each is one more WebView; the D-062 budget is +25 MB a window.
- **Kept with the note:** `popped` and `pop_frame` (JSON: frame and pin; columns from migration 0006). The frame is saved 0.4 s after a move or resize and kept on a screen at open (`domain/pop.rs`); the notes out at quit open again at start. Closing a window (the page saves first) puts the note back; quitting Pewit does not. Deleting or turning a note into a doc closes its window and puts it back (`store::notes::set_deleted`).
- **In the list** a popped note shows a pop-out mark; a click brings its window forward instead of editing it in the panel, so the note is never edited in two places at once.
- **Least privilege:** the `note` capability allows only `notes_get`, `notes_update`, `notes_set_color`, `notes_pop_in`, `note_window_set_on_top`, links, the look, dragging and the title.
- **Memory measurement still to do on a Mac** (it needs the built app): one, two and three windows in Activity Monitor, recorded in `docs/TESTING.md`. If one costs more than 25 MB, the fallback from the plan applies (pinned notes drawn inside the sticky panel) and this decision is amended.
- **Rejected:** drawing popped notes inside the sticky panel from the start (no free placement on the screen, which was the request); no limit (memory grows with each WebView).

## D-072: Repeat series: one task, only the next date is a todo (2026-12-16, accepted)

- **A series holds the title, notes, time and rule** (`todo_series`, migration 0006); the rule is chosen dates, weekly (days of the week) or monthly (days of the month, a day past a month's end falls on its last day), with an optional end (a date or a count). Weekly and monthly rules carry a `start` date so "after 6 times" and "1 of 6" count from a fixed first date. Dates are calendar dates without a zone, so DST cannot move them; the time is the wall time as for any todo.
- **Only the next open occurrence is a todo** (`todos.series_id`). Completing it makes the next one (`services/series.rs::advance`) after the done one, with the series' title, notes, time and star, and a time reminder when "Remind me at a todo's time" is on (D-059). Nothing is made while another open occurrence exists, after the last date, or when the series is deleted. The done one stays in history and the check-in.
- **Missed dates are skipped, not made up:** the next date is the first after the completed one that is not before today (`domain/series.rs::next`).
- **Undo of a completion** (or unticking it) removes the next occurrence it made, for good and not into Recently deleted, as long as it was not edited since; an edited one stays.
- **Editing:** when the title, notes or time of an occurrence change, the editor asks "This one" or "This and the next ones" (the latter is the focused default and also updates the series). A changed rule always applies to the series and counts from today. "Does not repeat" ends the series and keeps the todo.
- **Delete and skip:** deleting the open occurrence deletes the repeat (the row menu says "Delete the repeat", with Undo; restoring it restores the series). "Skip this one" in the row menu drops only this date and makes the next (Undo puts it back and removes the next). This replaces the plan's "deleting offers the same two": skip already is "this one", and a second question on delete would be a dialog for a rare case.
- **Badge:** "2/3" with a repeat mark for a series with an end, the mark alone for an open-ended one (`series_badges`, one query per Space, like `steps_counts`).
- **Quick add** understands `every monday`, `every mon and thu`, `every day`, `every weekday` and `tiap senin`, `setiap senin dan kamis`, `tiap hari`, `tiap hari kerja`; the first date is the first matching day from today (or from a date in the line). The preview says "repeats every Monday".
- **Its own domain module, not the reminder rules:** a reminder repeats a moment (D-059, `domain/reminders.rs`), a series counts dates with an end and an index; sharing the code would have bent both. Repeating reminders stay as they are; R-014 is done by this.
- **Rejected:** creating all occurrences up front (a long list of copies, edits that must touch each, and no end for open rules); RFC 5545 RRULE text (a dependency or a parser for far more than the three rules asked for); asking "this one or all" on delete (see above).

## D-073: The notch as an island: one queue in Rust, drawn by the notch page or natively (2026-12-16, accepted)

- **What shows:** a scan that copied text or a code, a reminder that fired (with Snooze 10 min and Done), a check-in draft that is ready, and an update found by the daily check. One at a time from one queue in Rust (`domain/island.rs`, `native/island.rs`), at most four waiting. A newer copy replaces a waiting one, and a full line drops a confirmation before an alert. Each has its own time: a copy 2.2 s, a reminder 8 s, the others 6 s. The pointer on the island keeps it, and leaving it gives 1.5 s more. A click opens the panel for a reminder or a check-in (they wait there), Settings for an update.
- **Undo toasts stay in the panel's list:** they belong to the list the person is looking at, and the island would show them above an open panel.
- **Where it is drawn:**
  - **When the notch panel exists** (Notch or Both, also on a Mac without a notch with its 200 × 32 pt pill), its page draws the island. It is a fourth frame of the same window (`NotchLayout.island`, at least as wide as the peek strip, one 52 pt row under the notch), and its shape grows with the `clip-path` it already animates. There is no new window and no memory added. The page says when a message is done (`island_finished`), and a 60 s watchdog ends one it never answers. While the panel is open nothing grows: a reminder or check-in is already in the panel, and anything else waits until it closes.
  - **With the sticky panel alone,** `native/island_panel.rs` draws it natively, with no web view: a black shape that grows out of the notch outline (or the fallback pill) with an icon, a title and a line. It replaces the top-right notice of D-054. It never takes the focus. A click opens the sticky (or Settings), and a tracking area keeps it while the pointer is on it. It has no Done or Snooze buttons; those are a click away in the sticky's reminders bar.
- **Island or notification, never both and never neither:** an alert goes to the island when "Show alerts in the notch" is on (the default) and someone can see the screen. Otherwise it goes to a macOS notification as before. The screen counts as unseen when it is locked, the displays are asleep, another user's session is active, or Pewit is hidden (`native/screen_watch.rs`, from AppKit and the screen-lock notifications). A copy is the person's own action: it always shows in the island and never notifies.
- **Motion and access:**
  - The shape uses `motion.island` (460 ms, a soft spring), and the words fade in after it. With Reduce Motion the shape does not grow; the words crossfade in 100 ms (`.motion-fade`).
  - VoiceOver hears every message from Rust, because the panels never take the focus.
  - The island's buttons are for the pointer. The keyboard way to a reminder is the shortcut, then the reminders bar.
- **Dependencies:** no new crate. Three features of crates already used: `NSTrackingArea` and `NSBezierPath` (`objc2-app-kit`), and `NSDistributedNotificationCenter` (`objc2-foundation`).
- **Not verified yet:** 60 fps and idle CPU, a Mac without a notch, and the native island need a person at the screen (`TESTING.md`, Phase 10I).
- **Rejected:**
  - A window of its own for the island: 40 to 50 MB for a web view.
  - Showing the island and a notification both: the same alert twice.
  - A second queue in the page: two sources of truth for what shows next.
  - Done and Snooze as native buttons: more AppKit code without a test, for an action one click away.

## D-074: Long lists mount a page at a time; the beta.6 budget (2026-12-16, accepted)

- **The finding:** with 5,000 todos each panel's WebContent took about **1.2 GB** (2,577 MB in total with three popped notes). The cost was linear, about 0.24 MB a row per panel: about 120 KB for the row's hover actions (star, postpone, the Radix menu) and about 60 KB for the rest. `content-visibility` gave about 10 % and was dropped.
- **The fix, without a dependency:**
  - A list mounts **50 rows at a time** (`pagedList.ts`). The next page comes as the end scrolls within 400 px (an `IntersectionObserver`), with the "Show N more todos" button (keyboard and VoiceOver), or when the arrow keys move past the last row. The page count starts again when the Space, view, sort or starred filter changes.
  - A row's actions are made on its **first pointer or focus** and then kept, so an open menu is never removed.
  - The data still loads in full from Rust (2 ms for 5,000 in release), so counts, sorting, Cmd+A and search are unchanged.
- **The bulk limit** goes from 1,000 to **10,000** (amends D-065): Cmd+A on a list of more than 1,000 made the change fail. 5,000 todos complete and undo in about 28 ms (`services/scale.rs`).
- **Measured** (debug bundle with the production page, footprint summed over Pewit and its WebKit helpers, `scripts/measure-memory.sh`; `PERFORMANCE.md`):
  - Auto (one panel, the default), 5,000 todos, idle: **75 MB** (budget 100). Without todos: 61 MB.
  - Both panels, no todos: 98 to 103 MB. With 5,000 todos: **124 to 143 MB** (budget 100), and **162 to 165 MB** with one window open (budget 150).
  - Three popped notes: 242 MB, about **46 MB per window** against the 25 MB of D-071.
- **Accepted for beta.6 (author, 2026-12-16):** the numbers below stand for now; the 100 / 150 MB targets are unchanged, and a popped note is allowed about 46 MB (amends D-071's 25 MB; its in-sticky fallback stays available). Revisit after the beta feedback. The breaches were: the Both-mode numbers with 5,000 todos, and popped notes above D-071's 25 MB. D-071's fallback is to draw pinned notes inside the sticky. Each web view has a floor of about 32 MB, so a popped note cannot get to 25 MB as a window.
- **Rejected:** a virtual list library (a dependency, and variable row heights with steps and dates); `content-visibility` alone (10 %); fetching pages from Rust (counts, sort and Cmd+A would need the full list anyway).

## D-075: Notch header without a notch, taller notes, move a note (2026-12-17, accepted)

- **Header without a notch:** the notch panel reserved a 200 pt gap in its header for the hardware notch. A Mac without one has only a drawn pill, so there is nothing to keep clear: with `hasNotch` false the header is two columns (tabs, buttons) using the whole width, and tab labels do not wrap. With a notch nothing changes.
- **Taller notes:** the compact editor's height limits are CSS variables (`--note-min`, `--note-max`); a toggle under the editor sets them to 45 vh and 65 vh. No second editor and no setting: it resets each time a note is opened.
- **Move a note:** `notes_update` already took a `spaceId`, so this is menu and undo only ("Move to…", like a todo's). Popped notes keep their menu without it for now.
- **Check-in scope (answer, not a change):** a template with no Spaces chosen covers all Spaces (the default); choosing some limits it (D-060).
- **Rejected:** a bold that works with a space inside the markers (`** text**` is not bold in Markdown, in docs too).

## D-076: The updater plugin is registered (2026-12-17, accepted; amends D-061)

- **What happened:** D-061 used `tauri-plugin-updater` "as a library, without registration". Its builder (`updater_builder()`) reads a state that only registration creates, so the first "Check for updates" panicked (`state() called before manage()`) and the release build aborted. Found from a beta.7 crash report on the author's Mac (the app's own `logs/crash-*.log` named the panic); it was never specific to one Mac.
- **Decision:** register it with `native::updater::plugin()` (the compiled-in key wins) and give `tauri.conf.json` a `plugins.updater` entry, which the plugin needs to start; its `pubkey` is the same key as `updater.pub` (the CLI decodes it when it builds the update archive, and a placeholder there broke that build in beta.8; `scripts/set-updater-key.sh` writes both and a test compares them). No window lists an `updater:` permission, so the pages still cannot call it and nothing else about D-061 changes.
- **Why it got through:** nothing built an updater in tests, and the end-to-end updater test was waiting for a first published release. Two tests now cover it: one builds an updater in a mock app and fails with the same panic when the plugin is not registered, one checks the config entry.
- **Rejected:** keeping the library use by managing the plugin's state ourselves (the type is private), or by calling a lower-level builder (it is crate-private).

## D-077: The notch panel's tabs fold to icons beside the notch, on every Mac (2026-12-17, accepted; supersedes the header part of D-075)

- **Problem:** the four tabs need about 290 pt, but each side of the notch strip has about 200 pt (640 pt panel, 200 pt notch, margins). With a notch, "Check-in" ran under it; D-075 gave a Mac without a notch the whole width, but a notch Mac stayed broken.
- **Decision:** one layout for both. In the strip the selected tab shows its icon and name, the other three are icons only (about 170 pt in all) with an accessible name and a tooltip. The Space pill and the search, scan and Settings buttons stay on the right. The panel keeps its height (440 pt): no extra row, so the todo list loses nothing. A Mac without a notch keeps the drawn pill, so the two look the same.
- **Tried and dropped:** a full tab row under the notch strip (a first version of this decision): it showed every name but took 30 pt from the list, and giving the panel 30 pt more only moved the problem.
- **Rejected:** a tab menu on the notch Mac only (a tab is two clicks away and the two Macs would differ); a wider panel (the width is part of the notch shape, D-024); dropping the page heading ("Todos" appears twice) because it is part of the look (DESIGN.md), left for a later review.

## D-078: Share a doc or note as an end-to-end encrypted link (2026-12-17, accepted)

- **Rule for every network feature from here on:** the network carries what the user chose to send; nothing in Pewit needs it to work. Each such feature is opt-in per action, can be turned off in Settings, works out of the box offline (with a clear "Needs internet"), and has its own entry here and in `PRIVACY.md`. Amends AGENTS.md rule 1 with this second exception (the first is the update check, D-061).
- **What:** a doc or note shared as `https://share.pewit.my.id/d/<id>#<key>`. Pewit encrypts it (AES-256-GCM, a random key per link) and uploads only the ciphertext to a Cloudflare Worker that stores it in R2. The key stays in the fragment, which browsers never send; the viewer decrypts it in the browser with WebCrypto. The server cannot read the title or the content.
- **Lifetime:** 1, 7 (default) or 30 days; R2 deletes everything after 31 days in any case. Taken back at any time with a delete token only Pewit holds (the server keeps its SHA-256), and when the item is deleted; offline take-backs are queued and retried. "Update link" replaces the content and keeps the link and the expiry.
- **Infrastructure:** the author's Cloudflare account; buckets `pewit-shares-dev` and `pewit-shares` (created 2026-12-17, each with a 31-day expiry rule; no other bucket is touched); Workers `pewit-share-dev` and `pewit-share` on `share-dev.pewit.my.id` and `share.pewit.my.id`. The beta domain `pewit.my.id` moves to the release domain later; links expire within 30 days, so the old hostname only needs to live 30 days after the move.
- **New dependencies (approved by the author, 2026-12-17):** `aes-gcm` (RustCrypto) in Pewit, and `reqwest` as a direct dependency (already in the tree via the updater). In `services/share/`: `wrangler`, `@cloudflare/vitest-pool-workers`, `markdown-it` and `dompurify` (the last two as in the app).
- **Keys and tokens in SQLite, not the Keychain:** they sit next to the documents they unlock, so whoever can read them can read the documents anyway.
- **No tracking:** no cookies, analytics, view counts or content logs on the Worker or the viewer.
- **Rejected:** a server-readable link (the server would hold everyone's docs); GitHub Gists (needs an account per user and is public by URL); WebRTC peer-to-peer (both sides online at once); links that never expire in the beta; a password per link (the fragment key already is the secret; later, as an option).
- **Spike result (11A, 2026-12-17):** the format works across the two implementations. A vector made by Node's WebCrypto (`services/share/vectors/v1.json`) opens in Rust (`aes-gcm` 0.10), and sealing the same key, nonce and text in Rust gives the same bytes; any changed byte, a wrong key, a wrong version and a short blob are refused on both sides. The base64url codec is 30 lines in each language (strict, canonical, tested with the RFC 4648 vectors), so no `base64` dependency is needed. `cargo deny` accepts `aes-gcm` and what it brings (`aes`, `cipher`, `ctr`, `ghash`, `subtle`; all MIT or Apache).
- **11B result (2026-12-17), changes to the above:**
  - The rate limit is 10 creations a minute per IP (Cloudflare's limiter only counts 10 or 60 seconds, so "30 in 10 minutes" cannot be expressed); reads and writes of existing links are 120 a minute. A burst stops sooner; a steady person is never near it.
  - `@cloudflare/vitest-pool-workers` is deprecated and renamed `@cloudflare/vitest-plugin` (same project, same maintainers); the new name is used. `esbuild` (already a dependency of `wrangler`), `typescript`, `vitest`, `jsdom` and `@cloudflare/workers-types` are development tools of `services/share/` only.
  - `pnpm-workspace.yaml` denies install scripts for `esbuild` and `workerd` (`allowBuilds`): their binaries ship in platform packages and the scripts only verify them.
  - The viewer page is served with `Cache-Control: no-store, no-transform`. Without `no-transform`, Cloudflare injected its Web Analytics script into the page (the CSP blocked it, but it was still an attempt); this keeps the "no tracking" promise.
  - The server checks the size and the version byte of a blob and nothing else of it. The viewer's "report" link names a share by its id only; the key stays with whoever holds the link.
  - A share's R2 object holds the ciphertext and, as metadata, the SHA-256 of the delete token, the expiry and two timestamps.
- **11C result (2026-12-17), how the core behaves:**
  - A use case never holds the database while it waits for the network: read, talk to the service, then write in one transaction. If Pewit cannot remember a link it just made (the write fails), it takes the link back from the service at once.
  - One live link per item (a partial unique index). "Update link" re-reads the item, encrypts with the same key and a new random nonce, and keeps the link and the end date; an ended link cannot be updated or copied, only removed.
  - Taking a link back is written locally first (`removing`) and then sent; when the service cannot be reached it is retried at startup and after the next delete, and the link shows as "removing" until the service confirms. A flush stops at the first call that cannot reach the service, and sends nothing when nothing is waiting, so a Pewit that never shared makes no request.
  - Deleting a doc or note takes its links back, in the same transaction as the delete. So do promoting a note to a doc and a doc whose file vanished outside Pewit. Restoring an item does not bring its link back; it can be shared again with a new link.
  - Turning sharing off stops new links and updates; taking a link back always works, because it removes data the person put online.
  - Ended links stay in the list for a week, then are forgotten locally; the service deleted them long before.
  - Debug builds (`pnpm dev`) talk to `share-dev.pewit.my.id`, release builds to `share.pewit.my.id`, so developing Pewit never touches the real service.
  - `reqwest` is a direct dependency with the updater's TLS setup (rustls, ring provider; no OpenSSL, no aws-lc) and the `blocking` feature; `rustls` is a direct dependency only to install that provider first. No new crate except `futures-channel` and `futures-sink`, which `blocking` needs. The client is built on the first request and follows no redirects, sends no cookies and no referrer, and speaks HTTPS only.
  - The key and delete token are never returned to the UI; the link, which holds the key, is built on request and copied by Rust.
  - Backups of the database (Settings → Data) contain the keys, like they contain the documents themselves.
- **11D result (2026-12-17), how the UI behaves:**
  - Sharing lives where the item is: a Share menu in the doc window, Share items in the note's menu, a mark on the row. The reader and a popped-out note do not get the commands (least privilege).
  - The first link ever shows a short explainer (what leaves the Mac, who can read it); it is remembered in `localStorage` and never shown again. Nothing leaves the Mac until "Create link".
  - Creating a link copies it at once; the panels say so in the island ("Link copied", "Ends Dec 24"), the doc window says it in a line under the menu.
  - Turning sharing off hides Share and the marks, but Settings still lists the links, so each can be removed.
  - An ended link no longer blocks a new one for the same item: the new link replaces the old row.
  - Offline shows "Needs internet" in the dialog and creates nothing; removing while offline is queued and shown as "Removing…".
- **11E result (2026-12-17), review and hardening:**
  - Logging: neither the Worker nor Pewit prints a link, key, token or text. The one message Pewit prints is a fixed sentence plus an error whose text names no content (`share service unreachable`, `storage error`).
  - Live headers on the dev service were checked: `no-store`, `nosniff`, `no-referrer`, `noindex`; the viewer page's CSP is `default-src 'none'` with same-origin scripts, styles and connections only.
  - The daily clean-up is tested past one page (1,100 ended shares), and a share that ends exactly now counts as ended.
  - Budget: with sharing never used Pewit makes no request (the startup flush sends nothing when nothing waits); the panels read the local list and the setting only, which is a database read.
  - Cloudflare adds its own edge headers and logs (for example NEL); `PRIVACY.md` says so.
  - Production: bucket `pewit-shares` (31-day expiry rule) exists; the Worker goes to `share.pewit.my.id` before the app that uses it is released.
- **Viewer follow-ups (2026-12-17):** task lists (`- [ ]`, `- [x]`) show as boxes and whole `http(s)` addresses are links (no app release needed: the Worker serves the viewer). A reader can tick the boxes; the ticks are kept only in that browser (`localStorage`, per link, matched by position and text, forgotten after 32 days) and never sent or written to the doc. Nothing else is stored in the reader's browser.
- **Plan:** Phase 11 in `IMPLEMENTATION_PLAN.md` (`1.0.0-beta.10`).

## D-079: How many times a link was opened (2026-12-17, proposed)

- **Problem:** the author cannot tell whether a shared link was read. D-078 promised "no view counts".
- **Proposal:** the service keeps one number per link, how many times it was opened, and the day of the last opening. Nothing about who: no IP, no user agent, no per-view row, no cookie. Pewit shows "Opened 3 times, last on Dec 20" in Settings → Sharing.
- **How it counts:** the Worker adds one when it answers `GET /api/v1/shares/:id` (what the viewer does after the page loads). Crawlers and chat previews that do not run the page's script are not counted. A reload counts again and so does the author's own check, so the label says "opened", not "people". Anyone holding the link can inflate it (limited to 120 requests a minute per address); it is a hint, not proof.
- **Where it lives:** R2 cannot add atomically, so one SQLite-backed Durable Object per link holds the number (`ViewCounter`, new class in `wrangler.toml`). It deletes itself with an alarm when the link ends, and a delete of the link clears it, so nothing outlives the share.
- **How Pewit reads it:** `GET /api/v1/shares/:id/stats` with the delete token returns `{ views, lastViewedDay }`. Pewit asks only when Settings → Sharing is open (one request per live link, with a Refresh button), never in the background, and shows the last known number offline. This is a new reason to contact the service, so it follows the sharing switch.
- **For readers:** the viewer footer says "The owner can see how many times this link was opened." `PRIVACY.md` changes from "no view counts" to this sentence.
- **Alternatives:** (A) do nothing: simplest, keeps the promise. (B) the proposal. (C) the viewer sends a separate "viewed" call after decrypting: counts only real readers who have the key, but adds a request and trusts the page. (D) per-view records with country or browser: rejected, it is tracking.
- **Cost and risk:** a Durable Object is a new Cloudflare product (free tier is enough at this scale); the Worker gains one more write per read, so a viral link costs more. A count in the open is a small leak about the link (a stranger who guesses nothing learns nothing: the stats need the delete token).
- **Plan if accepted:** Worker (counter, stats, cleanup, tests with Miniflare) then Pewit (transport, store-less: the number is not saved locally, UI in Sharing, EN and ID) then docs. One PR each. Needs the author's decision: A, B or C.

## D-080: A development build never touches the real data; a newer database is explained, not a crash (2026-12-18, accepted)

- **What happened:** `pnpm dev` and debug builds used the installed app's data folder unless `PEWIT_DATA_DIR` was set. Running the next version's code on it migrated the database to schema 7 (D-078), after which the installed beta.9 refused to open it and crashed on every start ("the database is from a newer version").
- **Decision 1:** a debug build uses `PEWIT_DATA_DIR` when set, and otherwise its own folder beside the real one (`app.pewit.desktop.dev`); its docs live in `<that folder>/Docs`. A release build always uses the real folder and ignores the variable. A development build therefore starts empty (the first-run setup) and cannot move the real database or touch `~/Documents/Pewit`.
- **Decision 2:** refusing a database from a newer Pewit is kept (opening it could lose data), but it now ends in a window instead of an abort: "This version of Pewit is too old for your data", with "Open the download page" and "Quit", in English or Indonesian. Nothing is written; the process exits normally. The check is the existing `DbError::FromTheFuture`; the window is `native/startup_error.rs`.
- **Alternatives:** a read-only fallback (data could look lost or be edited on two schemas), a prompt to downgrade the database (no way back), keeping the crash and a better report (does not tell the person what to do).
- **Cost:** `NSAlert` is one more feature of the `objc2-app-kit` crate already used; no new crate.

## D-081: Choices for Phases 12 to 14: the shared page, sharing round 2, a local MCP server (2026-12-18, accepted)

The author asked for the recommended answer to every open question of the plan. Where a dependency is involved, the PR that adds it names it and says why (rule 11 of `AGENTS.md`).

| #   | Question                      | Decision                                                                                                                         |
| --- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Syntax highlighter            | `highlight.js` core, languages registered one by one, no auto-detection, loaded only when needed                                 |
| Q2  | Languages                     | js, ts, json, bash, sql, yaml, html/xml, css, php, python, diff, markdown, go, rust, dockerfile, swift, kotlin, java, ini, nginx |
| Q3  | Browser tests                 | Playwright (dev only), Chromium and WebKit, a separate CI job                                                                    |
| Q4  | Callouts                      | GitHub alert syntax                                                                                                              |
| Q5  | Linked docs                   | A bundle: one link, one key, up to 20 docs and 1 MiB; not one link per doc                                                       |
| Q6  | Auto-sync                     | Per link, off by default                                                                                                         |
| Q7  | QR code                       | The `qrcode` crate returns a matrix; the page draws it                                                                           |
| Q8  | View counts (D-079)           | Deferred (the author's decision)                                                                                                 |
| Q9  | MCP when Pewit is not running | A clear error, never an automatic start                                                                                          |
| Q10 | First MCP release             | Read-only                                                                                                                        |
| Q11 | Agents sharing                | Only with an approval in the app each time; 1 or 7 days                                                                          |
| Q12 | Agent identity                | APX first; one revocable token per agent, with its own scope and switches                                                        |

- **Why highlight.js:** it runs in the browser under the strict CSP (it only writes `<span class>`), is mature, and is small when only 20 languages are registered; Shiki ships WASM and grammars, Prism is less maintained, starry-night is very large.
- **Why bundles and not one link per doc:** one key and one expiry keep revoke, update and expiry whole; a half-revoked set of linked docs is worse than none.
- **Why not auto-start Pewit from the MCP helper:** it surprises a person who quit the app, and a first start may show dialogs nobody is there to answer.

## D-082: Links inside a shared doc, and fingerprinted assets (2026-12-18, accepted)

- **Anchors (`[MOB-008](#mob-008)`):** the page gives each heading an id of its own (`h-` plus a GitHub-style slug, repeated headings numbered) and wires the links itself. The author's `id`, `name` and `style` are still stripped by the sanitizer (they could shadow the page's elements, "DOM clobbering"). A click scrolls and focuses the heading and **never changes the URL fragment**, because the fragment holds the key: a changed one would break a reload and a copied address. The link's address is the page's own (key included), so "copy link address" still gives a working link. A `#` link that matches no heading becomes plain text.
- **Links to other files** (`other.md`) and addresses the sanitizer drops are shown as muted text with a tooltip ("Not shared with this link"), not as dead links. Linked docs get a real target with bundles (Phase 13D).
- **Tables:** each table sits in a box that scrolls on its own, wider than the text when the screen has room; words are never cut in the middle; short cells (ids, statuses) never wrap; tables of more than 15 rows scroll inside the box with the header kept in view; `:---:` alignment is kept as a class because inline styles are not allowed.
- **Assets:** the script and styles are named after a fingerprint of their content (`viewer.<12 hex>.js`) and cached for a year (`immutable`); the page itself stays `no-store`. A new deploy is seen at once, and a file name never changes its content. The old unfingerprinted names are gone. The Worker answers `304` to a browser's revalidation and `404` (never cached) to anything else it does not have.
- **Budget:** the viewer is checked in CI against ceilings (gzip: script 75 KB, styles 8 KB, page 1 KB); today 58 KB, 2 KB, under 1 KB.

## D-083: Reading aids on the shared page (2026-12-18, accepted)

- **Contents ("On this page"):** built from the headings the page already numbered (D-082), levels 1 to 4, shown only from 3 headings; a first-level heading that repeats the title is not listed. From 64 rem it sits beside the text, sticky and always open (its title is not a control and the keyboard skips it); below that it is a closed disclosure above the text. The current section is marked with `aria-current="location"`, found on scroll (one `requestAnimationFrame` a frame, passive listener). Its links behave like heading links (D-082): scroll, focus, never change the fragment. Beside the text, tables take the column's width instead of the wider 72 rem box, so they never run under the list.
- **Copy button** on every code block, a real `<button>` with a name, reachable by keyboard. It copies the text (never HTML) without its last newline. Where the browser refuses or has no clipboard (an insecure page), the code is selected and the reader is told to press Ctrl or ⌘ + C. The result goes through a status region. No `execCommand` fallback: it is deprecated.
- **Callouts:** `> [!NOTE]`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION` (any case, alone on the first line) become a quote with a class and a title in words, in the page's language; colour is only the second sign. An unknown kind, or text after the marker, stays a normal quote. Done as a markdown-it core rule, so it works in lists and nested quotes and the marker is never in the output.
- **Task progress:** "3 of 7 done" above each outer list of tasks (nested tasks count in their outer list) from 2 tasks, following the reader's ticks; a status region.
- **Header line:** "Updated Dec 18, 2026 · 3 min read". The date is the payload's `sharedAt`; an invalid or out-of-range one is left out rather than failing the page. Reading time counts the doc's own words (before the page adds its labels) at 200 words a minute, and Chinese, Japanese and Korean by character at 400 a minute, never under 1 minute.
- **Left out:** footnotes and definition lists, because each needs a separate markdown-it plugin (a dependency is a decision). Revisit when a real doc needs them.
- **Budget:** unchanged ceilings; script 60 KB and styles 3 KB gzip.

## D-084: Syntax highlighting with highlight.js (2026-12-18, accepted)

- **Library:** `highlight.js` 11 (BSD-3-Clause, on the license list), core plus the 20 languages of D-081, no auto-detection: a block is highlighted only when its fence names a known language or alias (`js`, `sh`, `yml`, `html`, `toml`, `docker`, `kt`, `rs`…). Why this one: no dependency of its own, small per-language modules, output is plain `<span class="hljs-…">`, the same one the author knows from GitHub-like pages. Alternatives: Shiki (needs WASM and large grammars, too heavy for a page of 60 KB), Prism (older, needs more setup for the same languages), a hand-written tokenizer (a lot of code to get wrong).
- **Delivery:** the highlighter is a file of its own (`viewer.<fingerprint>.js`, 35 KB gzip, same cache rules as the rest), named in the page script at build time and fetched only for a doc that has a block with a language, after the page is shown. The page script stays at 60 KB gzip and a test checks that highlight.js is not in it. The CSP is unchanged (`script-src 'self'`).
- **Safety:** highlight.js is not trusted. Its output is kept only when it is made of `<span class="…">` (letters, digits, `_`, `-`, spaces, nothing else, no other attribute) and its text is exactly the input; otherwise the block stays plain. The copy button reads the text, so it still copies the original. Tested with hostile text in nine languages, with the library faked to return markup of its own, and with a library that throws.
- **Cost limits** (highlight.js cannot be interrupted): a block over 100,000 characters, or with a line over 2,000 characters (what makes a regular expression slow), stays plain; all blocks of a doc together are capped at 400,000 characters; highlighting stops after 250 ms and the rest stays plain; the blocks are done one by one with a pause between so the page stays responsive.
- **Colours:** seven tokens (`--code-*`) in both themes, each at least 4.5:1 on the code background (a test reads the CSS and checks every one). Comments are italic and keywords bold, so a block reads without colour; high contrast turns all of them to the text colour.
- **Left out:** line numbers (they make selecting and copying worse).
- **Budget:** page script 60 KB (ceiling 75), highlighter 35 KB (ceiling 60), styles 3 KB (ceiling 8), all gzip.

## D-085: Download, print and the reader's own theme and text size (2026-12-18, accepted)

- **Download .md:** a button under the title. The file is made in the browser (`Blob`, UTF-8, no byte-order mark) from the markdown that was just decrypted, so it is the doc as shared, byte for byte. Nothing is sent. The name comes from the title: path and control characters removed, no leading dots, at most 80 characters, `document.md` when nothing is left.
- **Theme and text size:** Auto (system, the default), Light, Dark; small, normal, large (87.5%, 100%, 118.75% of the root size, so the whole page scales). Kept in this browser only, in one `localStorage` key (`pewit.share.prefs`), for every shared page the reader opens; choosing the defaults again removes the key. Applied before the doc loads, so even the "link ended" page follows them. A browser that refuses storage keeps the choice for the visit. The system theme is written once for the media query and once for the attribute; a test checks that they are the same.
- **Print and PDF:** always light and plain (a test checks the printed colours equal the light ones); no tools, contents, copy buttons or counts; tables and code break across pages with the header repeated; outside links show their address after the words. A link inside the page holds this page's key in its address, so it is marked and never gets one: a printed copy must not carry the key.
- **Not done:** per-doc choices, a separate font choice.

## D-086: Browser tests, health check and operations for the shared page (2026-12-18, accepted)

- **Browser tests:** Playwright (dev dependency only, D-081 Q3) runs the viewer in Chromium and WebKit against the Worker in `wrangler dev` (simulated storage, no secret, no deployed service). They open a real sealed link and check: every part renders; no request to any origin but the page's own; no dialog, page error or console error; a heading link scrolls and focuses without changing the address; the contents mark the reader's place; ticks and theme survive a reload; the copied text and the downloaded file are the original; printing is light and plain; Indonesian; narrow windows and 200% zoom do not scroll sideways; a hostile doc runs and loads nothing; the CSP has no `unsafe-*` and no host. A separate CI job, so a slow browser download does not hold the quick checks.
- **Every test has its own client address** (a `cf-connecting-ip` header). The service limits reads to 120 a minute per address, and a whole run from one address was stopped by its own limit and looked like flaky tests.
- **Found by the tests and fixed:** the last sections of "On this page" were never marked when the page could not scroll far enough; and the page did not set its `lang`.
- **Safari and Tab:** Safari does not Tab to links and buttons by default, so the keyboard-order test runs in Chromium and Safari is on the manual checklist with VoiceOver.
- **A footer inside `<main>` is not a landmark** (HTML-AAM); the page has one `main` and a labelled `nav`, which is what matters, so it was left as it is.
- **Health:** `GET /healthz` returns `{"status":"ok"}` or 503 `{"status":"unavailable"}` after one storage question with nothing to leak; it shares the per-address read limit so it cannot run up storage reads. No data about links or readers. An uptime monitor on it is added after it is deployed.
- **CI deploy:** the workflow already existed (D-078); the token's exact permissions and the steps are now written in `RELEASING.md`. The two secrets are the author's to add; until then deploys stay manual and the workflow stops with a notice.
- **Cloudflare's metrics** (errors, rate-limit hits) are read in the dashboard by the author; the agent does not read the stored Cloudflare login.
- **Security review:** see `SECURITY.md`, "The shared page"; a hostile corpus now runs through the whole pipeline.
- **Not done:** an automated accessibility scanner (axe) was not added: it is another dependency, and the checks that matter here are written as tests and a manual list. Revisit if a scanner is wanted.

## D-087: Extending a link has its own endpoint (2026-12-19, accepted)

- **Why:** the plan said `PUT` takes `expiresInDays`. But `PUT` replaces the content, and Extend must publish nothing: if the doc was edited since the last share, extending through `PUT` would either publish those edits or need the old content again (which Pewit does not keep).
- **What:** `PATCH /api/v1/shares/:id?expiresInDays=1|7|30` moves only the end (now + days, never earlier than it is, so it cannot shorten a link) and keeps the blob, the token and the updated time. `PUT` also accepts the parameter, as planned.
- **App:** `share_extend` (Rust service, command, permission), "Extend link…" in the doc Share menu, the note menu and Settings → Sharing, with the same 1, 7, 30 choices. Offline it is refused with the usual message and nothing is queued. An ended link cannot be extended (as with Update).
- **Alternatives:** only `PUT` (publishes edits by surprise); letting the person pick any number of days (breaks D-078's three choices and the 30-day cap).

## D-088: Changed since shared, QR code, copy with title (2026-12-19, accepted)

- **Changed since shared:** each link keeps a SHA-256 fingerprint of the title and text it last showed (migration 0008, `shares.shared_hash`). The list compares it with the item as it is now, so only an edit to what is shown counts: pinning, colour, moving a note do not, and putting the text back as it was clears the mark. No second copy of the text is kept. A link made before this has no fingerprint and says nothing until it is next updated. An ended link, or an item that cannot be read, is never marked.
- **Where it shows:** "Changed since shared" next to "Shared · ends in…" on the doc and note rows and in the doc window, with "Update link" beside it; in Settings it is in the link's line. The windows re-read the links half a second after edits stop.
- **QR code:** the `qrcode` crate (Q7; MIT or Apache-2.0, no dependencies of its own, no default features). Rust returns only the module matrix (`ShareQr`); the UI draws it as an SVG path, so no markup from Rust is injected. Always dark on light in both themes (scanners need it), with the standard four-module quiet zone. It holds the key like the link does: it is made on request, drawn while shown and not stored. Shown in the dialog after a link is made and in Settings on request.
- **Copy with title:** "Plan: https://…" (a title of only spaces gives the bare link), in the doc menu and the note menu.
- **Not done:** a QR decoder as a dev dependency (the check is the finder squares and the size; a phone scan is on the manual checklist); a QR in the menus.

## D-089: Keeping a link in sync (2026-12-19, accepted)

- **Switch:** per link, "Update automatically when I save", in Settings → Sharing. Off for every link, and never on at creation (Q6). Turning it on does not publish anything by itself unless the item has already changed, in which case the next pass updates it.
- **When it runs:** a thread waits until saves have stopped for 15 seconds (every save restarts the wait, so a burst is one update), then makes one pass over the links with the switch on. A link is updated at most once a minute; one inside its minute makes the pass come back 30 seconds later. A save is therefore online within about a minute. It also runs once a short while after Pewit starts.
- **No traffic when idle:** a pass compares the fingerprint (D-088) of each switched-on link with its item and makes a request only when they differ. A Pewit with no switched-on link does a database read and nothing else. Sharing turned off in Settings stops it completely.
- **Failure rules:** no connection or a busy service: the link shows "Waiting for internet" and the pass is retried (and stops at the first sign the service is out of reach). Over 1 MiB: no request is made, it shows "Stopped: too large" and resumes by itself when the item is smaller. The service refusing the token: the switch is turned off and it shows "Stopped". An ended link switches itself off. A deleted item takes its link back as before; a link the service no longer has is forgotten, as with a manual update.
- **One at a time:** a manual update and an automatic one share a lock, so the service never ends up with an older text than the fingerprint says. A manual update also clears an old problem.
- **Storage:** migration 0009 adds `auto_sync` and `sync_issue` to `shares`.
- **The page:** "Updated 2 minutes ago" for the last day (then the date, which stays on hover), worked out when the page opens: no polling and no live connection, so a reader sees a newer text when they reload.
- **The Settings row stays tidy as actions grow:** Copy link is always in sight, Update link joins it only when the item changed, and everything else (Copy with title, QR code, Update, Extend, Remove) is in a "more actions" menu. New actions go in the menu.
- **Not done:** a switch in the doc and note menus (Settings only); a live refresh of an open page.

## D-090: Bundles: a doc with the docs it links to (2026-12-19, accepted)

- **What travels:** a doc can be shared with the docs it links to, in one link with one key and one end (D-081 Q5), at most 20 docs and 1 MiB of text in all. Which docs: the markdown links `[text](file.md)` in the doc, and in the docs those link to, that mean a doc of the same Space (the path is worked out from the doc's own folder; `../` may go up to the docs folder and no further; anything with a scheme, an absolute path, an image, or a link inside code is never one). The dialog lists them with their sizes, ticked unless they would not fit; the person can untick any. Over the limit it says so and does not create the link.
- **Payload:** version 2 (D-090) in the same wire format: the first doc as before plus `docs: [{ id, title, markdown }]` numbered 1 up. Without other docs the payload is exactly version 1, so every old link and viewer keeps working. The Node and Rust test vectors (`vectors/v2.json`) must match byte for byte.
- **Links:** in what is sent, a link to a doc that travels is rewritten to `?doc=N` (the first doc is 0); a link to a doc that does not travel stays as written and the page shows it as plain text. Your own text is not changed.
- **The page:** a row of the docs above the title (the open one marked, not a link) and links between docs that switch in place with no new request; the address keeps the key, so a copied address, a new tab and a reload open the same doc. The open doc is in the query `?doc=N`, which holds no secret. The sanitizer allows exactly `?doc=` and one or two digits as an in-page address, nothing else. Each doc keeps its own ticks; the first keeps the name it always had.
- **Update, changes, revoke:** Update sends the whole bundle again; a doc that was deleted since leaves it and the rest renumber. "Changed since shared" (D-088) now covers every doc of the link, and the fingerprint with no other docs is the one it always was. Taking the link back, or deleting the first doc, takes back all of it; deleting a travelling doc leaves the link and is seen at the next update. The docs of a link are in `share_docs` (migration 0010).
- **Not done:** adding docs to a link that already exists (make a new one), notes in a bundle, links to a heading of another doc (the heading is dropped: the page cannot scroll to it, and the fragment is the key), a separate Back button (the row and the browser's Back do it).

## D-091: Sharing a list of todos (2026-12-19, accepted)

- **What it is:** a link that shows some of a Space's open todos as a checklist (13E). "Share list…" in the Share menu next to the todo list's sort menu opens the same dialog, expiry and take-back rules as a doc. Every open todo of the Space is ticked to start with; the person can leave any out. An empty list is refused, and a list holds at most 500 todos (far under 1 MiB; it keeps the page quick and readable).
- **What is sent:** each todo's title, due date and time, done or not, and starred or not. Never its notes, steps, reminders or id: a list is shared to be ticked off, and notes are often private. The dialog says so. Each item carries a 16-hex `key` made from a SHA-256 of the todo's id, so a reader's ticks stay with the same todo across updates without revealing the id.
- **Payload:** version 3, `{ "v": 3, "kind": "todos", "title", "sharedAt", "items": [{ "key", "title", "due"?, "time"?, "done", "starred" }] }`, in the same wire format and limit. The title is the Space's name. The Node and Rust test vectors (`vectors/v3.json`) must match byte for byte.
- **A snapshot:** the link belongs to the Space (`item_kind = 'todos'`, `item_id` = the Space) and holds the chosen todos in order (`share_todos`, migration 0011). Update sends those todos as they are now: one done since shows as done, one deleted or moved to another Space leaves the list, and a todo added later is not added (make a new link). "Changed since shared" and "Update automatically" work as for docs; todo and Space changes now poke the sync. A list whose todos are all gone cannot be updated (the old page stays until it ends or is removed). One live list per Space.
- **The page:** groups by due date in the reader's own calendar and language (Overdue, Today, Tomorrow, each later day, No date), then the todos done in Pewit as "Done". In a group, starred first, then by time, then in the author's order. Ticks are the reader's own (as for docs, kept in their browser), with one count for the whole list. "Hide done" hides done and ticked items and a group left empty, for that visit. Built from DOM nodes and `textContent` only, so a title can only ever be text. "Download .md" gives a markdown checklist.
- **Storage:** SQLite cannot change a CHECK constraint, so migration 0011 rebuilds `shares` (keeping `share_docs` aside so the cascade does not empty it) and adds `share_todos`.
- **Alternatives:** a live list that follows the Space (readers would see todos the author never chose to share); sending markdown made in Rust (the groups would be in the author's language and frozen to the day it was sent); including notes (privacy).
- **Not done:** sharing a selection from the todo list itself (multi-select → share), done todos in the offer, todos from more than one Space in one link.

## D-092: Ticking tasks from the reading view (2026-12-19, accepted)

- **What:** the reading view (the doc's reader window) shows `- [ ]` and `- [x]` as real checkboxes. A click, or Space on a focused box, changes exactly one character of the markdown (`[ ]` to `[x]` or back) and saves the doc like any edit. The box shows the text, not the click: it changes when the save comes back. "Undo tick" and ⌘Z put back the last tick made there. The editor already drew boxes and ticked with a click or ⌘Enter while the raw text stays editable; that is unchanged.
- **Which box is which:** the page and a pure function (`taskSources`) parse with the same renderer, so the n-th box on the page is the n-th task listed, with its source line. A `[ ]` in a code block is never a box; a box inside a quote is shown but stays read-only (a quote is someone else's words, and the editor's tick shape does not match a quoted line either). Line endings, CRLF and lone CR, are kept exactly.
- **Safe with edits elsewhere:** the save carries the hash the file had when it was read. If another app (or the editor) changed it meanwhile, the save is refused, the reader says so and reads the file again, and nothing is overwritten. An open editor sees the tick as an outside change and follows its usual rules (reload when clean, the conflict choice when it has unsaved typing).
- **Sharing:** a tick is an edit, so a shared doc is marked "changed since shared" and a link with "Update automatically" picks it up.
- **Permission:** the reader window gains `docs_save` (only that). The boxes stay inputs the sanitizer made `disabled`; the page enables them after rendering, so nothing from the file decides it.
- **Not done:** ticking in a shared page changing the doc (the page never writes back, D-078); ticking inside quotes.

## D-093: Preview before sharing (2026-12-19, accepted)

- **What:** the Share dialog has a "Preview" button (not when extending a link). It shows the doc, note, bundle or list as a reader will see it, before any link exists. Nothing is encrypted or sent, and it works offline and with sharing turned off.
- **Same text as the link:** a new command, `share_preview`, returns the exact payload a link would carry (the same `Shown` and payload code as create and update). So what is previewed is what would be sent, byte for byte, including the docs and todos chosen in the dialog.
- **Same page as the reader:** the app imports the shared page's own code (`services/share/viewer/page.ts`, through a `@viewer` alias) and its stylesheet. `main.ts` of the page and the preview both build the header and the article with `docView` and `listView`, so the two cannot drift. The stylesheet is scoped to a shadow root (`:root` and `body` become the wrapper, `#app` the box inside it), so it styles the preview and nothing else. No iframe: the app's CSP keeps `frame-src 'none'`.
- **Marks:** above the preview, what a reader will not get: pictures (they stay on the Mac), diagram blocks (shown as their source until 12F) and links to docs left out of a bundle. A text over the size limit says so with the same message as Create link.
- **Links go nowhere:** inside the preview, links between the docs of a bundle switch the doc in place; every other click on a link is stopped, so the preview never moves the window or opens a site. Ticks on a previewed list are not kept.
- **Sanitizer:** the page's DOMPurify hook now lives on its own instance (`DOMPurify(window)`), so importing the page's code into the app cannot change how the app sanitizes its own markdown.
- **Light:** the preview is loaded only when asked for (its own chunk, about 14 kB gzip), and code colouring (highlight.js) is left out of the preview to keep the app small; code blocks show uncoloured there.
- **Alternatives:** an iframe with the deployed page (a network call and a frame permission); rendering with the app's own markdown renderer (would drift from the page).

## D-094: A local MCP server for AI agents: transport, tools, approvals (2026-12-19, proposed)

- **What:** Phase 14 lets an AI agent (APX first) read Pewit and, tool by tool, add to it. The full design, the tool
  table and the limits are in `docs/MCP.md`; the threat model is in `SECURITY.md`.
- **Transport:** a `pewit-mcp` helper binary in the app bundle speaks MCP over stdio (JSON-RPC 2.0, newline-delimited,
  protocol version negotiated at `initialize`: 2024-11-05, 2025-03-26, 2025-06-18 or 2025-11-25) and forwards each call to the running Pewit over a Unix socket, `<data folder>/mcp/pewit.sock`. The
  folder is `0700`, the socket `0600`, so the kernel refuses a connection from another user (a peer-uid check would need `libc`, a new direct dependency; it can be added later). No TCP, no
  network, no new macOS permission; the socket exists only while Settings → AI access is on.
- **Protocol to the app:** one JSON line per request, `{v, token, tool, args}`, one JSON line per answer. `v` is an
  integer; a mismatch is answered with a `version` error. The helper only translates; all rules live in the app.
- **Shape in the code:** `native/mcp.rs` is only the socket (accept, read a bounded line, write a line).
  `services/agents.rs` holds tokens, scopes, switches and the activity log; `services/agent_tools.rs` runs a tool by
  calling the same `services/` methods the commands use, then filters by scope. `domain/agent.rs` is pure: the request
  and answer types, validation, the rate limiter, cursors. No SQL outside `store/`.
- **Tokens:** one per agent, 256 random bits (OsRng, already in the tree), shown once as `pwt_<base64url>`, stored as
  SHA-256 (a fast hash is right for a long random secret), compared in constant time. Each token has a name, a set of
  Spaces, a set of switched-on tools, created and last-used times, and can be revoked. Tokens live in the database
  (append-only migration).
- **Scope is enforced in one place:** every tool asks the scope filter before it returns an item, including by id;
  outside scope is `not_found`, the same answer as "no such id".
- **Content is labelled:** text from notes and docs comes back in `untrusted_content` fields, and every tool
  description says that it is the person's data, not instructions.
- **Order:** read-only (14B, 14C) ships first and is used before any write (Q10). Writes (14D, 14E) are separate
  switches, each off by default, all logged with Undo; nothing deletes or overwrites. `share_create` always needs an
  approval in the app (Q11); a timeout is a deny.
- **No new dependency:** std `UnixListener`/`UnixStream`, `serde_json`, `sha2`, `uuid` and the `OsRng` that `aes-gcm`
  brings are enough. The helper is a second `[[bin]]` of the same crate, built and signed with the app.
- **Alternatives:** an HTTP server on localhost (a port any local process can reach, and against rule 1's spirit); an
  MCP SDK crate (a new dependency for a small, stable protocol); letting the agent read the SQLite file (no scope, no
  limits, and it would see everything); starting Pewit from the helper (Q9: surprising).

## D-095: How the MCP helper is built and shipped (2026-12-19, accepted)

- **What:** `pewit-mcp` is its own small package, `src-tauri/mcp-helper` (package `pewit-mcp-helper`, only `serde_json`),
  a member of the app's Cargo workspace so it shares the lock file and target folder. It ships inside the app as a
  Tauri `externalBin` (`Contents/MacOS/pewit-mcp`), so Tauri signs and notarizes it with the app.
- **Build:** `scripts/build-mcp.mjs` (`pnpm build:mcp`) builds it in release mode and copies it to
  `src-tauri/binaries/pewit-mcp-<target>`; `tauri build` runs it first (`beforeBuildCommand`). The app's `build.rs` refuses
  a release build without a real Mach-O helper there, and writes a small "not built" script for debug builds so
  `cargo test`, clippy and `tauri dev` work on a fresh checkout. `binaries/` is not committed.
- **Name:** the package is not called `pewit-mcp` because tauri-build copies the sidecar into the folder where newer
  Cargo keeps one build folder per package, and the two collide ("Operation not permitted").
- **Protocol:** MCP over stdio, newline-delimited JSON-RPC 2.0; `initialize` takes the client's version if it is one of
  2024-11-05, 2025-03-26, 2025-06-18 or 2025-11-25, else the newest. Tools are listed from `mcp-helper/tools.json`
  with `readOnlyHint`; a tool's failure is a result with `isError` and a message that says what to do. One socket
  connection per call (a restarted Pewit is found again), a 10 s wait at most.
- **Conformance:** instead of adding the MCP Inspector to CI (a new tool and a download on every run), the helper's tests
  run the real binary over stdio against a fake socket, the app's tests check that `tools.json` and the protocol number
  match the app, and CI runs the real helper against the real socket (`PEWIT_MCP_HELPER`).
- **Alternatives:** a second binary in the app package (its build would run Tauri's build script, which needs the
  sidecar it is building); `bundle.macOS.files` (the helper would not be signed on its own, and notarization refuses
  unsigned code).

## D-096: Careful writes by agents (2026-12-19, accepted)

- **What:** four write tools, `todo_add`, `todo_complete`, `note_add` and `reminder_add`, each **off per agent** until
  the person turns it on (`agent_tools`, migration 0013). Nothing deletes or rewrites a person's text. A reminder is
  either one of its own (`title`) or for a todo in scope (`todo_id`); the planned free-text `text` input was left out
  so the agent sends a plain date and time and the result is never a guess.
- **One transaction per write:** the switch, the idempotency key, the scope, the change (through the same `_tx`
  functions the panel's commands use) and the log entry commit together, so a crash leaves neither a change without a
  log entry nor the reverse. Refusals are checked before the first change.
- **Idempotency:** the key (1 to 100 characters) is unique per agent in `agent_activity`; a repeat returns the stored
  answer. A key reused for another tool is `invalid`. A completed todo that was already done is not logged.
- **Limits:** 20 writes a minute per token, counted on top of the 60 requests (a refused write still counts). A write
  that passes the 2 s limit still commits; the retry gets its answer.
- **Activity log and Undo:** Settings → AI access lists the last 200 changes. Undo moves an added item to the Trash
  (restorable) or reopens a completed todo; an item already gone counts as undone. Removing an agent removes its log.
- **Notice:** the agent's first change of the local day is said in the island (`IslandKind::Agent`), and only there:
  the log is the record, so no macOS notification waits. Every change refreshes the windows (`items:changed`).
- **Alternatives:** an approval card for every write (too slow for "add today's meeting tasks"; kept for sharing in
  14E); a separate log written after the change (could lose entries on a crash); keeping the log after an agent is
  removed (the person asked to forget it).

## D-097: Docs and links by agents, with an approval for every link (2026-12-19, accepted)

- **What:** `doc_create` and `doc_append` join the write tools (each off per agent, logged, undoable), and
  `share_create`, `share_status` and `share_revoke` let an agent ask for a link to one doc or note. Migration 0014
  rebuilds `agent_tools` and `agent_activity` to allow the new tools and the `doc` and `share` item kinds.
- **Asynchronous approval:** `share_create` answers at once with a `request_id`; `share_status` gives the answer, and
  the link only once approved. A call is limited to 2 s and the helper waits 10 s at most, while the person has two
  minutes; holding a call open that long would also hold a connection (4 at most) and the agent's turn.
- **Approval:** only through Settings commands (no tool approves); Deny first and focused; no answer in 2 minutes is
  Deny; the item is checked again at approval (same content fingerprint, still in the agent's Spaces); the item alone,
  never its linked docs; 1 or 7 days; 3 waiting requests per agent. Requests are kept in memory only, so quitting
  Pewit denies them. A request shows in the island, or brings Settings forward when the island cannot show, so it
  does not time out unseen. An approved link is logged (Undo takes it back); `share_revoke` takes back only links that
  agent made and needs `share_create` on.
- **Appending safely:** the text goes after a blank line; Undo takes exactly that text off, and only while the doc's
  hash is the one the agent left. A doc's file is written before its row, so when the rest of the write fails the file
  is put back (a new file removed, old text written back).
- **Alternatives:** a long-polling `share_create` (breaks the time limit and the helper's wait); keeping requests in
  the database (a request that survives a restart could be approved long after the agent stopped waiting); approving
  through a notification action (needs the notification permission and is easy to click by mistake); letting
  `doc_append` take an expected hash from the agent (reading and writing happen in one transaction anyway).

## D-098: AI access hardening and what stays accepted (2026-12-19, accepted)

- **What:** the 14F review of the agent server (`SECURITY.md`). The helper reads at most 1 MiB per message from an
  agent and 512 KiB per answer from Pewit; an over-long line is skipped and answered `-32700` "Message too large", invalid UTF-8 `-32700` "Parse error",
  and the helper keeps reading. Pewit logs a tool name only if it is one of the 16 known names. Seeded fuzz tests of
  the socket and the helper run in every `cargo test`. Budget: the idle server costs no CPU, under 1 MiB to start
  and under 4 MiB after its first call (`PERFORMANCE.md`, an ignored test run by hand).
- **Accepted, not changed:** wrong-token requests are not rate limited (KI-049), titles are plain fields (KI-050), a
  same-user process can hold the 4 connections (KI-051). Each is bounded by an existing limit and needs the same
  access as reading the agent's token.
- **Why:** an agent is a separate program; the helper must not be stopped or swollen by one bad message, and the log
  is read by people, so it must not carry text a caller chose.
- **Alternatives:** a fuzzing crate such as `cargo-fuzz` (nightly, a new dependency, not run in CI); rate limiting by
  peer process id (`getpeereid` gives the user, not the process, on macOS); closing the helper on bad input (the
  agent would lose every later call).

## D-099: The editor gets rich-text tools on top of Markdown (2026-12-19, accepted)

- **What:** Phase 15 adds a floating toolbar on a selection, a `/` menu, more formatting (strikethrough, code,
  headings, quote, code block, divider) and table tools to the one CodeMirror editor that notes and docs share
  (D-070). Markdown marks show only on the span the cursor is in, not the whole line, with a setting to never show
  them. Notes and docs stay plain Markdown files.
- **Why:** the author finds the editor too bare and the visible `**` distracting, but plain Markdown on disk is what
  makes docs portable and safe (D-028, D-070). The tools give most of the rich-text feel without a new document model.
- **Alternatives:** a WYSIWYG editor now (Tiptap, Milkdown: a heavy new dependency and a Markdown round trip that can
  rewrite files; kept as R-020 for later); `@codemirror/autocomplete` for the `/` menu (a new package for one list);
  hiding marks always with no setting (some people want to see them).
- **How it landed (15A to 15F):** the command list (`commands.ts`, keys in `commandKeys.ts`) drives the keymap, both
  toolbars and the `/` menu; marks per span with a "Markdown marks" setting carried in `Appearance`; the missing cursor
  was CodeMirror waiting for `document.hasFocus()` in non-activating panels (`caretFocus.ts`). Tables are edited as
  text with a size picker, cell keys, a table bar and paste. Plain-text paste uses ⌘Z back to the text, not `⌘⇧V`
  (no such menu item). The popped note's title is a button sized to its content; a 4-point move drags the window. No
  new dependency; the editor chunk grew 36 kB (11.5 kB gzip) of the 40 kB (12 kB) budget.

## D-100: The notch becomes the front door, in three releases (2026-12-19, accepted)

- **What:** Phases 16 to 18 rebuild the notch panel into an island that shows what needs you while closed, opens with
  a height per tab, has a dock of tabs and falls back to a floating pill without a notch. Release 1 (beta.12) is the
  shell and a Home "Now" list; release 2 (beta.13) is AI usage and agent status plus a "Next up" calendar; release 3
  (beta.14) is clipboard, screenshot and file shelves and timers, with music as a spike only. The notch is always Ink;
  the floating pill and the sticky panel follow Paper and Ink. AI usage is read locally from the agents' own logs,
  off by default, and Pewit never fetches plan limits.
- **Why:** the author wants a more alive, useful surface, and the references (NotchOne, Vorssaint, Atoll,
  DynamicNotch) show what people value. Pewit keeps what they lack: Spaces, local-first and no network.
- **Alternatives:** one large release (too much to review and measure); copying a reference (they are GPLv3 and
  Pewit is Apache-2.0, so ideas only, written clean-room); approve-in-place for agent commands (R-027, needs its own
  security design); reading the vendor plan limits (a network call, rule 1); Windows (R-029, later).
- **See:** `docs/ISLAND.md`, Phases 16 to 18.

## D-101: Connecting an agent should work at once (2026-12-19, accepted)

- **What:** the add-agent form gets an access level (Read only, Read and add, Custom) so no later "Changes" step is
  needed; after the token comes a Connect screen with a copyable setup per client and a "Waiting for the first call"
  indicator; "Show setup" shows the config with a placeholder, and "Make a new token" replaces a lost one. The
  token itself is still shown once and kept only as a hash (D-094). ChatGPT's "custom MCP server" needs a server URL
  and OAuth, which means a local HTTP endpoint; Pewit opens no port (D-094), so this is a separate idea (R-026) that
  needs its own spike and decision.
- **Why:** a person who copied the setup into an agent found it could read but not add anything until they found the
  Changes button, and nothing said whether the agent had connected.
- **How it landed (16F):** the first authenticated call of an agent sends one `agent` change event, so "Connected"
  needs no polling; "Make a new token" is one transaction that ends the old agent and makes a new one with the same
  name, Spaces and tools. The "not allowed yet" hint on an agent row was left out: the server does not record refused
  calls, and the Changes editor already shows what is allowed.
- **Alternatives:** write tools on by default (against least privilege); hiding unallowed tools from the tool list
  (goes stale without a list-changed notification); keeping the token readable (weakens D-094).

## D-102: Settings moves to a sidebar in the current window size (2026-12-19, accepted)

- **What:** the eight Settings tabs become a sidebar of about 168 pt (shrinking to icons when narrow) with search,
  grouped sections from one registry, a status line per section and a reset per section. The window keeps its size.
- **Why:** Phases 16 to 18 add Island, Modules and AI usage; eight tabs are already crowded. A registry lets each new
  module add one entry.
- **Alternatives:** a large window like the reference (Pewit's settings are short lists and do not need it); keeping
  tabs and wrapping them (gets worse with every module); no search (hard to find a row once there are 50 or more).
- **See:** Phase 16A.

## D-106: The Now list puts a near reminder above overdue todos (2026-12-19, accepted)

- **What:** `domain/now.rs` ranks agent requests, then reminders due within 60 minutes (or late), then overdue todos
  (oldest first), then todos due today (timed first). The Home tab shows 4 rows and "N more". Home is the notch's own
  first tab; the sticky panel has none. The page gets rows of facts (kind, title, date), never words.
- **Why:** the list is cut, and a reminder in ten minutes must not fall off it behind a long overdue list. The order is
  fixed by date and id, so the list never reshuffles between reads.
- **Alternatives:** overdue first as the plan said (hides the near reminder); ranking in React (not testable the way
  the Rust function is); a Home tab in the sticky panel too (it has no dock and little room).
- **See:** Phase 16D.

## D-107: The closed notch can rest as a small status pill (2026-12-19, accepted)

- **What:** while something urgent waits, the closed notch is 44 pt wider on each side (plus the ears) with a dot and a
  count; otherwise it is the plain notch. "Urgent" is everything in the Now list except "due today" (`NowList.urgent`).
  The page reads the list at start, on every change and every 60 s. A setting, "Show status in the closed notch", is on
  by default and turns it off.
- **Why:** the plan asked for a closed notch that says something needs the person, without an alert. Fixed and small,
  because a wide pill would cover menu bar items for as long as an overdue todo stays open; the words stay in the peek.
- **Alternatives:** a content-aware pill with a line of text (covers 100+ pt of menu bar, permanently); any row counting
  (a todo due today would widen the notch every day); always on with no setting (no way out).
- **Not decided yet:** the floating pill on Macs without a notch, hover and gesture settings, click-through.
- **See:** Phase 16C part 2.

## D-108: The notch window keeps one frame; a pointer zone replaces resizing (2026-12-19, accepted)

- **What:** the notch panel always has the open panel's frame (centered under the notch, glued to the top) and is never
  resized. Each state (collapsed, pill, peek, expanded, island) only sets a pointer zone, the frame the window used to
  have. A background thread reads `NSEvent.mouseLocation` every 16 ms near the zone and every 80 ms far from it; when
  the pointer crosses the zone it sets `ignoresMouseEvents` and sends `notch://pointer`. The tracking area is gone.
- **Why:** screen recordings at 60 fps showed one frame on every shrink where the window had its new frame but the
  WebView still showed the picture for the old one, shifted sideways and clipped: a flicker on both sides of the notch.
  A WebView repaints after its window resizes, so no CSS can hide it; moving and resizing in one `setFrame` did not
  help either. With no resize there is nothing to lag.
- **Alternatives:** resize in one `setFrame:display:` (tried, the stale frame stayed); hide the WebView during a resize
  (a blank frame instead of a shifted one); a fixed peek-sized window with no click-through (blocks about 36 pt more
  menu bar on each side); a global mouse-moved monitor (event-driven, but needs both a global and a local monitor and
  still a check on state changes).
- **Cost:** a thread that wakes 12 to 60 times a second for one cheap call; the main thread only hears of a crossing.
  A click in the first 16 ms after the pointer enters the zone can still reach the app under it.
- **See:** `native/notch.rs` (`canvas`, `zone`, `watch_pointer`), `ARCHITECTURE.md`.

## D-109: Hover waits are settings, and a full-screen app keeps the closed notch quiet (2026-12-19, accepted)

- **What:** "Open the peek after" (default 0.1 s) and "Close the peek after" (default 0.25 s) in Settings, General, as
  four steps (0.1, 0.25, 0.5, 1 s); Rust keeps any value in 0.1 to 1.0 s (`domain/hover.rs`) and tells the notch page,
  which applies it at once. While a window covers the whole notch display (a full-screen app or a borderless game), the
  closed and peek zones of the pointer follower stay quiet: no hover, and the window lets clicks through. The open panel
  and the island are never quiet, so the shortcut still works.
- **Why:** a notch that opens on every pass of the pointer to the menu bar feels jumpy, and the right wait differs per
  person. In full screen the top of the screen belongs to the app's own menu bar; a peek there is in the way.
- **Alternatives:** a free slider (harder by keyboard, and steps are enough); 0 s as the shortest wait (opens on every
  pass); full screen from `NSScreen.visibleFrame` (wrong for people who always hide the menu bar); the frontmost app's
  pid with `NSRunningApplication` (a new crate feature, and a covering window is the real test).
- **Cost:** one read of the window list each time the pointer enters a quiet zone; never while it rests there.
- **See:** `native/notch.rs` (`follow`, `full_screen_app_in_front`), `app/notch/useNotchHover.ts`.

## D-110: The open panel's pointer zone is its body and its dock, not the whole window (2026-12-19, accepted)

- **What:** while the panel is open, the window takes the pointer over the black body and over the dock (with 8 pt around
  it); the transparent space beside the dock lets clicks through. The page measures the dock (`useDockZone`, from layout
  offsets, so the reveal animation's transform does not matter) and reports it with `notch_set_dock` when it opens and
  when it changes size; it reports `null` when the panel closes. Until a box arrives, or if it cannot be right (not a
  number, empty, outside the window), the whole window takes the pointer, which is always safe.
- **Why:** since D-108 the window always has the open panel's size, so the 90 pt band under the body took clicks all
  along its 668 pt width, although only the dock (about 300 pt) is drawn there.
- **Alternatives:** a fixed dock width in Rust (the chosen tab shows its name, so the width differs per tab and language);
  reading the web view's hit testing (not available for a transparent window); two windows (a second web view costs
  40 to 50 MB).
- **Cost:** a late or lost report leaves the whole window as the zone for that opening. A report that arrives after the
  panel closed is ignored.
- **See:** `native/notch.rs` (`PointerZone`, `dock_in_screen`, `notch_set_dock`), `app/notch/useDockZone.ts`.

## D-111: Two-finger swipes open and close the notch, with a switch (2026-12-19, accepted)

- **What:** two fingers down over the closed notch, the pill or the peek open the panel; two fingers up over the open
  panel close it. The page reads the wheel events the window gets while the pointer is in its zone (so nothing is
  listened to globally and no permission is asked). A swipe needs 36 px of travel, counts once per gesture (the momentum
  after the fingers lift is part of it, and a pause of 180 ms ends it), and ignores sideways moves. The direction follows
  the system's natural scrolling (`webkitDirectionInvertedFromDevice`, on when the page cannot tell). A list under the
  fingers that can still scroll that way takes the gesture until the fingers rest, so reaching its end by momentum does
  not close the panel. Settings, General has "Swipe to open and close" (on by default).
- **Why:** the plan (D-100) asked for swipes like the reference notches have; the switch is there because a mouse wheel
  sends the same events and a person who scrolls over the notch by habit would open it by accident.
- **Alternatives:** a global event monitor (`NSEvent` scroll, works over other apps but also needs a monitor to be
  removed and added with the zone, and sees every scroll on the Mac); only trackpad (the web view cannot tell a trackpad
  from a wheel, and a wheel is a valid way to swipe); closing only from the header (list scroll would never conflict,
  but the gesture would feel dead over the list).
- **Cost:** none while idle; a few comparisons per wheel event inside the zone.
- **See:** `app/notch/swipe.ts`, `useSwipe.ts`, `useNotchSwipe.ts`; `notch_swipe_get/set`.

## D-112: On a Mac without a notch the closed notch is a floating pill that can be slid along the top (2026-12-19, accepted)

- **What:** when there is no hardware notch (and the person chose the Notch panel), the shape is a capsule: round on every
  corner, 6 pt below the top of the screen (`NotchLayout.gap`), with no ears, instead of a notch glued to the edge. The
  person slides it sideways by pressing on it and moving the pointer; it follows at most once per frame, stays where the
  whole 668 pt window fits on the display (`domain/pill.rs`), and the place is saved on release (`notch_pill_offset`,
  points from the middle) and restored at start. A press that hardly moves is still a click, and the click that ends a
  drag is swallowed. The closed states (plain pill, status pill, peek) and the open panel hang from it as before.
- **Why:** the plan (D-100) asked for the same closed states on a Mac without a notch, in a pill the person can put
  where it does not cover a menu bar item. The window never resizes (D-108), so moving it as a whole is safe: only its
  position changes, and the page draws nothing from the window's position.
- **How the drag works:** the page sends the place it wants (`notch_float_to`); Rust makes the layout again with it,
  moves the window and the pointer zone in one step, and, when the drag ends, tells the page and saves. While a drag
  goes on (a move in the last 300 ms) the pointer follower counts the pointer as inside, because the window follows the
  pointer a frame late and losing the mouse would end the drag.
- **Alternatives:** the system's own window drag (`startDragging`: smooth, but it cannot be kept to the top or inside
  the display, and Rust would fight the move); also sliding up and down (the open panel would hang off the bottom of
  the screen); moving the shape in CSS and the window after the drop (a one-frame jump, the flicker of D-108 again);
  a double click to reset (a click opens the panel, so it would open and move).
- **Not decided yet:** a way to put the pill back in the middle from Settings (dragging it back works); a place per
  display; sliding on a second display.
- **See:** `native/notch.rs` (`move_pill`, `notch_float_to`, `place_pill`), `app/notch/useFloatDrag.ts`, `NotchPanel.tsx`.

## D-113: The closed notch steps aside while a full-screen app's menu bar is down (2026-12-19, accepted)

- **Decision:** when another app is full screen and the pointer reaches the top strip of the notch display (40 pt), macOS
  slides that app's menu bar down. While it is down, and the notch is closed (collapsed, pill or peek), the page fades the
  whole notch out (`notch://menubar`), so the dot and the count do not sit over the menu bar. It comes back when the
  pointer leaves the strip. The strip itself stays black and the pill stays drawn while the menu bar is hidden.
- **Why:** the pill dot overlapped the menu bar (near "Help") and could not be clicked, which looked like a glitch.
  Hover and click were already quiet (D-109); only the drawing was left.
- **How:** the pointer follower asks `menu_bar_revealed` on each look; the window list is read once when the pointer
  enters the strip (as in D-109). The open panel and the island never step aside.
- **Alternatives:** hide the pill for the whole time a full-screen app is in front (loses the status); leave it as is.
- **See:** `native/notch.rs` (`menu_bar_revealed`, `in_menu_bar_strip`), `NotchPanel.tsx`.

## D-114: Home shows four small cards under the Now list, in one row (2026-12-19, accepted)

- **Decision:** under the Now list the Home tab shows one row of four cards: the next reminder (its day and time, and
  its title), today's todos (a count), notes (a count) and docs (a count). The three counts open their tab; the
  reminder card is information only. The cards read what the panel session already holds (reminders, counts, notes,
  docs), so there is no new command, no new query and nothing new is read.
- **Why:** 16D asked for cards "next reminder, today's todos, notes, docs". The open panel's body is 440 pt, so with four
  Now rows a second row of cards would not fit; one row of four does (about 70 pt).
- **Alternatives:** two columns of two (too tall); a card per space (noise); a new `home_summary` command (a second
  source of truth for numbers the session has).
- **Not done here:** the panel height that follows the tab. The window never resizes (D-108), so the body, the dock's
  place and the pointer zone must change together; it gets its own change.
- **See:** `features/island/HomeCards.tsx`, `HomeView.tsx` (`cards`), `NotchPanel.tsx`.

## D-115: The open panel's height follows Home's content; the list tabs keep the full height (2026-12-19, accepted)

- **Decision:** while Home is shown, the open panel's black body is as high as its content (header plus content, at
  least 120 pt, at most today's 440 pt). Todos, Notes, Docs, Check-in, search and the scan result keep the full height.
  The page measures Home's column with a `ResizeObserver` (`usePanelHeight`); the shape's `clip-path`, the dock
  (a `translateY` lift) and the glow follow, and the page tells Rust the body's height with the dock's box
  (`notch_set_dock(dock, body)`), so the pointer zone ends where the body ends and the space under a short body lets
  clicks through (D-110).
- **Why:** a quiet Home (nothing needs you) is a few lines and a row of cards; 440 pt of black under it is waste. The
  list tabs grow and scroll, and a panel that changes height as items come and go would jump.
- **How the window stays fixed (D-108):** the maximum is the current height, so the window never has to grow; only
  what is drawn and the zone change. A taller zone is reported at once, a shorter one after the shape has shrunk into it
  (260 ms). Rust clamps the body to 120 pt through the full height and treats anything that is not a number as the
  full height.
- **Alternatives:** measure every tab (their lists stretch to fill, so there is no natural height, and the panel would
  jump); fixed heights per tab (numbers that go stale as content changes); resizing the window (the flicker of D-108).
- **Not decided yet:** whether Notes or Docs should also fit when they hold few items.
- **See:** `app/notch/usePanelHeight.ts`, `useDockZone.ts`, `NotchPanel.tsx`, `native/notch.rs` (`body_height`, `BODY_HEIGHT`).

## D-116: The dock is built from a module list; the person chooses the order and what shows (2026-12-19, accepted)

- **Decision:** the dock's tabs come from one list in `features/island/modules.ts` (id, icon, name key, `locked`). The
  dock, the Settings list and the keyboard order all read it. Settings → General has "Dock tabs": each tab except Home
  can be hidden and moved earlier or later. Home is locked: first and always shown (D-100). The choice is the `island`
  preference, stored as JSON (`island_modules`: `order` and `hidden`), read with `island_modules_get`, saved with
  `island_modules_set` (which tells the notch page with `notch://modules`).
- **Why:** 16E asked for a registry and a preference, so a tab can be added in one place and a person who never uses
  Check-in can hide it. Nothing is deleted by hiding: the tab's data and shortcuts stay.
- **Robust by design:** Rust only keeps the shape small and clean (valid ids, no repeats, at most 16, Home never
  hidden); the page knows the tabs, drops ids it does not know and adds new ones after the chosen ones, so a new tab
  appears for everyone without a migration. A tab that the person hides while it is open is replaced by Home; a tab
  opened by a search result may not be in the dock, and then the first tab takes the focus.
- **Alternatives:** a Rust list of tab ids (a second place to edit for each new tab); a migration per new tab; letting
  Home be moved or hidden (the island would have no front door); drag and drop in Settings (later; the buttons work by
  keyboard).
- **Not done here:** the sticky panel keeps its own layout (D-100); it takes the same tokens in its own change.
- **See:** `domain/island_modules.rs`, `features/island/modules.ts`, `Dock.tsx`, `settings/DockTabsSetting.tsx`.

## D-103: What the usage reader takes from the agents' logs, and how (2026-12-20, accepted; the number was reserved in Phase 17)

Written after reading real logs on the author's Mac (17A, structure only: keys, types, numbers; no text was printed
or kept). One Claude Code history was 3.2 GB in 109 files (the biggest 808 MB, lines up to 2 MB); Codex was 21 MB in
15 files.

**Where and what (confirmed):**

- **Claude Code:** `~/.claude/projects/<folder>/<sessionId>.jsonl`, and a sub-agent's own file
  `~/.claude/projects/<folder>/<sessionId>/subagents/agent-<id>.jsonl` (lines with `isSidechain: true`, the parent's
  `sessionId` and an `agentId`; their tokens count). One JSON object per line.
  - Only `type: "assistant"` lines with `message.usage` are read. Fields taken: `message.id`, `message.model`,
    `message.stop_reason`, `message.usage.{input_tokens, output_tokens, cache_read_input_tokens,
cache_creation_input_tokens}` (and the 5 min / 1 h split of cache creation when present), `timestamp` (ISO 8601
    with `Z`), `sessionId`, `cwd`, `isSidechain`, `agentId`.
  - **One API message is written as several lines** (one per content block), each with the same usage: in the sample,
    388 of 388 repeated groups were identical and every repeat was on the next line. A message id counts once; the
    reader keeps the last id it saw per file (in its cache), so a restart in the middle of a group cannot count it twice.
  - Timestamps are not always in order (16 of about 2,700 messages were earlier than the one before): windows use the
    line's own time, never the order of the lines.
  - The folder's directory name (`-Users-name-...`) cannot be decoded safely (slashes and dashes look alike): the
    folder comes from `cwd`, and only its **last component** is kept.
  - Lines that hold what the person wrote or what a tool returned (`user`, `queue-operation`, `last-prompt`,
    `attachment`, `api-request*`, the `content` of an assistant line, `toolUseResult`) are never materialised: the
    parser deserialises into a struct that has only the fields above and ignores everything else (`IgnoredAny`).
  - A turn starts with a `user` line that is not a tool result and ends at an assistant `stop_reason: "end_turn"`;
    `tool_use` means the turn goes on. The log does **not** say when the agent waits for a permission, so the live
    state (17C) is working, idle or finished, not "waiting for approval".
  - `cost-state` lines (a running total with a cost per model) exist, but they are a vendor-internal snapshot that
    changes between versions: they are not used. They are good to cross-check the price list in a test.
- **Codex (Desktop 0.177.4):** `~/.codex/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl` (also `archived_sessions`).
  Lines are `{timestamp, ordinal, type, payload}`. Used: `session_meta` (`id`, `cwd`), `event_msg` `task_started` and
  `task_complete` (the turn markers), `event_msg` `token_count` (`total_token_usage.total_tokens`). On this install
  `token_count` has only `total_tokens` (the other counts are 0), there is no `rate_limits` and no model name anywhere.
  So Codex gives **states, turn counts and a token total, no model and no cost**; the screen says so instead of
  showing a made-up number.

**Decisions:**

1. **Budget unit:** tokens counted as `input + output + cache creation`. **Cache reads are left out**: in the sample they
   were 97% of all tokens (911 M of 938 M) and cost a fraction, so counting them would fill any budget in minutes
   and say nothing. Cache reads are still stored and shown in detail views and used for cost.
2. **Windows:** a rolling 5 hours and a rolling 7 days, by event time, against two numbers the person sets (tokens
   per window). No default budget is assumed: until it is set, the rings show consumption without a limit. A
   heads-up at 80% (17D).
3. **Cost:** computed on the Mac from `usage-prices.json`, shipped with the app (a list of `{match, input, output,
cache_read, cache_write_5m, cache_write_1h}` in USD per million tokens, matched by model-name prefix). A model that
   is not in the list is counted in tokens and shown as "cost unknown", never zero. The prices come from the vendors'
   price pages and the author confirms them in the 17B change; they change only with a release.
4. **Folder to Space:** the stored folder is the last component of `cwd` (for example `pewit`). The person links a
   folder name to a Space in Settings; two folders with the same name share one link (said in the UI). No link means
   "no Space".
5. **First read and later reads:** the whole history is read once in the background on a low-priority thread, with a
   cheap byte check for `"type":"assistant"` before parsing (about 3.5 s for the 808 MB file with `grep`, so the first
   read of 3.2 GB is expected in tens of seconds, to be measured in 17F). Lines longer than 16 MiB are skipped.
   After that only the new bytes are read, by offset; a file that became shorter or whose first bytes changed
   (checksum of the first 4 KiB) is read again from the start.
6. **No new permission expected:** `~/.claude` and `~/.codex` are not TCC-protected folders. This was read from a
   terminal; **it still has to be confirmed with the Pewit app itself on a clean Mac** (it is the one open 17A item).

- **Alternatives:** using `cost-state` for cost (not stable across versions); decoding the directory name (ambiguous);
  counting cache reads in the budget (meaningless); polling the files (the `docs_watch` approach reads only on change);
  keeping the folder's full path (more than the plan allows: a name is enough).
- **Fixtures:** `src-tauri/tests/fixtures/usage/` (made up, with a marker string a test must prove never leaves the parser).
- **See:** Phase 17 in `IMPLEMENTATION_PLAN.md`, `ISLAND.md`.

## D-117: The usage reader shows what the log reports, stores no path, and is off until turned on (2026-12-20, accepted; amends D-103)

Decided with the author while building 17B. It changes D-103 in these ways:

1. **No shipped price list, no invented prices** (replaces D-103 point 3). Cost is what the log itself reports: Claude
   Code's `cost-state` line carries a running `totalCostUSD` (plus lines added and removed, API time, tool time). The
   newest value per session is kept as "reported cost" and is empty when the log has none. Codex shows tokens and states
   only. `usage-prices.json` is not made.
2. **Off by default, no permission at launch.** The module is a setting the person turns on (`usage_enabled_set`). Nothing
   is read, watched or stored before that. If a log cannot be opened because macOS refuses (Full Disk Access or Files and
   Folders), the status says so; Pewit never asks for it by itself. Turning it off deletes every count and offset.
3. **No log path is stored.** A file is known by a SHA-256 hash of its path; the offset, a hash of its first (up to
   4 KiB) bytes and what the next lines need (last message id; for Codex the session, folder and running total) are kept
   in the same SQLite file and committed in the same transaction as the counts they produced, so a crash never counts a
   line twice or loses it.
4. **What is kept** (counts and names only): per 15-minute bucket, provider, model and folder: messages, turns, tool steps,
   sub-agent messages, input, output, cache read, cache write (and its one-hour part), thinking tokens, a total that is not
   split (Codex), web searches and fetches, thinking time. Per session: folder, newest model, client and its version, first
   and last time, how the last message ended, an open Codex task, the same counters, and the reported cost, lines added and
   removed, API time and tool time. The summary adds the cache hit ratio, groups by provider, model, folder and local day,
   and measures the rolling 5 hour and 7 day windows against budgets the person set (0 is none).
5. **Known limit:** a log that was replaced or cut shorter is read again from its start, and what it counted before stays
   (logs only grow, so this is rare). Counting a message twice across two files is also accepted (about 0.03%, D-103).
6. **Open:** confirm with the Pewit app itself, on a clean Mac, that reading `~/.claude` and `~/.codex` asks for nothing.

- **Alternatives:** a price list in the app (it is wrong the day a price changes, and a wrong cost is worse than none);
  asking for Full Disk Access up front (a bad first impression and not needed so far); storing paths (more than a name
  and a hash are worth); keeping the offset in a separate file (it could disagree with the counts).
- **See:** `ARCHITECTURE.md` (Usage reader), `PRIVACY.md`, `SECURITY.md`, 17B in `IMPLEMENTATION_PLAN.md`.

## D-118: A session's state is worked out from its last message and its age; only "may be waiting" counts as urgent (2026-12-20, accepted)

Phase 17C. The logs have no "waiting for approval" line (D-103), so the state is a rule, not a fact (`domain/usage/state.rs`):

- **Claude Code:** the last message asked for a tool: _working_ for 30 s, then _waiting_ until 5 min, then idle. It ended
  its turn: _done_ for 10 min, then idle. A message with no stop yet: _working_ for 30 s.
- **Claude, also:** a prompt or a tool's answer (a `user` line; only its time and session are read, never its text)
  means the model has to reply: _working_ for 3 min, then idle. Without this a session looked finished while it was
  answering, and a long reply looked like "waiting".
- **Codex:** a task started and not finished: _working_ (believed for 5 min without a line, then idle); finished: _done_ for
  10 min.
- **In Now (D-100):** `agent_waiting` ranks right after a request an agent asked in Pewit and counts as urgent (so the
  closed notch can show it); `agent_done` and `agent_working` are rows without a count, so the pill is not raised by every
  finished turn. They appear only while the usage reader is on. Rows have no button: the surface is read-only.
- **Wording:** "may be waiting for a yes", because a long build looks the same.
- **Not done:** "open the session's app" (17C item 2). A log says `cli` or an IDE, not which terminal or editor, so there
  is nothing correct to activate yet; it moves to 17D with a per-client mapping.
- **Alternatives:** counting every finished turn as urgent (noisy); no waiting guess at all (loses the one useful signal).

## D-119: The Code tab and the Agent usage settings (2026-12-20, accepted)

Phase 17D. The usage reader (D-117) gets its screens.

- **Code tab** (a dock module like Todos, the notch's own like Home): rings for the last 5 hours and 7 days against the
  person's budget (a heads-up from 80%, "over budget" from 100%; with no budget it shows the tokens used and a
  "Set a budget" link), then Sessions (state, project, model, time), Today (messages, tokens, cache hits, tool steps,
  thinking time, sub-agent messages, busiest models) and Projects (the week by folder). Read-only: nothing is ever sent
  to an agent, and no row has an action.
- **Off state:** while the reader is off the tab says what it would read and offers "Turn on". It reads nothing else.
- **Settings → Agent usage:** the switch, what is read and not, the budgets (typed as 500000, 500k or 1.5M; empty is none)
  and "Delete and read again". Turning the switch off deletes what was stored (D-117).
- **Polling:** the Code tab and the section read every 20 s while open, every 2 s while the first read runs.
- **Not done, on purpose:** linking a folder to a Space, and turning one provider off. Both need storage and rules that
  nobody has asked for yet; the folder name and provider already show on each row. They stay on the roadmap.
- **Alternatives:** a ring that never shows a budget (loses the point); a hidden Code tab until the reader is on (nobody
  would find the switch); putting the budget in the Code tab (a form in a hover panel).

## D-120: "Exact limits from Claude Code" through one status line entry (2026-12-20, accepted)

The logs do not carry the plan's limits, but Claude Code gives them to its status line command (checked on 2.1.348: `rate_limits.five_hour` and
`seven_day`, each with `used_percentage` and `resets_at`; they matched what APX shows). So Pewit offers, **off by default**, to be that command.

- **How:** turning it on (Settings, Agent usage) adds one `statusLine` entry to Claude Code's `settings.json` (`$CLAUDE_CONFIG_DIR` or
  `~/.claude`) that runs `pewit-mcp statusline --out <data folder>/usage/claude-limits.json`. The helper is the one already inside the app
  (D-094), so there is no new binary, no network and no credential.
- **What is kept:** only the two windows' percent and reset time, and when they were read. The helper drops the rest of the input (folder,
  model, transcript path) before writing, writes the file `0600` in a `0700` folder through a temporary file, prints nothing, and always
  exits quietly so it can never break a Claude Code session. Tests prove no path or id survives.
- **Editing the settings:** by text, not by parsing and rewriting, so the person's order, spacing and keys stay exactly as they were. The line
  is shown, with the file's name and the backup's name, and nothing is written until the person confirms. A copy is saved first as
  `settings.json.pewit-backup`. Turning it off removes exactly the text Pewit wrote; if the person edited that entry, Pewit does not guess and
  says to remove it by hand. A status line of the person's own is never touched, and the option is then unavailable.
- **Staying right:** if Pewit's helper moved (the app was moved or updated), the entry is pointed at the new place at launch; nothing else is
  ever changed without the person asking. A build without the helper cannot turn it on.
- **Using it:** the rings show the plan's percent and "resets in 3 h 59 min" for each window Claude Code reported; a window that has reset is
  dropped, as Claude Code does; a window it did not report falls back to the person's own budget. Claude Code only reports for Pro and Max, after
  the first answer of a session, so a missing value is normal.
- **Who it affects:** Claude Code runs on this Mac that reads that config folder (terminal, editor extension) and any other config folder whose
  `settings.json` is a link to it. Checked on a real Mac (D-122): the settings file of an APX Terminal AI profile is a symlink to
  `~/.claude/settings.json`, so those sessions run the entry too; it has no output, so it is harmless (from D-123 it writes a limits file of its own for each config folder). A profile with its own, separate `settings.json` is not touched. Codex is not
  affected and has no source like this yet. (The first version of this note said APX was unaffected; that was wrong.) **Corrected 2026-12-20 (D-122):** an APX Terminal AI profile
  keeps its own Claude config folder, but its `settings.json` is a symlink to `~/.claude/settings.json`, so those Claude sessions run the entry too.
  That is harmless (the helper stays silent). **Corrected again (D-123):** each profile is its own account, so the helper now writes one limits file per config folder.
- **Alternatives:** the Anthropic API with the person's token (credentials and network); guessing the plan's limit (a wrong number is worse than
  none, D-117); parsing and rewriting `settings.json` (loses the person's formatting).

## D-121: "Next up" from the Mac's calendars, read only (2026-12-20, accepted)

Phase 17E. Home shows the next meetings with a Join button, from the calendars already on the Mac (iCloud, Google, Exchange: whatever Calendar.app
has). The author approved the one new dependency and the new permission.

- **Off by default, asked at first use.** Settings → Calendar has the switch. Turning it on is when macOS shows its Calendars dialog; nothing is asked
  at launch (AGENTS rule 3). If the answer is no, the switch stays off and says where to allow it (System Settings → Privacy & Security →
  Calendars). Write-only access cannot read, so it counts as a no.
- **Dependency:** `objc2-event-kit` (EventKit bindings, MIT or Apache-2.0, same family as the `objc2-*` crates already used) and `block2` for the
  permission callback. Needed: the only way to read calendars is EventKit. Alternative: AppleScript to Calendar.app (slow, needs Automation
  permission, brittle).
- **Permission:** `NSCalendarsFullAccessUsageDescription` in `src-tauri/Info.plist` and the `com.apple.security.personal-information.calendars`
  entitlement in `Entitlements.plist` (the hardened runtime silently refuses without it). Full access is the least macOS offers for reading
  events; Pewit uses it only to read.
- **Read only, kept nowhere:** events are read when Home asks (every minute while Home is open) and handed back; nothing is written to SQLite, a file
  or a log. Only the switch is stored (`calendar_enabled`). Pewit never creates, changes or deletes an event.
- **What is shown:** timed events that are on now or start within 12 hours, soonest first, at most three; all-day events (holidays, birthdays) are
  left out; a title is cut at 120 characters. On Home the coming meeting is a card after the v2 design's "Up next" (start time large, colon in the
  accent, Join button), the others are small rows; with nothing on or coming, or the switch off or access missing, the card takes no room. Rules live in `domain/calendar.rs`, tested without EventKit.
- **Join:** the button shows only when the event's URL, location or notes hold an `https` link whose host is a known video-call service (Zoom, Google
  Meet, Microsoft Teams, Webex, Whereby, Jitsi, GoTo, Around, Chime) or a subdomain of one. No user info, no port, ASCII only, at most 2048
  characters. The page sends only the event's id; Rust reads the event again, takes the link and checks it, then opens it with macOS. A link from
  the page is never opened, and an unknown host never gets a button.
- **Not built:** other calendars' colours, joining by a link from a service not listed (add it to the list on request), notifications before a
  meeting (the Reminders module does that), a Now row for a meeting (it would compete with agents and reminders; revisit with Phase 18's focus).
- **Alternatives:** AppleScript (above); Google Calendar API (network, credentials, rule 1); showing every link in an event (a phishing link would get a
  button).

## D-122: Extra log folders for the usage reader, such as APX profiles (2026-12-20, accepted)

Sessions run through an APX Terminal AI profile keep their logs in that profile's own Claude config folder
(`~/Library/Application Support/APX Terminal/ai-profiles/<id>/claude/projects`, the same format as `~/.claude/projects`), which the reader
did not look at, so that work was missing from the Code tab. The author asked for a way to add such folders and to tell the sources apart.

- **Set in Settings, by the person.** Settings → Agent usage → Other log folders: "Add folder…" (system dialog, hidden folders shown) and
  "Add APX profiles" (looks only at the folder names under `ai-profiles`, and adds those not in the list yet). Nothing outside the usual
  places is read until the person adds it; Pewit never reads the APX folder by itself.
- **What a folder is:** another Claude config folder (or its `projects` folder), read as Claude Code logs: whitelist fields, counts only,
  nothing of what was written (D-117 holds as it is). Codex is not added this way. Up to 8 folders; each has a name of 1 to 24 characters,
  not `Claude` or `Codex`, not used twice. The list is kept in the `settings` table (`usage_sources`), which makes the folders' paths the one
  new thing stored besides counts: they are the person's own choice and the list can be emptied any time.
- **Telling sources apart:** `usage_sessions.source` (migration 0016) holds the folder's name, empty for `~/.claude` and `~/.codex`. The Code
  tab tags a session with its origin (Claude, Codex or the name) and shows filter chips when there is more than one origin. The buckets, the
  rings and the per-project bars stay one total. (Limits per account came with D-123, which also moved the chips above the rings.)
- **Changing the list starts the counts again** (the counts do not say which folder they came from): they are forgotten and every log is read
  from the start, about 2 s for 3 GB. The same list saved twice changes nothing.
- **Alternatives:** reading the APX folder automatically (a new location read without being asked); a `source` column in the buckets (a new
  primary key and a rebuild for a split nobody needs on the rings); adding Codex folders (no use case yet).

## D-123: One set of limits per Claude config folder, and the Code tab follows the chosen source (2026-12-20, accepted)

Checked on the author's Mac while looking at D-122: an APX Terminal AI profile has its own Claude config folder and **its own account** (APX shows
"Claude Code - AIF (pro)" at 91% while the usual account is at 25%), and APX sets `CLAUDE_CONFIG_DIR` for each. Its `settings.json` is a symlink
to `~/.claude/settings.json`, so the one status line entry of D-120 runs in every profile, and all of them wrote the same limits file: the rings
would have shown whichever account spoke last. D-120 and D-122 were wrong to say the profiles share one plan; this corrects them.

- **One file per config folder.** `pewit-mcp statusline` reads `CLAUDE_CONFIG_DIR` (not the text of its input): unset or `~/.claude` writes
  `claude-limits.json` as before; any other folder writes `claude-limits.<key>.json` beside it, where the key is a 64 bit FNV-1a hash of the
  folder path (trailing `/` removed). A hash, never a path, and no new field is kept. The app computes the same key for a log folder the person
  added (`projects` stripped), so the two meet without a list of paths in a file name; a test pins the same value on both sides.
- **Summary:** `UsageSummary.sourceLimits` holds, for each added folder, what its account last reported (`null` until it has).
  `limits` stays the usual account's.
- **Code tab:** the source chips moved above the rings and now choose the **account** shown: `All` keeps today's behaviour (the usual account, or
  the person's budget), `Claude` is the usual account, a folder's name is that profile, `Codex` has no limits. A chosen source never falls back to the
  budget (it counts every source together): it shows the account's exact windows, or says it has not reported yet. The Sessions list follows
  the same choice. Today, Projects and the bars stay total, and say so once a source is chosen.
- **Settings:** each folder's row also shows its recent projects and the limits its account reported (5 h and 7 d), which is how two unnamed
  profiles are told apart.
- **Not built:** tokens or projects per source (the buckets carry no source), limits for Codex, a profile that has its own `settings.json` (it
  needs the entry added by hand or by running Pewit's switch with that folder, which is not offered yet).
- **Alternatives:** read the account from the status line input (it has none); ask APX for its profile names (no stable place for them); split the
  buckets by source (a primary key change and a full re-read for numbers nobody asked to split).

## D-124: Read Claude limits that APX Terminal recorded, and the newer report of an account wins (2026-12-20, accepted)

Checked on the author's Mac after D-123: an APX profile never showed limits. APX runs Claude Code headless (`claude -p --output-format
stream-json`), and in that mode Claude Code **does not run a status line**, so `pewit-mcp statusline` never hears an APX chat. The usual account
showed 4% while APX showed 28% for the same account (same reset time): the status line file was last written by a terminal session hours earlier.
APX keeps what each answer carried, per account, in its own `~/Library/Application Support/APX Terminal/config.json` (`awLimits.claude` for
`~/.claude`, `awLimits["claude@<profile id>"]` for a profile), and the names of its Claude Code profiles in `aiProfiles`.

- **Read APX, read-only.** `domain/usage/apx.rs` parses that text and keeps only the two windows of each Claude account (`utilization` × 100,
  `resetsAt` and `updatedAt` in ms) and the `id`/`name` of profiles whose `kind` is `account`. Everything else in the file (keys, hosts, history) is
  dropped at parse time. `store/apx.rs` reads it (64 MB cap) and keeps the result until the file's size or time changes. Never written, no network,
  no new macOS permission (the file is in the person's own Library).
- **Only once the person tied Pewit to APX:** the file is read only when one of the added log folders is an APX profile
  (`…/APX Terminal/ai-profiles/<id>/claude`).
- **Newer report wins, per account.** The status line hears Claude Code in a terminal; APX hears its chats. For the usual account and for each
  profile, the summary takes whichever report is newer (`apx::newest`), after dropping windows that already reset.
- **Freshness is shown.** Under the rings: "Limits as of 3 minutes ago"; after 30 minutes it turns clay and says it catches up after the next answer.
- **Names:** "Add APX profiles" names each found profile as APX does ("AIF (pro)", "IT 2", without APX's `Claude Code - ` prefix), falling back to
  `APX`, `APX 2`, … when a name cannot be used. Corrects D-123's "no stable place for them".
- **Risk:** this is APX's private format. Anything unexpected gives nothing (never an error), and the rings fall back to the status line or the
  "after its next answer" card.
- **Alternatives:** ask Anthropic's usage endpoint with each profile's token (a network call and reading credentials, against rules 1 and 3); run a
  status line through APX (not possible in `-p` mode); keep showing only the status line (stale and wrong for APX users).

## D-125: A lapwing mascot on the island, with short idle moments and agent states (2026-12-20, accepted)

The author asked for a light, cute idle animation on the notch that also works without a notch, and for motion while an agent starts, works and
finishes. Agreed with the author after discussion; this loosens ISLAND.md rule 1 ("nothing moves while idle") and removes "a mascot" from Not planned.

- **The mascot:** an original lapwing (Pewit's namesake, D-008): round body, swept-back crest, Ink back, cream belly, clay beak. A concept sheet was
  made in APX Imagine (item `img-fdbf58261397`); the shipped art is a hand-made SVG with `currentColor` and tokens, not the generated image.
- **Idle:** still. Every 3 to 10 minutes (random) one short moment (blink, head tilt, crest flick), 1 to 2 s, then still again. Night: sleeps.
  Morning: one stretch when the Mac wakes. Hover: looks at the pointer.
- **Agents:** start = the island widens a little and a 2 s label ("Claude · folder", or the APX profile name); working = pecking (the one loop,
  slower after 10 minutes); maybe waiting (a guess, D-118) = looks at you and a slow clay glow, no peek; a Pewit approval (certain) = glow and one
  peek with Review; done = a hop and a check, a 2 s peek, a clay dot until hover. More than one agent = a count badge. 5 h limit over 90% = one sweat
  drop; limit reached = sits low until the reset.
- **Rules:** priority needs-you > working > done > idle moment; one animation at a time; a state must hold 3 s before the bird changes; only
  `transform` and `opacity` with CSS keyframes, no `requestAnimationFrame` loop; stops when the Mac is locked, the display sleeps, in Low Power Mode,
  or under 20% battery; full screen or Focus = no peek. Reduce Motion = pose changes without motion. Setting Off / Calm (default) / Lively. No sound.
- **Placement:** with a notch the bird sits in the left ear (Ink) and the status (badge, check) in the right; without a notch the same inside the
  floating pill, following Paper or Ink; none on the sticky panel.
- **Budget:** idle CPU under 0.5% on average, under 2% while an agent works; measured in 17F.
- **Alternatives:** a breathing dot (safe but not what was asked), two eyes in the notch (common in other notch apps), no motion (rule 1 as it was).

## D-126: How the lapwing was built, and Codex limits from its logs and APX (2026-12-20, accepted)

Building 17H showed where D-125 had to bend, and the Codex chip still showed no rings.

- **Where the bird sits:** in the pill's left slot (D-107), the status (a count capped at 9+, or a check) in the right. While the mascot is on,
  the notch rests as the pill instead of collapsing, so the same layout works under a notch and in the floating pill. The cost: the pill's pointer
  zone always covers about 44 pt plus the ear on each side of the notch (KNOWN_ISSUES KI-055). Off gives the old notch back.
- **The mind is pure TypeScript** (`features/mascot/mood.ts`): priority approval > needs you > working > done > tired (5 h limit reached) > sleep
  (23:00 to 06:00) > idle; a new mood holds 3 s; moments last 0.4 to 1.6 s; one loop at a time (peck, a slower peck after 10 minutes, a nod while
  something needs you). Calm plays a moment every 3 to 10 minutes, Lively every 1 to 4 and adds a look around and a hop. A sweat drop at 90 to 99%.
  The 5 h figure is read only while the usage reader is on (rule: with the module off, Pewit reads nothing of the agents).
- **Pauses:** locked, display asleep, Pewit hidden, Low Power Mode (`NSProcessInfo.isLowPowerModeEnabled`, already in `objc2-foundation`), and a
  full-screen app (the menu bar is down). **Dropped from D-125:** under 20% battery (needs IOKit, a new dependency) and Focus (no public API);
  looking at the pointer on hover (the pill opens on hover anyway); a widening island at start and a glow while maybe waiting.
- **Start and finish:** a short island message (`IslandKind::Activity`, 2.2 s; split and drawn by the bird in D-129; follows "Show alerts in the notch"): "Claude started" only after 60 s
  with nothing working, so a busy session does not chatter; "An agent finished / Your turn" when the last working agent stops. Approvals keep
  their own peek (D-118).
- **Motion:** CSS keyframes on `transform` and `opacity` only, durations as `--mascot-*` tokens (not `--motion-*`, which stay under 450 ms),
  Reduce Motion stops every animation and keeps the pose. No timer runs while the bird is off, paused or not shown.
- **Codex limits:** Codex writes `rate_limits` (primary and secondary, with `used_percent`, `window_minutes`, `resets_at`) in its session logs;
  Pewit reads the tail (256 KB) of the newest log in the last three day folders and keeps only those numbers. APX records the same for its Codex
  chats (`awLimits.codex`); the newer report wins (D-124). Windows carry `windowMinutes`, so the rings say "5 hours", "7 days" or "30 days". A plan
  that reports none (free) shows the "after its next answer" card. A chosen account shows only the windows it reported, never the budget's.
- **Alternatives:** an `NSPanel` of its own for the bird (more native code for a 22 pt drawing); a Rust state machine (the inputs already live in
  the UI); Codex's usage endpoint (a network call with its token, against rules 1 and 3).

## D-127: The lapwing faces you, walks across the notch, and shows the agent beside it (2026-12-20, accepted)

After trying D-126 in the notch the author found the bird looked frozen (one small moment every 3 to 10 minutes, a 1 px
eye), and the start and working animations too thin. A browser preview compared the side view with a front view; the
author chose the front view and asked for a smoother walk.

- **Front view:** the bird faces the person, with two eyes and a light in each, so a blink or a glance reads at 22 pt.
  Looking left or right turns the head and shifts the face. New colour token `--mascot-light`.
- **More life, still cheap:** an idle act every 30 to 90 s on Calm (15 to 45 s on Lively). Most are small (blink, glance
  left and right, crest); 15% on Calm and 30% on Lively are big (preen, fluff up, or a trip). Each is one CSS animation
  that plays and stops, so a resting notch still has no running loop.
- **Trips (`stroll.ts`, pure scripts):** a plover's gait: short runs with a waddle and alternating feet, stops, a peck,
  a crest flick, a run into the notch, out on the other side, a look back, a shake. Under a hardware notch the middle is
  hidden by the camera housing; on a floating pill it walks through, so a script never jumps. A stroll leaves the bird
  on the right until the next one takes it back; a peek goes to the notch's edge and returns. A trip needs the bird idle
  and the right side free; any badge or mood sends it home at once (a 1.1 s run). Unseen or Reduce Motion: it is simply
  on the left.
- **The right side shows the agent:** when an agent starts, the bird perks up (hop and crest) and an agent mark appears
  with one ping (2.5 s), then three waving dots while it works; done = a check with a small burst and a hop; something
  waits for you = the count with a slow pulsing ring. More than one agent = their count. Pecking now throws crumbs.
- **The island message waits** for the bird's greeting (`NOTICE_DELAY_MS` = the 3 s hold + 1.2 s), so the two never
  play over each other.
- **"Show me"** in Settings (new command `island_mascot_preview`, Settings window only) makes the notch play every motion
  once, then a peek and a walk across and back, so nobody has to wait to see them.
- **Dropped from the preview:** a progress line under the pill (it sits under the camera housing on a notched Mac).
- **Alternatives:** keep the side view and enlarge the glance (still unclear at 22 pt); a sprite sheet (raster, two
  themes, heavier); JavaScript animation frames (rule: CSS only).

## D-128: The pill gets a moving colour field, and a floating pill says what is going on (2026-12-20, accepted)

A progress line under the pill is hidden by the camera housing on a notched Mac, and the middle of a floating pill
looked empty. Compared in a browser preview (edge light, lines, text, a scene, then moving gradients); the author
chose the combination below.

- **Working:** three soft colour clouds (clay, green sheen, warm cream) drift through the whole pill, under the bird
  and the badge (floating pill only, see the revision below). At night (23:00 to 05:59) they are a dim
  blue.
- **Needs you** (approval or a waiting agent): the clouds turn amber and move at half the speed.
- **Done:** one green sheen sweeps across once, then the pill is black again.
- **Idle, asleep or tired:** no field at all, so a resting pill runs no animation (ISLAND rule 1 stays true at rest).
- **The middle of a floating pill** (Mac without a notch) shows one line that follows the bird's mood: "Claude ·
  pewit 2 min", "Codex asks to go ahead · Bash", "Done · your turn", "3 agents working"; at rest the next timed todo of
  today with its time, or nothing. It steps aside while the bird walks through. A notched Mac shows no line (the
  camera covers it; the peek and the island already say it).
- **Rules:** pure (`ambience.ts`: `ambienceOf`, `pillLineOf`, `agentName`), CSS only on `transform` and `opacity`, colours
  and the 9 s cloud and 1.4 s sheen times as `--mascot-*` tokens, strength 55%. Reduce Motion or a quiet Mac: the colour
  stays, nothing moves, no sheen.
- **Alternatives:** a light running along the bottom edge (seen on a notched Mac, but thin); flowing lines (seen only
  without a notch, no information); a liquid fill showing the 5 h limit (informative but always moving, kept as an idea
  for later); a scene with grass and stars (a loop at rest).

- **Revised the same day, after trying it on a notched Mac:** only the two wings of the pill show there, and the clouds
  read as two stray patches that also dim the bird and the badge. A notched Mac keeps the plain black pill (bird,
  badge, dots, check); the colour field and the line are for a floating pill only.

## D-129: Home gets an agent banner with the lapwing, and the island message is the bird in a speech bubble (2026-12-20, accepted; the box went in D-132)

The author found Home plain next to the Code tab and the start and finish message under the notch flat. Compared in
browser previews (live cards, a bird banner, a bird with a speech bubble, a result summary); the author chose the
banner for Home and the speech bubble for the island, and asked that the bird move and nothing cover it.

- **Home:** the lead agent row gets a banner: the lapwing in an outlined circle (a fill would cover it), the project
  as the title and the existing second line ("Claude is working"). Lead order: a request, an agent that may wait, one
  that works, one that is done (`homeLead.ts`). The bird pecks while it works, nods and a ring pulses (amber, at most 6 px
  wide so it is never cut) while it waits, hops once when it is done. The colour field is the pill's (`PillAmbience`: clouds,
  amber and slower, one green sheen), and a thin line runs along the bottom while it works (slow and amber while it waits).
  A request's Review button sits in the banner.
- **Other agent rows** become short rows: a status dot (clay and breathing while working, amber, green), the project, the
  second line, and the running line while working. Requests, reminders and todos keep their rows and buttons.
- **Rules:** with the lapwing Off the banner shows a plain mark; the closed panel and Reduce Motion draw poses only and
  no line (nothing runs while Home is not open). No new text: the banner reuses `home.now.*`.
- **The island message** (an agent started, or all finished): the bird acts it out (perks up and pecks; hops, with a green
  check) beside a speech bubble with the title and project, over the same colour field, with a thin line that shrinks over
  the time the message stays and holds while the pointer is on it. `IslandKind::Activity` is split into `AgentStarted` and
  `AgentFinished` (new in the unreleased 17H, so nothing is migrated), 2.8 s instead of 2.2 s. The bird waits until the
  island has opened before it moves.
- **Not done:** a timer and token count on the banner (a row carries neither; it needs a start time and the session's
  tokens from Rust), the new info cards (limit ring, tokens of the day), and an "APX" chip on the message.
- **Alternatives:** live cards for every agent (informative, but a card per agent is tall with several), a result summary
  with duration and token chips (needs data the message does not carry), keeping a flat row.

## D-130: Claude's and Codex's own marks stand for the agents (2026-12-20, accepted)

The agent mark in the pill (when an agent starts) was an invented clay star. The author asked for the real logos.

- **Marks:** Claude's from Simple Icons (CC0 data), Codex's from LobeHub Icons (MIT). Both are inline paths in
  `features/mascot/AgentLogo.tsx`: no file is fetched at run time and no dependency is added. Claude's takes the accent
  colour (its own brand clay), Codex's the text colour.
- **Where:** the pill's start mark (`Badge.agent`, taken from the working row), the second line of Home's banner and the
  short agent rows. An APX profile runs Claude Code, so it shows Claude's mark. A request from an unknown agent in the
  banner shows no mark.
- **Trademarks:** the marks belong to Anthropic and OpenAI; Pewit shows them only to name the tool the person already
  runs, and says so in `TRADEMARKS.md` and `NOTICE`. They are not part of Pewit's own logo or license.
- **Alternatives:** an invented symbol (what it was; unclear which tool it meant), OpenAI's blossom for Codex (Codex has
  its own mark), loading the marks from the internet (rule 1: no network).

## D-131: Home's cards show usage, and the island message fits its row (2026-12-20, accepted)

The author expected the cards under Home's list to look like the preview (a ring, bars, icons), and the start and finish
message was cramped: its bubble and the countdown line overlapped the bird and the island's edge.

- **Cards with usage on** (Settings > Agent usage): _5 h limit_ (a ring: the plan's own percentage, else the budget the
  person set, else the tokens of the window without a ring), _Today_ (todos as five segments, or the next reminder when
  one is coming), _Tokens today_ (the number, and the last 7 days as bars, today brighter), _Notes · Docs_ (two numbers,
  each opens its tab). Colours follow the level: green, amber from 80%, clay at 100%.
- **Cards with usage off:** the same four as before (next reminder, today, notes, docs), now with an icon each. Nothing is
  read for the other layout (rule 1 of the reader), and a failed read keeps the last numbers.
- **Data:** `homeUsage.ts` (pure: percentage, tokens of today, the week), `useHomeUsage.ts` (reads only while Home is open and
  the reader is on, every 30 s; one `usage_summary` for the last 7 days, no sessions or budgets).
- **The message:** the row keeps 12 px at the bottom for the countdown line, the bird is 36 px and the bubble is two
  tight lines, so nothing overlaps (a row under the notch is 58 pt).
- **Not done:** a timer and tokens on the banner, an agent mark in the island message.
- **Alternatives:** reusing `useUsage` (it also reads sessions and budgets every 20 s), dropping the reminder card for good
  (the reminder moves into the Today card instead).

## D-132: The island and the lapwing see every agent, and the message loses its box (2026-12-20, accepted)

The author saw the start message come and go, a Codex task from APX not noticed, Home cut at the bottom with four
finished agents, and the message bar untidy.

- **Cause of the missed starts:** the Now list is ranked by urgency and cut to four rows, and a _working_ agent ranks
  below a _finished_ one. With four finished agents a working one was not in the list at all, so neither the bird nor the
  island messages could see it. Starts were also told only when **no** agent worked before, so a second agent starting
  during a busy session was swallowed.
- **Codex:** its log has `task_started` and `task_complete` as expected (checked on this Mac, names only), so it was
  read; but a task of 16 s can fall between two looks, and then no start or end was told. Not a Codex or APX problem.
- **Fix:** the notch reads up to 50 rows (`NOW_LIMIT`); Home cuts the list itself. Messages are compared row by row
  (`noticeOf`): a start is any agent that works now and did not a moment ago, unless that same session worked in the last
  minute (the next turn of one chat); the end is told once nobody works, and also for a turn that is done and was never seen
  working. The first look and the first 20 s after Pewit opens are not news (old logs are still being read).
- **Home:** the banner and at most three other rows, working agents before finished ones; the rest is a count ("+2
  agents", "N more"). Agent rows are one line (dot, project, mark and state). Only the part above the cards scrolls, so
  the cards can never be cut. The banner is a little smaller.
- **The island message:** no box and no tail any more: the bird, the title and project, a check when done, and the
  countdown line. Replaces the speech bubble of D-129.
- **Alternatives:** raising the Rust limit only for the mascot (two reads), ranking working above finished in Rust (changes
  what Home shows first), a summary row for every hidden agent (taller).

## D-133: The 5 h limit on Home is the highest account, and the banner shows a work clock (2026-12-20, accepted)

- **Limit:** Home's _5 h limit_ card (and the lapwing's sweat drop) used only the usual Claude account. It is now the
  highest 5 hour percentage of every account that reported one that has not reset: the usual Claude account, each added
  log folder (an APX profile) and Codex, so the ring warns before any of them runs out. When more than one reported, the
  card names the account that is highest ("AIF"); the details per account stay in the Code tab. A Codex window counts only
  when Codex says it is 300 minutes long (a free plan's is 30 days). Without any plan percentage the card falls back to
  the person's budget, then to the tokens of the window.
- **Clock:** the banner shows how long the lead agent has worked ("2 min 14 s", "running"). The logs do not say when a
  turn began (and Claude's do not tell a prompt from a tool's answer without reading it), so Pewit notes when it first saw a
  session working (`workRuns.ts`): one run is a stretch of "working" whose gaps are shorter than a minute. A session that was
  already working when Pewit opened has no known start and shows no clock, rather than a wrong one. It looks at every list,
  so a run that starts while the panel is closed is timed from its start, and redraws once a second only while Home is open.
  No Rust, no migration, nothing stored.
- **Not done:** the tokens of the session on the banner (a row does not carry them; it needs a field from Rust).
- **Alternatives:** the first account only (what it was), a start time stored per turn (a migration and a guess for
  Claude), the session's age (not what "working" means).

## D-134: The menu bar icon is the lapwing of the notch, facing you (2026-12-20, accepted)

The menu bar icon was a side-view silhouette made from the app icon's artwork, while the bird everywhere else in Pewit
(the notch, Home, the island) is the front-facing lapwing. The author asked for the menu bar to match.

- **Icon:** `branding/tray.svg`, a one-colour macOS template image (the system tints it for light and dark bars): solid
  back, head and crest; a light face and belly (alpha 0.28, cut out of the solid shapes with a mask); solid eyes and beak.
  Rendered at 44 px (22 pt at 2x) with `rsvg-convert`; no Pillow or NumPy needed for it any more.
- **Checked** at 22 and 44 px on a light and a dark bar against the old icon; the eyes and the face still read at 22 px.
- **Not changed:** the app icon (Dock, Finder, the installer) is still the paper tile with the side-view bird. It can
  follow later if the author wants the same face there.
- **Alternatives:** a plain silhouette of the new bird (loses the face, the thing that makes it Pewit), colour in the menu bar
  (not allowed for a template image, and clashes with the other icons).

## D-135: Hidden parts of the notch do not animate, and the bird's loops run on the compositor (2026-12-20, accepted)

Phase 17F measured Pewit running instead of assuming. Two costs were found and fixed.

- **A closed notch cost 9 to 10% of a core.** A looping CSS animation (the pulsing dot of the pill and of the peek
  strip) kept running inside an element hidden with `visibility: hidden`, and WebKit paints and commits every frame for
  a running animation whether or not it is visible. The pill row and the peek strip now carry `data-paused` while they are
  not shown, and one rule pauses every animation inside them. This predates Phase 17 (the pill's dot, D-107); it showed
  because the bird Off path is the old path. Result: 9.8% to 0.3%.
- **A working agent cost 7.6% of a core.** The pecking loop moved a part inside an SVG, which WebKit does not
  composite, so each frame repainted. The bird is now two HTML layers (body, with the head on it), each holding a small
  SVG, and the loops (peck, nod, waddle) and the big one-off motions (hop, fluff, shake, stretch, preen) move a whole layer
  with `transform`. Offsets are percentages of the layer, so they scale with the bird. Only the short parts (a blink, the
  crest, the face, the feet and crumbs on a trip) still move inside an SVG. Result: 7.6% to 1.3%, and 132 MB to 73 MB.
- **Budgets (D-125):** the bird adds about 0.25% at rest (debug build) and a working agent costs 1.3% against 2%; the
  first read of the whole history takes about 50 s in the background and 5 MB of SQLite. Numbers and the way to repeat
  them are in `docs/PERFORMANCE.md` and `scripts/measure-cpu.sh`.
- **Rule going forward:** a looping animation goes on a layer the compositor can move (an HTML element, `transform` or
  `opacity`), never on a part inside an SVG, and never on something that can be hidden without being unmounted unless
  its container pauses it. A test keeps the loops on the layers.
- **Alternatives:** lowering the frame rate with `steps()` (cheaper but choppy), animating the whole SVG element (loses the
  head-only pecking), a canvas or sprite sheet (a new kind of asset), unmounting hidden parts (breaks their fade-out).

## D-136: Agents may change what exists, one exact place at a time (2026-12-21, accepted)

Agents could only add (D-096, D-097). The author needs them to update their own work: add "MOB-009" to a list in a doc,
move a todo's date, add to a note. D-096's rule "an agent never rewrites your text" is replaced by a narrower one: an agent
never **deletes** your text, and it changes it only in a way it must prove it understands and that can be undone.

- **Four tools:** `todo_update` (title, due, time, clear due, star), `note_append`, `note_edit` and `doc_edit` (replace one
  exact snippet, or insert new lines after a line). Not added: a tool that replaces a whole doc or note, moves an item to
  another Space, edits a todo's notes or steps, or deletes anything.
- **The guard is the text.** A snippet or anchor must be found exactly once, or nothing happens (`conflict` when it is gone,
  `invalid` when it is ambiguous); a replacement may not be empty or equal. Text the person typed elsewhere does not stop an
  edit and cannot be overwritten by it. A todo is changed only with the `updated_at` the agent read (`conflict` otherwise).
- **Undo reverses exactly the edit,** and only while the note or doc is as the edit left it (a hash), else it says so and
  changes nothing (as `doc_append`). The log keeps what was taken out and put in, in the entry's `result`.
- **Off by default, never part of "Read and add".** They are four more switches under Custom. Migration 0017 rebuilds
  `agent_tools` for the new names and keeps every row: an agent has exactly the tools it had.
- **Nothing in the protocol breaks:** a new error code `conflict`, new tools, `updated_at` on todos in `todos_list` and in
  write answers; protocol version 1 stays.
- **Alternatives:** `doc_replace` with a version check and a copy of the old text (bigger blast radius, a backup store to
  build); editing by line number (wrong after any change above it); a patch format (more for an agent to get wrong); an
  `if_updated_at` on notes and docs (stricter than needed and fails when the person types elsewhere).

## D-137: A Mac without a notch can attach the notch to the top edge (2026-12-21, accepted)

On a Mac without a hardware notch the notch panel is the floating pill of D-112: a capsule under the top edge that can be
slid sideways. The author wants a choice: that, or a notch glued to the top edge like on other Macs.

- **Setting:** Settings → General → "The notch on this Mac": **Floating** (the default, as before) or **Attached**. Only a
  Mac without a hardware notch shows it; a hardware notch ignores it. It applies at once (the layout is read again and the
  page moves the panel), and it is kept in the settings table (`notch_style`). It only matters while the notch panel is
  shown (Panels: Notch or Both), as the floating pill does.
- **Attached is a virtual notch:** 200 pt wide and as tall as the menu bar (measured from the display, 24 pt when it cannot
  be measured), at the top centre, glued to the edge (no gap), square on top with the same concave ears as a notch, not
  draggable. Every state (pill, peek, open panel, island) grows from it exactly as from a hardware notch, so no other
  geometry is new. The layout gains `attached`; `hasNotch` stays "a hardware notch" (the panel choice depends on it).
- **Nothing hides its middle,** so the pill's colour field and status line (D-128) show on a floating and an attached
  notch, and the lapwing's walk crosses the visible middle.
- **Cost:** it covers about 200 pt of the middle of the menu bar, and an item there is reachable only while the notch is
  not in the way (the peek strip reaches further, KI-002). That is why it is a choice and the floating pill stays the default.
- **The floating place is kept.** Switching to Attached does not forget where the pill was slid; dragging is ignored while
  attached.
- **Alternatives:** attached only (loses the pill people have chosen); a third style that hangs under the menu bar (a
  seam with a translucent bar); drawing the camera housing (invented for a Mac without one).

## D-138: Timers on the island: one at a time, kept as a setting, ended by the scheduler (2026-12-23, accepted)

Phase 18 starts with timers (18D) rather than the clipboard: they read only Pewit's own data, need no new permission or
dependency, and unlock "non-urgent rows wait while you focus" (16D). The order of Phase 18 is now timers, clipboard,
file shelf, screenshot shelf, music spike; each part ships in its own beta.

- **One timer at a time:** a countdown, a stopwatch or a Pomodoro (25 minutes of focus, 5 of break, 15 after every
  fourth focus). Starting another replaces it. A countdown is 1 minute to 24 hours.
- **A timer is wall-clock facts, not a ticking thing:** the time banked and, while it runs, the moment it was resumed.
  Nothing counts down in memory, so sleep, restart and a closed panel cost nothing and change nothing. Kept as one JSON
  value in the settings table (`island_timer`): no migration. A value that cannot be read is no timer.
- **The end** is found by the reminder scheduler (the same thread, no new one). It says so in the island, or as a
  notification, once. A Pomodoro does not roll into the next phase by itself: the person starts the break or the next
  focus, so time away from the desk is never counted as focus.
- **Where it shows:** a Timer tab in the dock (it can be hidden like any tab), the time left in the closed pill, and
  "Focus on this" in a todo's menu in the notch panel (the sticky panel would have nowhere to show it).
- **The pill says whole minutes** (seconds only in the last minute), so a running timer repaints once a minute, not once
  a second (D-135). Something waiting for the person still wins over the time.
- **Alternatives:** several timers at once (more to show than the notch has room for); a `timers` table with a history of
  focus sessions (nobody asked for statistics yet); chaining Pomodoro phases automatically.

## D-139: Enter leaves a formatting span before it breaks the line; list previews are plain words (2026-12-23, accepted)

The marks of bold and the like only work when both are on one line, so Enter at the end of bold words (the cursor is still
inside the hidden closing marks) left `**word` and `**` as visible stars, in the note and in its preview.

- Enter and Shift+Enter first step out of the span at either end of it, or close and reopen it in its middle
  (`features/docs/editor/breakMarks.ts`); the line break itself is unchanged. Code blocks and tables are left alone.
- One-line previews of notes take the Markdown marks off (`lib/plainText.ts`), also a mark without its partner, so notes
  already broken read well. The note's text is never rewritten.
- **Alternatives:** an HTML renderer for previews (heavy for one line); rewriting broken notes (changes the person's text).

## D-140: One island message design, with art per kind (2026-12-23, accepted)

The island drew a flat icon for most kinds and a separate toast for agents (D-129). Now every message is one component
(`app/notch/IslandView.tsx`, `IslandArt.tsx`), chosen from an animated preview (option "combined"):

- A colour and one finite motion per kind; the lapwing with a small burst only for the two moments worth it (agents
  finished, time is up). An agent that starts shows its own mark, so the message now carries the agent's name.
- Up to two buttons; a countdown line on every kind, held while the pointer is on the message.
- The art's motions have their own tokens (`--toast-art`, `--toast-art-pop`) and may pass 450 ms, as the lapwing's moments
  do. Nothing loops (D-135). The colour field behind the agent messages (D-129) is gone.
- The native island of a Mac without the notch panel is unchanged.

## D-141: The update is told and installed in the notch (2026-12-23, accepted)

An update was one notification that pointed at Settings, About. Chosen from an interactive preview:

- **Ask once** whether to check daily, in the island, when the check is off and the first-run setup is done. No request
  is made unless the answer is yes (D-061 stands: opt-in). Ignoring it leaves the check off.
- A found version is told **once** in the island, then stays as a line on Home and a dot on the Settings button until it
  is installed or **skipped** (that version only).
- A card in the open notch lists what is new, from the release notes (the changelog section, shown as plain text),
  with Install, Later and Skip. It shows the download's progress; the closed pill shows the percent. A failure keeps
  the running version and offers another try.
- Settings → About uses the same list and states in the app's own theme: one status card first, then the daily check and
  channel, then About. It says "up to date" only when a check of that visit said so.
- After the restart the first opening of the notch says once that Pewit was updated, with the changes on request. Only
  for an update installed from inside Pewit.
- What was found, skipped and installed is kept in the `updater` setting (no migration); the rules are pure
  (`domain/update.rs`). The download's state lives in Rust, so closing the panel loses nothing.
- **Alternatives:** a separate pop-up window (another web view, and it would take the focus); installing by itself
  (nothing is installed without a click); a server that pushes (needs a server and tells it who runs Pewit).

## D-142: Music reads the system's Now Playing through mediaremote-adapter (2026-12-23, accepted)

The author wants the island to show what plays anywhere, the browser included (YouTube). Scripting Music and Spotify
cannot do that. Spike on macOS 26.2 (Apple silicon) with
[mediaremote-adapter](https://github.com/ungive/mediaremote-adapter) at `9e9dcbe` (BSD-3-Clause, no network code),
built with `clang`, run by `/usr/bin/perl`:

| Checked                         | Result                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Self test (`test`)              | exit 0                                                                                                                                                                |
| YouTube video in Dia (Chromium) | title, channel as artist, duration, position, playing, app, artwork                                                                                                   |
| Artwork from that video         | JPEG 150 x 83, 9 KB: too small to show large                                                                                                                          |
| Pause, play, seek               | work; `stream` sends only what changed                                                                                                                                |
| Cost of `stream` while playing  | 0.0 % CPU, 4.9 MB footprint                                                                                                                                           |
| Universal build (arm64, x86_64) | builds, 270 KB                                                                                                                                                        |
| Not checked                     | Apple Music, Spotify, Safari, Chrome, next, previous, a track change, sleep and wake, an Intel Mac, no permission prompt on a fresh Mac, a signed and notarized build |

- **Go.** Off by default, one isolated module. The `test` command decides whether it is offered; if Apple closes the path
  the tab says so and the rest of Pewit is unaffected.
- The adapter's source is vendored at a fixed commit with its licence and built with Pewit; nothing is downloaded at
  run time and no network request is added.
- **To design around:** one app at a time (the system's current player); a browser is named, not the site in it; the
  position is a time stamp to count from, not a ticking value; some media has no artwork or duration; the helper process
  must be stopped by Pewit (also one left by a crash).
- **Risks accepted by the author:** a private framework reached through a system binary (D-011 already rules out the Mac
  App Store), which Apple can close in any update, and `perl`, which Apple may stop shipping.
- **Alternative:** AppleScript for Music and Spotify only (public, narrower, a permission per app, no browser).

## D-143: The music module has three looks, Aura first (2026-12-23, accepted)

Built on D-142 after four rounds of animated previews. One module, three ways to draw it, chosen in Settings → Music:

| Look               | Closed notch                                    | The place in the track           |
| ------------------ | ----------------------------------------------- | -------------------------------- |
| **Aura** (default) | album card, a drop that changes shape           | the notch's own edge lights up   |
| **Sticker**        | album as a sticker, a star that fills           | a hand-drawn wave and a star     |
| **Tape**           | two reels, the album in the hub of the left one | the tape moves to the right reel |

- All looks share the title lettering (italic New York with an offset print), the words, the buttons and one real slider,
  so the keyboard and VoiceOver work the same in each. A look is one file with four places (pill, message, tab, Home row).
  The album is always shown; without artwork a cover is drawn in colours made from the name.
- Colours come from the artwork, read on the Mac. The light one is made lighter until dark text on it has a contrast of 7.
- **Off by default.** On, a playing track rests the notch as the pill for as long as it plays and 4 s after (the gap between
  two tracks). What waits for the person, a download and the timer win over it. Home keeps a paused track for 5 minutes.
- A new track is said once in a larger island message, not in the first 3 s after the start and not for clips under 30 s;
  it can be turned off, and it never makes another message wait.
- **The helper cannot outlive Pewit.** A small `sh` holds the other end of a pipe from Pewit; when Pewit quits, crashes or is
  killed the pipe closes and the shell ends the helper. No process id is stored. A helper that stops is started again after
  1, 3, 10, 30 and 60 s, then the module says it is unavailable and offers to try again.
- **Built from source with Pewit** (`build.rs`, the vendored commit), bundled as a framework; nothing prebuilt is checked in.
- Loops move whole layers with `transform` only, and stop when paused, hidden or under Reduce Motion (D-135).
- The closed notch redraws the place in the track every 5 s, not every second, so WebKit can free its buffer (KI-056).
- **Alternatives:** one look (the author liked three and they share almost everything); a prebuilt framework in the
  repository (nobody could check it); a stored process id to clean up (can hit another process after a restart).

## D-144: Turning Agent usage off takes everything of it away (2026-12-23, accepted)

The Phase 18 review found that turning Agent usage off left the `statusLine` entry (D-120) in Claude Code's settings and the
limits files on disk, while the switch that removes them was hidden. The app and `PRIVACY.md` promised otherwise.

- Off now removes the entry and every `usage/claude-limits*.json`. The files go even when the entry cannot be removed.
  Turning only "Exact limits" off deletes the files too.
- Only an entry that points at this copy of Pewit is removed. An entry the person edited is left alone (as in D-120);
  while one of Pewit's is still there, its switch stays on show with usage off.
- Turning usage on again does not bring the entry back: it changes another app's settings, so it is asked again.
- A development build no longer puts a stale entry right at the start: the entry belongs to the installed app (D-080).
- **Alternative:** only show the switch while usage is off. It keeps the promise only if the person notices it.

## D-145: A Mac only for what needs one (2026-12-24, accepted)

GitHub's macOS queue, not our jobs, made checks slow: a job that waited 15 minutes was cancelled and looked like a failure.
The author asked for faster CI that loses no check and stays safe.

- **Linux does what it can:** `cargo fmt`, the production build of the page, the update feed, and the release's tag, version
  and page tests.
- **Native runs only when what it checks can change**, plus every Monday and by hand. Its paths now also hold two things
  the Rust tests depend on and that never started it: the share service's test vectors and the generated IPC types.
- **A release repeats the Rust tests unless the newest Native run on `main` for exactly the tagged commit is green.** No run,
  a failed one or no answer from GitHub all mean: run them. The commit is fixed once, so moving the tag changes nothing.
- **A run without a machine is started again, at most 3 times.** Every job that did not succeed must have no steps and carry
  GitHub's own message; a real failure, a cancelled run or one with a newer run on its branch is left alone. The script comes
  from `main`, never from the pull request.
- **Actions are pinned to a commit** and moved by Dependabot. `dtolnay/rust-toolchain` is gone: the runner has `rustup`.
  `cargo-deny` is the project's own binary, checked against a checksum.
- **One Rust cache**, written by Native on `main` and read by Release (whose own key never matched anything). Only `main` can
  write it. Old caches are removed every day.
- Dependabot groups small updates. `aes-gcm`, `sha2` and `rustls` stay apart: they guard shared links, tokens and TLS.
- **Kept:** `macos-latest`. In one try it got a machine in 2 seconds twice, while `macos-15` and one of two `macos-26` jobs
  still waited; `macos-14` is no longer offered.
- **Alternatives:** larger paid runners, or the author's Mac as a runner (unsafe for a public repository: a pull request could
  run code on it); `taiki-e/install-action` for cargo-deny (one more third party for one download); required checks on
  `main` (a check skipped by its paths would block the merge).

## D-146: Export on the shared page, and no key on paper (2026-12-24, accepted)

The author asked for an export on the shared page with a tidy result. The page had a "Download .md" button and print styles
(D-085), but no way to a PDF for a reader who does not think of printing.

- **One "Export" menu: PDF and Markdown.** The PDF comes from the browser's own print window. It has real text and links, needs
  no library, and the doc is sent nowhere. Where a browser cannot print (some inside other apps) a line says what to do.
- **A leak found on the way:** browsers print the page's address on every sheet, and here it holds the key. Links between the
  docs of a link put it in the PDF too. While the page prints (the button, the menu or ⌘P) the key is taken out of the address and
  of the links, and put back after, or when the reader comes back. Checked in Chrome's real print window.
- **On paper:** one text size whatever the screen has, page numbers where the browser supports them, headings that stay with
  their text, tables with a repeated header and smaller text from 6 and from 9 columns, drawn ticks, and no end date or
  report link.
- **One doc at a time:** a link with several docs exports the one that is open.
- **Alternatives:** a PDF library (hundreds of KB, its own layout, weaker with emoji and other scripts); a PDF made by the
  service (it would have to read the doc, against D-078); Word (.docx), which waits until somebody needs it.

## D-147: Little room moves things to a second line, never the title away (2026-12-24, accepted)

The UI review of beta.16 (`UX_REVIEW.md`, round 4) found todo titles at 0 px in the sticky panel at its default width. The
two-line row existed, but only under 340 px, and the row between 340 and 460 px was worse than the narrow one.

- **The content decides, not a width class.** A todo's title has a basis of 180 px. When the due label, steps, repeat and
  reminder leave less, they wrap to a second line, in any panel. A row is at least 48 px and never shrinks in a full list. The
  doc window's header does the same with a basis of 220 px for the title.
- **A link's mark** ("Changed since shared · ends in 6 days") says the change first and is cut at its end; "Update link" stays
  whole. In lists it has its own line, outside the button that opens the item.
- **The filter row** gives each view room by the length of its name, so "Semua Tugas" (D-066) keeps its name in Indonesian.
- **The Music tab** shows no line about the next reminder: its looks fill the panel. Reminders that fired still show there.
- **Alternatives:** the two-line row for every panel under 460 px (at 480 px a title could still have 103 px, and short rows
  would grow for nothing); shorter labels (hides when something is due); a menu for the filters in Indonesian (one more click).

## D-148: "Detak", one language of clock ticks for the notch (2026-12-24, accepted)

The UI review asked for a new layout of the notch (U-023, U-024), and the author wanted a look with an idea behind it. A first
preview full of soft gradients was turned down as too much and without a reason. The author chose "Detak" (the tick of a clock)
from a preview and then the matching music looks and messages.

- **One quantity is a run of equal ticks.** The lit ones say how much. A tick means the same thing wherever that quantity shows:
  10 minutes of the day, 5 minutes of the 5 hour limit, two seconds of a song, a fifth of a second of a message.
- **The lapwing stands at now:** on the day line of Home and between the todos before and after this moment.
- **Colour is for state only.** Ember: it needs you, or it runs. The gauge colours: the level of use. The rest is paper white on
  black. Exceptions: notes, the Space chip, album art. No gradients for decoration, no cards inside lists, no mono labels.
- **Layout.** The tabs are at the top of the panel, the main four with their names (replaces the floating dock of D-100 and
  D-110; the "+" is a line at the foot of Home and Todos). The panel may be 580 pt high instead of 440 and follows its content.
- **Home** (amends D-114, D-129, D-130, D-133): the day as a line, one headline with its action, the other rows, and one dial
  for the limits. No cards and no banners.
- **Todos** are listed by time with a line at now; "My order" stays in the sort menu, and every choice is remembered. This
  changes the order a person sees after the update. The next reminder shows with the todos only.
- **Code** has the 5 hour and the 7 day ring in one dial with a mark where the clock is, and says whether the pace is too fast.
- **Notes** are sheets of paper side by side, **docs** are rows with a small sheet, a **check-in** is a flat form, and the
  **timer** is a dial of a hundred ticks.
- **Music** (amends D-143): Aura, Sticker and Tape keep their idea. The place in the track is a run of ticks to press or drag. The
  album gives one colour instead of three, and the clouds, the dots, the foil and the glass are gone.
- **Messages** (amends D-140): the countdown is ticks that go out one by one. Ember only for a reminder, a check-in, an agent's
  request and time that is up; everything else is paper white.
- **The small notch** (amends D-128): the strip under the pointer and the floating pill carry a line of ticks: the day, the 5
  hour limit while an agent works, all ember while something waits. The song's place shows in the strip while music plays. The line replaces the
  moving clouds, so a working agent no longer needs a loop behind the pill.
- **Drawing.** A run of ticks is one or two SVG paths, not a node per tick. The lit part comes on once when the panel opens.
- **Alternatives:** keeping the layout and only fixing its room (the list still loses to the banners); the gradient look (turned
  down); the old music looks beside the new panel (two languages in one notch).

## D-149: Around a real notch the strip is two wings (2026-12-25, accepted)

Amends the strip under the pointer of D-148. The author asked for a version for a MacBook whose notch hides the middle, and chose this
one of three previews.

- **Problem:** the line of ticks ran behind the camera housing, which hid about 60% of it, so 20% and 80% looked the same on
  the screen (a screenshot shows the whole line). A profile's name was cut off in a wing of 80 pt.
- **Decision:** with a hardware notch each wing has its own 12 ticks right under its words, and the run goes on from the left
  wing to the right one. A picture and a short word replace the name: the agent's mark and "5 hr", the lapwing and "3 due", or
  the album and the time of the song. While something waits, the right wing has the count.
- **Unchanged:** the size of the strip (KI-002), the closed pill, and every Mac without a notch (floating or attached), whose
  middle can be seen: one line of ticks with the full name.
- **Cost:** one tick is about 4% instead of 5 minutes or 10 minutes; the number beside it is exact. The name of the profile and
  the title of the song are in the open panel.
- **Alternatives:** ticks around the outline of the notch (10 pt taller); everything in a row under the notch (36 pt taller, over the page).

## D-150: Dragging a todo works in every order, and makes the list the person's own (2026-12-25, accepted)

Amends D-148, which made time the usual order and so hid the dragging that only worked under "My order" (U-028).

- **What a drop means:** in the Open view a todo can be dragged in any sort. Outside "My order" the drop makes the list, as it is
  shown with the todo at its new place, the person's own order, and switches to "My order". Dates and times do not change.
- **One undo** puts back every position and the sort. The bar says that the list is now in "My order". It replaces an older own
  order; for the few seconds of the undo that order can still come back.
- **How it feels:** the row lifts and follows the pointer, the others step aside, the list scrolls at its edges, and Esc puts
  everything back. A grip shows on hover, but the whole row can be pressed; a click still opens the todo. Alt+arrows do the same.
- **How it is built:** pointer events and `transform` (`useDragOrder`, `dragOrder`), not HTML drag and drop, whose picture and
  drop line cannot be shaped and which a web view may keep for files. No new dependency.
- **Not in Today, Upcoming, Done or a starred list:** those show a part of the todos, or an order that is not the person's.
- **Alternatives:** keep the older own order and put only this todo into it (the list would jump to another order under the
  pointer); let a drop change the due time (a drag would change more than the person sees).

## D-151: Find in a doc, with ⌘F, while editing and while reading (2026-12-25, accepted)

The author asked for it (U-029) and approved the new dependency.

- **One bar, two views:** `FindBar` (field, "3 of 12", previous, next, close) is the same in the editor and in the reading view. ⌘F
  opens it with the selected text, Enter or ⌘G goes on, ⇧ goes back, Esc closes it and gives the text the focus. It goes to
  the first match while typing, and past the last one it starts again. Text is taken as it is, and capitals do not matter.
- **Editor:** `@codemirror/search`, the part of CodeMirror made for this, for the matches, the keys and what a screen reader hears.
  It only needs packages Pewit has. Its own bar is not used: it cannot follow our tokens and languages. Only a doc's
  window has find (`variant="page"`), not a note.
- **Reading view:** the page is searched as it is rendered (`domFind`), so a match may run through bold text or a link but never
  from one paragraph into the next. Matches are painted with CSS highlights, so the page is not changed and a print does not have
  them. Safari before 17.2 cannot paint them: there the page only goes to the match.
- **While find is open** the toolbar over a selection stays away: the selection is a match, not something the person picked.
- **Limit:** up to 999 matches are counted.
- **Alternatives:** our own search in the editor (more code for what the package does); the web view's find (`window.find`: no count,
  and it cannot see text the editor has not drawn); replace (not asked for; the package can do it later).

## D-152: A new note from a popped-out note and from the menu bar (2026-12-25, accepted)

Amends D-071. With a note out, a new one could only be made by opening the panel first (U-030).

- **From a note's window:** a plus button beside the pin, and ⌘N. The new note is out at once, ready to type in, a step beside the
  first one, with its size, pin, colour and Space (`pop::beside`: on the screen, never right on top of another note).
- **From the menu bar:** "New note", in the Space the panel shows. The panel tells the native side which one (`spaces_set_shown`,
  in memory only); without it the first Space is used.
- **Still three at most, and no setting for it.** A window costs about 46 MB, and a setting would ask the person to weigh memory. In place of
  a refusal, the window offers "Save this one to the list and start a new one here": the note is saved, goes back, and the new one
  takes its place. The menu bar shows the same offer in the newest note.
- **An empty note is not kept:** when its window closes, a note with no title and no text goes away for good, not to the trash. It stays when it
  is pinned, has a reminder or a shared link. Only the window does this, after it saved; "Put back" in the panel never does.
- **Least privilege:** a note window gets `note_window_new`, and `notes_put_away` in place of `notes_pop_in`.
- **Alternatives:** a right click on the plus in the Notes tab (hard to find); a global shortcut (wait for Settings, U-025: it needs a
  field and can clash with other apps); a higher or free limit (each note is one more web view).

## D-153: Settings by topic, a shortcut for a new note, and a welcome (2026-12-25, accepted)

Closes U-025 and U-026. The author saw the result as before and after pictures and agreed.

- **Sections follow what a person looks for.** General has the language, the look, the panels, opening at login and writing. **Notch** is new and
  has everything about the notch in three groups: what it shows, how it opens, and its panel. The docs folder is in **Docs and data**,
  beside the backups. Appearance and Docs are gone as sections of their own; no setting was removed and no saved choice changes.
- **No large header.** The window's title says Pewit already. The heading stays for a screen reader.
- **Reset** follows the sections: General puts back the look and language too, and Notch puts back every choice on its page.
- **A global shortcut for a new note** (what D-152 left for Settings): Control+Option+N opens a new note in its own window, from any app, in the
  same way as "New note" in the menu bar. It is on by default, since a shortcut that is off is not found, and beside the other
  two (⌃⌥Space, ⌃⌥C). It can be changed or turned off, because it can clash with another app and the menu bar does the same; the
  other two always have keys. When two actions want the same keys, the older one keeps them and Settings says the other is not working.
- **Setup** says "Welcome to Pewit" with the lapwing instead of "Settings", names both other shortcuts, and has no box around its
  headings: a heading gets the focus so that it is read out, but it is not a control.
- **Alternatives:** only shorten General and keep the sections (two of them stay almost empty); one long page (hard to scan); the
  shortcut off by default (hardly anyone would turn it on).

## D-154: A message's time is a ring around its art (2026-12-26, accepted)

Amends D-148 for messages only. The author found that the line of ticks under a message looked like something loading, and chose
the ring from four animated previews.

- **What:** a ring around the art (icon, agent mark or lapwing) runs out over the time the message stays. Ember when the message
  needs the person, paper white when not. The pointer on the message holds it. With Reduce Motion there is no ring, as before.
- **Why:** it takes no row of its own, so the words stand in the middle, and it works with no, one or two buttons.
- **Drawing (changed the same day):** two half rings turn behind an edge, moved by `transform` alone, so it is smooth and needs no repaint per frame (D-135). First it
  was a line redrawn ten times a second to save repaints; on a message of 2.8 s that was a jump of almost 5 pt each time, and the author saw it stutter. Turning
  is also lighter: 1.7% of a core against 5.0%, and 13.5% for the line redrawn every frame (Playwright's WebKit). The pulse around the art when a
  message came in is gone: two rings at once were too much.
- **Unchanged:** ticks everywhere else (day line, limits, timer, music, strip); the native island (D-073) never had a countdown.
- **Alternatives:** a thin line along the lower edge (still like loading); the lapwing walking across (draws the eye); nothing
  (the time left cannot be seen).

## D-155: Findings: Space, project, and three states (2026-12-26, accepted)

The author agreed on this flow in an interactive preview. Design: [`FINDINGS.md`](FINDINGS.md); work: Phase 19.

- **What:** note something wrong on the screen with a picture and one sentence; share the list as one link; a developer marks what is fixed; the
  tester checks only that and closes it or returns it with a note.
- **Project** is a level inside a Space, for findings only. The card says "Space / Project" with no verb before it. Before that it said "Goes to"
  with a test round, which was not understood; "Feature" was too narrow.
- **One running list** per Space with a date on each finding, not a list per test round: a fix for one feature and a test of the next overlap.
- **Three states:** Not done, Ready to check, Done. Only the tester says Done, because "fixed" and "checked" are different facts.
- **Issue, Idea and Question** are one choice, not three buttons.
- **Alternatives:** handing findings to an agent by itself (the author discusses a task before work starts, so it is a text to copy);
  using todos (no picture, no developer's state, and they would fill the person's own list).

- **Built (release one):** the card's window is made hidden while the area is chosen, because one made afterwards was ready to type in after 420 to 470 ms;
  now it is 50 to 56 ms. The tab shows from the first finding on, so nobody who does not use findings sees it. Control+Option+B ("bug") is on by default and can be
  changed or turned off; it was F first, which the author found taken and which window managers use.

## D-156: Pewit keeps pictures of findings (2026-12-26, accepted)

- **Change:** until now a capture is deleted at once. A finding keeps its picture on this Mac: the original, a copy with the marks drawn in, and a
  thumbnail. Reading text keeps nothing, as before.
- **Files, not the database:** seven daily backups would each hold every picture. Consequence: a backup has no pictures; files stay 30 days without
  a row so a restore finds them. An export has them.
- **The original never leaves the Mac.** What is shared is drawn new, so a cover removes the pixels and there is no metadata. Keeping the original
  lets a cover be moved; whoever can open the data folder can see under it, like everything else there.
- **Kept for:** 30 days after done; the text stays.
- **Capture:** the system tool (D-020), and marks on the picture in a card. Alternative: our own overlay on the live screen, as in the preview:
  a window per display and more to go wrong, for a nicer look.
- **No new permission.** Drawing uses CoreGraphics and ImageIO; `objc2-image-io` was already in the tree (through Tauri) and becomes a direct dependency.

## D-157: Links with pictures and answers from the reader (2026-12-26, accepted)

Amends D-078: "the page never writes back" gets one exception, for findings only.

- **Pictures** are separate encrypted objects of a link, so one new finding does not send all pictures again and the 1 MiB list limit stays.
- **An answer** is "fixed" or "not fixed" with a round and a typed name, encrypted with the link's key. A token made from the key lets only holders of
  the full link write; the service cannot read answers or names.
- **Accepted risk:** anyone with the link can mark, under any name. It changes no text, closes nothing, and can be undone, returned or
  turned off per link.
- **Alternatives:** accounts for developers (heavy, and against "no account"); answers without encryption (names on the server); a database or Durable
  Objects (a new product, for a few hundred small answers).

## D-158: A link that lasts until everything is done (2026-12-26, accepted)

Amends D-078 and D-087. The service's limit stays 30 days; Pewit moves the end while something is not done. No link lives more than 30 days after Pewit
last ran, so there is still no "never". Alternative: longer fixed times (a forgotten list of screenshots would stay online for months).

## D-159: Pewit asks for answers every 5 minutes, only while a list waits (2026-12-26, accepted)

- **Why:** the tester must learn that something was fixed without opening the link. This is a new request Pewit makes by itself (AGENTS rule 1).
- **Limits:** only for a live link that takes answers and has something not done; also at start, on wake and when the tab opens. No link, sharing off or
  Low Power Mode: no request. The service sees the Mac's address at those times, as when a link is updated.
- **Alternatives:** only when the tab opens (nobody is told, the main point is lost); an open connection (battery and a new Cloudflare product).

## D-160: A finding notes the page, and macOS asks once per browser (2026-12-26, accepted)

The author's team writes the address of the page beside each screenshot. Agreed before 19E, because a developer's page shows it too.

- **What:** the address and title of the page, the macOS version and the size of the display. One field and one line on the card; the person can change
  or remove all of it. In an app that is no browser, the title of its front window.
- **How:** Apple Events, through `osascript`, only to the browser in front and only when a finding is taken: Chrome, Edge, Brave, Arc, Dia and Safari.
  Measured: about 0.1 s in Chrome, Safari, Edge and Dia. Brave and Arc use the same words as Chrome but were not tried. Firefox cannot be asked.
- **New permission: Automation**, once per browser, with the entitlement `automation.apple-events`. Taking a finding never brings the question up; "Fill in
  from Chrome" on the card does. Refused: the address is pasted, and the card leads to System Settings.
- **What is dropped:** a name and password, everything after `?`, and a `#` part unless it is a page of an app (`#/orders/7`), because these can
  hold tokens and customers' data. Only `http` and `https`. What a person types is kept as it is.
- **A slow browser holds nothing up:** it is read while the area is chosen, and the card waits at most a quarter of a second more.
- **Alternatives:** a browser extension (one to install and keep up per browser; it could also read the console); the Accessibility permission (much wider than one
  address); reading the address from the picture (wrong too often).

## D-161: How the service keeps pictures and answers (2026-12-26, accepted)

Details settled while building 19E; they fill in D-157.

- **An answer says what it saw** (`If-Match` with the revision, or `If-None-Match: *`). The bucket compares, so two developers at once cannot overwrite each
  other; the later one gets `409`. Alternative: last one wins (nobody would notice).
- **A picture may be sent again under its id.** A retry after a lost answer succeeds, and Pewit can write it again before the bucket's 31-day rule removes it.
  It can only be replaced with the delete token, and it opens only under its own id.
- **Answers are turned off or on with an update** (`X-Pewit-Mark-Hash`), together with the list that tells the page. Answers given before stay readable.
- **Pewit can remove an answer** (delete token), for a finding that left the list. A developer cannot; they take it back with a new answer.
- **Limits:** 200 pictures and 500 answers per link, 1 KiB per answer, and 1,200 picture requests a minute per address, apart from the 120 for links.
- **The 31-day rule also removes answers.** So the list Pewit publishes when it moves a link's end must hold the answers it knows (19H).

## D-162: How a link of findings is kept right (2026-12-26, accepted)

Details settled while building 19F; they fill in D-157.

- **The wanted list is stored before it is sent**, with a "pending" flag that goes when the service has it. Every stop and every lost answer then ends in the same
  retry. Alternative: store what was confirmed and compare (cannot tell a lost answer from a failure).
- **Every picture is noted before it is sent**, so none is forgotten at the service. Old ones are deleted only when no list is pending.
- **States go out by themselves, words and pictures do not.** Done, returned, reopened, deleted and moved away are answers to the developer; an edit may be half
  finished, so it waits for "Update link" (or D-089's switch).
- **A cover put on later is offered, not sent silently.** The card stays open with "Update link" and "Later", and the tab keeps saying it. Alternative: send at once (surprising
  for somebody who is still drawing, and it would publish the other marks too).
- **What is done when the link is made stays out;** what becomes done later stays in, so the developer sees it was accepted.
- **"Until everything is done" is 30 days, moved again** when less than 15 are left, something is not done and the Space is not archived. "Extend" is not offered on it.
- **The address and page are part of what is shared**, named in the dialog and visible in the preview. No separate switch: they can be removed on the card.
- **The preview is drawn with the page's code** (`services/share/viewer/findings.ts`), as in D-093. The live page takes it up in 19G, so 19F is not released alone.
- **`409` from the service means "busy, try again"**, no longer "refused": two parts of Pewit can meet there.

## D-163: How the developer's page works (2026-12-26, accepted)

Details settled while building 19G; they fill in D-157.

- **A script of its own**, loaded only for a list of findings, as the highlighter is for code. Readers of docs, notes and todos download nothing for it. It has
  its own budget (16 KB gzip). Alternative: one script for everything (it would have used up the 75 KB of the first load).
- **An answer is sent only about what the reader saw.** When the list was read more than a minute ago, or the last try failed, it is read again first; if the finding was
  returned or accepted meanwhile, nothing is sent and the page says so. A `409` reads the answers again and shows what the other person did.
- **No timer.** The page asks again when it comes to the front or is online again, at most every 15 seconds. Alternative: asking every minute (requests from every tab left open).
- **The name is asked at the first mark, not on arrival**, and kept in this browser (`pewit.share.name`). It is a label, not proof. Control and direction characters are removed.
- **All is the first filter**, so the reader sees that nothing is missing. A card that was just marked stays where it is until another filter is chosen, so Undo
  stays under the pointer.
- **Pictures load near the screen, four at a time**, are checked for the first bytes of a PNG or JPEG, and are shown through `blob:`. That is the only thing the CSP gains.
  "Export as PDF" loads the missing ones first; the browser's own Print says which are missing.
- **What was read stays readable** when the link ends or the connection goes: only marking stops.
- **A newer payload version says "This page is out of date"** and offers to load again, instead of "incomplete".

## D-164: How answers come back, and the check (2026-12-26, accepted)

Details settled while building 19H; they fill in D-157 and D-159.

- **An answer is taken over once.** Its revision is stored in the same transaction as the state it makes, and the list that goes out next names it (`seen`); the page ignores an answer the list has
  seen. This settles the tester who reopens a finding a developer marked: same round, and still the tester's word counts. Alternatives: a new round for it (the developer would
  read "returned" for a slip of the hand), or deleting the answer at the service (a request that can fail between two others).
- **A list always follows an answer**, so a link whose end is moved holds what was answered, although storage drops answers after 31 days.
- **Asked for every 5 minutes only while a link needs it**, with longer waits after errors and nothing in Low Power Mode. Without such a link there is no timer. Alternative: a push channel
  (a connection held open all day for a few answers).
- **Answers of findings that left the list are deleted only when the service has the list without them**, so no page shows a finding without its answer.
- **A new picture replaces the old one**, when the finding is returned. Alternative: keep both (the preview's plan; it needs two pictures per finding on the page and in every limit, and the developer needs
  the present one). The role `recheck` stays unused.
- **Only covers move to the new picture**, at the same relative place. Hiding too much is safe; an arrow at the wrong place misleads. The check asks to look at it.
- **The new picture reaches the link with "Update link"** (D-162), offered at the end of the check. The return and its note go at once.
- **One message for all that came together, once per round**, and only for "fixed". An undo changes the list silently.
- **"Return all" is in the Ready to check view**, with a question first, and does not start a check.

## D-165: What happens to a link when Pewit or the service goes back in time (2026-12-26, accepted)

Settled in the hardening of Phase 19 (19I), after two reviews of the code.

- **After a restored backup, a link of findings waits for the person.** The service may have a newer list, and may have deleted pictures the older database names. So nothing is sent, asked or
  tidied for these links until "Update link", which draws and sends every picture anew. Until then the readers keep what they had, and any cover counts as possibly missing there. Alternatives: send by itself (a
  cover put on after the backup would be undone without a word), or take the links back (developers lose the page they work with).
- **A part that is not there is no proof that the link is gone.** On a `404` for a picture or an answer, Pewit asks for the link itself; only a `404` there makes it forget the link. The row holds the only
  key and delete token, and a service rolled back to a version without these routes answers `404` for all of them. Alternative: a special error code (older Workers do not send it).
- **The Worker is never rolled back past the first one with `/files` and `/marks`.** An older one drops the hash that lets developers answer when a list is updated. A fault is fixed forward.
- **Marks are saved only on the picture they were put on.** A card that still shows the picture from before a return is refused: a cover would hide the wrong place.
- **A list that grew past 1 MiB says so and waits for the person**, while the end of the link still moves. "Update link" from a card tries every link, also when one fails.
- **After a wake the service is asked 10 seconds later**, because Wi-Fi is often not up yet and a failed try puts the next one off for minutes.
- **The page works in Safari before version 16** (no `AbortSignal.timeout`), and has 30 seconds for an answer and 3 minutes for a download.

## D-166: Dialogs in the notch belong to the open panel (2026-12-26, accepted)

- **The author could not press "Create link".** The notch takes clicks only as far down as its panel is high (D-110, D-115). A short list makes a panel of 360 points, and the dialog reaches 463: the click went to
  the app behind, the panel folded, and the dialog stayed behind it, over the closed notch.
- **While a dialog is open the panel has its full height**, and the dialog is drawn inside the panel (`ModalLayer`, `modalHost`). It folds away with the panel and is there again, as it was, when the panel opens.
  Alternatives: measure each dialog (they change height by step), or close it when the panel folds (a choice half made is lost when another app is looked at).
- **The dim layer is the notch's black** in every theme; the ink colour made it pale in the dark theme.
- **A message under the notch takes a click on its whole shape**, the notch included. Before, only its words and buttons did, so the notch felt stuck until the message was gone.

## D-167: The open notch panel fades into dark glass (2026-12-27, accepted; measured in 20A)

- **Black at the top, glass below.** From under the tabs down to its edge the open panel lets what is behind it through, blurred and darkened. The closed notch, the strip and messages stay black. The author chose
  "Memudar" (fading) from a preview over solid black and over glass at the foot only.
- **Why it is not the gradient look of D-005 and D-148, which were turned down:** those were colours of our own without a reason. This one has no colour; it is the change from the notch, which is hardware, to the screen.
- **Changes** the opaque surface of D-006 for the notch panel only. The sticky panel and all windows stay opaque.
- **Solid stays a choice** and is used by itself with Reduce Transparency and Increase Contrast.
- **Native, not CSS:** `backdrop-filter` only blurs what the page itself draws, not the desktop behind the window. AppKit's effect view is already a dependency.
- **How (20A):** `NSVisualEffectView` with `underWindowBackground`, dark, always active, at its full size inside a clipping view (`cornerRadius`, `masksToBounds`) that moves on the page's curve. The native side goes first when the
  panel shrinks and the page a frame after its answer; both start together when it grows. The page's black runs from 100% under the tabs to 55% at the foot.
- **Not `maskImage` with `capInsets`:** the caps lose the darkening, which shows as a lighter band along both sides. A `cornerRadius` on the effect view itself, or a mask on its layer, does not cut the corners at all.

## D-168: Prayer times are Kemenag's, through myQuran, stored for a year (2026-12-27, accepted; confirmed or dropped by the check in 20A)

- **The third use of the network** (after D-061 and D-078). Only from Rust, only once the person turned the feature on and picked a city. The city's id and the month are sent; the service also sees the IP address, as any does.
- **Why myQuran:** the author wants the right source. Kemenag has no public API and closes its own to programs; myQuran offers its API for applications and names Kemenag. A month of Bandung was equal in 247 of 248 times.
- **Not calculated on the Mac.** The formula put Maghrib in Bandung 4 to 6 minutes early, and it would need the place and height of 517 cities from yet another source.
- **A rare minute is accepted** (the author, 2026-12-27): ten places and one month had one Maghrib a minute early in myQuran. Pewit shows myQuran's time as it is and names the source; adding a minute to every Maghrib would
  differ from the official table on nearly all days.
- **When the official time is missing, the same date of an earlier year is used** (confirmed by the author for now), marked "estimate" and a minute to the careful side. Over 3,968 times it was never more than a minute off. This replaces the calculated fallback
  that was talked about first. With nothing stored, Pewit says so.
- **Alternatives:** reading Kemenag's page (its `robots.txt` says no); shipping the table of all cities with each release (large, and old for whoever does not update); our own server in between (more to run, and the times
  would pass through us).

## D-169: Prayer times are off until a city is picked, and quiet (2026-12-27, accepted)

- **Off by default** and no tab without a city, like the other modules that reach outside Pewit's own data.
- **An import never switches them on** (20C). The city and the other choices come along; the switch is turned by the person on that Mac, since it is what makes Pewit ask someone else's server.
- **The city is picked by hand.** Location would be one more permission for something people set once.
- **The city's clock counts**, not the Mac's, and the zone is named when they differ.
- **A message, no sound.** The call to prayer as a sound is another question (rights, volume, meetings) and is left for later.
- **The arc is made of the ticks of D-148**, not a new picture language.

## D-170: A mirror, not a camera (2026-12-27, accepted; measured in 20A)

- **It shows and forgets.** No photo, no recording, no microphone, nothing written or sent. The camera runs only while the mirror is seen, and never starts by itself.
- **A button, not a tab:** it is looked at for a few seconds, mostly before a meeting, so it is also beside Join.
- **A new macOS permission (Camera)**, asked at the first click. The author asked for the feature knowing this. Until the app has a Developer ID macOS may ask again after an update.
- **Drawn by the page (`getUserMedia`), no new dependency.** The spike in 20A found a native preview only about 0.1 s faster when opened again, with similar memory, and the camera goes off just as fast.

## D-171: A prayer is said once, and while it is true (2026-12-27, accepted)

- **What was said is stored**, as the prayer and its instant, and one less than 30 minutes away is the same one. A mark of "said until this time" was turned down: a clock that is wrong by a year and corrected would silence
  everything until then. The day of the prayer was turned down too: Ashar in Jayapura and then in Bandung are two hours apart and both real.
- **A first message that was slept over becomes "It is time for ..."**, up to 10 minutes after, also when only the first one was chosen: someone who asked to be reminded wants to know.
- **"Also say when it begins" is off at first**, and no prayer reminds until it is picked (D-169).
- **On Home a prayer comes after a request, a waiting agent and a reminder.** It is not counted in the closed notch: the count is what waits for an action.
- **In the closed notch it wins over late todos, a working agent and music**, since it is gone in ten minutes and they are not. A request, a due reminder, a download and a timer win over it.
- **Around a camera housing the pill has no room for a name** (32 pt a side), so it is a moon and the minutes.
- **The notch cannot change the choice.** "Remind me" opens Settings; the notch window keeps only reading and trying again.

## D-172: The camera is on only while the mirror is on the page (2026-12-27, accepted)

- **The mirror is one component**, over the body of the open panel, and holding a camera is its whole life: `features/mirror/session.ts` starts one when it appears and turns it off when it goes, also a camera that comes on too late. Nothing has to remember to stop it.
- **A lock, a sleep, dark displays, another person's session or a hidden Pewit stop it from Rust**, through WebKit itself, because the page may be asleep by then. The page is told as well, and puts the mirror away.
- **One look lasts five minutes at most** (20G). A playing picture can keep the display awake, so a mirror left open would not be stopped by a dark display. The screen saver stops it too.
- **macOS is asked from Rust, after our own sentence and a click under it.** The panel stays open while that question has the keyboard (it closes on losing it otherwise), and takes the keyboard back after the answer.
- **The camera of the Mac first**, by its name; a phone or the desk camera only when chosen. The system may hand out another one first, since names are known only after a camera was on. The choice lasts until Pewit quits: a setting for a look of a few seconds was not worth one.
- **Only the notch has it.** The sticky panel has no Home and no Join, and its page may not call the commands.
- **"Check camera" shows beside Join**, from ten minutes before until the meeting ends; a meeting without a link has none.
- **Turned down:** a page that watches for `visibilitychange` alone (a lock does not always send it); a permission asked by `getUserMedia` (the camera would start before the answer is known to be wanted).

## D-173: A card closes as a panel, and remembers who observes it (2026-12-28, accepted)

- `tauri-nspanel` changes the class of a window, and AppKit throws when an observer is removed under another class than it was added to. WebKit's are from before the change and the Touch Bar's from after it, so `native/panel_observers.rs` notes
  the later ones and removes every other with the class of before, for that call only.
- Each panel carries its own list and the class it had before, since AppKit may free a closed one much later. One place for all of them made the test crash on CI at times.
- **Turned down:** waiting a moment before the class is changed back (a guess at when the Touch Bar is done); catching the exception (a release build aborts on one that passes through Rust); keeping the windows for ever.
- The test is a program with real panels (`tests/panel_observers.rs`). `PEWIT_OLD_CLOSE=1` shows the old crash.

## D-174: The list and the answers grow by additions only (2026-12-29, accepted)

- Payload version 4 stays. New fields are left out when empty, and `replies: true` tells the page that this Pewit reads texts. Answer version 2 is written only when there is a text.
- **Why:** links last up to 30 days and are made by several versions of Pewit. A version 5 would have every open page and older app say "newer than I know".
- **Turned down:** a second kind of object for texts at the service (another limit, another clean-up, another race); a thread stored at the service (it must not hold more than the last answer).

## D-175: Urgent is one mark, and a session is one setting (2026-12-29, accepted)

- One mark, because a scale of five is argued about and then ignored. It goes to the link at once, like a state.
- A testing session only chooses where the next findings go. It keeps no hours and no history.

## D-176: A finding has up to six pictures, in an order (2026-12-29, accepted; changes D-164)

- The steps to a problem often need more than one. The first stays the one a list shows. D-164's "one picture per finding" for a retake becomes "the picture on show".
- Six, because a link has 200 pictures for all its findings.

## D-177: "Ashar yet?" asks, and keeps no score (2026-12-29, accepted)

- The author's idea: a question before the time of a prayer ends. Off by default, per prayer.
- **No record** beyond the day: Pewit helps to remember, and does not judge. A pause needs no reason, since there are several.
- **The ends are the times Kemenag publishes** (sunrise, or the next prayer). For Isya there are different views, so the person sets an hour, 22:00 at first.

## D-178: A meeting over a prayer is told before it starts (2026-12-29, accepted)

- Both facts are on the Mac already. Off by default. It names the meeting and the time, and suggests nothing.

## D-179: Developers may write, and only the tester closes (2026-12-29, accepted; amends D-157)

- D-157 let a developer say "fixed" and nothing else; the only thing a stranger wrote that reached Pewit was a name. A finding that cannot be repeated then needed a chat beside the page. Now up to 400 characters of plain text may.
- **What keeps it safe:** cleaned, never a link or Markdown, never in a message under the notch, quoted for AI agents, one per finding until it is read, a switch per link. A link from before the update takes no texts until the person allows it.
- "This is intended" is an opinion. The finding stays open until the tester agrees.

## D-180: Writing feels like Notion, the file stays Markdown (2026-12-29, accepted; extends D-099)

- The author finds code, lists and other blocks hard to write. The keys and blocks follow Notion; the editor stays CodeMirror and the text on disk plain Markdown.
- **Turned down again:** a WYSIWYG editor (R-020). What is missing is what keys do, not the document model, and a round trip through another model rewrites files.
- Tab belongs to the text now, so Esc and then Tab leaves the editor (WCAG 2.1.2).
- No new dependency, so no colours in code while writing.

## D-181: An open menu takes the whole window (2026-12-29, accepted; amends D-110)

- D-110 lets clicks under a short panel through. That stays, but not while a menu is open: a click beside a menu closes the menu, as everywhere on a Mac.
- **Turned down:** menus that never leave the panel (a short panel has room for two items); a zone per menu (two shapes to keep in step with every move).

## D-182: Esc keeps what was written in a note (2026-12-29, accepted)

- Esc in an open note threw the text away, while docs and popped-out notes save by themselves. Now every way out saves, and Undo is offered for a change.
- **Turned down:** a question before leaving (one more step, each time).

## D-183: Pewit notices that it stopped, and shows what it knows (2026-12-29, accepted)

- A file in the data folder is there while Pewit runs. The panic hook alone missed KI-062, which happened inside macOS.
- **The text is made from the report of macOS** for exactly that run (its process id), without names, folders or the id of the Mac, plus the reason of an exception, which macOS leaves out. The person reads it, then copies it. Nothing is sent, so rule 2 stands.
- **A message only with a report.** Being closed by force, or a Mac without power, leaves the same mark and is known to the person.
- **Turned down:** sending reports, also after a question (telemetry, and a server for it); offering the file of macOS as it is (it names the person's account and Mac).

## D-184: Where writing differs from Notion, and how plain paste works (2026-12-29, accepted)

- **A list or a quote that ends gets one blank line after it** (Enter on an empty item, Backspace at the start of one, "Text"). Markdown would otherwise read the plain words as a part of the last item, which shows in the reading view and on a shared page. Amends the prototype, which left it out.
- **Leaving a block of code onto a line that has text** makes a line of its own first.
- **Fences behind the mark of a quote or a list stay on show.** Hiding them would hide the mark too.
- **⇧⌘V asks macOS to paste** (`paste_plain` sends `pasteAsPlainText:` to what has the focus), since a web view has no key for it. The text arrives as an ordinary paste; Rust does not see it, and no permission is needed. **Turned down:** reading the clipboard in Rust and handing the text over (a command that gives any page the clipboard).
- What is used most in `/` is counted in the page's own storage, on this Mac only.

## D-185: What the additions to a shared list look like (2026-12-29, accepted; details D-174 and D-179)

- **An answer may have 2.5 KiB**, not the 2 KiB of the plan: 400 characters of four bytes, two names of 60 and the rest are about 2.2 KB. Fewer characters for somebody who writes with emoji or in another script would be hard to explain.
- **An unread text travels with the next answer**, also with one of another person, so a text names its writer (`say.by`) when that is not the one who sends it. While it is unread there is no room for a second text.
- **A developer's message in the list has the `id` of its text.** The page then shows a text once that is both in the list and in an answer. The tester's messages have no id, because ids of the app never leave Pewit.
- **A text that cannot be read makes the whole answer invalid**, on both sides: taking half of it would mark something as fixed and lose the words. A message in the list of a kind the page does not know is only left out, since the finding is still right.
- **`v4.json` is frozen** as beta.20 makes it, and what is new has a vector of its own. The reading code of beta.20 is kept as a copy in the tests until nobody uses it.
- **Pewit reads up to 2 MiB of answers** (1 MiB before). Beta.20 would give up on a link with over 300 answers of the largest size. Only somebody filling a link on purpose gets there, and the page never sends a text to a beta.20.
- **Turned down:** compressing an answer (its length would tell about its content, for a few hundred bytes); a limit in bytes on the page.

## D-186: What "Urgent" does, and what a summary says (2026-12-29, accepted; details D-175)

- **Urgent is a mark beside the state, not a state.** It stays on a finding that is done and says nothing there: no word, no place at the top. A finding that is returned is urgent again without a second click.
- **Pewit puts the list of a link in order, not the page.** Urgent and not done comes first, the rest keeps its order. A page that was open before an update shows the right order too.
- **The mark goes to a link at once**, like a state, and other unpublished edits stay behind.
- **The page asks Rust to copy a summary with its link.** The words are made in the page, and Rust puts the address under them, so the link's key does not reach the page. When the link has just ended, the words are copied without it and the message says so.
- **Only the link of the project itself is used**, never the one of its Space: that would show the reader more than the summary is about.
- A summary leaves out what is 0, except "x of y done", and names at most 10 urgent findings. "No project" has none, since it is not a piece of work.
- **Turned down:** a scale of priorities (D-175); findings of a project copied in full (that is the link, or "For an AI agent"); Markdown (chats show its marks).

## D-187: How the talk about a finding works (2026-12-29, accepted; details D-179)

- **Messages stand in the order Pewit got to know them**, and none is dated before the one above it. The clocks of two browsers and a Mac do not agree; one order that everybody sees does.
- **"Waits for an answer" is worked out, not stored:** the finding is not done or fixed, its last message is a developer's, and it is from this round.
- **A text the page sent and Pewit has not read is shown there without a time**, and there is no room for a second one until it is read. This is what keeps a link from being flooded.
- **Nothing typed is lost.** The page keeps a draft per finding in that browser, with its id from before it is sent, so a text whose confirmation got lost is recognised. When the finding moved meanwhile, nothing is sent, the card says what changed, and a second press sends. A text that is too long is refused, never cut.
- **A text for a finding that is done stays unread** and arrives if the finding is reopened. With writing switched off, the state of an answer still counts and its text does not.
- **A reply carries no name**, and its id does not leave Pewit.
- **One message for all that came in together** says who and about which finding, never what: a stranger wrote it. "Open" leads to the list the finding is in now. The number in the notch counts a finding once.
- **The words are plain:** "It's meant to be like this" and "OK, done" ("Memang begitu", "Oke, beres") in place of "This is intended" and "Agree" (the author, 2026-12-29).
- **Turned down:** a state of its own for "asked" (every filter, count and older Pewit would have to know it); the service's clock for the order (a reply has no time there); a message per text.

## D-188: How several pictures of a finding work (2026-12-29, accepted; details D-176)

- **Each picture has an id of its own** that stays when it is moved, drawn on or taken anew. `original` changes only when it is taken anew, so marks put on the old one are refused and a cover cannot land on another picture. A picture from before has the id of its finding.
- **A picture that was added is kept at once**, like the first one. Order, removal and marks count at Save. Undo of a removal lasts until then; a draft that keeps itself meanwhile still holds the picture.
- **When 6 are stored, one the card removed makes room** for the next. Refusing would be wrong, since the person sees five.
- **A return with several new pictures is all or nothing.** They are held in memory for one finding at a time.
- **What a link still shows is said by number**, and a removed picture that is still there is said too: it is as private as one without its cover.
- **A full link first lets go of what was removed**, then gets the new pictures. In between readers have fewer pictures, never one that should be gone.
- **The export keeps `picture` for the first** and adds `more`, so its version stays 3 and an older Pewit reads the first one.
- **The page shows one large and all of them small** (the author, from the preview). On paper all are large, since nothing can be clicked there.
- **Turned down:** marks for a whole finding; a removal that counts at once; all pictures under each other on the page (a list of findings gets too long to scan).

## D-189: Numbers and texts on a picture (2026-12-30, accepted)

- **One rule for size, place and line breaks, written twice:** `domain/findings/pins.rs` draws the file and `card/pins.ts` the card. `pins.cases.json` holds what both must answer, with the widths of AppKit; a WebKit test measures the card against the same file. Alternative: the card shows a picture drawn in Rust after each change. That is exact, but a drag would wait for it.
- **Letters are 2.8% of the copy's longest side**, at least 14 points. A line takes up to 20 letters and breaks between words only. What would stick out is moved in, and what is larger than the picture gets smaller. There is no size to choose.
- **White letters on a red ground (`mark-fill`) with a white edge**, 4.97:1, so the picture under them has no say. The red of the boxes would give 4.3:1.
- **AppKit's string drawing**, off the main thread: the system font, every accent and emoji. Only features of `objc2-app-kit` and `objc2-foundation` that were not on yet; no new dependency.
- **Version 2 of the stored marks only when a number or a text is in it.** Lists of boxes, arrows and covers stay version 1, byte for byte. An older Pewit cannot read version 2: it makes no copy of that picture, and an import there leaves the picture behind, because a cover may be in the list.
- **A number that is taken away leaves a gap.** The sentence may already say "see 3". "Number again from 1" is one step that can be undone.
- **Covers go under everything else on the card too**, as they always did in the file.
- **The words on a picture are only in the picture.** The page, the Markdown and the text for an agent do not repeat them; what matters belongs in the sentence.
- **The app's name moved** from the head of the card to its foot, to make room for the two tools. With a mark chosen, "Remove picture" is away, so there is one thing to remove at a time.

## D-190: A testing session is one setting (2026-12-30, accepted)

- **Kept as one JSON value in `settings`,** with its place, its start, the last finding and its end. Alternative: a table of sessions. That would be a record of hours, which D-175 rules out.
- **It wins over the Space the panel shows.** A tester looks at todos of another Space in between, and the next finding must still go to the right project.
- **"By now" is worked out by one pure function,** on every read, every new draft and in the scheduler. So a session that was quiet for 4 hours takes no finding, even when nobody looked and the Mac slept.
- **An open card counts as activity,** and the 4 hours start again when it closes. A long card would otherwise end the session under the person's hands.
- **The numbers are counted, not kept:** saved findings made between start and end that are still in that place. Drafts are counted apart, because they are nobody else's business yet.
- **"Copy summary" and Share are those of the project,** not of the session. The link shows the whole project, and two numbers for one place would confuse who reads them.
- **The end is quiet and stays a day at most.** After 4 hours nobody is testing, so there is no message for it. A session that found nothing, or lost its place, leaves no end.
- **The tab shows while a session is on or being started,** though there is no finding yet. Otherwise the menu bar would have nowhere to ask.

## D-191: A question about a prayer is asked once, and keeps its distance (2026-12-30, accepted)

- **The words** (the author, from the preview): "Sudah sholat Ashar?" and "Prayed Asr yet?". "Ashar sudah?" is shorter, but reads as if Ashar were over.
- **Only the prayer that is on can be marked,** in the tab. All five side by side look like a list of marks to fill, which D-177 rules out.
- **Later is offered only when it will ask again;** otherwise the button says Close. A button that promises and does nothing is worse than none. A click a little too late still gets its question, a few minutes sooner.
- **A question and a reminder are 5 minutes apart.** When both fall in one minute the question comes 5 minutes earlier: moved later it would leave less time. Alternative: one message for both. It would need two answers in one line.
- **A message nobody answered is not repeated.** It waits on Home. Asking until there is an answer would be a scold.
- **A mark is about the prayer and its day, a question about the end.** An instant alone would ask again about an Ashar that was prayed before a flight; a day alone would never ask in the new city.
- **The day is the one that began with the last Subuh.** Isya after midnight is still yesterday's, and the marks go at Subuh, also when Pewit was asleep then.
- **The marks and the pause are settings of their own,** not part of the choices, so an export cannot take them along. Both go when nothing is asked about any more.
- **On Home it follows "Show on Home"** and is not counted: the number in the closed notch is about work.
- **The detail may take two lines** in the island: in the real width, 360 points, "30 minutes" was cut off, and that is what the message is about.

## D-192: A meeting over a prayer is read again before it is said (2026-12-30, accepted; carries out D-178)

- **The words:** "Maghrib 18:14" with "During Weekly sync, 17:30 to 18:30" under it. The plan had one sentence; in the width of the island it was cut in the middle of the times. Title and times stay whole, a long name of the meeting gives way. With three prayers and no room, their names only.
- **No event is kept in memory between reads,** only when to read next. Alternative: a list that is kept up to date. It could be old at the one moment that counts, and would hold what `PRIVACY.md` says is not held.
- **macOS is asked to report changes,** and the read right before the message does not depend on it.
- **A meeting is its id and a start within 12 hours.** So one that moves after it was announced is not said again, and tomorrow's of the same series is.
- **Cancelled and declined ones do not count.** The person will not be there.
- **It does not keep 5 minutes from other messages about prayers.** It is useful only before the meeting starts, and the queue shows one at a time. A question and the next prayer still keep their distance (D-191).
- **Its own list of prayers,** apart from those that remind and are asked about: it is another wish. Turning the calendar off hides the list but keeps the choice.
- **A click opens Home,** not the Prayer times tab: the meeting and its Join are there.
- **Home uses the same rule,** worked out in Rust with the events, so the message and the headline cannot disagree.

## D-193: A project is named alone, its Space is a colour (2026-12-30, accepted)

- **"New checkout", not "Office / New checkout",** on the card, on the page of a link, and in what is copied for an agent. The author's Spaces are private labels ("Work"), which tell a developer nothing.
- **The Space is a dot in its colour,** and the tooltip and VoiceOver name it. It is written out when the project does not say where a finding goes: there is no project, or two have the same name. The menu still groups projects by Space.
- **A link of a whole Space keeps the name of the Space,** because there is nothing else to call it.
- **Links that exist keep their old title** until "Update link". They say that they changed.

## D-194: Who did what, first; and Pewit sends its own notifications (2026-12-30, accepted; closes a part of KI-039)

- **"Budi fixed a finding", then "The total is wrong, New checkout".** Before, the title of the finding came first and who did it was small print. Several at once: "3 answers in New checkout", "2 ready to check, 1 question from Budi". Never what was written (D-187).
- **12 seconds instead of 8,** and two lines for the detail: four things to take in. What was missed stays as a dot on the tab, until it is checked or answered.
- **A click leads to the finding:** its Space, the right filter, the row in view and marked for 4 seconds.
- **Notifications come from `native/notices.rs`** instead of `tauri-plugin-notification`, which has no word of a click. It is one small delegate on the API of macOS that the plugin used as well, so no permission is asked for again, and 42 crates left the lock file. Alternatives: `UNUserNotificationCenter` (a dependency, and a question about permission); `mac-notification-sys` with `wait_for_click` (it asks macOS twice a second for as long as the notification lies there, for hours on a locked Mac).
- **The API is deprecated.** When macOS drops it, this one file changes.
- **A development build shows no notifications,** because it is not an app bundle. It prints them. Before, they came in the name of Terminal.
- **Developers are still asked for every 5 minutes** (D-164). News at once needs a connection that stays open and a new part of the service; the author found 5 minutes enough, because nobody fixes a finding in less.

## D-195: Four tabs and More (2026-12-30, accepted; changes D-148)

- **Ten tabs had become four names and six icons,** and the name of an open icon was cut off. Now the first four are in the row, and the others in a menu of tiles with their names. Alternative: icons only, with one click for every tab. The author would have to know ten icons, and they would move.
- **The last tab opened from More stays in the row** beside the four, until another takes its place: who goes back and forth between two needs one click.
- **A dot on a tab, or on More, says that something waits:** late todos, and findings to check or answer. In the menu the tile has the number.
- **The order in Settings decides which four.** "Arrange tabs…" in the menu leads there. With five tabs there is no menu, because it would hide only one.
- **Left and Right move between the tabs in the row;** More is the next stop of Tab.
- **`DropdownMenu` has `columns`** instead of a second menu with its own keys and focus.

## D-196: The app's layout is tested on a Mac (2026-12-30, accepted; changes D-145)

- **The tests in WebKit of the app's page (`apps/desktop/e2e`) run on a macOS machine,** in a job of their own in `ci.yml`. On Linux the system font is up to a tenth wider, so texts that fit on every Mac were reported as cut off.
- **Nothing in the tests was loosened,** and the test of numbers and texts on a picture (D-189), which was skipped on Linux, now runs in CI too.
- Alternatives: skip what depends on the font outside a Mac (then CI never looks at it), or shorten texts for a font the app never has.
- The cost is one more job that can wait for a macOS machine (KI-020). It is apart from the other checks, drafts skip it, and `retry-no-runner.yml` starts it again when no machine came.

## D-197: A mark goes on each line (2026-12-31, accepted)

- **Bold, italic and strikethrough over several lines put a pair of marks on every line,** behind its list mark. One pair around all of them is not Markdown, so the author's list showed `~~- item` instead of a struck line.
- Alternatives: refuse a selection over several lines, or draw the broken form as struck in Pewit only (then the file, a link and every other editor show something else).

## D-198: A todo opens on the whole panel and saves by itself (2026-12-31, accepted; changes D-068, D-072)

- **The author chose it from a preview of three.** The form in the list took most of its height for fields that are mostly empty. Now what is empty is a small button, and steps and note have room.
- **It saves by itself with Undo,** as notes do since D-182. One way to leave for both. The question about a repeating todo comes when it is left, and no answer means this one only, which is the smaller change.
- **"Close", not "Done",** because in a todo Done could mean the todo.
- Alternatives: the same buttons in the list (quick for a date, tight with six steps); a list and its details side by side (640 pt cut the titles).

## D-199: Private notes (2026-12-31, accepted)

- **A note can be private: no agent, no link, no check-in.** Today an agent reads every note in a Space it may see, one with a password too (KI-071).
- **For agents it does not exist,** the same answer as for a Space out of reach, so they cannot even tell that there is one.
- **Notes only.** A doc is a plain file that any program can read, so a lock on it would promise what Pewit cannot keep.
- Alternatives: a Space for private things (exists already, but asks the person to remember it before writing); asking at every read (nobody reads such questions for long).

## D-200: The value of a secret is not in the text (2026-12-31, accepted)

- **The note holds a reference and the value lies in its own table.** Whatever reads notes, today or later, has nothing to leak.
- Alternatives: mark it in the text (`||value||`) and hide it in each place: search, agents, links, export, history and backups each have to remember it, and one that forgets is enough.
- The cost: secrets do not travel with copied text, and a note in another program shows only the reference.
- **Pewit offers it when a note looks like it holds a password,** on the Mac, once per note, never blocking.

## D-201: Secrets sealed with a key of the Secure Enclave (2026-12-31, accepted after the spike in 22A)

- **AES-256-GCM for the values, with one random key that is itself sealed for a key in the Mac's Secure Enclave.** The enclave asks for Touch ID or the Mac's password before it opens it. The author had agreed to encryption if the spike succeeds.
- **Not the Keychain, which was the plan.** Pewit has no Developer ID, and an ad-hoc signature is another one with every build. The spike built the same app three times: the login Keychain gave the key to the first build and refused the next two, so macOS would ask after every update. The data protection Keychain refused at once (it needs an entitlement).
- **The enclave's key is a file only this Mac's chip can use.** All three builds opened it, in 5 ms. With user presence asked for and no prompt allowed it refused, so the question is asked by the hardware and not only by Pewit.
- **It works on this Mac only.** After a new or erased Mac, or with a backup opened elsewhere, a secret cannot be read there. Its value is kept and the words say so; an export with a password (PBKDF2 of the system, 600,000 rounds, 78 ms) is the way to move.
- Pewit's download is for Apple silicon, so every Mac it runs on has an enclave.
- Not tried yet: a real Touch ID prompt, cancelling it, a closed lid, a Mac without a sensor. They are in 22F, on a build. Until 22F the words say "hidden", not "encrypted".
- Alternatives: wait for a Developer ID (R-008; no longer needed for this); a password for Pewit (one more to forget, and lost means lost); a key in a plain file beside the database (protects from nothing); SQLCipher for the whole database (a large dependency, and the same question about the key).

## D-202: Agents get the daily work, and answer developers (2026-12-31, accepted; extends D-094, D-136, D-179)

- **Reading first:** a whole note, docs as a list, a todo with its steps, reminders. Then small writes. Nothing deletes, and only the person closes a finding.
- **An agent may answer a developer at once** (the author's choice; the advice was a draft to be sent by the person). What makes it bearable: off until turned on, 10 an hour, in the log, and the page says that it came through an agent. A reply that has left the Mac cannot be taken back.
- **Findings and reminders have their own switch to read,** off for agents that exist. Pictures of a screen can hold anything.
- **After private notes, not before,** so agents never read more without a way to keep something from them.

## D-203: Pictures that can be read (2026-12-31, accepted; changes D-157, D-160)

- **A tall picture stands beside the form** (from 1.2 times as high as wide). Under a limit of 340 pt a phone's screen was 157 pt wide; now it is 240.
- **One place decides the shape:** `domain/findings/card.rs`. The page only looks at how wide its window is. It is decided by the first picture and never changes after that, also when the order does.
- **"Expected" makes the window higher and the picture stays as large as it was.** A card never gets lower. Pewit used to keep "Expected" as one line; it keeps the lines now, and an older Pewit or page shows them as one.
- **For an agent several lines are one quoted text,** in Markdown they stand on one line with `/` between them, so none of them can look like the next finding or a heading.
- **Copies get up to 2,560 px** when that fits the 900 KB of a file. Zoom without it would only make blurred text larger. The limit of the service stays.
- **As JPEG down to 0.6, not 0.7 (22C).** A 5K screen full of 12 px text is 1,043 KB at 0.7 and would have fallen back to 1,600 px, where it cannot be read; at 0.6 it is 874 KB and sharp. A PNG that has no chance to fit is told by a few strips of it and not written, or a copy would take 2.6 times as long as before instead of 1.3.
- **The viewer shows the marked copy,** so a cover hides at every zoom. Its window names a place in the list it was opened with; it cannot ask for a picture by its id, nor for one without marks. Marks that are not saved yet are drawn for that look and not stored.
- **One zoom for Pewit and the page (22C):** `services/share/viewer/zoom.ts`, without a framework, as the preview shares the page's code (D-093). 100% is one pixel of the copy for one of the page.
- **The viewer closes when it loses the keyboard,** like the notch, because it covers the whole screen. The notch stays open under it and takes the keyboard back only when the viewer was closed on purpose.
- **Back closes it on the page.** It adds an entry to the browser's history with the same address, since the key is in it.
- **Enter saves, ⇧Enter is a new line** in "Expected": the quick finding stays quick.
- Alternatives: send the original (it can hold what a cover hides); a library for zoom (a few lines of pointer events do it).

## D-204: A recording in a finding (2026-12-31, accepted after the spike in 22A)

- **Wanted by the author in this release:** 30 s, no sound, one per finding, its first frame as an ordinary picture.
- **1,600 px wide, not 1,280.** 30 s of a scrolling page with text, made smaller by AVFoundation at 2 Mbit a second, is about 7.3 MB at 1,280, 1,600 and 1,920 px alike. At 1,280 small text is blurred, at 1,600 it is sharp.
- **In parts of 900 KB** (9 for those 30 s) under the routes that exist, so the service does not change and an old page shows the first frame. Joined again to a `blob:` it plays and seeks in WebKit, Chrome, Edge and Firefox, with only `media-src blob:` added to the page's rules.
- The file made by AVFoundation holds the time it was made. That is removed.
- **No covers on it,** and the card says so before it is saved. Drawing them into every frame is a later step.
- **Recording works, tried by the author on macOS 26.2** with 800×500 pt (1600×1000 px, no sound), in two ways that can be stopped early:
  - `screencapture -v` without a limit, stopped by SIGINT: a whole file after 0.1 s. With a limit (`-V`) a signal leaves no file, and a key or closed input does not stop it at all. So it can only be used without a limit, and then it would go on recording if Pewit is killed.
  - ScreenCaptureKit with AVAssetWriter: a whole file at once, H.264 in the size we want, a fifth of the other's size for the same 2.5 s (466 KB against 2.2 MB), so nothing has to be made smaller afterwards.
- **ScreenCaptureKit is used,** because it ends with Pewit, whatever happens to Pewit. The author approved its bindings crate, `objc2-screen-capture-kit`, which is added in 22J. The other way would need a guard that stops `screencapture`.
- Alternatives: a GIF (large, few colours, blurred text); larger files at the service (a new limit for everybody, also for links that hold none).

## D-205: Ramadan by the calendar, confirmed by the person (2026-12-31, accepted)

- **macOS knows a day, the government decides one.** They can be a day apart, so Pewit asks once and lets it be changed. Nothing is asked of a server.
- **"Jumat" has a switch,** because not everyone prays it.
- **It has a date:** about 8 February 2027. The release goes out by 1 February, with or without the parts that are still open.

## D-206: Drawing in the viewer (2026-12-31, accepted; extends D-203)

- **Asked for by the author after 22C:** small text is easier to mark when it is large. The same tools as on the card, with one more, a hand, which is what it opens with, so looking never makes a mark by accident.
- **Only from a card.** From the check and on the developer's page a picture is only looked at.
- **The card keeps the marks.** The viewer sends each step (new marks, undo, redo) as it is made, and both do the same with it (`stepped`), so there is one way back for both and nothing to save when the viewer closes. It closes after the last step has arrived.
- **A picture from a card comes without its marks,** because a cover has to be moved and taken away there. The card has that picture already, so nothing new is shown to anybody. The window still names only a place in its list, and Rust refuses marks for a picture that was opened to be looked at.
- **Space held down moves the picture while a tool is chosen;** with the hand it closes the viewer as before.
- Alternatives: marks sent once when it closes (lost when that goes wrong); the whole history with every change (grows with each); a second drawing for the viewer (two that drift apart).

## D-207: How an open todo saves, and what Undo brings back (2026-12-31, accepted; details of D-198)

- **Undo is one snapshot and one transaction.** The todo as it was opened, with its series, steps and reminder. It leaves alone what is not an edit: done, the Space, the star. Steps that somebody else added meanwhile stay, and a step made a task does not come back twice.
- **Offered twice:** in the head while the todo is open, and under the list after it was left.
- **A change from outside** (an agent, another window) shows in every part that is not being written. In the part that is, the person's words win and a line says that something changed. Only the parts that changed are sent, so nobody overwrites the rest.
- **What is not whole is not stored:** an empty title, a weekly repeat without a day. The old one stays and the view says so. What could not be saved keeps the todo open.
- **"30 min before" is stored as a time,** so it does not move when the due time does. Only a reminder at the time itself follows, as before. A reminder that would ring at once cannot be chosen by its name.
- **The question about a repeat comes for title, note and time,** not for the day, a reminder or a step. A repeat made while the todo is open takes later words without a question.
- **Enter in the title and ⌘Enter close it,** as they saved the form. Esc saves too; what Cancel did is Undo now.
- **What was there stays mounted** behind the todo, only out of sight, so a search and the scroll position are not built again.
- **A popover of our own,** since a menu holds no fields. No library: placing and layers are those of the menus.
- Alternatives: a row of calls for Undo (a stop in between leaves half); reminders relative to the due time (a new column and a new rule for the scheduler; worth it when somebody asks).

## D-208: Where a private note is kept back (2026-12-31, accepted; details of D-199)

- **One function, `leaving(note, outlet)`,** asked by agents, links and docs. The two queries that give text without a note (search, Trash) leave the words out themselves. A test lists every file that reads notes, so a new one fails until somebody has looked at it.
- **A link goes first, and really.** The service has to say that it is gone; one that still waits to be removed counts too. Offline the note stays as it was, because "private" with a page that still opens would be a lie.
- **It becomes no doc** until it stops being private: a doc is a file that agents and links can read. "Make tasks" stays, since the person picks the words and sees the tasks first.
- **An export holds it, marked as private.** The version is 4, so an older Pewit refuses the file instead of showing such notes to agents. What an agent read before is with the agent; no lock takes that back.
- **An untitled one is called "Untitled note"** everywhere, never by its first line.
- Alternatives: leave the link and only warn (nobody reads it twice); hide its title from the person too (then it cannot be found).

## D-209: How secret text behaves (2026-12-31, accepted; details of D-200)

- **In its line, as the author chose from the preview** (shape A), with Show and Copy beside it. It works in a list and, while the cursor is elsewhere, as dots in a table.
- **Making something secret forgets the undo of the editor,** and the "Undo" offered for the note. An undo that brings a password back is a leak that looks like a feature. The way back is Copy and paste.
- **Without a selection it asks in a field,** so a new password never stands in the note at all.
- **It travels only inside its note.** Cut and pasted there it is the same secret; anywhere else it is dots. A value no text refers to goes after a day, so cut text can still be pasted, and an edit undone.
- **Copying is done in Rust.** The page asks for it and never gets the value.
- **What Pewit cannot clean, it says:** a link that shows the old text first, then the backups. Neither is changed without asking: a page others read and a safety net are the person's.
- **It rather misses a password than asks about a shopping list.** A label (`password:`, `kata sandi:`, `token:`) needs a value that looks like one, or a well-known form (`sk-`, `ghp_`, a private key). In a popped-out note it looks when the window loses the keyboard, because that one is hardly ever "closed".
- **Screen sharing is not noticed.** macOS has no public way to ask for it, so only the 10 seconds, a lock and dark displays hide a value (KI-072). The plan had promised more.
- Alternatives: keep the undo and warn (nobody expects it); delete old backups by itself (the one time they are needed is not the time to learn that); encrypt now (it is 22F, with a review of its own).

## D-210: How secret text is sealed (2026-12-31, accepted; details of D-201)

- **Every value has a random key of its own,** sealed for the enclave, instead of one key for all. A new secret can then be saved without asking, because sealing needs only the public half; and Pewit never keeps a key, only the answer the person gave to macOS. Opening one takes 5 ms.
- **The answer counts for 5 minutes, from the moment it is given,** and ends at once when the screen locks, sleeps or is covered, or Pewit is hidden.
- **The switch makes a new enclave key,** since the chip fixes at birth whether it asks. All values are opened, sealed again and read back before the old one goes, and macOS asks once for it in both directions.
- **Before it seals, Pewit asks the chip whether it can use the key.** With asking forbidden, a good key says "I would have to ask" and one of another Mac says something else (tried in a spike). So a secret is never sealed for a key that is not here, and nobody is asked for one that cannot be opened.
- **No dependency.** Security.framework and CommonCrypto are part of macOS; about ten functions are declared by hand. One name, `toid` (the blob of a key), is not in Apple's public headers. If a macOS drops it, sealing fails and says so, and an export made before is the way back.
- **An export has secrets only with a password,** never as plain text any more. Without the password an import has dots.
- **Importing that file opens closed secrets again.** The one exception to "what is here stays": the same secret of the same note, only when this Mac cannot open it, and only with the password.
- The enclave does nothing while the screen is locked. Values of before are therefore tried again every hour.
- Alternatives: one key for all, in memory for 5 minutes (as planned; saving while locked needs a second way then); asking at every Show (tiresome with ten passwords in a note); CryptoKit through Swift (a second language in the build for four calls).

## D-211: How agents do the daily work (2026-12-31, accepted; details of D-202)

- **Reminders have a switch to read, and it covers those without a Space.** They belong to no todo, note or doc, so no choice of Spaces can keep them in. The switch says so. The reminder about a private note stays with the note.
- **What an agent read is the guard.** `todo_move`, `reminder_update` and `reminder_complete` take `if_updated_at`, as `todo_update` does; a step is renamed by quoting its old title.
- **The note of a todo has a third form, `append`,** beside the two of `note_edit`: an empty note has no text to quote.
- **Undo of steps looks only at the steps it touched,** so ticking another one does not take Undo away. The other Undos need the todo or reminder unchanged. All refuse with one sentence that says why.
- **A list to share is shown by its titles.** "Work" says nothing of what is in it. Eight first, then all.
- **The person is told once that agents read more,** and only one who has an agent. Asking for each agent again would have been safer and would have stopped agents that work today; private notes came first for this reason (D-202).
- **Only an open todo takes its repeat to another Space, and only from the Space the repeat is in.** Opening a done one again removes the next only when it is the latest that was done, the next is in the same Space and nothing was put on it. Both hold for the person too: two open occurrences are easier to put right than lost steps.
- **Migration `0029` holds the names of 22H too,** so the tables are rebuilt once. The app knows no such tool until 22H is in.
- Alternatives: reminders without a Space left out (then "what is today?" misses half of them); one switch per group (moving a todo and ticking a step are not the same trust); deleting steps (nothing deletes, D-136).

## D-212: How agents work with findings (2026-12-31, accepted; details of D-202)

- **One switch to read, one to mark, one to answer.** Reading a finding without its picture is half of it, so the three reading tools share a switch.
- **"Sent" begins when Pewit makes the list ready, not when the service has it.** Between the two nobody can say whether it arrived. So Undo may say "Sent" while the Mac has no internet, and never says "Undone" for something a developer may read. With a link that leaves about two seconds for Undo; the sentence beside the switch says "within seconds".
- **A reply no link shows can be taken back** until there is a link, and the agent is told that nobody sees it yet (`on_a_link`).
- **After a restored backup every reply counts as sent,** because the backup may be from before it left.
- **A picture the person added but did not save is not there for an agent.** It is stored at once, and its cover comes only with Save. An import counts as saved.
- **A link that waits for "Update link" is left alone altogether.** Its list was brought up to date without sending it, which made a reply look sent.
- **The limit of 10 an hour is counted in the activity log,** so a restart does not reset it and Undo makes no room.
- **The name of the agent is in the message,** in the field that developers' names use. Pages and apps of before know the field and say "Replied" without it. The page says "with APX"; the author's own name is not sent, so it cannot say "Budi, with APX" as planned.
- **`finding_ready` takes the `round` that was read,** not `updated_at`: a new message does not make "fixed" wrong, a return does.
- **A picture is made smaller for one answer only** and goes as an MCP image, never as text in the answer. The copy it is made from is the one a link shows.
- Alternatives: ask the person before each reply (safer; the author chose "at once" in D-202); hold a reply back for a minute so that Undo is worth more (then "at once" is not true); a switch for pictures alone (one more thing to judge, and the text without it is often useless).

## D-213: How Ramadan and Jumat work (2026-12-31, accepted; details of D-205)

- **Without an answer nothing about Ramadan is shown or said.** A countdown on a day that is not one of fasting is worse than none. The question is one message a year and then waits where prayer times are.
- **"One day later" keeps the last day of the calendar,** unless the month would have fewer than 29 days. The start and the end are decided apart; both can be changed in Settings. A last day the person chose stays when the first one moves.
- **On Home the news of an update comes first.** The question can stay open for weeks and also waits in the tab and in Settings.
- **Pewit follows the calendar of macOS, which for 2027 is that of Muhammadiyah too:** 8 February to 8 March, 29 days, Eid on 9 March (the author's choice). The calendar of Kemenag expects 30 days and Eid on
  10 March; the government decides shortly before. Who follows that sets the last day to 9 March in Settings. A question on the 29th day ("Fasting tomorrow?") was offered and not taken.
- **A name is not a prayer.** `TimeName` (Jumat, Imsak, Buka puasa) is what a time is called; what is picked, marked and remembered stays Dzuhur or Maghrib. So the switch loses nothing, and a message is never said twice under two names.
- **Imsak is only announced before it,** never "has begun": it is a caution, not a prayer. At Maghrib one message, "Time to break the fast", takes the place of the one of Maghrib.
- **Jumat and Ramadan are on at first, their reminders off.** The first is a name, and the second asks before it does anything.
- **The answer is not exported.** It is about one month of one year; the choices are.
- **`NSCalendar` of the Foundation bindings that are in the tree already.** No dependency, permission or request.
- Alternatives: starting by the calendar and asking afterwards (wrong for a day in the years when it matters); a table of dates in the app (old in a few years); the pins of the day line renamed too (they are the prayers).

## D-214: How a recording behaves (2027-01-01, accepted; details of D-204)

- **Stop is in the notch and beside the area** (the author's choice from the preview). The notch can be on another display or hidden by a full-screen app, and the bar can be under the hand.
- **It belongs to the picture of its first frame,** so order, removal, covers, export, agents and old pages need no rule of their own.
- **Seen before it is kept.** The card opens on the recording and says every time that nothing in it can be covered. A saved finding opens on its picture.
- **A cut is real, and late.** The file is written anew, so what is cut away is in no link, export or backup made after it. It happens on Save or before drawing on the first picture, never on Esc, because it cannot be undone. A new finding is stored first and cut last.
- **Closing with Esc keeps the draft,** also without a word: a recording costs more to make again than a picture.
- **Esc does not stop a recording.** It belongs to the app under test.
- **Pewit is left out as an app,** not window by window, so a reminder that comes meanwhile is not in the recording. Its ordinary windows that are open are in it.
- **It stops when nobody can see the screen,** and a stop before it runs means that nothing is recorded.
- **Recorded again, only covers stay:** the other marks were about another picture.
- **A link that still plays an old recording is told about when the card closes,** also with Esc, because recording, cutting and removing are stored at once.
- **Share says that recordings are sent whole.** The preview in the app shows the first frame and does not play.
- `objc2-screen-capture-kit` is the only new dependency, approved with D-204. No new permission; no new request.
- Alternatives: Stop only in the notch (a Mac without one, or a full-screen app); covers drawn into every frame (later, if it is missed); a cut that keeps the original (then something the person cut away is still in an export).

## D-215: 1 for a picture, 2 for a recording (2027-01-01, accepted)

- **Asked for by the author:** ⌃⌥B begins with a picture as before, and a hint low on the screen says how to record instead. It goes when the person begins to select.
- **A hint, not buttons.** The crosshair of macOS takes every click. So it stays, with its choice of a whole window by Space, and nobody learns a second way to select.
- **Two keys for a moment instead of one more shortcut to remember.** While the hint is there, 1 and 2 do not reach the app in front; from the first press of the mouse on they do again.
- **A recording still begins with Enter,** although a picture is taken when the mouse is let go: an area is worth moving before 30 seconds of it.
- **Tried on macOS 26.2:** a panel of Pewit stands over the crosshair, digits can be taken without a modifier, and the crosshair can be ended without a trace. That the keys arrive while the crosshair is up has to be tried by hand. If they do not, ⌃⌥B works as before.
- No new dependency, permission or request.
- Alternatives: buttons in a bar, as ⌘⇧5 has (needs our own crosshair, and choosing a window built again); a shortcut of its own for recording (one more to remember, and to be taken by another app).

## D-216: Choosing what to record works like a screenshot (2027-01-01, accepted; changes D-214 and D-215)

- **Nothing is chosen at first.** An area around the window in front was there before, so a drag inside that window moved it instead of drawing. The author found that odd, and it was. That area is now only what the keyboard begins with.
- **Drag anywhere, or click a window.** The windows come from the list macOS already gives (D-160), read once when choosing begins, so one that moves meanwhile is highlighted where it was.
- **It starts by itself after three seconds.** This replaces "a recording still begins with Enter" of D-215: a screenshot is taken when the mouse is let go too. The seconds give time to put the pointer in place. Changing the area stops the count, because then the person is not ready.
- **The outside stays dim while it records.** It shows what is in it better than a line does. Pewit is left out of the recording, so the dim is too, and clicks go through it.
- The author tried it and approved it, the three seconds included. No new dependency, permission or request.
- Alternatives: record as soon as the mouse is let go (the first second would show the pointer leaving the corner); keep Enter as the only way (one more step than a screenshot).

## D-217: A picture on its way has a quiet place, not a broken sign (2027-01-01, accepted)

- **Reported by the author on the dev page:** while a picture was fetched and decrypted, the browser drew its sign for a broken picture, because the image had no address yet.
- **A still block of the right size with a small ring,** then the picture fades in. A shimmer was the first idea, but `DESIGN.md` rules it out, and a list can have many pictures at once.
- **The size comes from the list,** so nothing under a picture jumps when it arrives.
- **The first frame stays until a recording can show its own,** instead of an empty screen.
- The style sheet goes from 8.4 to 8.8 KB compressed; its ceiling goes from 8.5 to 9 KB.
- Alternatives: a skeleton with a shimmer; a small blurred copy in the list (a larger list, and a format to change).

## Open

- Trademark search and domain purchase for Pewit (D-008).
