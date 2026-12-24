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

Anti-patterns: gradients on UI chrome, heavy shadows, emoji as UI, skeleton shimmer, modal
dialogs for simple actions, more than one accent per view, serif for dense list text.

## 2. Themes and surfaces

| Surface                      | Theme                     | Notes                                                |
| ---------------------------- | ------------------------- | ---------------------------------------------------- |
| Notch panel                  | Paper or Ink (user theme) | Black strip (`bg.notch`) on top; body uses the theme |
| Sticky panel                 | Paper or Ink              | Opaque (no vibrancy needed); native window shadow    |
| Editor, Settings, Onboarding | Paper or Ink              | Opaque                                               |

`prefers-reduced-transparency` needs no special case because nothing is translucent by default.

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

## 6. Notch panel anatomy

```
        tabs (left flank)  [ hardware notch ]  space pill + scan (right flank)   <- black strip, 40px
  ┌───────────────────────────────────────────────────────────────┐
  │ Today (serif italic)                         Mon 14 Dec | 3 left│            <- paper body
  │ [ ] Review intern PR: checkout form          [4:00 PM]          │
  │ ...                                                             │
  │ [ + Add a todo ...                                          ↵ ] │
  └───────────────────────────────────────────────────────────────┘
```

- **Concave top corners ("ears")**: where the body meets the top edge of the screen it flares
  outward with a 14 pt inverse radius, so the black flows into the menu bar instead of ending in
  a hard square edge. Peek and expanded frames are 28 pt wider than the body for the ears; the
  collapsed frame has none, so it never covers menu bar items. Bottom corners are convex (14, 16,
  22 pt for collapsed, peek, expanded).
- The Space pill lives on the left flank of the black strip, search, scan and Settings on the right flank. The
  200px middle stays empty (hardware notch). The tabs moved out of the strip into the floating dock under the
  panel (Phase 16C, D-100; before that they were on the left flank, D-077). The notch panel is always Ink, in both
  themes: its page forces the Ink theme, and the body is `bg.notch` (black) with `raised` fields on it.
