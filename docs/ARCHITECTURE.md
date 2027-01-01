# Architecture

## Overview

```
┌──────────────────────── macOS ───────────────────────────┐
│  NSPanel (notch)   NSPanel (sticky)   Window (doc editor) │
│        └──────── WKWebView: React UI ────────┘            │
│                        │ typed IPC (tauri-specta)         │
│  ┌──────────────── Rust core (Tauri v2) ───────────────┐  │
│  │ commands/ ─> domain/ ─> store/ (SQLite, .md files)  │  │
│  │ scheduler/ (reminders)   native/ (panels, notch)    │  │
│  │ native/vision ─ swift-rs ─> Swift: Vision OCR + QR  │  │
│  └─────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────┘
```

One process, several windows sharing one Rust core. The UI never touches the database or the
file system directly; it calls commands.

## Layers

| Layer                               | Responsibility                                         | Rules                                       |
| ----------------------------------- | ------------------------------------------------------ | ------------------------------------------- |
| React UI (`src/`)                   | Rendering, input, local UI state                       | No business rules; data via `lib/ipc` hooks |
| Commands (`src-tauri/src/commands`) | Validate input, call domain, map errors                | Thin; no SQL                                |
| Domain (`domain/`)                  | Rules: spaces, todos, recurrence, date parsing, export | Pure, unit-tested, no Tauri types           |
| Store (`store/`)                    | SQLite repositories, migrations, docs files            | Only layer with SQL / file IO               |
| Scheduler (`scheduler/`)            | Next-due computation, timers, wake handling            | Event-driven, no polling                    |
| Native (`native/`)                  | NSPanel, notch geometry, Vision bridge, login item     | All `unsafe`/ObjC lives here                |

### Frontend structure

- `src/app/*`: one entry per window (notch, sticky, settings page). Window-specific chrome only (shape,
  tilt, drag region, header buttons).
- `src/features/panel`: what the notch and the sticky panel share. `usePanelSession` holds the data, tab
  and search state of one window; `PanelContent` renders the capture result, the search or the active
  tab. **A new tab (Docs) is added in `PanelContent` and `PanelTabs`, once.**
- `src/features/<name>`: one folder per feature (todos, notes, spaces, search, capture, settings), each
  with its hooks (data and state) next to its components. `useWorkspace` reads the Spaces and the
  active Space's todos in one load; `useTodoActions` holds the actions on a todo.
- **Lazy chunks (D-070):** `main.tsx` loads the doc editor and reading windows with `React.lazy`, and a
  note loads `NoteBodyEditor` on first edit, so CodeMirror and `markdown-it` are not in the panels'
  start-up bundle. `MarkdownEditor` (one editor for docs and notes, `page` or `compact`) exposes an
  `EditorControl` ref (`run`, `selectedText`, `focus`, `find`) that `EditorToolbar` and the note use.
- **Find in a doc (D-151):** `components/ui/FindBar` is the bar of both views. In the editor `find.ts` sets up
  `@codemirror/search` and `EditorFind` draws the bar into the panel CodeMirror gives it; in the reading view
  `useReaderFind` paints the ranges that `render/domFind.ts` finds in the rendered page.
- **Editor commands (D-099):** `features/docs/editor/commands.ts` lists every formatting command (icon,
  `run`, `isActive`), with the shortcuts in `commandKeys.ts` (plain data, so Settings lists them without
  loading CodeMirror). Toolbars and the keymap read that list. `liveMarkdown.ts` shows a span's marks only
  while a cursor touches it, per the `marksMode` facet, which follows the "Markdown marks" setting (part of
  `Appearance`, kept in `lib/editorPrefs.ts`). `caretFocus.ts` keeps the drawn cursor visible in panels.
  `MarkdownEditor` draws `FloatingToolbar` (a portal on `body`, `position: fixed`) for every editor; it hears
  the editor's updates through a small subscriber list, and its show and place rules are pure (`bubble.ts`).
  `SlashMenu` works the same way (rules in `slash.ts`); the text stays focused and controls the list
  (`aria-controls`, `aria-activedescendant`). `EditorControl.subscribe` lets `EditorToolbar` follow the cursor.
  Tables (15D): `tables.ts` reads the table around the cursor into cells and writes it back padded (pure);
  `tableEditing.ts` adds the table keys, `|` escaping, tidying when the cursor leaves and the paste conversion;
  `TableBar` (same pattern as the floating toolbar) and `TablePicker` (from the toolbar and the `/` menu) act on it.
  Blocks (21C, D-180): `codeBlocks.ts`, `lists.ts`, `blockKinds.ts` and `blockMove.ts` hold the rules (a state in, a change out),
  `blockKeys.ts` the keys after those of tables, `blockLooks.ts` what is drawn for what is on screen, `BlockHandle` the handle of a doc window.
  `pasteText.ts` comes before the paste of tables; `htmlToMarkdown.ts` reads formatted text with `DOMParser`. The text in the editor has `\n` only;
  the file's own line breaks are put back in `onChange`.
- `src/components/ui`: design-system primitives only; `src/lib`: IPC clients, i18n, small hooks.

Events flow back to the UI with Tauri events (`items:changed`, `reminder:fired`) so every
window stays in sync without polling.

## Windows

