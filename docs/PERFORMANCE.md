# Performance

Measured numbers against the budget in `docs/PRODUCT.md`. Re-measure after any change that touches
startup, panels, lists or windows, and compare with the table below.

Memory is the footprint (`footprint -p <pid>`) summed over Pewit and its WebKit helpers, not RSS (D-015).

## Phase 22 against beta.21, 2027-01-01 (22K)

Debug bundles, first-run setup done, an empty home folder, the same data folder made by beta.21 and filled with 500 todos, 200 notes, 500 findings
with a picture each and one agent, sharing off, `scripts/measure-cpu.sh` over 12 s, in turns:

|              | beta.21            | Phase 22           |
| ------------ | ------------------ | ------------------ |
| CPU at rest  | 0.25% and 0.50%    | 0.25% and 0.33%    |
| Memory       | 107.7 and 105.4 MB | 107.5 and 106.8 MB |
| Debug bundle | 98 MB              | 105 MB             |

- **Memory is over the budget of 100 MB with this much data, in both.** Phase 22 adds nothing to it (KI-075).
- **The page alone** in Playwright's WebKit, the middle of five, two rounds:

| Case                                | beta.21        | Phase 22       |
| ----------------------------------- | -------------- | -------------- |
| A tab with 5 todos                  | 169 and 143 ms | 170 and 171 ms |
| A tab with 500 todos                | 188 and 179 ms | 198 and 203 ms |
| The card with a picture of 2,560 px | 219 and 219 ms | 241 and 241 ms |
| The viewer with three of them       | -              | 197 ms         |

- About 20 ms are in every case of Phase 22, also with 5 todos, so they do not come from the list or the card. The test page loads more parts than
  that of beta.21, which is the likely cause and was not proven.
- Scrolling through 500 todos: 16.7 ms a frame in both, the slowest 27 to 34 ms.
- **The update** (migrations 26 to 32): every row of 18 tables and all 1,500 picture files are the same, with a backup first. An agent with three
  tools on still has those three. Asked over the real helper, the list of findings, the list of reminders and marking a todo as done were refused.

Not measured: memory after the viewer or a recording closed (needs a person, `TESTING.md`), a release build, the 5,000 todos of KI-045.

## Copies of a finding's pictures (2026-12-31, 22C, release build)

`cargo test --release --lib picture_cost -- --ignored --nocapture`, the middle of five, all of 5120×2880. The screens are made up: one full of 12 px text, one with a photo of 2400×1600 in it.

| Picture      | beta.21 (1,600 px)  | Now                          | Times |
| ------------ | ------------------- | ---------------------------- | ----- |
| Text         | 94 ms, PNG 667 KB   | 121 ms, 2,560 px JPEG 861 KB | 1.28  |
| With a photo | 122 ms, JPEG 476 KB | 127 ms, 2,560 px JPEG 822 KB | 1.04  |
| Noise        | 170 ms, JPEG 255 KB | 195 ms, 2,560 px JPEG 582 KB | 1.14  |

- The budget was 1.5 times. Trying every PNG would have been 1.9 to 2.6 times.
- **A link with 50 findings** of such screens: about 42 MB, before 23 to 33 MB. One of ordinary windows changes less, since a picture that is smaller than 1,600 px is the same as before.
- **The page:** its findings script went from 13.7 to 16.1 KB and the style sheet from 7.6 to 8.2 KB (gzip). Both budgets were raised for it (17 and 8.5 KB).

## Phase 21 against beta.20, 2026-12-30 (21L)

Debug bundles, first-run setup done, an empty home folder, the same data folder made by beta.20 and filled with 500 made-up findings that each
have a picture, `scripts/measure-cpu.sh` over 12 s, in turns:

|              | beta.20 | Phase 21        |
| ------------ | ------- | --------------- |
| CPU at rest  | 0.25%   | 0.17% and 0.17% |
| Memory       | 91 MB   | 105 and 92 MB   |
| Debug bundle | 93.3 MB | 96.9 MB         |

- The very first run, of beta.20, measured 12.5% and 299 MB. It did not come back; as in D-148 the first launch of a new state is the likely
  cause, which was not proven. The 105 MB is the first run of Phase 21 on that data, with the migration; it is over the 100 MB budget, the next one is not.
