# UX review

A repeatable check of how Pewit feels to use. Run it at the end of each beta (and after any change to
a journey), score every journey, and turn each finding into a card in [`ROADMAP.md`](ROADMAP.md) or a
known issue. The first round below was written from the code and the docs, before daily use; the
author's daily use replaces it with evidence.

## How to run a round

1. Use the build as a user would (the release, not a development build), on a notch Mac and with the
   sticky panel, in Paper and Ink.
2. Walk each journey below and score each criterion: **2** good, **1** works with friction, **0** fails.
3. Write each finding with a severity, then link it to a card or a known issue.

| Criterion   | Question                                                         |
| ----------- | ---------------------------------------------------------------- |
| Speed       | How many keys or clicks, and is the panel there at once?         |
| Findability | Would a new user find it without being told?                     |
| Feedback    | Does Pewit say what happened (saved, copied, scheduled, failed)? |
| Recovery    | Can a mistake be undone, and does an error say what to do?       |
| Access      | Keyboard only, VoiceOver, Reduce Motion, Increase Contrast       |

| Severity | Meaning                                                   | Rule                        |
| -------- | --------------------------------------------------------- | --------------------------- |
| S1       | Blocks a journey or loses trust (data, a missed reminder) | Fix before the next release |
| S2       | Friction a daily user hits                                | Decide before 1.0           |
| S3       | Polish                                                    | Roadmap, no deadline        |

## Journeys

| #   | Journey                | What it covers                                                        |
| --- | ---------------------- | --------------------------------------------------------------------- |
| 1   | First run              | Install, first open, setup, the first shortcut                        |
| 2   | Capture a thought      | Shortcut, quick add a todo or a note, back to work                    |
| 3   | Plan the day           | Today view, overdue, moving things, up next                           |
| 4   | Be reminded            | A todo with a time, a reminder, the notification, snooze, done        |
| 5   | Find something         | Search across todos, notes and docs                                   |
| 6   | Write a doc            | Create, edit, read, export, the docs folder                           |
| 7   | Read the screen        | Scan text or a QR code, the notice, the panel when something is to do |
| 8   | Switch context         | Spaces: switch, create, rename, archive                               |
| 9   | Recover                | Undo a delete, restore a backup, export and import                    |
| 10  | Check in (from beta.4) | The scheduled draft, edit, copy, history                              |
| 11  | Format and tables (15) | Format a note in the panel and a popped note, make and edit a table   |

## Round 1 (2026-12-16, from the code and docs, before daily use)

| #   | Speed | Findability | Feedback | Recovery | Access | Notes                       |
| --- | ----- | ----------- | -------- | -------- | ------ | --------------------------- |
| 1   | 1     | 1           | 2        | 2        | 2      | Unsigned first open (R-008) |
| 2   | 2     | 2           | 2        | 2        | 2      |                             |
| 3   | 1     | 1           | 2        | 1        | 2      | No "move to tomorrow"       |
| 4   | 1     | 1           | 1        | 2        | 2      | Time without a reminder     |
| 5   | 2     | 2           | 2        | 2        | 2      |                             |
| 6   | 2     | 2           | 2        | 2        | 2      | Sharing only by export      |
| 7   | 2     | 1           | 2        | 2        | 1      | VoiceOver notice unchecked  |
| 8   | 2     | 2           | 2        | 2        | 2      |                             |
| 9   | 2     | 1           | 2        | 2        | 2      |                             |

### Findings

| ID    | Journey | Severity | Finding                                                                                        | Goes to       |
| ----- | ------- | -------- | ---------------------------------------------------------------------------------------------- | ------------- |
| U-001 | 4       | S1       | A todo with a time (`call vendor tomorrow 9am`) gives no notification: reminders are separate  | R-002         |
| U-002 | 4       | S2       | A click on a reminder notification brings Pewit forward but does not open the item             | R-001, KI-039 |
| U-003 | 3       | S2       | No quick action to move a todo to tomorrow; overdue todos pile up                              | R-003         |
| U-004 | 1, 7    | S2       | On a notch Mac the peek strip covers menu bar items beside the notch                           | R-004, KI-002 |
| U-005 | 1       | S3       | The sticky panel shows at every start even if it was hidden                                    | R-005, KI-034 |
| U-006 | 7       | S3       | Only the last scan is kept (30 seconds); an earlier one is gone                                | R-013         |
| U-007 | 6       | S3       | A note's checklist cannot become todos                                                         | R-015         |
| U-008 | 7       | S2       | The copy notice and the toast are not yet checked with VoiceOver and Reduce Motion by a person | TESTING.md    |
| U-009 | -       | S3       | Some known issues look outdated (KI-014, KI-037)                                               | 9A triage     |

## Round 2 (2026-12-19, editor journeys after Phase 15, from the code and tests, before daily use)

Journeys 6 (write a doc) and 11 (format a note in the panel and a popped note, make a table). Each was walked in the
tests with the mouse and the keyboard; the light and dark themes, Reduce Motion and VoiceOver wait for a person
(`TESTING.md` 15A to 15E).

| #   | Speed | Findability | Feedback | Recovery | Access | Notes                                           |
| --- | ----- | ----------- | -------- | -------- | ------ | ----------------------------------------------- |
| 6   | 2     | 2           | 2        | 2        | 1      | VoiceOver and Increase Contrast not yet by hand |
| 11  | 2     | 2           | 2        | 2        | 1      | Same; table source shows pipes while editing    |