- **notch** (implemented in `src-tauri/src/native/notch.rs`, spike results in D-012): `tauri-nspanel`
  non-activating panel, level above the menu bar,
  `canJoinAllSpaces | fullScreenAuxiliary | stationary`. Positioned using
  `NSScreen.safeAreaInsets` / `auxiliaryTopLeftArea` + `auxiliaryTopRightArea` to find the notch.
  The window always has the open panel's frame and is never resized (D-108); the page draws the
  shape inside it with a `clip-path`. A state only moves the _pointer zone_: a background thread
  reads `NSEvent.mouseLocation` (16 ms near the zone, 80 ms far from it) and, when the pointer
  crosses it, toggles `ignoresMouseEvents` (so the transparent rest never blocks menu bar clicks)
  and sends `notch://pointer`. While a full-screen app is in front (a layer-0 window from
  `CGWindowList` covers the notch display, read once per entry; no permission needed), the closed
  and peek zones stay quiet (D-109). The hover waits are settings (`notch_hover_get/set`,
  `domain/hover.rs`); the page applies them in `useNotch`. The open zone is the body, which is only as high as its
  content up to 580 pt (D-115, D-148): the page measures it and reports the height (`notch_set_body`), and below it clicks reach the
  app under it. Swipes are the page's own wheel events (D-111, `app/notch/swipe.ts`). Without a
  notch the shape is a floating pill (D-112): the layout has a `gap` and a `floatOffset`, and
  `notch_float_to` moves the whole window sideways (never resizing it) and saves the place. Becomes key only when the user types.
- **sticky** (`native/sticky.rs`, D-021): borderless non-activating panel; the UI draws the sheet, the
  drag area and a resize grip, Rust owns the frame (limits, keeping it on screen, saving it per
  display). Shown automatically on a Mac without a notch (`PanelMode::Auto`), or by choice. It floats
  while pinned, or while Pewit is the active app (`native/activation.rs` follows
  `NSApplicationDidBecomeActive/DidResignActive`; D-063), and is an ordinary window otherwise. Three
  sizes, normal, collapsed (title row) and expanded (screen height), kept for the run in `SizeState`
  (pure frames in `domain/placement.rs`). A Dock click (`RunEvent::Reopen`) goes through
  `native/panels.rs::reopen`: the sticky comes back unfolded, or the notch opens (`notch://open`).
- **Global shortcuts** (`native/shortcut.rs`): Control+Option+Space toggles the primary panel (the notch,
  else the sticky panel), Control+Option+C reads the screen, Control+Option+N opens a new note. One `Action` each, with one
  `change` for all; a new one is registered before the old one is let go. Only the new note's may be empty, which is off (D-153). `native/perf.rs` measures shortcut to first painted frame.
- **State and files**: `app_state.rs` holds the preferences and the active panels; `domain/placement.rs`
  is the pure logic (fit to screens, panel mode); `store/prefs.rs` is the versioned JSON file in the
  app data folder (atomic write, a broken file is kept as `.bak`).
- **editor**: normal window per open doc (max one per doc).
- **note** (`native/note_window.rs`, D-071): a small window per popped-out note (at most three), overlay
  title bar, its own always-on-top pin. Its frame and pin are kept in `notes.pop_frame` (pure rules in
  `domain/pop.rs`), saved after a move or resize; the popped notes reopen in `setup`. The page saves
  before it closes and then calls `notes_put_away` (an empty note is removed). `note_window_new` opens a new
  note beside a window or in its place, and the menu bar menu and the global shortcut call `new_out` (D-152, D-153).
- **finding** (`native/finding_card.rs`, D-155; closed through `native/panel_observers.rs`, D-173): a non-activating panel per finding that is being written, beside the pointer (pure rules in
  `domain/findings/card.rs`), so the app under test stays the active one. A web view needs about 0.4 s to start, so the card is made hidden
  while the person still selects the area, with the id the draft will get, and reads its finding on `finding://stored`.
- **zoom** (`native/zoom.rs`, D-203): a panel like the card's, over the visible screen and above the open notch, for the pictures of one finding. Each has its own label (`zoom-<n>`), so the page of one that is closing cannot read or end the next. The command that opens it answers when it is closed; until then what is drawn there goes to the card over a channel (D-206).
- **record** (`native/recording.rs`, D-214): clear panels (`record-<display>`) to choose what is recorded, one of which stays as the frame, and `record-bar`. They have a capability of their own that reads nothing of the person's data.
- **taking** (`native/taking.rs`, D-215): the hint about 1 and 2, above the crosshair of macOS; clicks go through it. A thread follows the choice, holds both keys as global shortcuts and gives them back. It uses the bundle of the `record` pages and a capability that only listens.
- **settings / onboarding**: normal windows, created lazily and destroyed on close to save memory.

Displays without a notch (external monitor, older Macs) fall back to sticky automatically.

## Data model (SQLite)

```
spaces(id TEXT PK, name, color, position, archived_at, created_at, updated_at)
todos(id PK, space_id FK, title, notes, done_at, due_at, position, created_at, updated_at, deleted_at)
notes(id PK, space_id FK, body, pinned, created_at, updated_at, deleted_at)
docs(id PK, space_id FK, title, rel_path UNIQUE, content_hash, created_at, updated_at, deleted_at)
reminders(id PK, target_kind NULL, target_id NULL, title, fire_date, fire_time, repeat, repeat_days,
          snoozed_until NULL, notified_at NULL, done_at NULL, created_at, updated_at, deleted_at)
          -- wall-clock date + time (like todo due dates); the instant is computed (D-033)
settings(key PK, value JSON)
schema_migrations(version PK, applied_at)
```

**As built in Phase 2** (`store/migrations/0001_init.sql`, the file is the source of truth): STRICT
tables; `todos` keeps a wall-clock due date as `due_date` (`YYYY-MM-DD`) and `due_time` (`HH:MM`)
instead of `due_at`, so a time zone change never moves a reminder (D-024); `spaces.archived` is a flag;
`notes_fts` and `todos_fts` are external-content FTS5 tables kept in sync by triggers. `docs_fts` (title, body) is a
plain FTS5 table whose rows are the `docs.rowid`; the app fills it (create, save, rename, sync, purge) because the
text lives in the file, and fills missing entries once at startup (`docs_reindex_missing`). Title counts five times
more than the text in the ranking.

