# The island hub (Phases 16 to 18)

Status: planned (2026-12-19). Direction: D-100. Tasks: `IMPLEMENTATION_PLAN.md`, Phases 16 to 18. Cards: R-022 to
R-029 in `ROADMAP.md`.

Pewit already has a notch panel and an island (D-073). This document is the reference assessment and the design rules
for making that island the front door of Pewit: a calm, animated surface that shows what needs you first, and small
optional modules (AI usage, clipboard, screenshots, files, timers, maybe music).

## Licensing: ideas, not code

Vorssaint, Atoll and DynamicNotch are **GPL-3.0**. Pewit is Apache-2.0. We learn what they do and how, and we write our
own code. Nothing is copied or translated from them, and nobody contributing to this repository should read a file of
theirs and then port it. Numbers and behaviours below are starting points to be tuned by eye, not specifications taken
from their code. NotchOne is closed source: only its site, release notes and public demo were looked at.

## What the references do (assessed 2026-12-19)

| Reference                                                   | What is worth learning                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **NotchOne** (closed, free + Pro, $2.99/mo or $21 lifetime) | The closed notch already says something ("needs you", a count, an activity icon). A **Home** with one ordered "Now" list on top and small cards below. Panel height follows the tab. A separate icon dock under the panel. A glow on the bottom edge when something waits. Agent rows with Allow and Deny, 5 h and 7 d usage rings, risk tags on commands. A floating pill without a notch. Users choose which features show and in what order.                                                  |
| **Vorssaint** (GPL, 39 k stars)                             | The island is one optional module of a modular app ("install only what you use"). Per-feature privacy text. AI usage read from local logs, incrementally, with only counts, model, time, session id, cost and folder name kept. Clipboard with retention, ignored apps and skipping of confidential items. Capture history with a size cap. A fixed-size window whose silhouette is animated, springs tuned per direction (grow with a little bounce, shrink without), hover delay as a setting. |
| **DynamicNotch** (GPL)                                      | Three sizes (compact, expanded, minimal), live activities plus short alerts, an event engine with priorities, swipe gestures, a floating capsule without a notch.                                                                                                                                                                                                                                                                                                                                |
| **Atoll** (GPL)                                             | Tabs for media, stats, timers and clipboard; hover parallax; lock-screen widgets (not for us).                                                                                                                                                                                                                                                                                                                                                                                                   |

Two facts shape the plan:

- **Now Playing is closed to ordinary apps** since macOS 15.4 (the system returns nothing unless the caller is signed
  by Apple). Vorssaint and Atoll work around it through a platform binary (`/usr/bin/perl`). That is a fragile use of a
  private API. The spike said go, with the risk accepted (D-142).
- **Plan limits come from the vendor's server.** Reading them means a network call, either by Pewit (forbidden by rule 1)
  or by starting the agent's own CLI. We show **consumption** from local logs against a limit the person sets.

## What Pewit has that the references lack

Todos, reminders, notes, docs and Spaces, plus an MCP server with in-app approvals (D-097). So the island's Home can rank
**everything that needs you**, not only agents, and AI usage can be tied to a Space.

## Rules

### Theme

- **On the notch:** always Ink (black). The notch is hardware; a light surface hanging from it looks broken.
- **Floating pill (no notch, external display) and the sticky panel:** follow the theme (Paper or Ink).
- Identity comes from type, the clay accent, layout and content, not from a different surface colour at the notch.

### Ticks (D-148)

Every quantity in the notch is a run of clock ticks; the lapwing marks now; colour is only for state. The parts are in
`components/ui/ticks` (`TickRow`, `TickDial`, `TickArc`, pure `geometry.ts` and `arc.ts`), the colours in `styles/ticks.css`. The rules and what a tick
means in each place are in `DESIGN.md`, section 6.

### Motion (tokens go to `DESIGN.md` and `tokens.css`)