- With the setup window open, over 15 s: 134 MB for beta.20 and 133 MB for Phase 21.
- **A tab with 505 findings** in Playwright's WebKit: ready in 122 ms (118 ms with 5), 16.9 ms a frame while scrolling, the slowest 40 ms.
- **The update:** 500 findings and their pictures, and a link with 440 of them and their answers, came through the migrations whole, with a backup first.

Not measured: how fast the card opens, the panel with a full tab in the app, a release build.

## Phase 20 against beta.18, 2026-12-27 (20G)

Debug bundles, a new data folder (so the setup window is open in both), an empty home folder, everything new off but the glass, `scripts/measure-cpu.sh` over 12 s, in turns:

|              | beta.18         | Phase 20        |
| ------------ | --------------- | --------------- |
| CPU at rest  | 0.33% and 0.42% | 0.25% and 0.25% |
| Memory       | 129 and 129 MB  | 130 and 130 MB  |
| Debug bundle | 90.8 MB         | 93.3 MB         |

Not measured: how fast the panel opens, the glass while open in the app, the memory after the mirror closed, a release build.

## The notch in ticks, 2026-12-24 (D-148)

**At rest**, a debug bundle, as installed, an empty home folder, `scripts/measure-cpu.sh` over 11 to 21 s: **0.1 to 0.3% CPU and 85
to 87 MB** in three runs (18F: 0.4% and 84 MB). A first run right after the build measured 10.9% and 207 MB. It did not come
back; the likely cause is the first launch of a new bundle, which was not proven.

**The page alone** in Playwright's WebKit with made-up data, over 5 s. The numbers are for comparing with each other: they include the
browser's own processes and are not the budget's.

| Case            | CPU  |     | Case                | CPU         |
| --------------- | ---- | --- | ------------------- | ----------- |
| Home, open      | 4.0% |     | Aura: tab / pill    | 6.6% / 1.2% |
| Code, open      | 1.4% |     | Sticker: tab / pill | 3.4% / 0.4% |
| A running timer | 1.2% |     | Tape: tab / pill    | 4.6% / 0.4% |

Not measured: music and a working agent in the real app, a release build, battery.

## Every module of Phase 18, 2026-12-23 (18F)

A debug bundle, Apple M1, the notch window only, first-run setup done, an empty home folder (no agent logs), a silent test
player for music, `scripts/measure-cpu.sh` with a window of 11 to 16 s after 25 s of start-up. One run per case, so read the
CPU as "about". Budget: idle CPU about 0%, footprint <= 100 MB.

| Case                                     | CPU  | Footprint at rest | Peak seen |
| ---------------------------------------- | ---- | ----------------- | --------- |
| Every module off, bird Off               | 0.2% | 79 MB             | -         |
| As installed (bird Calm)                 | 0.4% | 84 MB             | 141 MB    |
| Timer running                            | 0.3% | 83 to 88 MB       | 92 MB     |
| Music, Aura                              | 1.7% | 95 MB             | 149 MB    |
| Music, Tape                              | 1.3% | 85 to 88 MB       | -         |
| Aura, timer, Agent usage and bird Lively | 1.7% | 91 to 92 MB       | -         |

- **At rest every case is within 100 MB.** The peaks are WebKit's 66 MB buffer (KI-056), taken for about two seconds when the
  bird moves or Aura redraws. In another 30 s as installed, read once a second, the graphics process stayed at 11 to 13 MB.
- Music's helper (`sh` and `perl`) is not in these footprints: 7 MB more, so everything on is about 99 MB. It is gone after
  Pewit quits. With every module off Pewit starts no process of its own.
- Not measured: Next up (it needs the calendar permission), a real history of agent logs with everything on, a release build.
- A measurement needs preferences with a version, `{"version":1,"onboarded":true}`. Without it they are not read, the setup
  window opens and adds about 40 MB.

## Music in the closed notch, 2026-12-23 (Phase 18E, D-143)

A debug bundle, Apple M1, `scripts/measure-cpu.sh` over 15 s, a silent test player with artwork playing. The first-run window
was open too, so the footprints compare the looks and are not the budget's number.