- The window is 90 pt taller than the black body: the dock (a capsule of tabs, 48 pt, and a round clay "+" for a new
  todo, 30 pt above the window's bottom, so its shadow fades out inside the window) hangs in that transparent space, outside the shape, and rises in with the
  content (`revealDelayMs(2)`). While a todo is overdue a soft clay glow (`.island-glow`) sits between the body and the
  dock; it never shows when the panel is closed.
- **Closed pill (D-107):** while something urgent waits (an agent request, a reminder within the hour, an overdue
  todo) and "Show status in the closed notch" is on, the closed notch rests 44 pt wider on each side (plus the ears),
  as tall as the notch: a clay dot on the left, a count on the right (9+ above nine). It is the plain notch when
  nothing is urgent. The dot pulses only without Reduce Motion. Hover opens the peek and returns to the pill. The button
  is named for VoiceOver ("Open Pewit: 3 need you").
- **Hover (D-109):** the peek opens after the pointer rests on the notch for "Open the peek after" (0.1 s by default)
  and closes "Close the peek after" (0.25 s) after it leaves; Settings offers 0.1, 0.25, 0.5 and 1 s as a segmented
  row. While a full-screen app is in front the closed notch does not answer hover, and the app's menu bar shows instead.
- Collapsed = hardware notch size. Peek (hover) = 400 wide, 40 tall: count on the left,
  next reminder on the right. Reminder due = clay dot and "Due now", soft clay glow.
- Expanded height up to 440. Quick-input bar always focused on open.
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

**Note colours (D-069):** a coloured note's card is its Space tint (`pill.<name>.bg`) over `bg.card`,
with the usual border and `ink` text. The note row's hover actions are the link button, the pin and a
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
16 pt icons: Bold, Italic, Strikethrough, Code, Link · Text style, Quote. A style that is on shows `bg.sunken`
and `ink`. Text style swaps the row for ‹ Back, Text, H1, H2, H3; Link swaps it for a 192 pt address field with
Apply (and Remove on a link). It fades in over 120 ms (nothing with Reduce Motion) and never shows while typing.

**Top toolbar (D-099):** groups split by a 1 pt `line` rule: Text style (a menu showing the current style's icon) ·
Bold, Italic, Strikethrough, Code · Link · three lists · Quote, Code block, Divider · Table. Pressed buttons show
`bg.sunken` and `ink`. When it does not fit, groups fold from the end into "⋯ More formatting"; the text style and
bold to code always show.

**`/` menu (D-099):** a 240 pt list under the `/` (over it when there is no room), the floating bar's surface, one
row per block with its icon, name and keys in mono `ink-3`; the active row is `bg.sunken`. "No matches" in `ink-3`.

**Tables (D-099):** the size picker is an 8×8 grid of 16 pt cells (2 pt apart) on the floating bar's surface, under
the button or the `/`; the chosen cells are `clay-soft` with a `clay-text` border, the others `bg.sunken` with a
`line` border, and the size shows under it in mono `ink-2` ("4 × 3"). The table bar uses the floating bar's look,
6 pt above the table (below the cursor line when the top is out of view): rows above and below, columns left and
right · align left, centre, right (the column's one pressed) · delete row, delete column, delete table.

**Popped note (D-071):** a small window (300×320 to start, 220×180 to 640×800) in the note's colour
over `bg.card`; a 36 pt title row (drag area, the traffic lights over its first 76 pt) with the title
in 13px semibold (text sized to its content, at most 60% of the row, `bg.sunken` on hover; a click makes it a
field, a press that moves drags the window), a mono `ink-3` save state, the pin (`clay` when on) and "⋯"; the text in the
editor's compact look with 16 pt side padding; the toolbar at the foot. In the panel a popped note's
row shows a small `ink-3` pop-out mark.

**Steps (D-068):** in the todo editor under the notes: a mono `ink-2` heading "Steps · 2/3", one
row a step (a `⠿` drag handle in `ink-3`, Checkbox, an inline field struck through when ticked, and
on hover "make it a task" → and delete ✕), then a quiet "Add a step" field indented to the titles.
"Make all steps tasks" is a small text button at the heading's end. On the row, "2/3" is a mono
11 px label after the due pill (`clay-text` when all are ticked). "Complete it too?" uses the undo
toast's look.

**Island (D-073):** the notch grows into a black pill (always black, like the notch, in both themes):
at least as wide as the peek strip, with one 52 pt row under the notch and a 20 px bottom radius. The row
has a 28 px round icon (clay with white for alerts, `white/10` for a copy), the title in semibold
`white/95`, a line of detail in `white/60`, and for a reminder two small pills: "10 min" (`white/10`) and
"Done" (clay). It grows with `motion.island`; the words fade in 80 ms after it. Reduce Motion: no growth,
a 100 ms crossfade. Without the notch panel, the same shape is drawn natively (system font, SF Symbols).

**Island shell (Phases 16 to 18, D-100).** Sizes are starting points, set against the mockups and tuned by eye.
On the notch it is always Ink (black); the floating pill (no notch) and the sticky panel follow the theme.

- **Closed pill:** the notch's own height. With nothing to say it is just the notch. When something needs the
  person it widens (content-aware, never wider than 320 pt, never past the menu bar's free space) to hold one line of
  12 px status in `white/90`, a 16 pt round count badge (clay, white digits) and a 6 pt state dot. States:
  _waiting_ (clay dot, count), _working_ (a three-bar mark, 2 pt bars, only while an agent works), _error_ (`danger`
  dot), _music_ (a four-bar mark, only while playing). One state at a time, the most urgent. The pill is a button;
  its name is the status line.
- **Open island:** the panel's width; its height follows the tab (at least 120 pt, at most the screen minus the menu bar
  and 24 pt), 22 pt bottom radius, shape by `clip-path` as today. Header: the Space chip (a `white/10` capsule, 12 px)
  and the search, scan and Settings buttons.
- **Dock capsule:** at the foot of the island, 36 pt high, a `white/8` capsule 8 pt from the edges. Icons are 28 pt
  targets; the active tab is a `white/14` capsule that grows to show its label (13 px semibold) with `motion.micro`.
  Arrow keys move, Enter opens; the focus ring is `clay`.
- **Glow:** a 24 pt soft gradient of `clay` along the bottom edge inside the clip, 35% to 85% opacity, `.island-glow`.
  Only while something waits and the island is open.
- **Now list (Home):** rows 44 pt high: a 28 pt round icon (clay for something that waits, `white/10` for the
  rest), the title (13 px semibold `white/95`), a line of detail (12 px `white/60`), and one action as a 24 pt pill on the
  right. At most four rows, then "N more". Rows come in with `.island-rise`, 35 ms apart.
- **Cards:** `white/6`, 14 pt radius, 12 pt padding; a mono 11 px `white/50` heading in capitals, one number or line of
  content, one action. One row of four under the Now list (next reminder, today, notes, docs) at the foot of Home (D-114).
- **Empty and quiet:** "Nothing needs you" in `white/60` with one small action ("Add a todo"); no illustration.

**Repeat (D-072):** a "Repeat" row in the todo editor above the reminder: a select (Does not repeat,
Every week, Every month, On chosen dates), then the weekday buttons (the reminder's), a days field, or
a month calendar: 24 px round days, chosen ones `clay` with white text, today `clay-text`, past days at
30 % and not reachable, chevron buttons around the month name, a mono "N dates chosen". An "Ends" select
follows (never, on a date, after N times). On the row, a repeat mark with "2/3" in mono 11 px `ink-3`
after the steps chip (the mark alone when the repeat has no end). The scope question replaces the editor's
buttons: the question in `ink-2`, then "This one" and "This and the next ones" (primary, focused).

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
show a small inline spinner. No skeleton shimmer.

**Music (D-143):** three looks (Aura, Sticker, Tape) share the title lettering: `font-serif` italic 600 with a hard offset
shadow in the album's light colour. `--music-a`, `-b`, `-c` come from the artwork (or the name); `c` always carries
`--music-ink` at a contrast of 7. Everything else is a `--music-*` token, the same in both themes, as the notch is always
black. Its loops are slow, move whole layers, and stop when the music does. `--music-enter` (600ms) is for the album's one
entrance only.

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

| Token                  | Value                                   | Use                                                          |
| ---------------------- | --------------------------------------- | ------------------------------------------------------------ |
| `motion.shape.grow`    | 340ms `cubic-bezier(0.34,1.22,0.64,1)`  | The island gets bigger (overshoot at most 12 pt)             |
| `motion.shape.shrink`  | 240ms `cubic-bezier(0.32,0.72,0,1)`     | The island gets smaller, no bounce                           |
| `motion.content.in`    | 360ms `cubic-bezier(0.22,1,0.36,1)`     | A row or card comes in (`.island-rise`)                      |
| `motion.content.out`   | 140ms ease-out                          | Content leaves before the swap, ears fade                    |
| `motion.reveal.*`      | fade 180, move 260, blur 200; leave 110 | Content of the open panel: `revealTransition()`              |
| `motion.content.delay` | 110ms, then 30ms per item (`stagger`)   | Content starts after the shape has begun                     |
| `motion.micro`         | 180ms `cubic-bezier(0.4,0,0.2,1)`       | Colour, background, a small nudge                            |
| `motion.status`        | 2400ms ease-in-out, looping             | The bottom glow, only while something waits (`.island-glow`) |

Limits: nothing moves while idle; only `transform`, `opacity` and `clip-path` (and a short blur on reveal)
animate; no single motion is longer than 450 ms, and a second one starts after the first is at 80%; the glow is
the only loop the island may have, on one element, only while the island is open and something waits.
Reduce Motion: the shape does not grow, content cross-fades in 100 ms, the glow is still.

The lapwing (D-125, D-126, D-127) is the one exception to "nothing moves while idle" and to the 450 ms limit: a
22 pt SVG facing the person in the pill's left slot (`features/mascot/Lapwing.tsx`), drawn with its own colour tokens
so it reads on the black notch in both themes, and moved only by CSS keyframes and transitions on `transform` and
`opacity`. A test keeps `MOMENT_MS` in `mood.ts` equal to these tokens.

| Token                                          | Value                                 | Use                                                          |
| ---------------------------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| `mascot-back` / `mascot-sheen`                 | `#565d6e` / `#5d7262`                 | Back and the green sheen on the wings                        |
| `mascot-belly` / `mascot-eye` / `mascot-light` | `#f5efe3` / `#0b0b0b` / `#ffffff`     | Cream face and belly, the eyes and their light               |
| `mascot-drop`                                  | `#8ec5ff`                             | The sweat drop near the 5 h limit                            |
| beak, feet, agent mark, dots                   | `accent-fill` (clay)                  |                                                              |
| `mascot-blink` / `-glance` / `-crest`          | 400 / 1800 / 700 ms                   | Small idle moments (every 30 to 90 s on Calm)                |
| `mascot-preen` / `-fluff`                      | 1400 / 1200 ms                        | Big idle moments                                             |
| `mascot-peck` / `-shake`                       | 520 / 420 ms                          | On a trip: one peck, settling the feathers                   |
| `mascot-hop` / `-perk` / `-stretch` / `-look`  | 700 / 900 / 1600 / 1200 ms            | Done, an agent starts, waking, something needs you           |
| `mascot-loop-peck` / `-peck-slow` / `-nod`     | 900 / 4000 / 2400 ms, looping         | An agent works (slower after 10 min); something waits        |
| `mascot-step`                                  | 240 ms, looping while it runs         | The waddle and the steps on a trip                           |
| `mascot-ease-dash` / `-dive` / `-stand`        | eased run / run that speeds up / none | How the bird moves along the pill                            |
| `mascot-ping` / `-dots` / `-burst`             | 900 / 1100 / 800 ms                   | The agent mark's ping, the working dots, the check           |
| `mascot-cloud-work-1..3`                       | `#d97757` / `#5d7262` / `#e6a77a`     | The pill's clouds while an agent works (D-128)               |
| `mascot-cloud-attention-1..3`                  | `#f0a35e` / `#d97757` / `#f0a35e`     | The clouds while something needs you, half the speed         |
| `mascot-cloud-night-1..3`                      | `#3b5bdb` / `#5d7262` / `#8ec5ff`     | The work's clouds at night                                   |
| `mascot-done` / `mascot-cloud-strength`        | `#6fcf97` / 0.55                      | The sheen when done; how strong the field is                 |
| `mascot-line` / `-line-slow` / `-ring`         | 1800 / 3600 / 2400 ms, looping        | Home's running line (slow and amber while waiting), its ring |
| Home cards: ring, segments, bars               | `success`/amber/clay by level; clay   | 5 h limit ring, todos of the day, a week of tokens (D-131)   |
| `mascot-cloud` / `mascot-sheen-sweep`          | 9000 ms (x1, 1.3, 1.6) / 1400 ms once | Cloud drift; the sheen                                       |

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