Three motions only: **shape** (the island's silhouette), **content** (fade and a small rise), **status** (a glow).

| Token                 | Value (start; tune by eye)                            | Used for                        |
| --------------------- | ----------------------------------------------------- | ------------------------------- |
| `motion.shape.grow`   | spring, about 440 ms, small bounce, overshoot ≤ 12 pt | The island getting bigger       |
| `motion.shape.shrink` | about 300 ms, no bounce                               | The island getting smaller      |
| `motion.content.in`   | 300 to 450 ms, `cubic-bezier(0.22, 1, 0.36, 1)`       | New rows and cards              |
| `motion.content.out`  | 160 ms fade                                           | Content leaving before the swap |
| `motion.micro`        | 150 to 200 ms, `cubic-bezier(0.4, 0, 0.2, 1)`         | Colour, background, small moves |
| `motion.status`       | one slow glow, 1.5 to 3 s, only while something waits | The bottom-edge glow            |

Limits (a requirement, like the budget in `PRODUCT.md`):

1. **Nothing moves while idle**, except the mascot's short moments (D-125: one 1 to 2 s CSS animation every few minutes, then still). A looping animation exists only for a live state (an agent working, music playing), is
   one element, and stops when the island is closed or the Mac is locked. Idle CPU stays at about 0%.
2. **Only `transform`, `opacity` and `clip-path` animate.** The page is laid out once for the largest size and the visible
   shape is a `clip-path` (as `NotchPanel.tsx` does today). The window is never resized (D-108); a state only moves where it takes the pointer.
3. **Reduce Motion:** every shape and content motion becomes an instant change or a short cross-fade; no glow loop.
4. **No more than 450 ms** for any one motion; a second motion never starts before the first is at 80%. The lapwing's moments (0.4 to 1.6 s) and loops are
   the exception, with their own `--mascot-*` tokens (DESIGN.md section 9, D-126, D-127); so is a trip across the
   pill (under 7 s), made of short runs, and the bird in the start and finish message (D-129: one perk or hop, a short peck, a countdown line).
5. Values live in one place (tokens), not in components.

### Modules

A module is a tab or a card with an id, a title, an icon, a size and a loader. Rules:

- **Lazy:** the code and any watcher start when the module is first shown or enabled, and stop when it is turned off.
- **Off by default** for anything that reads outside Pewit's own data: AI usage, clipboard, screenshots, files, calendar.
- **Asks for its permission at first use**, never at launch (AGENTS rule 3). Adding a permission or a dependency is a
  question to the author first.
- **Its own line in `PRIVACY.md`:** what is read, what is kept, for how long, where, and how to delete it.
- **Settings:** which modules show and in what order (an `island` preference, saved like the others).
- **Memory budget:** a module may not add a web view. The notch page is the only web view the island uses (D-073).

### Home: "Now"

The day as a line of ticks with the bird at now and a pin for what has a time, one headline with the thing that needs the
person most, the other rows, and a dial for the agents' limits (D-148). Ranking is a pure function in Rust (`domain/now.rs`) so it
is testable: waiting agent requests first, then reminders due within the hour (or late), then a question about a prayer whose time ends soon (D-177), then a prayer from its reminder until it begins (D-171), then overdue (oldest first), then due today
(timed first); errors and finished things join later (D-103). A reminder in minutes outranks an old overdue todo, which
the first plan had the other way round, because a cut list must never hide it. While the person is in a focus (macOS Focus or a running timer), non-urgent items wait
and arrive as one summary.

## The notch on a Mac without one (D-112, D-137)

A Mac without a hardware notch shows the closed notch as a floating pill, or, if the person chose it in Settings → Notch,
as a virtual notch attached to the top edge (200 pt wide, as tall as the menu bar, with the ears of a notch). Both show the
line of ticks and the status line in the middle, since no camera housing hides it. A hardware notch shows neither.

## Timer (D-138)

The first module of Phase 18. The closed notch says the time in whole minutes (seconds only in the last minute); a count of
things waiting, and an agent just started or done, win over it. Home shows one line while a timer is on. Nothing ticks
while nothing shows it.

## Prayer times (D-169, D-171)

Off until a city is picked in Settings → Prayer times. Pins on the day line, a headline from the reminder until the prayer begins, a moon and the minutes in the pill for the last ten, and
messages for the prayers that were picked. "Prayed Asr yet?" (D-177) has Later, or Close when it would not ask again, and Done; it stays 15 seconds, and its detail may take two lines. A meeting over a prayer (D-178) names both, stays 8 seconds and opens Home, where the meeting has its Join. The rules are in `PRAYER_TIMES.md`.

When Ramadan begins (D-213) is asked once, with Next day and Yes, and stays 15 seconds. Unanswered it waits on Home above the day line, after the news of an update. Home then has a line under its headline with the time until imsak or Maghrib.

## The mirror (D-170, D-172)

A button in the top row, and "Check camera" beside Join while a meeting is on or about to start. It covers the tabs and the body, 16 by 9, until it is closed; the panel, search, Esc or a lock close it too, and opening
the panel again never starts it. Not a tab.

## Messages (D-140)

One design for every message: art per kind, title and detail, up to two buttons, and a ring around
the art that runs out (D-154). The art moves once. Ember when it needs the person, paper white when it only tells something (D-148).

## Updates (D-141)

The island tells of a version once; after that Home holds one line and the Settings button a dot. The card takes
Home's place, choosing any tab leaves it, and only its list scrolls. A download shows in the card and in the pill.

## Music (D-142, D-143)

Off until turned on in Settings → Music. The place in the track is ticks of two seconds in every look (D-148). It shows the system's current player, a browser included, in one of three looks
(Aura, Sticker, Tape) in the same four places: the pill, the message about a new track, the Music tab and a row on Home.
In the pill, what needs the person, a download and the timer come first. Nothing moves or ticks while the music is
paused or nobody sees it. If macOS closes the way in, only this module says so.

## Findings (D-155)

A tab from the first finding on, loaded when it is shown. After a finding is saved with the shortcut the island says "Saved in ..." with
Undo. The panel folds before a capture, so it is never in the picture. What developers fixed makes one message ("Budi fixed a finding", "The total is wrong, New checkout", 12 s, "Check"; D-194), counts
in the notch, and is a row per Space on Home after reminders (D-164). When a developer wrote something, the message says who and about which finding, never what, and
"Reply" leads there; Home has a row for it after the one to check, and the notch counts a finding once (D-187). A message that waited while the panel was open is dropped when nothing is left to do. The rest is in [`FINDINGS.md`](FINDINGS.md).

While the screen is recorded (D-214) the closed notch rests as the peek strip with a dot, `0:04 / 0:30` and Stop, and nothing else in it can be clicked. It says "Saving…" until the file is there.

## Not planned

Approve-in-place for agents (R-027: needs a security design for hooks), system monitor, window manager, uninstaller,
weather, lyrics and covers from the internet (rule 1), lock-screen widgets, Windows (R-029). (A mascot was here until D-125.)
