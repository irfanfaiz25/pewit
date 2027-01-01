# DESIGN.md

The single source of truth for how Pewit looks, moves and speaks.
Tokens here are mirrored in `apps/desktop/src/styles/tokens.css`; change both together.

## 1. Direction: "Paper & Ink"

One design language, two themes:

- **Paper** (light): warm cream sheet, ink-black text.
- **Ink** (dark): warm graphite, cream text.

Both share the same shapes, type, spacing, motion and one accent (clay/terracotta). Only the
palette changes. The theme follows the system and can be overridden in Settings.

Principles:

- **Seamless.** In notch mode the top edge is pure black and merges with the hardware notch.
  The panel then opens like a sheet of paper hanging from it.
- **Warm and tactile, not noisy.** Cream, soft pastel pills, sticky-note colors for notes,
  a strip of tape on the sticky panel. Detail comes from color and type, not effects.
- **One accent.** Clay marks what matters now: the focused item, a due reminder, the primary action.
- **Editorial touch.** Serif italic for section titles, system sans for everything you read
  or tap, mono for small facts (times, counts, shortcuts).
- **Fast and light.** System fonts, no images, no blur-heavy effects, short motion.

The notch panel follows one more idea, the ticks of a clock ("Detak", D-148): see section 6.

Anti-patterns: gradients on UI chrome, heavy shadows, emoji as UI, skeleton shimmer, modal
dialogs for simple actions, more than one accent per view, serif for dense list text.

## 2. Themes and surfaces

| Surface                      | Theme        | Notes                                              |
| ---------------------------- | ------------ | -------------------------------------------------- |
| Notch panel                  | Ink, always  | Black, or black that fades into dark glass (D-167) |
| Sticky panel                 | Paper or Ink | Opaque (no vibrancy needed); native window shadow  |
| Editor, Settings, Onboarding | Paper or Ink | Opaque                                             |

**Glass (D-167).** Only the open notch panel. It is black down to under the tabs, then fades to a foot that stays 55% black (`--glass-foot`) over a dark
native blur. The closed notch, the strip and messages are black. It is solid when chosen in Settings, and always with Reduce Transparency or Increase Contrast.

- No colour of our own in it, no shine, no border: the only colour is what is behind the panel.
- No glass in glass: cards, menus and dialogs keep their solid surface. The one exception is a field to write in (`bg-field`, its hint `text-field-hint`).
- Under `[data-glass]` the tokens for resting ticks and other quiet marks are lighter. All text keeps 4.5:1 at the foot over a white screen (`contrast.test.ts`).

## 3. Color tokens

All text/background pairs below meet WCAG AA (4.5:1 body; 3:1 for large text and icons).
`ink.tertiary` and `line.*` are decorative or disabled only; never use tertiary for essential text.

### Paper (light)

| Token                                     | Value                                         | Use                                  |
| ----------------------------------------- | --------------------------------------------- | ------------------------------------ |
| `bg.notch`                                | `#000000`                                     | Notch strip, merges with hardware    |
| `bg.paper`                                | `#F4EFE6`                                     | Panel and window background          |
| `bg.sunken`                               | `#EBE4D6`                                     | Sidebar, title bar, status bar       |
| `bg.card`                                 | `#FBF8F2`                                     | List rows, note cards                |
| `bg.raised`                               | `#FFFFFF`                                     | Inputs, focused cards, menus         |
| `ink.primary`                             | `#1C1B19`                                     | Main text                            |
| `ink.secondary`                           | `#6A655B`                                     | Meta, labels                         |
| `ink.tertiary`                            | `#857F73`                                     | Disabled, decorative                 |
| `line.subtle`                             | `rgba(28,27,25,0.06)`                         | Dividers                             |
| `line.default`                            | `rgba(28,27,25,0.10)`                         | Card and input borders               |
| `line.strong`                             | `rgba(28,27,25,0.18)`                         | Pressed, emphasized                  |
| `accent.fill`                             | `#C94D24`                                     | Primary button, checked box, due dot |
| `accent.hover`                            | `#B8421C`                                     | Hover on accent fill                 |
| `accent.text`                             | `#B33F1A`                                     | Accent-colored text                  |
| `accent.soft`                             | `#FBE3D8`                                     | Due pill, selected row tint          |
| `on.accent`                               | `#FFFFFF`                                     | Text/icons on accent fill            |
| `focus.ring`                              | `#B33F1A`                                     | 2px ring, 2px offset                 |
| `success` / `warning` / `info` / `danger` | `#2F6A3A` / `#9A5B00` / `#25506E` / `#B3261E` | Status text and icons                |

### Ink (dark)

| Token                                     | Value                                         | Use                                  |
| ----------------------------------------- | --------------------------------------------- | ------------------------------------ |
| `bg.notch`                                | `#000000`                                     | Notch strip                          |
| `bg.paper`                                | `#161513`                                     | Panel and window background          |
| `bg.sunken`                               | `#0F0E0D`                                     | Sidebar, title bar, status bar       |
| `bg.card`                                 | `#1F1E1B`                                     | List rows, note cards                |
| `bg.raised`                               | `#272622`                                     | Inputs, focused cards, menus         |
| `ink.primary`                             | `#F4EFE6`                                     | Main text                            |
| `ink.secondary`                           | `#A8A194`                                     | Meta, labels                         |
| `ink.tertiary`                            | `#6F695E`                                     | Disabled, decorative                 |
| `line.subtle`                             | `rgba(244,239,230,0.07)`                      | Dividers                             |
| `line.default`                            | `rgba(244,239,230,0.12)`                      | Borders                              |
| `line.strong`                             | `rgba(244,239,230,0.20)`                      | Pressed, emphasized                  |
| `accent.fill`                             | `#E2693B`                                     | Primary button, checked box, due dot |
| `accent.hover`                            | `#EC7A4E`                                     | Hover on accent fill                 |
| `accent.text`                             | `#F08A5E`                                     | Accent-colored text                  |
| `accent.soft`                             | `rgba(240,138,94,0.16)`                       | Due pill, selected row tint          |
| `on.accent`                               | `#1C0F08`                                     | Text/icons on accent fill            |
| `focus.ring`                              | `#F08A5E`                                     | 2px ring, 2px offset                 |
| `success` / `warning` / `info` / `danger` | `#6FCF97` / `#F0A64A` / `#7AB8FF` / `#FF7B72` | Status text and icons                |