What changed since round 1: a selection gets a toolbar (no Markdown to remember), `/` lists every block, the top
toolbar shows what is on, tables are made from a size grid and filled with Tab, a pasted spreadsheet becomes a table
with ⌘Z back to the text, marks show only where the cursor is, the cursor no longer goes missing in the panels, and
a popped note moves from anywhere on its title row.

### Findings

| ID    | Journey | Severity | Finding                                                                                              | Goes to          |
| ----- | ------- | -------- | ---------------------------------------------------------------------------------------------------- | ---------------- |
| U-010 | 6, 11   | S2       | The floating bar, `/` menu, table bar and size picker are not yet checked with VoiceOver by a person | TESTING.md 15A–E |
| U-011 | 11      | S3       | Esc in a table leaves the table first; in a panel note a second Esc closes the note                  | KI-053           |
| U-012 | 11      | S3       | A table shows as Markdown with pipes while the cursor is in it, also with marks set to Never         | KI-054, R-020    |
| U-013 | 11      | S3       | Table from the "More" menu inserts 3×3 without the size grid (a menu item cannot hold it)            | accepted         |

## Round 3 (2026-12-23, the modules of Phase 18, from the code, tests and measurements)

The timer, music, island messages, updates and Agent usage's switches. Not a walk on a release build: VoiceOver, sleep and
wake, and players other than Spotify and Dia wait for a person (`TESTING.md`, Phase 18).

| Part            | Speed | Findability | Feedback | Recovery | Access | Notes                                           |
| --------------- | ----- | ----------- | -------- | -------- | ------ | ----------------------------------------------- |
| Timer           | 2     | 2           | 2        | 2        | 1      | VoiceOver not yet by hand                       |
| Music           | 2     | 1           | 2        | 2        | 1      | Off by default, so it is found only in Settings |
| Island messages | 2     | 2           | 2        | 2        | 1      | VoiceOver not yet by hand                       |
| Updates         | 2     | 2           | 2        | 2        | 1      | Not yet tried with a real signed update         |
| Agent usage     | 2     | 2           | 2        | 2        | 1      | Off left data behind; fixed (U-014)             |

Reduce Motion: one rule in `index.css` ends every animation and transition at once, and no style in the app overrides it to
move again; the music looks were also seen with it in WebKit.

### Findings

| ID    | Part        | Severity | Finding                                                                                      | Goes to                        |
| ----- | ----------- | -------- | -------------------------------------------------------------------------------------------- | ------------------------------ |
| U-014 | Agent usage | S1       | Off left Pewit's line in Claude Code's settings and the limits files, with the switch hidden | fixed (D-144)                  |
| U-015 | All         | S2       | No module of Phase 18 was checked with VoiceOver by a person yet                             | done by the author, 2026-12-23 |
| U-016 | Music       | S3       | Nothing tells a new user that the notch can show music                                       | release notes                  |

## Round 4 (2026-12-24, every screen of beta.16 in WebKit with made-up data)

The real UI in WebKit with a stand-in for the Rust side: all tabs of the notch, the sticky panel, Settings, docs and onboarding,
in both themes and languages. Not covered: a real notch, a real pointer, VoiceOver, the floating pill.

### Findings

| ID    | Part         | Severity | Finding                                                                                                                                                     | Goes to       |
| ----- | ------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| U-017 | Sticky todos | S1       | At the default width a title could have 0 px, and rows shrank from 48 to 24 px in a full list                                                               | fixed (D-147) |
| U-018 | Menus        | S1       | An opened menu did not get the focus in WebKit: arrows did nothing and Esc closed the whole panel                                                           | fixed         |
| U-019 | Music        | S2       | The next reminder was written over the song's title                                                                                                         | fixed (D-147) |
| U-020 | Sticky, ID   | S2       | The filter "Selesai" stuck out of its box                                                                                                                   | fixed (D-147) |
| U-021 | Shared docs  | S2       | The link's status pushed the title out of a narrow row and a small doc window                                                                               | fixed (D-147) |
| U-022 | About        | S2       | The privacy text named the update check as the only network use, without share links                                                                        | fixed         |
| U-023 | Notch todos  | S1       | With every banner on show the list has 84 of 440 px                                                                                                         | fixed (D-148) |
| U-024 | Dock         | S2       | Icons without names that move with the active tab; "+" always adds a todo                                                                                   | fixed (D-148) |
| U-025 | Settings     | S3       | A large repeated header, a very long General, near-empty small sections                                                                                     | open          |
| U-026 | Onboarding   | S3       | A large focus box around each heading; the header says "Settings"                                                                                           | open          |
| U-027 | Todos        | S1       | From the author: ⌘A while editing a todo selects every todo instead of the text; the list takes the key from its own fields                                 | fixed         |
| U-028 | Todos        | S2       | From the author: todos cannot be dragged. It works only in the Open view under "My order", and D-148 made time the default, so nothing shows that it exists | fixed (D-150) |
| U-029 | Docs         | S2       | From the author: the doc editor has no search                                                                                                               | fixed (D-151) |
| U-030 | Notes        | S2       | From the author: with a note popped out, a new one can only be made by opening the notch first                                                              | fixed (D-152) |