- IDs: UUIDv7 (time-sortable). Times: UTC milliseconds; display in local time zone.
- Soft delete (`deleted_at`) enables undo; purged after 30 days, at start and with the hourly check of the backup
  thread. Settings → Docs and data → Recently deleted lists deleted todos, notes and docs (`store/trash.rs`,
  `services/trash.rs`, commands `trash_*`) to restore them or remove one for good (D-065).
- Changes to many todos go through one command, `todos_bulk` (complete, star, delete, restore, move, place), in one
  transaction; it returns the todos as they were, which the UI turns into one undo. Sorting happens in the UI
  (`features/todos/sort.ts`, locale-aware); the chosen sort per Space and view is kept in the `todo_sorts` setting.
- Steps (D-068): `services/steps.rs` + `commands/steps.rs` (`steps_*`); each change is saved at once and announced as
  a change of its todo. The row's "2/3" comes from `steps_counts` per Space, loaded with the todos. The checklist
  of an open todo is `features/todos/StepsEditor.tsx` with `useSteps.ts`, and `useStepWords.ts` saves its fields while they are typed.
- An open todo (D-198, D-207): `features/todos/open/`. `useTodoDraft.ts` holds the words, saves them (800 ms after the last key, and at
  once on leaving, on blur and on ⌘) and takes in changes from outside; `TodoView.tsx` is the view, with `DueButton`,
  `ReminderButton` and `RepeatButton`. Undo is `services/todo_edit.rs`: `todos_snapshot` reads a todo with its series, steps
  and reminder, `todos_restore_edit` puts all of it back in one transaction. Which todo is open is in the panel's session
  (`openTodo`); `features/panel/Behind.tsx` keeps what was there mounted and out of sight, so the list, a search and the
  scroll position are as they were.
- Island (D-073): `domain/island.rs` (the queue and the island-or-notification rule), `native/island.rs` (posting from
  the notifier, the updater and `island_show`; routing to the notch page through `island://show`, or to
  `native/island_panel.rs`, a native panel without a web view; timers, hover, click), and `native/screen_watch.rs`
  (locked, asleep, hidden). In the notch page, `app/notch/useIsland.ts` and `IslandView.tsx`; the shape is the notch
  panel's `island` state.
- Long lists (D-074): `features/todos/pagedList.ts` mounts a list 50 rows at a time and `MoreRows.tsx` adds the next
  page as its end scrolls near (an `IntersectionObserver` on the list) or on a click; keyboard moves past the end
  mount the next page first. A row's hover actions (star, postpone, menu) are made on its first pointer or focus,
  then kept. The data still comes in full from Rust; only the DOM is paged.
- Repeat series (D-072): `domain/series.rs` (pure date logic: the dates of a rule, next after a date, index and
  total); `services/series.rs` makes the next occurrence on completion (`advance`), removes it on undo (`retract`) and
  keeps a series' deletion in step with its open todo (`follow_delete`), called from the todo services in the same
  transaction; `commands/series.rs` (`series_badges`, `todos_set_repeat`, `todos_skip`, `todos_unskip`,
  `todos_update_series`). What the open todo shows of it is `features/todos/repeat/` (`RepeatField`, `DatesCalendar`,
  `repeatDraft.ts`).
- Smart paste (D-067): `domain/paste.rs` splits a pasted list (markers, checkboxes, indents as steps); `todos_parse_paste`
  reads each line with the quick-add parser for the preview; `todos_create_many` makes the tasks and steps in one
  transaction. The panel session carries text from "Make tasks" (a note, a capture) to quick add.
- Which views hide completed todos is the `todo_done_hidden` setting (`todos_done_hidden_get`/`_set`); the UI filters,
  so toggling does not reload (D-066). Links in todo and note text are found by `lib/linkify.ts` (pure, no dependency)
  and opened with `open_link`, which accepts only http and https.
- Full-text search: FTS5 virtual table over todo titles, notes, doc titles and content.
- Preferences also hold the theme, the language and the docs folder (`store/prefs.rs`); the docs folder is read from the
  database before the services exist (D-040). Moving it is `store/docmove.rs` (plan, verified copy) + `native/docs_folder.rs`.
- Export/import (`domain/archive.rs`, `services/archive.rs`, `store/archive.rs`, D-039): a versioned JSON plus the `.md` docs;
  import is a transaction that a preview undoes, so both share one code path. Version 2 (D-064) adds steps and repeat
  series; version 1 files still import.
- Beta.6 data (`0006_beta6.sql`, D-064): `todos.starred` and `todos.series_id`; `notes.color`, `notes.popped` and
  `notes.pop_frame` (window state, not part of `Note`); `todo_steps` (removed with its todo only when the todo is purged,
  `ON DELETE CASCADE`) in `store/steps.rs`; `todo_series` with its rule as checked JSON (`SeriesRule`) in
  `store/series.rs`.