### Space pills and note colors

Each Space has one color, shown as a pill (name on tinted background). Notes can use the same
set as sticky-note colors. Pill = `bg` + `text`.

| Name   | Paper bg / text       | Ink bg / text                        |
| ------ | --------------------- | ------------------------------------ |
| sage   | `#DDE8D3` / `#2F4A28` | `rgba(124,154,110,0.22)` / `#BFD8B2` |
| butter | `#F7E7A8` / `#6B5710` | `rgba(233,185,73,0.20)` / `#F0D88A`  |
| lilac  | `#E4DEF3` / `#4A3F7A` | `rgba(150,130,220,0.22)` / `#C9BEF0` |
| peach  | `#F6D9C9` / `#8A3A18` | `rgba(240,138,94,0.20)` / `#F6B898`  |
| sky    | `#D6E6F2` / `#25506E` | `rgba(111,163,201,0.22)` / `#A9CFE8` |
| rose   | `#F3D9E2` / `#7A3350` | `rgba(194,122,147,0.22)` / `#E8B4C6` |
| teal   | `#D2EBE6` / `#1F5A52` | `rgba(95,175,168,0.22)` / `#A6DAD3`  |
| stone  | `#E3E0D8` / `#4A4740` | `rgba(168,161,148,0.20)` / `#D0CABC` |

## 4. Typography (system fonts only)

No font files are bundled: zero download, native rendering, smaller installer.

| Role  | Stack                    | Used for                                             |
| ----- | ------------------------ | ---------------------------------------------------- |
| Sans  | `-apple-system` (SF Pro) | All UI text, list items, doc body by default         |
| Serif | `ui-serif` (New York)    | Section titles, doc title and headings, empty states |
| Mono  | `ui-monospace` (SF Mono) | Times, counts, shortcuts, code                       |

| Token             | Size / line | Weight / style                         | Use                                |
| ----------------- | ----------- | -------------------------------------- | ---------------------------------- |
| `text.caption`    | 11 / 14     | mono or sans 500                       | Meta, pills, shortcut hints        |
| `text.small`      | 12 / 16     | sans 400                               | Secondary lines                    |
| `text.body`       | 13 / 18     | sans 400                               | Default UI text                    |
| `text.emphasis`   | 13 / 18     | sans 600                               | Active item, tabs                  |
| `text.row`        | 14 / 20     | sans 400 or 500                        | Todo and note rows (comfortable)   |
| `serif.section`   | 28 / 32     | serif italic 400                       | Panel section title (Today, Notes) |
| `serif.sub`       | 20 / 24     | serif italic 400                       | Sub-section (Later)                |
| `serif.doc.title` | 40 / 44     | serif 600, tracking -0.01em            | Doc title                          |
| `serif.doc.h2`    | 24 / 30     | serif italic 400                       | Doc headings                       |
| `doc.body`        | 17 / 28     | serif 400 (optional: sans via setting) | Doc paragraphs                     |

Rules: serif is for titles and long-form reading only, never for dense list text or controls.
Tabular numbers for times and counts. Weight changes (400/500/600) carry emphasis; no bold below 500 on mono.

## 5. Spacing, radius, elevation

- 4px grid. `space.1`=4, `2`=8, `3`=12, `4`=16, `5`=20, `6`=24, `8`=32.
- Notch panel: 640 wide, padding 20; black strip 40 tall. Sticky: 320 to 360 wide, padding 16 (it folds into menus below 460 and 340 px; see `StickyHeader`).
- Row height: 48 (comfortable default) / 40 (compact). Row gap 8 in cards, 2 in compact.
- Radius: `sm`=6 (checkbox 6), `md`=10 (buttons, inputs), `lg`=12 (cards), `xl`=18 (sticky),
  `sheet`=22 (notch panel, bottom corners only), `pill`=999.
- Elevation: borders first. `shadow.card` = `0 2px 0 accent @25%` on the focused card only.
  `shadow.popover` = `0 14px 40px rgba(0,0,0,0.30)`. Notch/sticky windows use the native shadow.

**Usage gauges (Code tab).** On the always-black notch the rings and their percentages step through `gauge-ok` `#6FCF97` (under 50% used),
`gauge-watch` `#F2CC60` (to 75%), `gauge-high` `#F2994A` (to 90%) and `gauge-max` `#FF6B60` (above). Same in Paper and Ink. With no budget set a
ring has no colour (white) because there is nothing to measure against.

**Marks on a finding's picture (D-156).** `mark` `#E03D24` for boxes and arrows, `mark-cover` `#1C1B19` for covers and `mark-handle` white for the corners, the same in
Paper and Ink because they lie on somebody else's picture. The copies drawn in Rust use the same colours (a test compares them).
A number and a text (D-189) are white semibold letters (`mark-ink`) on `mark-fill` `#D0361D` with a white edge, 4.97:1 on any picture; a number is round, a text has soft corners. A chosen one has a second ring in `mark-fill`.

**Find in a doc (D-151). `find-match` (the watch yellow at 38%) is under every match and `find-current` (the same yellow, solid, with
`find-ink` text in both themes) under the one that is shown. The bar is one row under the toolbar: field, count, previous, next, close.

## 6. Notch panel anatomy

```
  Space chip             [ hardware notch ]        search, scan, Settings     <- header, as tall as the notch
  ┌───────────────────────────────────────────────────────────────┐
  │ (Home) Todos  Notes  Docs                     o  o  o  o        │  <- tabs
  │                          bird                                   │
  │ |||||||||||||||||||||||||||||||:::::::::::::::::::::::::::::::: │  <- the day
  │ Stand up and stretch                                   [Done]   │  <- one headline
  │ the other rows                                    ( dial 62% )  │
  │ + Add a todo                                                    │
  └───────────────────────────────────────────────────────────────┘
```