| Case             | CPU         | Footprint | WebKit's graphics process |
| ---------------- | ----------- | --------- | ------------------------- |
| Music off        | 0.2%        | 142 MB    | -                         |
| Aura, playing    | 1.1 to 1.2% | 203 MB    | 85 MB (KI-056)            |
| Sticker, playing | 2.1%        | 150 MB    | 18 MB                     |
| Tape, playing    | 1.3%        | 144 MB    | 17 MB                     |

Aura first measured 7.0%: its drop changed its scale all the time. It now only turns. Not measured: battery, a release build.

**Graphics memory (18F, KI-056).** The footprint of WebKit's graphics process with a made-up track, a debug build, read once a
second for 10 s:

| Case                            | Redraw every 1 s | Every 5 s                  |
| ------------------------------- | ---------------- | -------------------------- |
| Aura, closed notch              | 85 MB            | 34 MB (18 MB, peaks of 73) |
| Aura, after the panel closed    | 84 to 86 MB      | 30 MB                      |
| Sticker, closed notch           | 17 MB            | 15 MB                      |
| Sticker, after the panel closed | 88 to 89 MB      | 15 MB                      |
| Paused                          | 17 to 18 MB      | -                          |

It is a buffer of WebKit's, not a leak. A layer of its own for the line, and a line without dashes, changed nothing.

## Agents on the island, 2026-12-20 (Phase 17F, D-125, D-135)

A debug bundle with the production page (`pnpm --filter desktop tauri build --debug --bundles app`), a temporary
`PEWIT_DATA_DIR` with the first-run setup done, Apple M1, measured with `scripts/measure-cpu.sh` (the change in CPU time
of Pewit and its WebKit helpers over the window, after 25 s of start-up). The notch window is the only web view. A debug
Rust binary is slower than the release one, so these numbers are an upper bound for the Rust side.

| Case                                                           | Budget      | Measured                                         | Result |
| -------------------------------------------------------------- | ----------- | ------------------------------------------------ | ------ |
| Idle CPU, bird Off, reader off                                 | about 0%    | 0.3 to 0.4%                                      | pass   |
| Idle CPU, bird Calm (the default), reader off                  | < 0.5% more | 0.4 to 0.8% (about +0.25)                        | pass   |
| Idle CPU, bird Calm, reader on, history already read           | -           | 0.65%                                            | -      |
| CPU while an agent works, bird pecking and dots waving         | < 2%        | 1.3% (1.4% over the last 20 s)                   | pass   |
| First read of the real history (130 logs, about 3.4 GB)        | background  | done in about 50 s, CPU peak 7.7%, then under 1% | pass   |
| SQLite after that first read                                   | -           | 5 MB                                             | -      |
| Footprint, idle, notch window only (bird Off, Calm, reader on) | <= 100 MB   | 69, 72, 72 MB                                    | pass   |
| Footprint during the first read (peak)                         | -           | 218 MB, back to 140 MB in 20 s                   | -      |

What the measurement found and fixed (D-135):

- **Idle, closed notch: 9 to 10% of a core** (before the fix). A pulsing dot inside a part of the notch that was hidden
  with `visibility: hidden` kept animating, and a looping animation makes WebKit paint and commit every frame even when
  nothing can be seen. With the bird on, that dot is not drawn, which is why Calm measured low and Off measured high.
  The hidden parts of the notch now carry `data-paused`, and one CSS rule pauses every animation inside them. Off went
  from 9.8% to 0.3%.
- **While an agent worked: 7.6% of a core** (before the fix). The pecking loop moved a part inside an SVG; WebKit does
  not composite that, so every frame repainted. The bird is now two HTML layers (body and head), each a small SVG, and
  the loops (peck, nod, waddle) move a whole layer with `transform`. It went from 7.6% to 1.3%, and the footprint from
  132 MB to 73 MB (the repaint layers were what cost the memory).
- A fresh data directory opens the first-run setup window, a second web view that adds about 50 MB. Set
  `preferences` to `{"version":1,"onboarded":true}` in the temporary database before measuring.

Not measured: a release build, VoiceOver, and a clean Mac's permission prompts (`TESTING.md`, 17F checklists).

## Editor, 2026-12-19 (Phase 15F, D-099)