- Secret text (`0027_note_secrets.sql`, D-200, D-209): the text of a note holds `{{secret:<id>}}` and the value is a row of `note_secrets`, removed with its note. `domain/secrets.rs` reads and masks references (the page has the same rules in `features/notes/secrets/references.ts`), `services/note_secrets.rs` stores, reads and cleans up, `native/secret_clipboard.rs` copies. `Note.secrets` lists the ids, never the values. In the editor it is one extension (`secrets/secretText.ts`) that a note hands to `MarkdownEditor`; docs and todos do not have it. `store/db.rs` turns `secure_delete` on, and the values no text refers to go after a day.
- Sealing them (`0028_sealed_secrets.sql`, D-210): `secret_locks` holds the blobs of enclave keys, and a row of `note_secrets` its value sealed, its key sealed, and the lock. `services/vault.rs` seals, opens and remembers an answer; it holds neither the database nor the main thread while macOS asks. `native/enclave.rs` is the `Enclave` behind it (Security.framework, called directly; tests use a fake chip), `domain/secret_seal.rs` the formats of a row and of an export. Plain rows of before are sealed by the backup thread, tried again each hour because the enclave does nothing while the screen is locked.
- Private notes (`0026_private_notes.sql`, D-199): `notes.private`. What may leave Pewit is decided in `services/note_outlet.rs`; whatever gives note text to an agent, a link or a file asks it. Export version 4 carries the flag.
- Backups (`store/backup.rs`, D-038): a snapshot per day (keep 7), the copy before a migration, and a staged restore applied at
  the next start before the database is opened.
- WAL mode, `foreign_keys=ON`, migrations run at startup inside a transaction, with a backup
  taken before any migration.

## Docs storage

- Files: `<docsRoot>/<Space folder>/<slug>.md`. The DB holds an index (`docs`, `doc_folders`), not the content.
  `docsRoot` is `~/Documents/Pewit` (debug builds, D-080: `<their own data folder>/Docs`).
- A Space gets its folder the first time it holds a doc, named after the Space, and keeps it for life
  (renaming the Space moves nothing). Folder and file names are unique ignoring case (APFS is
  case-insensitive); a taken file name gets `-2`, `-3`, and a file already on disk is never overwritten.
- `domain/docpath.rs` makes names (pure); `store/docfiles.rs` is the only code that touches the files:
  names must be one plain path component, symbolic links are refused, writes are atomic (temp file in
  the same folder, fsync, rename, fsync the folder), a new file or a move never replaces another.
- Save quotes the SHA-256 of the text the editor opened. If the file on disk has another hash the save
  fails with `Conflict` and nothing is written ("Changed outside Pewit").
- Delete moves the file to `<docsRoot>/.trash/<id>.md`; restore moves it back (numbered if its name was
  taken); both are purged after 30 days with the other soft-deleted items.
- A file watcher (`notify` crate, `native/docs_watch.rs`) picks up edits from other programs. Events settle for
  300 ms, then `Services::docs_sync` reconciles only the files that changed (a burst of more than 50 becomes a
  folder scan) and `items:changed` tells the windows. At startup one scan catches up with what changed while
  Pewit was closed. Nothing starts until a Space has a docs folder (first access to Documents = first doc).
  Rules in `services/docs_sync.rs`: changed content updates the hash; a new `.md` in a Space folder becomes a
  doc (title from its first heading); a file that is gone hides its doc, which returns if the file reappears
  (other editors save by delete and recreate); hidden, non-markdown, symlinked, non-UTF-8 and over-5 MB files
  and folders that are not a Space's are ignored; if the docs folder itself is missing nothing is concluded.
  The sync never writes, moves or deletes a file.
- Conflict rule: if the file changed on disk since it was opened, the editor shows
  "Changed outside Pewit: Reload / Keep mine" instead of overwriting (the storage side exists: `Conflict`).

## Reminders engine

- Keeps only the **next** due reminder in a single timer; recomputed on any reminder change.
- Listens for wake-from-sleep and clock/timezone changes, then recomputes and fires missed ones.
- A reminder stores the wall-clock time the user asked for; `domain/zone.rs` turns it into an instant
  (a time the clocks skip fires when they jump, one that happens twice fires the first time).
- Recurrence (`domain/recurrence.rs`): none, daily, weekdays, weekly on chosen days. No RRULE parser.
- Life: scheduled -> notified (waits for the user) -> done; snooze goes back to scheduled; done on a repeating
  reminder moves it to its next time after now, so missed occurrences fire once, not once each (D-034).
- A reminder about a todo, note or doc is hidden while its target is deleted (or the todo is done).
- Delivery via `native/notices.rs` (D-194): a delegate hears the click. One about a finding opens it; any other brings Pewit to the front, where the reminder waits (KI-039).

## Capture (OCR / QR)

1. Shortcut -> `screencapture -i -x` to a temp file in the app's private temp dir
   (native region picker, built-in permission flow).
2. Swift bridge runs `VNRecognizeTextRequest` (accurate mode, language correction) and
   `VNDetectBarcodesRequest` (QR) on the image.
3. Temp image is deleted immediately; nothing is stored unless the user saves the result.

Findings take their picture the same way (`capture::picture`), one at a time with reading text (`capture::turn`), and keep it (D-156).

## Findings

- `domain/findings/` has the states, marks, validation and the card's frame (pure); `store/findings.rs` the rows (migrations 0018, 0019, 0023, 0024);
  `services/findings.rs` the transactions; `services/finding_pictures.rs` and `store/finding_pictures.rs` the pictures (migration 0025, D-188); `native/picture.rs` decodes, scales and writes the copies, and `native/draw_marks.rs` draws the marks into them.
- The testing session (D-190): `domain/findings/session.rs` says what has become of it by now (pure), `services/finding_session.rs` keeps it in the setting `testing_session` and places new drafts,
  `native/testing.rs` has the commands, the menu bar item and what needs to know whether a card is open. The scheduler ends a quiet one; every read and every new draft checks as well, so none goes there late.