**Ticks ("Detak", D-148).** A quantity is a run of equal ticks and the lit ones say how much. The parts are `TickRow`,
`TickDial` and `TickArc` (a stretch of the day, D-169); feature code never draws its own bar, ring or gauge.

| Place                 | One tick is                                   | Colour of the lit ones                  |
| --------------------- | --------------------------------------------- | --------------------------------------- |
| Day line, strip, pill | 10 minutes (15 or 20 when the day is longer)  | paper; ember where a countdown runs     |
| 5 hour ring           | 5 minutes of the limit                        | the gauge colour                        |
| 7 day ring            | 4 hours, in seven groups                      | the gauge colour                        |
| Project bars          | a round number of tokens, said beside them    | paper                                   |
| Timer                 | a hundredth of its length; a stopwatch second | ember; paper while paused               |
| Music                 | 2 seconds (more in a very long track)         | the album's colour; ink on a slab of it |
| Prayer times          | 10 minutes of the day                         | ink; the next prayer ember              |

- Around a real notch the strip has 12 ticks under each wing (`NotchWings`, D-149), never behind the camera housing; one tick
  is then a 24th of the whole. Words there fit in about 60 px: a picture and one short word.
- A resting tick is `tick-rest`. A white mark across a ring is the clock: use past it is faster than the time.
- Any use lights one tick; all are lit only when it is really full. Beside every run the same thing is said in words.
- The lapwing stands at now, on the day line and in the todo list. Off in Settings: a plain dot.
- Colour is for state: ember needs you or runs, the gauge colours are a level. No decorative gradients, no cards in a list, no
  mono or capital labels. Exceptions: note sheets, the Space chip, album art.
- Large numbers use `.figures` (the system font, wide, equal digits); small times are `tabular-nums`.
- Buttons in the notch are `PillButton` (ember for the one main action), a choice is a `SegmentedControl look="text"`, a notice
  is an `ActionLine`, and adding is an `AddLine`.

- **Concave top corners ("ears")**: where the body meets the top edge of the screen it flares
  outward with a 14 pt inverse radius, so the black flows into the menu bar instead of ending in
  a hard square edge. Peek and expanded frames are 28 pt wider than the body for the ears; the
  collapsed frame has none, so it never covers menu bar items. Bottom corners are convex (14, 16,
  22 pt for collapsed, peek, expanded).
- The Space pill lives on the left flank of the black strip, search, scan and Settings on the right flank. The
  200px middle stays empty (hardware notch). The tabs are the first row of the body
  (D-148, D-195): the first four tabs with their names on the left, after a thin line the last one opened from More, and "More" on the right.
  Its menu has the others as tiles, three in a row: icon, name, and the number of what waits. A clay dot marks a tab, or More, where something waits. The notch panel is always Ink, in both
  themes: its page forces the Ink theme, and the body is `bg.notch` (black, or fading into glass, section 2) with `raised` fields on it.
- The body is as high as its content, up to 580 pt; the list tabs are at least 360 pt.
- **Closed pill (D-107):** while something urgent waits (an agent request, a reminder within the hour, an overdue
  todo) and "Show status in the closed notch" is on, the closed notch rests 44 pt wider on each side (plus the ears),
  as tall as the notch: a clay dot on the left, a count on the right (9+ above nine). It is the plain notch when
  nothing is urgent. The dot pulses only without Reduce Motion. Hover opens the peek and returns to the pill. The button
  is named for VoiceOver ("Open Pewit: 3 need you").
- **Hover (D-109):** the peek opens after the pointer rests on the notch for "Open the peek after" (0.1 s by default)
  and closes "Close the peek after" (0.25 s) after it leaves; Settings offers 0.1, 0.25, 0.5 and 1 s as a segmented
  row. While a full-screen app is in front the closed notch does not answer hover, and the app's menu bar shows instead.
- Collapsed = hardware notch size. Peek (hover) = 40 tall, a few words on both sides and a line of ticks under them: today's
  count and the next time (the day), who works and the percentage (the 5 hour limit), or the title (the song).
- Docs open in their own window (editor needs room).
- Without a notch: the same sheet appears as the sticky panel.

## 7. Sticky panel

Paper or Ink sheet in a transparent window. Default 360 x 480 (limits 320 x 320 to 720 x 900,
enforced by Rust), first placed at the top right of the screen with a 24 pt margin. A strip of
tape (butter) sits on top and the sheet lies 1.2 degrees crooked while it is not in use; it
straightens while the panel is focused or being resized (the transition respects Reduce Motion). The
sheet has 12 pt of transparent padding around it so the tilt is never clipped, and the native window
shadow follows its shape. Header: serif title, Space pill, scan, pin (keeps it above other windows),
hide (Esc). The header is the drag area; the grip at the bottom right resizes it, with the pointer
or the arrow keys (16 pt steps). The frame is remembered per display and is always pulled back on
screen. Not used: vibrancy (opaque sheet, lighter and simpler).

Sizes: **collapsed** folds the sheet to its title row (tab name, Space pill, open count, unfold and close;
72 pt tall with the margin), **expanded** keeps the width and fills the screen's height. Title bar buttons
next to the pin, Cmd+Shift+M (collapse) and Cmd+Shift+F (expand), and a double-click on the empty part of
the header collapses. The window jumps to the new frame without animation, so Reduce Motion needs no
special case. Unpinned, the sheet sits in front while Pewit is active and behind other apps otherwise.

## 8. Components (MVP inventory)

Button (primary, secondary, ghost, danger), IconButton, Input, TextArea, Checkbox (rounded
square, fills clay), Switch, SegmentedControl, Tabs (underline in clay), Menu, Popover, Tooltip,
Toast, ListRow, Pill (Space), NoteCard (pastel), Tape, SpacePicker, DateTimePicker (natural
language, "tomorrow 9am" / "besok 9 pagi"), KeyHint (mono chip), EmptyState, PermissionPrompt.