`vite build` of the Phase 15 branch against `main` (9be9d3c), and a one-off vitest run in jsdom that opens a 5,000-line
doc (headings, styles, links, code, tables, tasks) in `MarkdownEditor` and types 200 characters in its middle. jsdom
has no layout, so these numbers only show the editor's own work; WebKit is checked by hand (`TESTING.md` 15A to 15E).

| Case                                   | Budget  | Measured              | Result |
| -------------------------------------- | ------- | --------------------- | ------ |
| `MarkdownEditor` chunk growth (raw)    | ≤ 40 kB | +36.1 kB (558.6 kB)   | pass   |
| `MarkdownEditor` chunk growth (gzip)   | ≤ 12 kB | +11.5 kB (193.4 kB)   | pass   |
| Main chunk growth (strings, prefs)     | -       | +4.9 kB, gzip +1.9 kB | -      |
| Open a 5,000-line doc (jsdom)          | -       | 45 ms                 | -      |
| One typed character, p50 / p95 (jsdom) | -       | 0.37 ms / 0.82 ms     | -      |

The editor is still its own chunk, loaded only when a note or doc is opened for editing; the panel does no new work
until then. The budget has 4 kB (raw) left: the next editor feature must measure again.

## Agent server idle, 2026-12-19 (Phase 14F, D-098)

`cargo test --lib budget_idle -- --ignored --nocapture --test-threads=1` (debug, Apple M1), whole test process from
`ps`. With AI access off no thread or socket exists, so the off case costs nothing.

| Case                                         | Budget      | Measured       | Result |
| -------------------------------------------- | ----------- | -------------- | ------ |
| CPU over 5 s idle, server off                | -           | 0 to 10 ms     | -      |
| CPU over 5 s idle, server on                 | same as off | 0 ms           | pass   |
| Memory added by starting the server          | < 1 MiB     | 560 to 576 KiB | pass   |
| Memory added after the first call, then idle | < 4 MiB     | 2.4 MiB        | pass   |

The first call adds its connection thread, the call's own thread and SQLite's page cache; these are RSS numbers,
so the footprint is lower (D-015).

## Beta.6, 2026-12-16 (Phase 10J, D-074)

Debug bundle with the production page (`pnpm tauri build --debug --bundles app`), a temp `PEWIT_DATA_DIR` seeded
with 5,000 todos and three notes, measured with `scripts/measure-memory.sh` after 25 s. Runs vary by about ±10 MB.

| Case                                    | Budget              | Before the fix         | After                     | Result          |
| --------------------------------------- | ------------------- | ---------------------- | ------------------------- | --------------- |
| Auto (one panel), no todos, idle        | <= 100 MB           | -                      | 61 MB                     | pass            |
| Auto (one panel), 5,000 todos, idle     | <= 100 MB           | about 1.2 GB per panel | 75 to 76 MB               | pass            |
| Both panels, no todos, idle             | <= 100 MB           | -                      | 98 to 103 MB              | at the limit    |
| Both panels, 5,000 todos, idle          | <= 100 MB           | 2,222 MB               | 124 to 143 MB             | breach (KI-045) |
| Both panels, 5,000 todos, one window    | <= 150 MB           | -                      | 162 to 165 MB             | breach (KI-045) |
| Three popped notes (Both, 5,000 todos)  | +25 MB each (D-071) | 2,577 MB               | 242 MB, about +46 MB each | breach (KI-044) |
| Load 5,000 todos (Rust, release)        | -                   | -                      | 2 ms                      | -               |
| Complete 5,000 and Undo (Rust, release) | -                   | failed (limit 1,000)   | about 28 ms               | -               |
| Sort or filter 5,000 (Vitest)           | < 100 ms            | -                      | under the limit           | pass            |

Where the 1.2 GB went: about 0.24 MB a row per panel, linear (1,000 todos: 571 MB). The row's hover actions were
about 120 KB of it, the rest of the row about 60 KB; plain `<li>` rows were 190 to 255 MB for 5,000. Fix: pages of
50 rows and actions made on first use (D-074). A web view's floor is about 32 MB, so each popped note window costs
more than D-071's 25 MB whatever it shows. Not measured here: the editor open, and 60 fps in WebKit (`TESTING.md` 10J).