- A number and a text are laid out by one rule in two languages (D-189): `domain/findings/pins.rs` for the file, `card/pins.ts` for the card. Change both, then write the cases again with `PEWIT_WRITE_PINS=1 cargo test --lib the_shared_cases_have`.
- Files are in `findings/<id>/` of the data folder, for each picture: the original, a copy with the marks drawn in, and a small one. A changed copy gets a new name, so
  the row always names a complete file. The page gets bytes from `findings_picture` and shows them as `data:`.
- A recording (D-204, D-214): `domain/findings/recording/` has the limits, cuts, parts, the area and what is read from or taken out of an MP4 (pure); `native/recording.rs` the flow from choosing to stopping, `native/recorder.rs` ScreenCaptureKit, `native/movie.rs` writing, cutting and the first frame with AVFoundation;
  `services/finding_recordings.rs` stores, cuts and removes (migration 0032). The page gets the bytes from `findings_recording` and plays them as `blob:`. `record://state` tells the notch and the bar how it goes. In the page: `features/findings/recording/` (area, bar) and `card/{useReview,RecordingReview,RecordingLine}`.
- Where it was seen (D-160): `native/front.rs` reads the app, its window title and the display; `native/browser.rs` the permission and the page, with Apple Events;
  `domain/findings/page.rs` has the browsers, their scripts and the cleaning of an address (pure). It runs while the area is chosen, off the main thread.
- For a link: `domain/share_findings.rs` has payload version 4, what binds pictures and answers, and the mark token (pure; sending it is 19F). What was added after beta.20
  and answer version 2 are in D-185; `Readers` says what a list allows its readers. The service keeps
  pictures and answers beside the link (`services/share/src/files.ts`, `marks.ts`, `parts.ts`).
- In the page, `features/findings/card/` is the card (its marks are one SVG over the plain picture; `pictures.ts` has their order, removal and Undo as pure functions; `PictureStrip` is shared with the check) and `features/findings/` the list. The list is
  read only while its tab is shown; `findings_any` decides whether there is a tab.

## IPC contract

- Commands are named `<area>_<verb>`: `todos_create`, `todos_list`, `reminders_snooze`.
- Inputs and outputs are Rust structs with `serde` + `ts-rs` (D-023). `cargo test` writes their
  TypeScript types to `src/lib/ipc/generated/` (never edited by hand; CI fails if they are not
  committed). `src/lib/ipc/data.ts` is the hand-written typed client the UI uses (`DataApi`).
- Commands are thin and async: they run the service on `spawn_blocking`, and the service owns the
  transaction, the injected `Clock` and `IdGen`. After a change the backend emits `items:changed`
  so every window reloads.
- Errors: `AppError` is `not_found { entity }`, `invalid { field, reason }` or `storage`. The UI maps
  them to i18n keys (`errors.invalid.<field>.<reason>`); storage details are never sent to the UI.

## Usage reader (Phase 17B, D-103, D-117)

Off until the person turns it on. `native/usage_watch.rs` then reads every log once in the background and watches
`~/.claude/projects` and `~/.codex/sessions` (bursts of at most 3 s apart). `services/usage.rs` reads a file read-only from
its stored offset in 8 MiB chunks; `domain/usage/{claude,codex}.rs` parse a line with whitelist structs (only counts and a
few names are ever read); `domain/usage/fold.rs` folds events into 15-minute buckets and per-session totals;
`store/usage.rs` adds them and stores the offset in the same transaction. Tables: `usage_buckets`, `usage_sessions`,
`usage_files` (a file is a hash of its path). `domain/usage/summary.rs` builds the views and the rolling 5 h and 7 d windows.

The plan's own limits (D-120) come another way: with the person's confirmation, `store/claude_link.rs` adds one `statusLine` entry to Claude
Code's `settings.json` (text edit rules in `domain/usage/claude_link.rs`), and `pewit-mcp statusline` writes the two windows to
`usage/claude-limits.json`, which `domain/usage/limits.rs` reads for `usage_summary`.

Limits per account (D-123): `pewit-mcp statusline` writes `claude-limits.json` for `~/.claude` and `claude-limits.<key>.json` for any other
`CLAUDE_CONFIG_DIR` (key = FNV-1a hash of the folder); `store/claude_link.rs::limits_file_for` computes the same key for an added folder and
`UsageSummary.sourceLimits` carries what each reported. The Code tab's source chips choose which account the rings show.

APX limits (D-124): APX runs Claude Code headless, where no status line runs. `domain/usage/apx.rs` parses APX's `config.json` (`awLimits`,
`aiProfiles`) and `store/apx.rs` reads it with a size/time cache. `Services::usage_summary` takes the APX file (read only when an APX profile folder
was added) and, per account, keeps the newer of the status line report and APX's. `usage_sources_detect` names found profiles from APX.

Codex limits (D-126): `domain/usage/codex_limits.rs` parses the `rate_limits` of a `token_count` line (numbers only); `store/codex_limits.rs` finds
the newest log in the last three day folders of `~/.codex/sessions`, reads its last 256 KB and caches by path, length and time. Read only while the
usage reader is on; `UsageSummary.codexLimits` keeps the newer of it and APX's `awLimits.codex`. `LimitWindow.windowMinutes` names the window.