**Share dialog (D-078):** a centred card on a dimmed backdrop (`bg-raised`, `border-line`, `rounded-xl`, 340 px
wide), three steps in one place: a first-time explainer, the expiry as a SegmentedControl (1, 7, 30 days; 7 is
selected), and the result ("Link copied", "Ends Dec 24"). Focus is trapped, Escape closes it, and the first control of
each step is focused. The **Shared mark** is quiet mono text, "Shared · ends in 6 days", on the row of a doc or note;
the Share menu of a doc window says what it did in a line under it. Panels say it in the island.

**Sharing findings (D-162):** the same dialog in one step: what goes in ("12 findings, 9 pictures"), how long ("Until done" first), the switches "Developers can mark as fixed" and "Developers can ask and write", and
in plain words what readers see. While pictures are sent it says "Sending pictures: 2 of 9". The link icon stands at the right end of a project's
heading and of the tab's top line; beside it only the state ("Shared", "Changed since shared"), so the name keeps its room, and the rest is in the tooltip.

**Urgent (D-186):** the word, semibold in `warning`, first in the small line of a row and beside the kind in the check and on the page. No icon, no colour on the row or the card: ember stays for what
waits for the person. It is gone once the finding is done. "Copy summary" of a Space is an icon left of the link icon.

**Testing (D-190):** one `bg-card` line above the list, never two. To start: the question, the Space and project, "Start" (which has the focus) and "Cancel". While on: "Testing New checkout, 7" and "Finish". At the end:
the numbers in words, the link icon, "Copy summary" and close; at 320 px the buttons go under the words. "Start testing" is a soft pill beside "Write without a picture", a flag in the narrow panel. On the card the words
take the place of the project's name. After each of its buttons the focus is on "New finding".

**Talk about a finding (D-187):** who and when in small type, the name semibold; the text under it at the size of the list; no bubbles, no pictures of people. In the tab only the last message shows, on the row that waits.
The reply field is `bg.raised` with Send and Cancel under it. On the card the messages have a fixed room above the sentence and scroll inside it, the newest in view. On the page they stand under the picture, and "Ask" and
"It's meant to be like this" are quiet beside the one `accent` button. Words are those of a chat between colleagues, not of a form.

**The check of findings (D-164):** in the tab, in place of the list. "2 of 5 to check" and close; the sentence (17 px, semibold) takes the focus; then who fixed it, the picture and beside it a dashed
box "Take again" of the same height (a 44 px button below it in a narrow panel). Done, Still wrong and Skip stay in place at the bottom, above them only what must be read
before returning. Ember is on Done, and moves to Still wrong once a new picture was taken. Several pictures stand small above the pair, and one with a new look says "new". The message and Home's row are ember: somebody waits for the person.

**The developer's page of findings (D-163):** in the shared page's column and tokens. Above the list: "3 of 4 fixed or done" in words, an 8 px bar in `tip`, and filters with their numbers, `ink` when chosen.
A card is a `card` box with a 12 px radius: number, kind and project in `ink-2`, the state at the right end, the sentence in the serif, the picture at most 34 rem high (a tall one 46 rem, and never higher than the window), and where it was seen. Fixed and
done have a 4 px left bar in `tip` as well as the words. "Mark as fixed" is the only `accent` button; "Undo" is quiet. The name field opens inside the card, at least 16 px so iOS does not zoom. On paper only the
cards and the count remain.

**Shared page reading aids (D-083):** the line under the title is `ink-2`, 0.875 rem. "On this page" is a `card` box with a hairline below 64 rem; from 64 rem it becomes a sticky column left of the text with a right hairline; the current entry is `ink` and semibold, others `ink-2`. Callouts are a `card` box with a 4 px left bar in the kind's colour and a title in the same colour (`note` blue, `tip` green, `important` violet, `warning` amber, `caution` red; each is 4.5:1 or better on `card` in light and dark, and the title says the kind in words). The copy button sits top right of a code block, 28 px high, `card` with a hairline, `ink-2`. The task count is `ink-2`, 0.875 rem, above the list.

**Shared page options (D-085):** a row under the title: an "Export" button with a small menu (PDF and Markdown, each a name and a line that says what it does; D-146), a three-button group for the theme (Auto, Light, Dark) and one for the text size (three "A"s of growing size). Buttons are `card` with a hairline and `ink-2` text 0.8125 rem and 2 rem high; the one that is on is filled `ink` with `paper` text and bold, so it does not rest on colour. Printed pages are always the light theme at one text size, without the row, the contents, the copy buttons and the footer; tables carry their own lines, get smaller from 6 and from 9 columns, and ticks are drawn, not filled.

**Shared page icon:** the head of the app icon's lapwing on its paper tile (`icon.png` for the tab, `touch-icon.png` for a home screen), not the whole bird, which cannot be read at 16 px. The tile keeps it visible on light and dark tabs.

**Shared page code (D-084):** highlighted code uses seven `--code-*` colours on `sunken`, in both themes, each 4.5:1 or better: comment (italic), keyword (bold), string, number and literal, title and function, type and attribute, removed line. High contrast shows all code in the text colour.

**Shared page tables (D-082):** a table sits in its own rounded box (`border-line`), centred on the text column and up to 72 rem wide, scrolling sideways when it must. Header on `sunken`, left-aligned unless the doc says otherwise, every other row on `card`. Cells keep whole words; short cells (an id, a status) never wrap. Over 15 rows the box scrolls on its own (75 vh) and the header stays. A link to a file that was not shared is muted text with a dotted underline and a tooltip.

**Todo row (D-065, D-147):** at least 48 px high, never squeezed by a full list. The title keeps 180 px: when the labels leave less, they go on a second line under it. Order: checkbox, title, due pill, reminder bell, then the marks: a sun while it is
up next, the blocked mark while blocked, the **star** (filled clay when important, shown on hover
otherwise), the "move to tomorrow" arrow on hover, and a "⋯" menu (the hover actions are laid over the end of
the row with a short fade, so the due pill and bell keep their place) (Star, Up next, Blocked, Move to
tomorrow, Move to…, Duplicate, Delete, each with its key hint). A selected row uses `clay-soft` with a
`clay` border. **Selection bar:** replaces the quick add line while rows are selected: "N selected",
Complete, Star, Move to…, Delete (icons only in a narrow panel), and a close button. **Sort menu:** a
small icon button in the list header that names the sort when it is not "My order"; "Starred only" is
a checkbox item under a separator. Menus can open a second level in place ("‹ Back"); they are drawn above everything (a portal) and
open upwards when there is no room below. **Quick add** follows the last row and stays at the bottom
only once the list scrolls. **Sticky header:** the Space and close always show; search, pin, scan,
Settings, collapse and expand stay while they fit and fold into "⋯" from the end.