## Release build, 2026-12-15 (step 8.3)

Mac: Apple silicon, macOS 26. Build: `pnpm build` (`Pewit.app`).

| Metric                        | Target    | Measured                                                      | Status              |
| ----------------------------- | --------- | ------------------------------------------------------------- | ------------------- |
| Cold start to first window    | < 1.0 s   | about 0.5 s (upper bound, includes the probe)                 | pass                |
| Shortcut to panel visible     | < 100 ms  | 15 / 18 / 26 ms (min / median / max), dev build, author's Mac | pass                |
| Idle CPU                      | ~0%       | 0.0% on Pewit and all helpers                                 | pass                |
| Memory, idle                  | <= 100 MB | about 100 MB, both panels alive (after D-045)                 | pass (at the limit) |
| Memory, one window open       | <= 150 MB | about 149 MB (Settings open, both panels)                     | pass (at the limit) |
| Installer size                | < 20 MB   | DMG 3.1 MB (`Pewit.app` 5.8 MB), unsigned                     | pass                |
| List with 5,000 todos, scroll | 60 fps    | median frame 16.7 ms, no jank (Chrome)                        | pass                |

### Memory breakdown

Before (D-045): the Settings window existed from start, 189 MB idle.

After, idle, notch and sticky panels alive:

| Process                | Footprint        |
| ---------------------- | ---------------- |
| pewit                  | 25 MB            |
| WebKit GPU             | 13 MB            |
| WebKit Networking      | 6 MB             |
| WebKit WebContent (x2) | 24 + 32 MB       |
| **Total**              | **about 100 MB** |

Opening Settings adds one WebContent process of about 49 MB (about 149 MB total); closing it gives
the memory back. Settings is made when it is opened (D-045). With one panel only, idle is about 70 MB.

## 5,000 todos (Chrome headless, release bundle, not WebKit)

| Rows  | Mount  | Toggle one todo (before cache) | Toggle (after cache) | Frame median |
| ----- | ------ | ------------------------------ | -------------------- | ------------ |
| 1,000 | 158 ms | 54 to 62 ms                    | 45 to 53 ms          | 16.7 ms      |
| 5,000 | 674 ms | n/a                            | n/a (mount 642 ms)   | 16.7 ms      |

- Scroll holds 60 fps at every size, so windowing the list is not needed for the budget.
- Cost is in React work, not scroll: mount of 5,000 rows is about 0.65 s and one toggle at 1,000
  rows is about 50 ms. Caching the `Intl` formatters in `features/todos/due.ts` cut the toggle by
  about 15%. Next candidate: render cost per `TodoRow` (memoize rows, or window the list).
- Caveat: Chrome is not WebKit inside Tauri. Re-run in the app before calling this final.

## Findings (2026-12-26, debug builds, Phase 19)

| What                                                             | Result                                     |
| ---------------------------------------------------------------- | ------------------------------------------ |
| Card ready to type in, after a selection of 1.2 s                | 54 to 56 ms (420 to 470 ms if made after)  |
| The same after 0.6 s, and after 0.1 s or less                    | 120 ms, and 420 to 620 ms                  |
| Marks drawn into the copies, 1200×800 and 5120×2880              | 42 ms and 167 ms                           |
| Tab with 500 findings with pictures (WebKit, development server) | opens in 48 ms; frame median 17, p95 18 ms |
| Memory of the app process after 6 cards                          | 173 MB to 199 MB; no window left           |

A selection quicker than about half a second still waits for the web view. The memory is of a debug build, app process only: measure a release build before the release.

## How to measure

- CPU and memory over a window: `scripts/measure-cpu.sh <Pewit.app> <data dir> <seconds> [every N s]` (see the header of the
  script; `FAKE_HOME` simulates a working agent without touching your own logs).
- Memory: `footprint -p <pid>` for `pewit` and each `com.apple.WebKit.*` helper of this app; sum them.
- CPU: `ps -o %cpu= -p <pids>` after 10 s idle.
- Start: `open -n Pewit.app`, poll until the first window exists.
- List: a throwaway page that mounts N `TodoRow`s, toggles one, and records `requestAnimationFrame` deltas while scrolling.