The lapwing (D-125, D-126): `domain/mascot.rs` (`MascotMode` Off / Calm / Lively, the `island_mascot` setting, and `quiet`: locked, asleep,
hidden or Low Power Mode). Commands in `native/island.rs`: `island_mascot_get`/`_set` (Settings; emits `island://mascot`), `island_mascot_quiet`
and `island_activity` (an `IslandKind::AgentStarted` or `AgentFinished` message, D-129). The UI: `features/mascot/mood.ts` (pure rules: priority, 3 s hold, moments, loops,
badge, start/finish notices), `useMascot.ts` (timers only while the bird is on and shown), `Lapwing.tsx` (SVG with `data-mood`, `data-moment`,
`data-loop`), the keyframes in `styles/index.css`; `NotchPanel` keeps the pill while the mode is not Off and puts the bird in its left slot.
D-127 adds `features/mascot/stroll.ts` (pure trip scripts: positions 0 to 1 between the slots, gait, where it looks),
`PillBadge.tsx` (count, agent mark, dots, check) and `island_mascot_preview` (Settings asks the notch, through the
`island://mascot-preview` event, to play every motion once). `NotchPanel` passes the distance between the slots.
D-128 adds `features/mascot/ambience.ts` (pure: the colour field of a mood, the floating pill's line), `PillAmbience.tsx`
(the clouds or the sheen, under the pill's content) and `PillLine.tsx` (the middle of a floating pill); both only when
`layout.hasNotch` is false.
D-129: Home's banner is `features/island/HomeHero.tsx` with the pure rules in `homeLead.ts` (which row leads, which pose);
the island message for `agent_started` and `agent_finished` is `app/notch/ActivityToast.tsx` (`IslandView` routes to it).
D-138: `domain/timer.rs` (pure: a timer is banked time plus when it was resumed), `services/timer.rs` (one JSON value in the settings), `commands/timer.rs` (`timer_get`, `timer_act`, event `timer:changed`), the reminder scheduler notices the end, `features/timer/` draws it (tab, pill, Home line).
D-143: `domain/music.rs` (pure: merges the helper's changes, position, clean titles, when a track is said, retries), `native/music_helper.rs` (runs and ends the adapter), `native/music.rs` (state, commands `music_get`, `music_set`, `music_art`, `music_act`, event `music://changed`), `features/music/` (`useMusic`, `usePlayhead`, `palette`, shared `parts`, one file per look in `looks.ts`), the `track` state of the notch in `native/notch.rs`.
D-137: `domain/pill.rs` (`NotchStyle`, `menu_bar_height`), `native/notch.rs` (`attached` in the layout, `detect` builds the virtual notch from the display, `notch_style_get`/`set`), the setting row in `GeneralSection`.
D-136: `domain/textedit.rs` (pure: replace one exact snippet, insert after a line, and reverse it), the four edit tools in `services/agent_writes.rs` with their Undo, migration 0017.
D-133: `usage/homeUsage.ts` (`fiveHourAccounts`, `highestFiveHour`) picks the limit, `island/workRuns.ts` and `useWorkRuns.ts` keep the work clock in memory.
D-132: the notch reads up to 50 Now rows (`NOW_LIMIT`) so the bird and `noticeOf` (row by row, in `mood.ts`) see every agent; `homeLead.ts` (`shownRows`) cuts what Home lists.
D-131: Home's cards read `features/usage/useHomeUsage.ts` (pure numbers in `homeUsage.ts`), only while Home is open and the reader is on.

Extra log folders (D-122): `domain/usage/sources.rs` (pure rules for the list), `store/usage_logs.rs` (`ExtraRoot`, `LogRoots::with_extra`, which folder a file is in, finding APX profiles), `usage_sessions.source` (migration 0016), the watcher includes the folders when it starts and is restarted when the list changes (`commands/usage.rs`: `usage_sources_get`, `usage_sources_set`, `usage_source_pick`, `usage_sources_detect`). The page: `features/usage/useSources.ts`, the block in `UsageSection`, origin chips and tags in `CodeView`.

Extra log folders (D-122): `domain/usage/sources.rs` validates the list (`UsageSource`, kept as JSON in the `usage_sources` setting); `LogRoots` in
`store/usage_logs.rs` carries them as `ExtraRoot`s (Claude layout) and `LogFile.source` names the one a file was found in; `Batch.source` is written to
`usage_sessions.source` (migration 0016). `native/usage_watch.rs` reads the list each time the reader starts and watches the added folders;
`usage_sources_set` restarts it. The picker reuses the archive folder dialog (`choose_folder_with`).

Extra log folders (D-122): `domain/usage/sources.rs` (pure rules for the list), `store/usage_logs.rs` (`ExtraRoot`, `LogRoots::with_extra`,
`apx_profiles`), the list in the `usage_sources` setting (`services/usage.rs`), `usage_sources_*` and `usage_source_pick` commands, and the watcher,
which builds its roots from the list when it starts and starts again when the list changes. `usage_sessions.source` carries the folder's name.

Next up (D-121): `native/calendar.rs` reads EventKit (permission, events, open link) and returns plain `RawEvent`s; `domain/calendar.rs`
(pure) picks the events to show and the one link a Join button may open; `commands/calendar.rs` is thin (`calendar_state`,
`calendar_enabled_set`, `calendar_next`, `calendar_join`); the only stored thing is the `calendar_enabled` setting
(`services/calendar.rs`). The page: `features/calendar` (`useCalendar`, `NextUpCard` on Home, `CalendarSection` in Settings).
When macOS says that the calendar changed (`EKEventStoreChangedNotification`, followed only while the switch is on), a `Debouncer` waits 2 seconds, then
emits `calendar:changed` and pokes the scheduler. The services read events through the trait `CalendarSource`: EventKit in the app, a list in tests.

## Prayer times (D-168, D-169)

What it does and why is in `docs/PRAYER_TIMES.md`.

- `domain/prayer/` is pure: the times of a day, `answer` (is what the source sent right?), `day` (official, estimate or nothing; the next prayer), `plan` (what to ask for next and how long to
  wait), `place` (the bundled `places.json` and the clock of each province), `prefs` and `view`. `scripts/make-prayer-places.mjs` makes the list, by hand.
- `store/prayer.rs` holds `prayer_days` and `prayer_years` (migration 0022). The choice is the setting `prayer`; `prayer_shown` names the city whose times are shown until a new one can take over.
- `services/prayer.rs` runs the use cases against a `PrayerSource` trait (`prayer_http.rs` is the real one, a fake serves the tests; `http.rs` makes the client it shares with share links).
  `prayer_step` makes at most one request, never holds the database meanwhile, and works out what is left from what is stored. How the download is doing is in memory only.
- `commands/prayer.rs` has nine thin commands. Settings has get, set, places, update, retry, pause and ramadan; the notch may read, retry, mark, later and ramadan. It also has the one thread (`Debouncer`) that runs the steps after a start, a wake and a
  change. It sends `prayer:changed`. While off or without a city there is no request and no timer.
- `features/prayer/` is the page side: `usePrayer` (reads on `prayer:changed`, and at each new minute only while the tab is seen), `PrayerTab`, `PrayerSection` with `CityPicker`, and the pure `times.ts` and
  `places.ts` (the search). The arc is `components/ui/ticks/TickArc` over the pure `arc.ts`.
- Reminders: `domain/prayer/remind.rs` is pure (what to say now, when to look next, the words). The one scheduler thread asks `prayer_fire_due` and `prayer_next_due` as it does for reminders, and hands what is due to `Notifier::prayers_near`.
  What was said is the setting `prayer_told`, written before the message goes out. `now_list` has the row `prayer`; the pins and the closed notch are worked out by the page (`near.ts`) from the state it has and its own minute.
- A meeting over a prayer (D-192): `domain/prayer/meeting.rs` is pure (`over`, `take_due`, `next_look`, `Told`, the words), `services/prayer/meeting.rs` decides when to read. It keeps no events, only a `Look` (when it read, when to read next), and the setting
  `prayer_meetings`. The calendar is read outside the database transaction. Home gets the prayers of an event from the same rule, in `CalendarEvent.prayers`.
- The question before a time ends (D-191): `domain/prayer/ask.rs` is pure (the windows of the prayers, `Asked`, and `Rules` with `due`, `open`, `on` and `next_look`), `services/prayer/ask.rs` reads one moment and keeps `prayer_asked` and `prayer_pause`. The scheduler
  asks `prayer_ask_due` right after the reminders, because a question keeps away from them. The page gets facts (`PrayerAsk`) and words them in `ask.ts`, so a message that waited is worded anew (`renew.ts`). `now_list` has the row `prayer_ask`.
- Ramadan and Jumat (D-213): `TimeName` is what a time is called, `Prayer` what is picked and marked. `domain/prayer/ramadan.rs` is pure (the days, the question, `check`, the goal of the fast), `services/prayer/season.rs` keeps the setting
  `prayer_ramadan` and asks a `RamadanSource`; the real one is `native/hijri.rs` (`NSCalendar`, Umm al-Qura), a fixed one serves the tests. The scheduler asks `ramadan_ask_due`. The page gets the answer and the goals of the fast in
  `PrayerState` and works out the countdown in `near.ts`.
- The mirror (D-170, D-172): `features/mirror/` has `webcam.ts` (the web view's cameras behind an interface), `session.ts` (one look, no React, at most one camera), `useMirror` (the door, held by the notch) and `MirrorView`.
  `native/camera.rs` reads and asks for the permission, opens System Settings, and stops the camera through WebKit (`setCameraCaptureState`) when `screen_watch::on_away` says nobody sees the screen. Pictures never reach Rust.
- Menus, pickers and bars say that they are open through `lib/overlays.ts`; the notch then takes the pointer as far down as they reach (D-181). `components/ui/menuPlace.ts` places what is drawn over the page.
- `native/last_run.rs` marks a run, notices one that did not end by itself, and finds its report; `domain/stop.rs` makes the text (D-183). Whatever ends Pewit on purpose calls `last_run::leave` first.
- `settings_open` takes the name of a section, for "Remind me" in the tab.

## Share links (D-078)

- `domain/share.rs` and `domain/share_crypto.rs` are pure: the payload, the link, AES-256-GCM (format v1, shared
  test vector with the viewer). `store/shares.rs` holds the `shares` table (migrations 0007, 0008, 0009 for the sync switch, 0010 for the docs that travel with a link and 0011 for lists of todos and `share_todos`; 0008: the fingerprint of what a link last showed, so "changed since shared" needs no second copy of the text). `domain/share_list.rs` is the pure part of a list (payload version 3, D-091) and `services/share_list.rs` chooses its todos. `services/share.rs`
  runs the use cases against a `ShareTransport` trait (`share_http.rs` is the real one, a fake serves the tests).
  A use case never holds the database while it waits for the network.
- `commands/shares.rs` has fourteen thin commands (list, create, the preview of what a link would carry, update, extend, the offers of linked docs and of a Space's todos, revoke, copy link, copy link with title, QR code, automatic updating, and the on/off switch). Only the panels, the doc editor and Settings may call them.
- Findings (D-162): `domain/share_findings.rs` is pure (payload version 4, when an end moves, how old a picture may be); `store/share_findings.rs` holds `share_findings` and
  `share_files` (migration 0020); `services/share_findings.rs` makes, updates and repairs links. `share_findings_pass` runs on its own `Debouncer` after a change and at intervals.
  Everything that sends holds the `share_push` lock. Five more commands: the offer, create (with `share://progress`), answers on or off, and for the card what a link still shows (`StillShown`: covers by the number of their picture, and removed ones) and updating it. `share_pictures` has a row per picture (migration 0025).
- The summary (D-186): `features/findings/summary.ts` makes the words, and `share_copy_with_text` puts the link under them and copies, for the panels only. `findings_payload` puts what is urgent first.
- Answers (D-164): `services/share_answers.rs` asks for them and takes each over once (`share_answers`, migration 0021), with the timing pure in `domain/share_findings.rs`
  (`wait_to_ask`) and the rule in `domain/findings/state.rs` (`answered`). One thread in `commands/shares.rs` sleeps until the next time a link needs it, or without end; opening the tab
  (`findings_look`), waking and a change to a link wake it. `native/island.rs` makes one message of what came together.
- Messages (D-187): `domain/findings/talk.rs` has the rules (`waits`, `can_reply`, the order), `store/finding_messages.rs` the rows (migration 0024), `services/finding_talk.rs` the reply
  (`findings_reply`, for the panels and the card). `share_set_writing` switches writing on or off for a link. `domain/findings/news.rs` works out the one message for what came in together: `findings_answered` when something was written, else `findings_ready`.
- The check is `features/findings/check/`; its state lives in the panel's session, because the panel folds while a picture is taken (`finding_retake`, `finding_return`, by the id of the picture). `finding_picture_take` and `finding_picture_add` give the card one more picture and make its window higher (`card::grown`), and `finding_card_room` does so for more lines of "Expected". Whether the picture is above or beside the form is decided there too; the page sees it from the width of its window (`.finding-body`).
- After a restored backup (D-165) `share_findings_restored` holds the links of findings (`ShareRow::is_held`: `pending` with `refused` or `too_large`), and `findings_draw_missing` draws missing copies in the background, also after an import.
- The UI side is `features/share` (hook, dialog, menu, mark, the choice of linked docs and of todos) and `features/settings/SharedLinksSection`; the todo list's header carries a Share menu for its Space.
- The preview (D-093) imports the page's own `services/share/viewer/page.ts` and `viewer.css` through the `@viewer`
  alias (`tsconfig.json`, `vite.config.ts`); `features/share/previewPage.ts` scopes the stylesheet to a shadow root.
  The page's `main.ts` uses the same `docView` and `listView`.
- AI agents (D-094, `docs/MCP.md`): `native/mcp.rs` is only the Unix socket (`<data>/mcp/pewit.sock`, a bounded line in,
  a line out, 4 connections (a fifth waits up to 0.5 s for a slot), a time limit per call); `services/agents.rs` keeps tokens (SHA-256 only), Spaces and the
  switch, and checks a token; `services/agent_tools.rs` runs the read-only tools through the same service methods as
  the commands and filters by scope; `domain/agent.rs` is the pure wire format, limits, rate limiter and paging.
  `services/agent_writes.rs` runs the write tools (14D, D-096): one transaction per write for the switch, the
  idempotency key, the scope, the change (the same `_tx` functions as the commands) and the log entry, plus Undo;
  `store/agent_activity.rs` holds `agent_tools` and `agent_activity` (migrations 0013, 0014). `services/agent_shares.rs`
  handles links agents ask for (14E, D-097): requests wait in memory (`domain/approval.rs`, a pure state machine) until
  the person approves or denies them through Settings commands; `agent_run` is the socket's one entry point. The socket handler tells
  `commands/agents.rs` about each change (windows reload, the first change of a day goes to the island).
  Since 22G (D-211): `services/agent_reminders.rs` holds the reminder tools and `services/agent_todo_writes.rs` steps, reopen,
  move and the note of a todo; both are called inside the one transaction of `agent_writes.rs`. `services/agent_daily.rs` is
  their test file. Migration 0029 rebuilds `agent_tools` and `agent_activity` for the names of 22G and 22H, and sets
  `agents.reads_more` when there is an agent to tell the person about. A change to a todo or reminder wakes the scheduler.
  Since 22H (D-212): `services/agent_findings.rs` holds the tools of findings, with `services/agent_developers.rs` as its test
  file. A picture goes through `native/picture.rs` `no_larger_than` and is the one answer above 256 KiB (`domain/agent.rs`
  `answer_limit`); the helper hands it on as an MCP image. Migration 0030 adds `finding_messages.unsent`, which
  `store/share_findings.rs` `set_published` clears in the transaction that puts a reply in a list to be sent. Migration 0031 adds `finding_pictures.fresh`: a picture the card did not save yet.
  `store/agents.rs` holds `agents` and `agent_spaces` (migration 0012). `commands/agents.rs` serves Settings → AI
  access (`features/settings/AiAccessSection`), which only the Settings window may call.
- `src-tauri/mcp-helper` is the `pewit-mcp` helper (D-095): MCP over stdio to the socket, its own package in the Cargo
  workspace, shipped as a Tauri `externalBin` in `Contents/MacOS/`. Its tool list is `mcp-helper/tools.json`.
- `services/share/` is a separate Cloudflare Worker with R2 storage and the viewer page; it never sees a key.
  Debug builds use `share-dev.pewit.my.id`, release builds `share.pewit.my.id`.

## Key dependencies (planned)

Rust: `tauri` 2, `tauri-nspanel`, `tauri-specta`, `rusqlite` (bundled, FTS5), `uuid`,
`jiff` (dates and time zones, behind `domain/civil.rs`), `notify`, `swift-rs`,
`tauri-plugin-global-shortcut`, `tauri-plugin-autostart`, `tauri-plugin-updater` (release only), `qrcode` (QR of a share link; no dependencies of its own, D-088).
TS: `react`, `zustand`, `@radix-ui/*`, `lucide-react`, `@codemirror/*`, `markdown-it`,
`dompurify`, `i18next`, `tailwindcss` v4.