**Secret text (D-200, D-209)** stands in its line as a small box: a lock, six dots (always six, so the length says nothing), "Show" and "Copy". Showing it keeps the buttons in place, and the keyboard on them. "Make secret" has the crossed-out eye, since the lock is "Make private". What it asks or tells stands under the notes, one line at a time. The question for Touch ID is macOS's own; the panel stays open behind it, and a "Cancel" there is not answered with an error.

**A private note (D-199)** has a lock before its title and "Private" where its first lines would be, in the list and in a search.

**Notes (D-069, D-148):** a note is a sheet of paper, 128 px high, three, two or one beside each other by the width of the
panel: `sheet-<colour>` with `sheet-ink-1` and `sheet-ink-2` in both themes (AA, in a test). An open note takes the whole width. Its foot has two rows: the tools for writing; then reminder, colour, "Make tasks" (icons alone when narrow) and "Done" as a pill in ink. It saves by itself, and Esc keeps it (D-182). The note row's hover actions are the link button, the pin and a
"⋯" menu (Colour with swatches, Turn into a doc, Delete).

**Editor toolbar (D-070):** six quiet icon buttons (bold, italic, link, bulleted, numbered, task
list), `ink-2`, `bg.sunken` on hover, the tooltip with the keys ("Bold (⌘B)"). In a doc window it is a
row under the header with a bottom `line` border; in a note card it sits under the text at the small
size. The note's text uses the editor's compact look (13px, the card's own padding).

**Markdown marks (D-099):** the marks (`**`, `_`, `~~`, `` ` ``, link brackets) of a span show, in `ink-3`, only
while the cursor is in that span or touches it; a heading's `#` or a quote's `>` only while the cursor is in the
mark. A selection never shows them. With "Markdown marks: Never" they stay hidden.

**Floating toolbar (D-099):** over a selection that rests 150 ms, 8 pt above it (below when there is no room),
inside the editor and the window. `bg.raised`, `line` border, radius 8, the menu shadow, 28 pt buttons with
16 pt icons: Bold, Italic, Strikethrough, Code, Link · Turn into, Quote. A style that is on shows `bg.sunken`
and `ink`. Turn into swaps the row for ‹ Back and the nine kinds of a block; Link swaps it for a 192 pt address field with
Apply (and Remove on a link). It fades in over 120 ms (nothing with Reduce Motion) and never shows while typing.

**Top toolbar (D-099):** groups split by a 1 pt `line` rule: Text style (a menu showing the current style's icon) ·
Bold, Italic, Strikethrough, Code · Link · three lists · Quote, Code block, Divider · Table. Pressed buttons show
`bg.sunken` and `ink`. When it does not fit, groups fold from the end into "⋯ More formatting"; the text style and
bold to code always show.

**`/` menu (D-099):** a 240 pt list under the `/` (over it when there is no room), the floating bar's surface, one
row per block with its icon, name and keys in mono `ink-3`; the active row is `bg.sunken`. The three used most come first. "No matches" in `ink-3`.

**Blocks (D-180):** a block of code is one box, `ink-1` at 7% so a selection shows through, radius 8, with a low head: the language (a plain select) and
"Copy", 11 px in `ink-2`. Its fences are never shown. Bullets are •, and ◦ one step in; a task shows its box only. The bar of a quote is 3 px in
`line.strong`, where the text starts. An empty line with the cursor says "Type / for blocks" in `ink-3`. In a doc window the block under the pointer has a
20 pt handle in the margin (`ink-2`); while it is dragged a 2 px `clay` line shows where the block goes.

**Tables (D-099):** the size picker is an 8×8 grid of 16 pt cells (2 pt apart) on the floating bar's surface, under
the button or the `/`; the chosen cells are `clay-soft` with a `clay-text` border, the others `bg.sunken` with a
`line` border, and the size shows under it in mono `ink-2` ("4 × 3"). The table bar uses the floating bar's look,
6 pt above the table (below the cursor line when the top is out of view): rows above and below, columns left and
right · align left, centre, right (the column's one pressed) · delete row, delete column, delete table.

**The card of a finding (D-155):** always Ink on `bg.notch`, 560 pt wide with a 20 pt radius, as high as its picture asks. From the top: box, arrow, number, text, cover, undo and redo
(then "Number again" and the bin, only when they have something to do) and close; the picture; the sentence at 15px; "what it should be"; the address of the page, with "Fill in from …" beside it when the browser
may be asked (D-160); its title and the system as one 12px `ink-2` line with a remove button; the kind as words, with the switch "Urgent" at the right end; the project after a dot in the colour of its Space (the Space's pill when there is no project, D-193), the app's name in `ink-2`, and Save. Lines and
handles keep their size whatever the picture's. From the second picture on, small ones of 72×42 with their number stand under the large one, the one on show with an ember ring, then a
dashed "+", and one 12px `ink-2` line: "Picture 2 of 4", Move, Move, Remove picture. With one picture there is only "Remove picture" and "+ Picture" (its name stays "Add picture") as quiet words in the top row (D-188): the shorter word leaves room for Zoom on a card of 560 pt. A problem is said in the row of the kind, so nothing moves.
"What it should be" grows from one line to six and then scrolls; the window grows with it. While it is written in, the row of the kind says its keys, and from 900 characters how much is left.
**With a tall picture (D-203)** the card is up to 760 pt wide: the picture at the left, up to 520 pt high, and a form of 380 pt at the right, with the small pictures on top of it, the problem under the kind, and Save at the bottom.

**Looking closely at a picture (D-203):** a window of its own on `bg.notch`, 12 pt inside the visible screen with a 20 pt radius, always Ink. One row at the top: the sentence in 14px semibold, under it in 12px `ink-2` which picture it is and the zoom ("Picture 2 of 4, 150%"); at the right previous, next, smaller, larger, all of it, close. The rest is the picture, in the middle, never larger than it is until it is asked. From a card the tools of the card stand before previous, with a hand first (D-206); lines and handles keep their size at every zoom, numbers and texts grow with the picture as in the file.

**The hint about 1 and 2 (D-215):** 232 × 40 pt on `bg.notch`, 24 pt above the Dock in the middle: a key chip and a word for each, the one that is on with `bg.card` under it, `ink-1` and semibold, the other `ink-2`. It is no button and does not look like one: no accent, no pointer. It goes without a fade, so that it is never in a picture.

**Recording the screen (D-214):** choosing is a light dim (14%) with a pill low on the display. While the person draws, all but the area is darker (48%) and only the size stands beside the pointer; a window under the pointer has the accent line and a faint tint (D-216). Then the area has eight grips, and a pill under it with the size, the seconds until it starts, Cancel and the one `ember` button, Start. While it records a frame stays around the area, with a dim of 30% outside it, and a bar of 280 × 40 pt beside it: a dot, the seconds, Discard, Stop. On the card a new recording
stands where its picture will be, with a track under it: pictures of the recording, an orange end on both sides, and what is cut away dimmed. The warning that nothing in it can be covered is always there, never a tooltip. A saved finding opens on the picture, with one line for the recording. In the row of pictures and in the list it is `▶ 0:12`. Removing asks once more in the same place.
It opens without a movement. On the card its button is `expand` in the top row; in the check each picture has the same sign in its corner on `bg.raised`. The developer's page has the same over the whole page, dark in both themes, with buttons of 40 px and a fade of 160 ms that Reduce Motion leaves out.

**Popped note (D-071):** a small window (300×320 to start, 220×180 to 640×800) in the note's colour
over `bg.card`; a 36 pt title row (drag area, the traffic lights over its first 76 pt) with the title
in 13px semibold (text sized to its content, at most 60% of the row, `bg.sunken` on hover; a click makes it a
field, a press that moves drags the window), a mono `ink-3` save state, the pin (`clay` when on) and "⋯"; the text in the
editor's compact look with 16 pt side padding; the toolbar at the foot. In the panel a popped note's
row shows a small `ink-3` pop-out mark.

**An open todo (D-198, D-207):** takes the panel's whole body, in the notch, on Home and in the sticky panel. From the top:

- One row of 32 pt that never scrolls: back with the name of the place it came from (13px `ink-2`), "Saves by itself" (from 320 pt of width) or "Saved" with Undo (`clay-text`), and Close, a filled pill as in a note.
- The checkbox and the title: 20px semibold on as many lines as it needs. Its ring is that of a box (`.field`).
- Three small buttons of 30 pt, `sm` icon and 13px: date, reminder, repeat. Empty: `ink-2` with its name. Set: `ink` with what it is ("30 min before", "Every week"). The date is `clay-text` on a soft clay ground, as on the row. They wrap; from 400 pt on they line up with the title.
- Steps, then the note in the editor of notes on `bg.card` with a 12 pt radius. An empty note is one quiet line, "Add a note", under "Add a step".

What is empty is a button or a line, never an empty field. Messages stand under the scrolling part: changed elsewhere, not saved and why, "Complete it too?", and the question about a repeat with "This and the next ones" focused.

**Popover:** 250 pt on `bg.raised` with a 12 pt radius, for choices and fields that a menu cannot hold. Choices are rows of 32 pt, the chosen one on `ink` at 10% in semibold, what they stand for at the end in 12px `ink-2` ("Tomorrow", "Fri"). A date or a time is a row of 36 pt with its name before the field. Arrows go through the choices, Tab goes around, Esc gives the focus back to the button.

**Steps (D-068):** in an open todo: "Steps, 2 of 3" in 12px `ink-2`, one row a step (a `⠿` drag handle in `ink-3` in the margin, Checkbox, an inline field struck through when ticked, and
on hover "make it a task" → and delete ✕), then a quiet "Add a step" line. "Make all steps tasks" is a small text button at the heading's end. On the row of the list, "2/3" is a mono
11 px label after the due pill (`clay-text` when all are ticked).

**Island (D-073):** the notch grows into a black pill (always black, like the notch, in both themes):
at least as wide as the peek strip, with one 52 pt row under the notch and a 20 px bottom radius. The row
has a 28 px round icon for its kind, the title in semibold, a line of detail in `ink-2`, and for a reminder two small pills: "10 min" and "Done". The orb, the main button and
the ring are ember when the message needs the person and paper white when it only tells something (D-148). The ring around the
art is the time that is left: it runs out smoothly and stands still while the pointer is on the message (D-154). A click anywhere on it, the notch included, opens what it is about (D-166). It grows with `motion.island`; the words fade in 80 ms after it. Reduce Motion: no growth,
a 100 ms crossfade. Without the notch panel, the same shape is drawn natively (system font, SF Symbols).

**Island shell (Phases 16 to 18, D-100).** Sizes are starting points, set against the mockups and tuned by eye.
On the notch it is always Ink (black); the floating pill (no notch) and the sticky panel follow the theme.

- **Closed pill:** the notch's own height. With nothing to say it is just the notch. When something needs the
  person it widens (content-aware, never wider than 320 pt, never past the menu bar's free space) to hold one line of
  12 px status in `ink`, a 16 pt round count badge (clay, white digits) and a 6 pt state dot. States:
  _waiting_ (clay dot, count), _working_ (a three-bar mark, 2 pt bars, only while an agent works), _error_ (`danger`
  dot), _music_ (a four-bar mark, only while playing). One state at a time, the most urgent. A prayer in its last ten minutes is a moon and the minutes in ember (D-171). The pill is a button;
  its name is the status line.
- **A meeting over a prayer (D-192):** the island's message without buttons: the prayers and their times as the title, the meeting under it in up to two lines. On Home the prayers have a line of their own under the meeting.
- **When Ramadan begins (D-213):** the island's message with Next day (soft) and Yes (ember), laid out as the question about a prayer. Where it waits (tab, Home, Settings) it is one row with a moon, in the place of a banner. In the tab the middle of the arc counts to imsak or "Buka puasa", and the next prayer is a line below.
- **A question about a prayer (D-191):** the island's message with two buttons, Later (soft) and Done (ember). Its title is never cut and its detail takes up to two lines, so the gaps are 8 px and the sides 16. On Home it is a headline with Done only.
  In the tab a small soft button marks the prayer that is on; marked, it has a check mark. No red, no number, nothing for a prayer that was not marked.
- **Mirror (D-172):** the camera's picture, turned as in a mirror, from under the header to the panel's corners, 16 by 9, over the tabs. No frame and no title. Two round 32 px buttons at the top right, `notch` at 70% so they read on any picture: which
  camera (only when there is more than one) and close. Without a picture: one sentence in the middle, 14 px, and one button. The picture fades in with its first frame.
- **Open island:** the panel's width; its height follows the tab (at least 120 pt, at most the screen minus the menu bar
  and 24 pt), 22 pt bottom radius, shape by `clip-path` as today. Header: the Space chip (a capsule in its colour, 12 px)
  and the search, scan and Settings buttons.
- **Home (D-148):** the day line (104 pt), one headline (21 px semibold, its detail in `ink-2`, its action on the right), up to three
  rows, the limits' dial (130 pt), the music and the timer side by side, and the line to add a todo.
- **Empty and quiet:** "Nothing needs you" in `ink-2` with one small action ("Add a todo"); no illustration.

**Repeat (D-072, D-207):** in the popover of its button on an open todo: four choices (Does not repeat, Every week, Every month, On chosen dates), and under them the weekday buttons (the reminder's), a days field, or
a month calendar: 24 px round days, chosen ones `clay` with white text, today `clay-text`, past days at
30 % and not reachable, chevron buttons around the month name, a mono "N dates chosen". An "Ends" select
follows (never, on a date, after N times). What misses something is not stored and says so in 12px `ink-2`. On the row of the list, a repeat mark with "2/3" in mono 11 px `ink-3`
after the steps chip (the mark alone when the repeat has no end).

**Paste preview (D-067):** replaces the quick add line while open: a `raised` card with "N lines
pasted", a SegmentedControl "N tasks" / "1 task with N steps", one row a line (Checkbox, an inline
field, a due pill like the row's), steps indented by 24 px, a mono note when lines were left out, and
"Paste as text" (Esc) next to the clay "Add N tasks" button (↵). The list scrolls past 240 px. The
note editor's footer has a quiet "Make tasks" text button next to Done; the capture result has a
"Make tasks" secondary button.

**Lists you can see (D-066):** the first todo view is named "All Tasks". A completed row is struck
through and at 70% opacity. "Show completed" is a checkbox item in the sort menu (hint `⌘⇧H`); while
completed todos are hidden, a mono `ink-2` line under the list says "N completed · Show". **Links in
plain text** (todo titles, note heading and preview): a dotted `ink-3` underline; while `⌘` is held
and the pointer is over it, `accent-text` with a solid underline and a pointer cursor. A note with
links gets a link icon button among its hover actions (a menu when there are several); a todo's
links are under "Open link" in its row menu.

Loading: content comes from local data and shows instantly; if something takes more than 300ms
show a small inline spinner. No skeleton shimmer. On the developer's page a picture comes from the
network: a `sunken` block of its size with a ring of 24 px in it, then the picture fades in over 160ms (D-217).

**Music (D-143, D-148):** three looks (Aura, Sticker, Tape) share the title lettering, `font-serif` italic 700. A title is set by its measured width: one large line, two smaller ones, or its ending ("Remastered", "Live") smaller below. A line that is still too long ends in "…" and glides to its end and back once, when the song starts and under the pointer. The album gives one
colour, `--music-c`, taken from the artwork (or the name) and light enough to carry `--music-ink` at a contrast of 7. The place in
the track is a run of ticks to press or drag: along the panel's edge (Aura), as a wave (Sticker), on a tape under a fixed needle
(Tape). A real slider lies over it for the keyboard and VoiceOver. Everything else is a `--music-*` token, the same in both
themes. Its loops are slow, move whole layers, and stop when the music does.

## 9. Motion

| Token             | Value                                  | Use                                               |
| ----------------- | -------------------------------------- | ------------------------------------------------- |
| `motion.instant`  | 80ms ease-out                          | Hover, press                                      |
| `motion.fast`     | 140ms ease-out                         | Toggles, checkbox, fades                          |
| `motion.base`     | 200ms `cubic-bezier(0.2,0.8,0.2,1)`    | Popovers, list insert/remove                      |
| `motion.peek`     | 260ms `cubic-bezier(0.34,1.22,0.64,1)` | Notch grows into the peek strip (light spring)    |
| `motion.expand`   | 320ms `cubic-bezier(0.32,1.12,0.52,1)` | Notch opens fully (shape leads, content follows)  |
| `motion.collapse` | 220ms `cubic-bezier(0.32,0.72,0,1)`    | Notch closes, quicker than it opens               |
| `motion.pop`      | 220ms `cubic-bezier(0.34,1.56,0.64,1)` | Checkbox fill pop                                 |
| `motion.island`   | alias of `motion.shape.grow`           | The island grows out of the notch (a soft spring) |

The island and its shell (Phases 16 to 18, D-100) use three motions only, from `docs/ISLAND.md`. They live in
`tokens.css`, are used through `lib/motion.ts`, and a test fails on a raw duration or easing in `app/notch`.

| Token                  | Value                                   | Use                                              |
| ---------------------- | --------------------------------------- | ------------------------------------------------ |
| `motion.shape.grow`    | 340ms `cubic-bezier(0.34,1.22,0.64,1)`  | The island gets bigger (overshoot at most 12 pt) |
| `motion.shape.shrink`  | 240ms `cubic-bezier(0.32,0.72,0,1)`     | The island gets smaller, no bounce               |
| `motion.content.in`    | 360ms `cubic-bezier(0.22,1,0.36,1)`     | A row or card comes in (`.island-rise`)          |
| `motion.content.out`   | 140ms ease-out                          | Content leaves before the swap, ears fade        |
| `motion.reveal.*`      | fade 180, move 260, blur 200; leave 110 | Content of the open panel: `revealTransition()`  |
| `motion.content.delay` | 110ms, then 30ms per item (`stagger`)   | Content starts after the shape has begun         |
| `motion.micro`         | 180ms `cubic-bezier(0.4,0,0.2,1)`       | Colour, background, a small nudge                |
| `motion.status`        | 2400ms ease-in-out, looping             | The ping beside a waiting count                  |

Limits: nothing moves while idle; only `transform`, `opacity` and `clip-path` (and a short blur on reveal)
animate; no single motion is longer than 450 ms, and a second one starts after the first is at 80%; a loop
exists only for something that runs or waits (an agent, music, the bird) and stops when nobody sees it.
Reduce Motion: the shape does not grow, content cross-fades in 100 ms.

The lapwing (D-125, D-126, D-127) is the one exception to "nothing moves while idle" and to the 450 ms limit: a
22 pt SVG facing the person in the pill's left slot (`features/mascot/Lapwing.tsx`), drawn with its own colour tokens
so it reads on the black notch in both themes, and moved only by CSS keyframes and transitions on `transform` and
`opacity`. A test keeps `MOMENT_MS` in `mood.ts` equal to these tokens.

| Token                                          | Value                                 | Use                                                   |
| ---------------------------------------------- | ------------------------------------- | ----------------------------------------------------- |
| `mascot-back` / `mascot-sheen`                 | `#565d6e` / `#5d7262`                 | Back and the green sheen on the wings                 |
| `mascot-belly` / `mascot-eye` / `mascot-light` | `#f5efe3` / `#0b0b0b` / `#ffffff`     | Cream face and belly, the eyes and their light        |
| `mascot-drop`                                  | `#8ec5ff`                             | The sweat drop near the 5 h limit                     |
| beak, feet, agent mark, dots                   | `accent-fill` (clay)                  |                                                       |
| `mascot-blink` / `-glance` / `-crest`          | 400 / 1800 / 700 ms                   | Small idle moments (every 30 to 90 s on Calm)         |
| `mascot-preen` / `-fluff`                      | 1400 / 1200 ms                        | Big idle moments                                      |
| `mascot-peck` / `-shake`                       | 520 / 420 ms                          | On a trip: one peck, settling the feathers            |
| `mascot-hop` / `-perk` / `-stretch` / `-look`  | 700 / 900 / 1600 / 1200 ms            | Done, an agent starts, waking, something needs you    |
| `mascot-loop-peck` / `-peck-slow` / `-nod`     | 900 / 4000 / 2400 ms, looping         | An agent works (slower after 10 min); something waits |
| `mascot-step`                                  | 240 ms, looping while it runs         | The waddle and the steps on a trip                    |
| `mascot-ease-dash` / `-dive` / `-stand`        | eased run / run that speeds up / none | How the bird moves along the pill                     |
| `mascot-ping` / `-dots` / `-burst`             | 900 / 1100 / 800 ms                   | The agent mark's ping, the working dots, the check    |

Reduce Motion: no animation and no walk; the bird changes pose (sleeping, head down, looking up) without moving and
stays in its slot.

- Notch: the shape grows from the center of the notch, wider and taller at the same time
  (peek 340ms, open 420ms, close 260ms). Content comes into focus after a short delay (80ms):
  it fades in, loses a 6px blur and slides out from the center towards its place (left flank
  items move left, right flank items move right), then the rows follow in 35ms steps. On close the
  content leaves in 70ms so it never lingers over the shrinking shape.
- Rendering: the content is laid out once for the native window and the visible shape is a
  `clip-path: inset(... round ...)` that animates, so no layout runs per frame. The native window
  grows first and shrinks last; one frame is painted between the window change and the shape
  change so the transition always has a start.
- Ears scale in with the body. The next-reminder dot has a soft pulse (1.8s) while peeking.
- Checkbox: fill pops in (scale 0.4 to 1), the tick draws itself (stroke offset), one ring pings
  outward, and the label strikethrough draws left to right while the text dims. Unchecking reverses it.
- Animate `transform` and `opacity` only. Never block input on an animation.
- Reduce Motion: no springs, no tilt; use a 100ms crossfade.

## 10. Iconography

Lucide, 16px in lists, 14px in dense meta, stroke 1.5, `currentColor`. Icon-only buttons
always have a tooltip and an accessible label.

**App icon:** a lapwing (black and white, one clay-orange crest feather) on a Paper tile, on the macOS icon grid
(`apps/desktop/branding/`, D-051). **Menu bar icon:** the same bird, bold and without legs, as a black silhouette with transparency (a template
image), 44 px, so macOS colors it for light and dark bars and it stays readable at 18 pt.

**Settings and setup (D-153).** Settings starts with its sections, without a large header. Settings that belong together stand
under a small heading (`SettingsGroup`), each a row with a switch (`SwitchRow`) or a choice (`ChoiceRow`). Setup opens with the
lapwing on its black tile and "Welcome to Pewit". A heading that takes the focus only to be read out shows no ring.

## 11. Copy and voice

- Short, plain, friendly. Verb first: "Add todo", "Copy text", "Remind me".
- No jargon for non-developers: "Space" not "context".
- Errors say what happened and what to do, with a button when possible:
  "Can't read the screen. Allow Screen Recording in System Settings."
- EN and ID ship together; keep strings short enough for both.

## 12. Accessibility checklist

Keyboard path for every action; visible 2px focus ring (around the whole box for a text field drawn as a box, never around the bare input inside it: use the `field` class, which draws it over the box's border so a list edge never cuts it; a full-width row button uses `ring-inset`). Esc closes the view that is open (search, an editor, a selection) before it ever hides the panel (`useEscapeLayer`); VoiceOver labels and roles; AA contrast
in both themes (pills included); hit target at least 24px; honors Reduce Motion and
Increase Contrast (switch to `line.strong` borders and `ink.primary` for secondary text).
