# Worklog

Dated record of what was done and decided, newest first. One entry per working session or
meaningful change. Decisions that others must follow also go in `DECISIONS.md` (with a D-number);
link to them here. Keep entries short and factual.

Entry format:

```


## 2026-12-20: Claude's and Codex's own marks (D-130)

- The agent mark in the pill (and the second line of Home's banner and short rows) is now Claude's or Codex's real
  mark, as inline paths in `AgentLogo.tsx` (Simple Icons, CC0, and LobeHub Icons, MIT); `TRADEMARKS.md` and `NOTICE`
  say the marks belong to Anthropic and OpenAI and only name the tool. An APX profile shows Claude's.

## 2027-01-01: Release 1.0.0-beta.22

- Phase 22, 22A to 22K. The author gave the word. The page went to production first, with every smoke test ok.
- The audit reported `minimatch` and `ws` on the day of the release, both only in development tools. `ws` is pinned in `pnpm-workspace.yaml` until miniflare asks for a mended one.
- Released before these were tried: most lists of phase 22 in `TESTING.md`, a real agent with the new tools, a live link opened before and after the update, a round of 10 findings with a tester and a developer, a Mac with a Touch Bar, VoiceOver. What they find goes into the next beta.

## 2027-01-01: Reviews, privacy page and budgets before beta.22 (22K, part 1)

- Two reviews of the code found no way for a private note, a secret or another Space to get out. Three findings, all mended with tests: when the screen was locked while an area was chosen, the count went on and the recording began with nobody looking; a recording in a hand-made import file could be damaged when it was read in; and a window was lit under the buttons of the chooser, where a click does not choose it.
- `PRIVACY.md` said nothing about secret text and private notes, and still said that nothing taken from the screen is kept. Both are right now. `SECURITY.md` has what an import may hold.
- Measured against beta.21: CPU and memory at rest are the same, the page opens about 20 ms later. Memory is over the budget with much data, in both (KI-075).
- An update from beta.21 with made-up data lost nothing, and the agent in it can write no more than before.
- The same with a copy of the author's own data, in a sandbox without a network and with agents, sharing, usage and the calendar off: every row, doc and picture was the same, but for one link that had ended 7 days before and was tidied up, as beta.21 does, and the prayer marks of the day before. The copy was deleted.
- Open, and for a person: the lists by hand, a live link opened before and after the update, the round with a tester and a developer. Then the page to production and the release, after the author's word.

## 2027-01-01: A quiet place for pictures on their way (D-217)

- The developer's page shows a still block of the right size with a ring until a picture is there, instead of the browser's broken sign. The large view and a recording have the ring too. A new test holds the pictures back and compares the size before and after, for five shapes in Chromium and WebKit.
- On dev since 2027-01-01, with the smoke test passed. Production follows before the next release of the app.

## 2027-01-01: Choosing what to record works like a screenshot (D-216)

- Drag anywhere or click a window; the outside goes dark; it records after three seconds, unless the area is changed. The dim stays while it records.
- The author tried it in the running app and approved it. The rest of "Recording (22J)" in `TESTING.md` is still open.

## 2027-01-01: 1 for a picture, 2 for a recording (D-215)

- After ⌃⌥B a hint low on the screen says that 2 records and 1 takes a picture. It goes with the first press of the mouse. The crosshair of macOS stays.
- A try outside the app came first: a panel over the crosshair, digits without a modifier, and ending the crosshair all work.
- Not tried yet: the keys while the crosshair is up. A script may not press keys without Accessibility. It is the first item of the list in `TESTING.md`.

## 2027-01-01: A screen recording in a finding (22J, D-214)

- Record an area for up to 30 s without sound, stop in the notch or beside the area, play and cut it on the card, and send it in a link in encrypted parts. Its first frame is an ordinary picture. Migration `0032`; one new dependency, approved before (`objc2-screen-capture-kit`); no new permission or request.
- An independent review found eleven things, none critical. Ten are mended: a Pewit window that opened meanwhile was in the recording; a stop while macOS was still starting was lost; a link that plays the old recording was not told about on Esc; a cover drawn during the cut was lost; the keyboard had no place after some buttons; and five smaller ones. The eleventh is mended for new findings and stays as KI-074 for saved ones.
- **Not tried yet: a real recording.** It needs the permission and a person. No automated test records a screen or ends Pewit while it does. The list "Recording" in `TESTING.md` has both.
- All checks pass, also the tests in WebKit and Chromium of the app and the page.
- The page changed: it is on dev since 2027-01-01, with the smoke test passed, and goes to production before the next release of the app. An old page shows the first frame. Next: 22K, hardening and release.

## 2026-12-31: Ramadan and Jumat (22I, D-213)

- The tab and Home count down to imsak and to Maghrib in Ramadan, after one question about its first day. Two reminders, off at first. On Fridays Dzuhur is Jumat everywhere, with a switch. No migration, dependency, permission or request.
- The exit criterion passes: a false clock goes from two days before Ramadan to two days after in both languages, and every message is right and comes once.
- The calendar of macOS gives 29 days for 2027, as Muhammadiyah does: the last day of fasting is 8 March. The 9 March of the plan is what Kemenag expects. The author chose to follow macOS; the last day can be moved in Settings.
- An independent review found four small things, all mended: an unanswered question kept the news of an update off Home for weeks; another first day took away a last day the person had chosen; Settings that stayed open over midnight did not show the question; and the calendar of macOS was asked on a thread that never frees what it makes.
- Left as it is: KI-073.
- Not tried yet: the list "Ramadan and Jumat" in `TESTING.md`, and the author has yet to read the words. Next: 22J, a screen recording in a finding.

## 2026-12-31: Findings for agents (22H, D-212)

- Five more tools (35): an agent reads findings with their messages and pictures, marks one as ready to check and answers a developer. Three switches, all off. Only the person closes a finding. Migrations `0030` and `0031`; no new dependency, permission or request.
- An answer has the agent's name on the page and in the app, is limited to 10 an hour, and can be taken back only until it is on its way. The log says "Sent" after that.
- An independent review found four things, all mended with tests: after a restored backup, Undo took back a reply that had been sent; an agent could see a picture before its cover was saved, in two ways; and a reply to a link that waits for "Update link" was called sent. Left as it is: when a finding is gone for good, a reply that never left is "Sent" in the log.
- The page changed ("Replied, with APX"): it goes to dev and production before the next release of the app. An old page says "Replied".
- Not tried yet: the list "Findings for agents" in `TESTING.md` with a real agent. Next: 22I, Ramadan and Jumat.

## 2026-12-31: AI access, round two (22G, D-211)

- Thirty tools instead of twenty: agents read whole notes, a todo with its note and steps, the docs as a list, and reminders with a switch; they change steps, reopen, move, and move or finish reminders, all off at first and with Undo. A link to a list of todos shows their titles before it is approved. Migration `0029`; no new dependency, permission or request.
- Settings has the switches in groups and says once that agents of before read more. Notes past 2,000 characters are fixed (KI-070).
- Found on the way: a reminder an agent made or moved could ring up to five minutes late, because nothing woke the scheduler. Fixed; there is no automated test for it, it is on the list by hand.
- The author tried the real question of macOS for a secret (22F): it works.
- An independent review found five things, all mended with tests. Two were serious, both through a todo that repeats: an agent could pull a repeat out of a Space it does not see, and opening an old occurrence deleted the present one with its steps. Also: Undo of a reminder did nothing while its todo was done, a very full todo did not fit in an answer, and the request for a list did not say that dates and stars are shown.
- Not tried yet: the list "AI access, round two" in `TESTING.md` with a real agent. Next: 22H, findings for agents.

## 2026-12-31: Secrets sealed, and Touch ID (22F, D-210)

- Secret text is encrypted with a key of the Secure Enclave, and macOS asks before one is shown or copied. A switch in Settings, on at first. Exports have secrets only with a password. Migration `0028`; no new dependency, permission or entitlement.
- Differs from the plan: a key per value, and the answer to macOS is kept instead of a key.
- Found on the way: the enclave refuses everything while the screen is locked (-25308), so the sealing of old values is tried again each hour.
- Two reviews of this part alone. No path that loses or leaks a value; 13 smaller findings, all mended. The main ones: an export could not open secrets that had come closed to a new Mac, because their notes were there already (it does now); a password typed in the field was lost when it could not be stored; the news that the screen locked could arrive late while another app was in front; a value answered for just as the screen locked was still given out; turning the question off with no secret there did not ask.
- Ten builds of a small test program, each with another signature, opened the same sealed secret, and saw that the key that asks is still usable. All 142 WebKit tests pass.
- Not tried yet: a built app (`TESTING.md`).

## 2026-12-31: Secret text in notes (second half of 22E, D-200, D-209)

- Select a password and press ⇧⌘H: it stands in its line as dots with Show and Copy. Migration `0027`; the value is in a table of its own and leaves the text, the search, the undo and the log of agents. Pewit offers it once when a closed note looks like it holds one.
- The marker test of the exit criterion passes: every agent tool, a link, a doc, search, Trash, exports and the files on disk.
- Found on the way: the first design kept the "Undo" of a note, which would have written the password back. It is let go of now, with a test.
- Not tried in a built app yet: the clipboard, a clipboard manager, the lock of the screen (`TESTING.md`). Next: 22F, encryption and Touch ID.

## 2026-12-31: Private notes (first half of 22E, D-199, D-208)

- "Make private" in the menu of a note, in the open note and in its own window. Agents, links and docs do not get it; a link is removed first, or the note stays as it was and says why.
- `services/note_outlet.rs` holds the rule. Its tests ask every agent tool for a marker word, and fail when a new file starts to read notes. Migration `0026`, export version 4.
- Not tried in a built app yet (`TESTING.md`).

## 2026-12-31: A todo with room (22D, D-198, D-207)

- A todo opens on the whole panel, from the list, Home, a search and a reminder, and saves by itself. `TodoEditor.tsx` is gone; every row of it is a case in `TodoView.test.tsx`, done with the keyboard alone.
- Undo is `todos_snapshot` and `todos_restore_edit`, one transaction. `todos_update_series` is one too now.
- Found by the tests: a deleted step came back empty after Undo, and a step that could not be saved was lost on closing. Both are mended.
- Rust, vitest, clippy, types and lint pass, and all 132 WebKit tests. On a locked Mac WebKit puts clicks in the wrong place and every test that clicks fails, so run them with the Mac unlocked.
- Not tried in a built app yet (`TESTING.md`).

## 2026-12-31: Drawing in the viewer (22C, D-206)

- The tools of the card work in the large view when it is opened from a card. They are one piece now: `useMarking`, `MarkTools`, `MarkCanvas`.
- The card keeps the marks and hears of each step at once, so closing, switching apps or a text half written loses nothing.
- The viewer gets the picture without marks then, as the card does. From the check it still never does.
- Not tried in a built app yet (`TESTING.md`). Running the app's and the page's WebKit tests together with cargo made clicks time out; one after the other all pass.

## 2026-12-31: Zoom, in Pewit and on the developer's page (22C, D-203)

- One piece of code for pinch, keys, double click and drag (`services/share/viewer/zoom.ts`), used by a `<dialog>` on the page and by a new window in Pewit (`native/zoom.rs`, `ZoomView`).
- Copies are up to 2,560 px. The plan's limit of JPEG 0.7 sent a full screen of small text back to 1,600 px, so it is 0.6; seen side by side, 12 px text is sharp. 1.0 to 1.3 times the time of beta.21.
- Marks are drawn in points now, or numbers and lines would have been smaller on a large copy.
- The viewer cannot ask for a picture without its marks. Tested with a cover that is only on the card yet.
- Not seen in a built app yet, also its memory: the list is in `TESTING.md`. The page goes to production before the release.

## 2026-12-31: The finding card: long words and tall pictures (22B, D-203)

- "Expected" grows to six lines and the window with it (`finding_card_room`). Its lines were lost at every save and import, which the plan did not know; they are kept now.
- A tall picture stands beside a form of 380 pt: a phone's screen is 240 pt wide instead of 157. The size and the shape come from `card.rs` alone.
- The check and the developer's page give such a picture more height. The page has to go to production before the release, as planned; it needs nothing new from the service.
- Not seen in a built app yet: the list is in `TESTING.md`.

## 2026-12-31: Marks on every line, and two spikes (22A, KI-069, D-201, D-204)

- Bold, italic and strikethrough read the syntax tree (`editor/inlineMarks.ts`): which letters have the style, then marks per line or cell behind list, quote and heading marks. One function for keys, toolbars and `/`. A test with 3,000 random texts asks markdown-it for the style of every letter; a layout test in WebKit does the author's list.
- The first version took 2.6 s on 5,000 lines. It reads the text once now: 45 ms.
- **Spike 1: go, but not with the Keychain.** It asks again after every update of an app without a Developer ID. A key of the Secure Enclave does not, and asks for Touch ID by itself. Tried with three builds of one test app.
- **Spike 2: the file, the parts and playing are fine,** at 1,600 px instead of 1,280. The author ran two test apps (`tmp/`, not in Git): `screencapture` stopped early keeps its file only without a limit, ScreenCaptureKit always does and its file is a fifth of the size. So 22J is a go.
- All checks and tests pass. Not tried in a built app yet.

## 2026-12-31: Phase 22 planned (D-197 to D-205)

- From the author's six points after beta.21, with private notes, more for agents and Ramadan. Eleven parts for beta.22; the author wants them in one release. Ramadan sets the date: out by 1 February 2027, video is what waits if time is short.
- The author chose "one whole panel" for a todo from a preview of three (`tmp/todo-edit-preview.html`), and that agents may answer developers at once.
- Two things wait for a spike first: a key in the Keychain without a Developer ID (D-201), and recording a part of the screen (D-204).
- Found while reading: marks around several lines break a list (KI-069), and an agent reads at most 2,000 characters of a note (KI-070) but also any password in it (KI-071).
- Nothing is built yet.

## 2026-12-30: Release 1.0.0-beta.21

- Phase 21, 21A to 21L. The share service went to production first, with every smoke test ok. The author tried a release build with their own data first (backed up, nothing lost by the migrations) and gave the word.
- While an AI agent works the installed app uses about 4% CPU, for the bird and the bars; the animations are those of beta.20. At rest it is as in `PERFORMANCE.md`.
- Left for after this beta: a round of 10 findings with a developer, a Mac with a Touch Bar, VoiceOver, and the older lists in `TESTING.md`.

## 2026-12-30: The app's layout is tested on a Mac (D-196)

- CI on Linux reported five layout tests as failed, all of them texts that fit on a Mac: its system font is wider. The app's tests in WebKit have their own job on macOS now. No test and no part of the app changed.

## 2026-12-30: Two reviews and the budgets before beta.21 (21L, part 1)

- Two independent reviews read the whole phase (native and data; interface and link page). 18 findings, all fixed with a test where one can tell:
  - **High:** closing a note stored its reminder again as it was when the note was opened (one done or moved meanwhile came back); code pasted from VS Code lost its indentation.
  - **Medium:** a picture added to a finding done over 30 days ago went within the hour; the question about a prayer missed its limits when the timer was a few milliseconds late ("Later" never offered at 15 minutes, a promised question lost, one before a reminder 10 minutes late); numbering a list again changed code inside it; an open note jumped to the top while being written in; the name of a developer reached an agent without quotes.
  - **Low:** characters nobody sees in a stranger's text; many texts pushing out the tester's replies; the calendar still heard after its switch was off; on the link page a text lost to a second form, typed text gone when writing was turned off, two tabs overwriting drafts, Escape of an input method; a cover replaced by a drag while a text was open; the wrong filter for a finding checked since; `]` in the words of a link; words from Excel pasted as a picture.
- The false clock of the prayer tests now also runs 40 ms late, which found one more case by itself.
- An update from beta.20 on made-up data (500 findings, a live link with 440 of them and their answers) lost nothing. Numbers in `PERFORMANCE.md`.
- Open: the checks by hand on a real build, a real round with a developer, the service to production and the release, all with the author.

## 2026-12-30: Four things from daily use (D-193, D-194, D-195)

- The project alone instead of "Space / Project"; "Tomorrow" in the place of the date; a message that says who did what, for 12 seconds, and leads to the finding; four tabs and More in the notch, with a dot where something waits. The author chose from a preview.
- `tauri-plugin-notification` is gone. `native/notices.rs` sends every notification (reminders, timer, check-in, prayers, update, findings), so **all of them have to be seen once in a built app** before the release: see `TESTING.md`.
- Found on the way: the link of a project also told developers the name of the Space.

## 2026-12-30: A meeting over a prayer (21K, D-178, D-192)

- Ten minutes before a meeting that falls over a chosen prayer, one message with both. The headline of the meeting on Home says it too. No migration, no new command and no new permission; one more feature of `objc2-event-kit` (`EKParticipant`, to leave out declined invitations).
- Pewit now hears from macOS when the calendar changes, so Home follows a moved meeting within seconds.
- `PRIVACY.md` and Settings said that the calendar is read "while Home is open". It was once a minute while Next up is on. Both say so now.
- Not tried with a real calendar yet: see `TESTING.md`.

## 2026-12-30: "Prayed Asr yet?" (21J, D-177, D-191)

- A question before the time of a prayer ends, for the prayers that were picked, with Done and Later; a mark in the tab, a row on Home, a pause in Settings. No migration: two settings. Commands `prayer_mark`, `prayer_later` and `prayer_pause`.
- The author saw a preview with a false clock first, and chose the words and the tab with one prayer.
- Found on the way: in the island's real width the minutes were cut off, and "Sudah sholat Maghrib?" too. A test in WebKit now reads all five prayers in both languages at that width.
- Not tried in a real build yet: see `TESTING.md`. The words are read once more before the release.

## 2026-12-30: A testing session (21I, D-175, D-190)

- "Start testing" in the tab and the menu bar chooses the Space and project once; the tab and the card say so while it is on, and the end has the numbers, the link and the summary. One setting, no migration. Commands `testing_get`, `testing_start`, `testing_finish` and `testing_close`.
- Found on the way: a click on the message about findings left Home on show when Findings was the tab before it. The session of a panel now counts those calls. Esc in the name of a new project gives the focus back to the menu.
- The WebKit tests that click failed for a few minutes, on the last commit too: the mouse arrived at a place outside the window. They passed again without a change; if it comes back, run them again before looking for a cause in the code.
- Not tried in a real build yet: the menu bar item, ten findings on real screens, VoiceOver, see `TESTING.md`.

## 2026-12-30: Numbers and text on a picture (21H, D-176, D-189)

- Two more tools on the card: a number that counts by itself, and a text of up to 40 characters written on the picture. The file, the small picture and the card follow one rule, tested against the same ten cases on both sides.
- The spike held: AppKit draws letters, accents and emoji into the bitmap from any thread (8 at once in a test), with no new dependency. Found by it: the system font spaces small letters further apart, so a text that is made smaller has to be measured again.
- Found on the way: the card showed a cover over an arrow that is over it in the file; after a message made the picture smaller, a mark landed beside the pointer until the window changed. Both are mended.
- Not tried in a real build yet: see `TESTING.md`.

## 2026-12-29: Several pictures in a finding (21G, D-176, D-188)

- Up to 6 pictures, each with its own marks: on the card, in the list of a link, in the check, on the page, on paper and in an export. Migration 0025, commands `finding_picture_take` and `finding_picture_add`; the test moves a filled beta.20 database.
- The exit passed on dev: four steps with a cover on the third, returned with two new pictures; the old files are gone there, and no file shows what is under the cover.
- Found on the way: Safari and the app's web view do not focus a button that is clicked, so the arrow keys did nothing after a click; the check cut off the bottom of its pictures, already before this; a full finding refused a new picture while one was removed but not saved.
- Six pictures of 5120×2880: keeping the words takes 0.3 ms, one with new marks 0.18 s, off the main thread (debug build).
- The page is on dev, not on production, where it has to be before the release. Not tried in a real build yet: the card stepping aside and growing, VoiceOver, see `TESTING.md`.

## 2026-12-29: Developers ask, and the tester replies (21F, D-179, D-187)

- On the page: "Ask" and "It's meant to be like this" beside "Mark as fixed", with a draft that survives a closed tab. In Pewit: what waits is on top of Not done, with a reply on the row and on the card, one message under the notch, and a row on Home. Migration 0024, commands `findings_reply` and `share_set_writing`.
- Old links stay without writing until it is switched on for them (Settings → Sharing); new ones have it on.
- The author found the first words stiff, so they are plainer now.
- The card's window is as high as its content, so messages would have cut off Save. They have a fixed room now, and a layout test looks for Save inside the card. Opening the reply hid the newest message; it stays in view.
- `services/share/scripts/two-developers.mjs` drives Chromium and WebKit for an ignored Rust test. The whole talk passed on dev. The page is on dev, not on production, where it has to be before the release.
- Not tried in a real build yet: the message under the notch, two Macs, VoiceOver, see `TESTING.md`.

## 2026-12-29: Urgent, and a summary to send (21E, D-186)

- "Urgent" is a switch on the card (⌘U) and in the menu of a finding, migration 0023. What is urgent and not done is first in its project, in the check and on the page; Pewit orders the list of a link, so the page needs no rule for it.
- "Copy summary" for a project (its menu) and a Space (the icon beside Share). The words are a pure function in the page; Rust adds the link, so its key stays there.
- The page moved the keyboard focus away when cards changed places while somebody typed their name; it keeps it now.
- The layout tests cover the list and the card. Their helper took every button over 32 px for one with broken words; it measures the lines of the words now, and has a test of its own.
- Not tried in a real build yet: VoiceOver, and the copied text in a chat, see `TESTING.md`.

## 2026-12-29: The contract of answers with a text (21D, D-185)

- The list has room for more pictures, urgent and messages, and an answer for a text, on both sides. Nothing of it shows yet: no list says `replies`, and Pewit fills none of the new fields.
- A list without anything new is the same byte for byte as one of beta.20 (`v4.json`). The page and Pewit read the same 20-odd answers, right and wrong, from `answers.json`.
- Deployed to dev, not to production. The smoke test sends the largest answer. The tests of the app and the smoke script of the tag beta.20 pass against the new service too.
- Right after a deploy the smoke test failed once: an edge still had the old limit. The second and third run passed.

## 2026-12-29: Writing as in Notion, on plain Markdown (21C, KI-066, D-180, D-184)

- The rules of the prototype, written anew in small files: `codeBlocks`, `lists`, `blockKinds`, `blockMove`, `blockKeys` (the keys), `blockLooks` (what is drawn), `pasteText` and `htmlToMarkdown`. No new dependency.
- Moving any block to any place loses no line, and every kind turns into every other one; both are tests over all pairs.
- 32 scripts of keys, the handle, a paste from Notion and typing in 5,000 lines run in WebKit. A key takes 2 ms there. The editor chunk grew by 30.6 kB, a little over the 30 that were planned.
- Line breaks of Windows files are now put back when the text is handed over, and not kept in the editor, where a typed line break was not seen as one.
- Looking at the pictures: the bar of a quote stood outside the column of a doc; it stands at the text now.
- Not tried in the app yet: ⇧⌘V (it needs macOS) and VoiceOver, see `TESTING.md`.

## 2026-12-29: Room for notes and songs (21B, KI-064, KI-065)

- An open note is a component of its own (`NoteEditor`) with its saving in `useNoteDraft`: after 0.8 s, when the keyboard leaves it, when ⌘ goes down (before ⌘Q), and however it is closed. Only a change offers Undo. A note emptied on purpose is deleted with its old words, so Undo has something to bring back.
- One note is open at a time. The sheets after it fill the gap in the row it leaves.
- Titles of songs are measured in the page (`title.ts`, `SongTitle.tsx`). An ending behind a dash is taken off only when it names a version ("Remastered", "Live"), since "Artist - Song" is common in browsers. The title in the closed notch on a Mac without a notch still ends in "…", and glides once the pointer is on it.
- Layout tests in WebKit (`e2e/layout.spec.ts`). Looking at the pictures found what they did not: "Done" was black on black; there is a test for it now. The tests have their own Vite cache, so they run next to `pnpm dev`.

## 2026-12-29: Two faults of the editor, found by the author in the prototype (KI-067, KI-068)

- Both are in the released app. Tried after the report: every block command from `/`, the buttons, the keys and the style menu, on an empty line, before, in and after words: 19 of the cases were wrong, and none is now, in WebKit and Chromium.
- Why no test saw them: ours checked the text a command makes, not where the cursor is, and jsdom has no layout.

## 2026-12-29: Repairs (21A, D-181, D-183)

- A menu under a short panel takes its clicks (`lib/overlays.ts`); the menu of Spaces was also cut off by the panel, and is drawn over it now.
- Pewit notices that the run before did not end by itself. A test program ends in four ways, and the text was tried on a real report of KI-062.
- Prayer times wait 20 s for a connection and 30 s in all, and try once more before anything is said. The page tests also run in America, which found one test that was only right near Indonesia.
- The editor has tests in WebKit (`apps/desktop/e2e`), in the job of the shared page. `@playwright/test` is a development dependency of the app now; it was one of the share service.

## 2026-12-29: Phase 21 planned: findings both ways, prayers that are not missed (D-174 to D-182)

- The author asked for more from what is there: all six ideas for findings, "Ashar yet?" (their own) and meetings over a prayer; nothing more for the mirror. Repairs from the last betas come first.
- Read for the plan: beta.20 skips an answer version it does not know, so texts can be added without breaking links. The crash of KI-062 left no report of our own, so 21A does not rely on it.
- The author's answers: one release, built part by part; Isya is asked before 22:00; six pictures; links that exist do not start taking texts by themselves.
- Esc in a note saves from 21B on (D-182). A prototype of the editor on the real CodeMirror was made to be tried before 21C.
- Four things the author met, each traced before it was planned: a menu under a short panel does not get the click (KI-063); an open note has one column of three, because the box of the notch's animation hides its wish for the whole width (KI-064);
  song titles over 230 px are cut in Aura (KI-065); and the editor, tried with a test: Tab leaves it, three backticks swallow the text below, and Enter does not end a list (KI-066).

## 2026-12-28: Release 1.0.0-beta.20

- Only the fix of KI-062 (#167), and its follow-up: the test crashed at times on CI because the class of before was kept in one place for all panels; each panel now has its own. Quickly, since every Mac with a Touch Bar has it. Still to hear: whether the Mac that reported it is well now.

## 2026-12-28: Closing a finding crashed on a Mac with a Touch Bar (KI-062, D-173)

- Seven reports from one person, all the same: the Touch Bar stopped observing the card after it had become an ordinary window again. Not a permission. The crash came after the save.
- `native/panel_observers.rs`, and a test with real panels that fails the old way. Not tried on a Mac with a Touch Bar yet.

## 2026-12-27: Release 1.0.0-beta.19

- Phase 20 (D-167 to D-172): the glass, prayer times and the mirror, in one PR (#165). Nothing new is on after the update but the glass.
- Goes out before the two days of use the plan asked for, on the author's word. Still open in `TESTING.md`: the camera and its light, messages over a full-screen app and on a locked Mac, glass on every tab, VoiceOver, two displays.

## 2026-12-27: Hardening of phase 20 (20G, first half)

- Read all of the phase again, native and network first, then the interface. Three things fixed with tests: a prayer of the old city could be lost while a new city downloads; the screen saver did not stop the camera, and a mirror left open stayed on
  (now five minutes at most); an older answer about the glass could win over a change.
- Measured against beta.18: 0.25% CPU at rest and 1 MB more (`PERFORMANCE.md`). A test updates a beta.18 database: only the glass is new.
- `PRODUCT` has F11 and F12, the changelog its lines.
- Open before the release: the lists by hand in `TESTING.md` (camera, messages, glass), an update with real data, how fast the panel opens.

## 2026-12-27: The mirror (20F, D-172)

- A button in the notch's top row and "Check camera" beside Join. The camera lives exactly as long as the mirror is on the page, and Rust stops it when nobody sees the screen (`screen_watch::on_away`).
- macOS asks after our own sentence and a click; the panel stays open meanwhile (`holdOpen` in `useNotch`). Each problem has its words, a choice of cameras shows when there is more than one.
- No new dependency: AVFoundation and WebKit are called directly. New: the Camera usage text and entitlement, none for the microphone.
- Seen in the browser with a drawn picture instead of a camera. Not done: a real camera in the built app, by hand (`TESTING.md`).

## 2026-12-27: Prayer times, Home, the notch and messages (20E, D-171)

- `domain/prayer/remind.rs` decides what to say and when to look next; the scheduler of the reminders runs it, no new thread. What was said is stored, so a restart, a clock set back or a corrected time does not repeat it.
- Tests with a false clock: a whole day over the edge of the year gives exactly the ten messages, a sleep over Ashar nothing late, a move from Bandung to Jayapura follows the new city.
- Home has pins and a headline, the closed notch a moon and the minutes, Settings the choice of prayers, how long before, and the three switches. `settings_open` can open a section.
- A message that waited for the open panel to close is worded anew (`renew` in `useIsland`, which was `isOver`).
- Seen in the browser with false data (Indonesian, dark). Not done: the built app, by hand (`TESTING.md`).

## 2026-12-27: Prayer times, Settings and the tab (20D, D-169)

- Settings → Prayer times (off by default): the switch, a city search in the bundled list, what is sent, how far the times reach, "Update times" and what went wrong. "Solo" and "Jogja" find Surakarta and Yogyakarta.
- The tab: `TickArc`, the third part of the ticks, with the lapwing at now. A test walks it through every minute of the day for five places far apart; it found the bird touching the words in the middle, so it walks 6 px further out.
- Seen in the browser with false data, EN and ID, light and dark: "8 jam 47 mnt" was wider than its room, so the time left is 24 px instead of 28.
- "Remind me" and the switches for Home and the notch wait for 20E: no control before it does something.
- Not done: the tab in the built app and VoiceOver, by hand (`TESTING.md`).

## 2026-12-27: Prayer times, the data (20C, D-168)

- Built in Rust, nothing to see yet: the list of 517 places, the checks on an answer, migration 0022, the download from myQuran in steps of one request, five commands for Settings, the choice in export and import.
- A wrong answer never replaces a right one; a new city takes over only when it is usable; while off or without a city no request is made (tests count them).
- An import brings the choice switched off: it must not be what starts a download. An answer is checked by the name of the city too, not by its id alone.
- Against the real service: Bandung, 24 months in 64 seconds with its limit of 15 a minute respected. A month of all 517 places: every one passes the checks, after Kepulauan Seribu, which the service calls
  "Administrasi" in its answers only, was refused at first.
- `AGENTS.md` rule 1, `README`, `SECURITY`, `PRIVACY` and the text in Settings → About name the third use of the network.
- The client of share links and prayer times is one (`services/http.rs`). The generated `NotchBackground.ts` of 20B is now as `cargo test` writes it, which CI compares.

## 2026-12-27: The glass in the app (20B, D-167)

- `native/glass.rs` puts the effect behind the page and moves it on the page's curves; `useGlass` lets the smaller shape win. Settings → Notch → Background: Glass or Solid; solid by itself with Reduce Transparency and Increase Contrast.
- Measured in a real development build: opening and closing keep the glass inside the shape; a change of tab lets it out by at most 7 px for a moment. Closed, it is hidden.
- Two frames of waiting were one too many with real IPC (the glass ran 276 px ahead while closing); one frame gives 80 px or less.
- Fields to write in are lighter glass on glass, with a lighter hint (`bg-field`, `text-field-hint`); a card there looked like a hole.
- Open by hand: the other two music looks, Docs, Findings and the dialogs on glass, the floating pill, and CPU while closed.

## 2026-12-27: Spikes for glass and the check of the prayer times (20A)

- Throwaway native window, nothing in the app. The glass can follow the page's shape, is readable with a foot that stays 55% black, and costs nothing that could be measured. Technique and traps are in D-167.
- Ten places read from Kemenag's page for December 2026 against myQuran: never more than a minute off, but Maghrib was a minute early once (Banda Aceh, 24 December), which the plan did not allow. The author accepts a rare minute.
- The author confirmed for now: a missing time is the same date of an earlier year, marked "estimate" (D-168).
- The mirror works in the page: a picture in about half a second, the camera off 0.1 s after closing, no new dependency (D-170). macOS asks again after each ad-hoc signed build.
- The author has seen the glass on their own Mac and said yes.

## 2026-12-27: Phase 20 planned: glass, prayer times, a mirror (D-167 to D-170)

- `1.0.0-beta.18` was published on 2026-12-26 with its update feed and the Homebrew cask.
- From a design the author found: a panel that fades into glass, prayer times and a mirror. Previews compared; the author chose "Memudar" (fading).
- Looked into where prayer times come from. Kemenag has no public API; myQuran gives its times and equals Kemenag's page for a month of Bandung except one sunrise. A calculation of our own was 4 to 6 minutes early for Maghrib there.
  Last year's times are within a minute, so they are the fallback instead of a calculation. myQuran allows 15 months a minute.
- Written: Phase 20 in the plan (seven parts, one pull request, beta.19), `PRAYER_TIMES.md`, D-167 to D-170, R-034 to R-036. No code.
- Next: 20A, the spikes and the check of ten places against Kemenag's page.

## 2026-12-26: Release 1.0.0-beta.18

- Findings (Phase 19, D-155 to D-166): capture, list, share, the developer's page, answers and the check. Parts one and two of the plan go out together.
- The share service is on production from the commit of #162, before the app; its smoke test is green.
- The author tried the app and the page on a phone. Still open in `TESTING.md`: VoiceOver, a second display, a full-screen app, sleep and wake, and one real round with a developer.

## 2026-12-26: "Create link" and messages under the notch take clicks (D-166)

- The author tried the build: "Create link" did nothing, and the notch could not be clicked while a message was out.
- Found with the notch page in a real browser: the dialog reached below the part of the window that takes clicks, and stayed over the closed notch afterwards. Only the words of a message were a button.
- Checked there after the fix: the zone covers the dialog, folding hides it, and a click on the notch during a message opens the panel. Still to confirm by the author in the app.

## 2026-12-26: Hardening of findings (19I, D-165)

- Two read-only reviews (service and page; app) found no way in, and about twenty weak spots. Fixed with tests: links after a restored backup, a `404` that made Pewit forget a live link, an extension lost to an
  update at the same time, marks saved on a picture taken anew, one failing link stopping the others, a list that grew too large, answers delayed after a wake, a browser permission check that could hold up a capture.
- On the page: Safari 15, slow downloads, a mark overwritten by an older refresh, focus lost on refresh, and Increase Contrast had no effect in the dark theme.
- Pewit 1.0.0-beta.17 works with the new service on dev. Accepted leftovers: KI-058 to KI-060.
- WebKit clicks could not be tested on this Mac while its screen was locked (a plain button fails too); CI runs them.
- Open: production deploy, the checks by hand, one real round, then the release.

## 2026-12-26: Ready to check (19H, D-164)

- The developer's page is merged (#159).
- What a developer marks comes back into Pewit: asked for only while a link needs it, taken over once, one message for all that came together, a count in the notch and a row on Home. Migration 0021.
- The check goes through what is ready one by one: Done, Still wrong with a note and a new picture, Skip; "Return all" beside it. The page honours `seen`, so a tester's reopening is not overruled.
- A journey test runs note, share, fixed, returned, fixed again, done; a fake clock proves that nothing is asked without a link that needs it. A test found that an undo by the tester
  before the list was sent would have lost `seen`; the list is now always sent after an answer.
- Seen in WebKit in both languages and themes, wide and narrow. Fixed there: the hint about covers was cut off, "Take again" was out of sight in a narrow panel, and a question was cut short.
- Open: a real build with a second device, VoiceOver, and the page on production before the app is released.

## 2026-12-26: The ring of a message runs smoothly (D-154)

- The author saw the countdown stutter. It was drawn ten times a second on purpose, too few for short messages. It now turns two half rings with `transform`:
  smooth, and a third of the CPU (1.7% against 5.0% in Playwright's WebKit). Not tried in a real build yet.

## 2026-12-26: The developer's page (19G, D-163)

- Sharing findings from the app is merged (#158).
- The shared page shows a list of findings: pictures near the screen, filters, progress, "Mark as fixed" with a name and Undo, PDF, Markdown and text for an AI agent. EN and ID.
- It is a script of its own, so docs, notes and todos load as before. The CSP gained `blob:` for images and nothing else.
- Browser tests in Chromium and WebKit run against the real Worker: two people at once, an ended link, answers off, a hostile list, keyboard only, print. Looked at wide, at a
  phone's width, in both themes and as a PDF; the PDF cut off the cards' right edge, which is fixed.
- Open: a real phone and VoiceOver; the page on production before the app is released. A tester who takes back a developer's "fixed" is settled in 19H.

## 2026-12-26: Sharing findings from the app (19F, D-162)

- A project or a whole Space becomes one link: how long (until everything is done, 1, 7 or 30 days), answers on or off, what readers will see, and a preview. Migration 0020.
- States go out by themselves; other changes with "Update link". A cover put on a shared picture later is pointed out on the card and in the tab.
- Every call to the service was made to fail in turn, also with only its answer lost: no half link, no list that names a missing picture, and the next pass repairs it. The flow also
  ran against the dev service, and the smoke script passed there.
- Seen in WebKit in both languages and themes, wide and narrow. That showed four things, all fixed: a finding saved on the card could become a draft again while the card waited
  for "Update link"; long marks pushed the project's name away; a state broke in the middle of a word; words cut off in the narrow list.
- Not tried in a real build yet. Not to be released before the developer's page (19G) can show such a link.

## 2026-12-26: The service takes pictures and answers (19E, D-161)

- Findings on this Mac are merged (#156). The author tried "Fill in from …" in a real browser and the address was right.
- `services/share`: encrypted pictures and developers' answers beside a link, the mark token, answers on and off, limits of their own, and a clean-up of what lost
  its link. Payload version 4 in Node and Rust with shared vectors. Links of version 1 to 3 are untouched: their tests pass as they were.
- Run for real: the longer smoke script against a local Worker, 24 of 24. Not on dev yet; that happens when it is merged.
- Nothing in the app uses it yet (19F), and the page does not show version 4 (19G).

## 2026-12-26: Where a finding was seen (D-160)

- A finding notes the address and title of the page, the macOS version and the display; the card shows them and they can be changed or removed. The list
  shows the address, opens the page and searches in it; the text for an AI agent, export and import have it too. Migration 0019.
- Tried first: Chrome, Safari, Edge and Dia give the address of the tab in front in about 0.1 s.
- The card was seen in WebKit in both languages, with the offer, after a refusal, filled in, and without a picture; nothing is cut off.
- Not tried yet in a real build: the question of macOS itself, and a refusal (in `TESTING.md`). Brave and Arc were not tried at all.

## 2026-12-26: A message that stayed, and ⌃⌥B

- Seen by the author: "Missed reminder" stayed under the notch after the reminder was done. The scheduler started before the notch panel was made, so
  the native island drew the message; when it was over the panel was there, and Pewit thought its page had drawn it. The scheduler now starts after the
  panels, and the island remembers whether the native one is out.
- The shortcut for a finding is Control+Option+B; F was taken on the author's Mac.

## 2026-12-26: Findings on this Mac (R-033, 19A to 19D)

- Built the first release of Findings: pictures and rows, the capture and its card, the tab by project, drafts, pictures from files, the text for an
  AI agent, Recently deleted, export and import (archive version 3).
- The card took 450 ms to be ready, over the target of 300; it is now made while the area is chosen and is ready in about 55 ms.
- 500 findings with pictures in WebKit: the tab opens in 48 ms and scrolls at 60 fps. Seen in both themes and languages, wide and narrow.
- In a real debug build with its own data folder: cards open with the keyboard focus, close, and leave no window; an untouched draft is
  discarded. Not tried yet: the crosshair itself, a full-screen app, a second display, VoiceOver.

## 2026-12-26: Plan for Findings (R-033, Phase 19)

- The author agreed on the flow in the preview (D-155). Written: `FINDINGS.md` (design, data, API, edge cases), Phase 19 in two releases, and four
  more decisions (D-156 to D-159), which the author agreed to the same day.
- Found while reading the code: the service's clean-up would delete any new kind of object under `s/`; the bucket's 31-day rule would
  delete pictures of a link that is extended; `readMeta` drops fields it does not know. The plan handles all three.

## 2026-12-26: A ring for the time a message has left (D-154)

- `CountdownRing` replaces the line of ticks under the island's messages. Seen in WebKit with all kinds of messages, in Indonesian.
- Discussed with previews only: "Findings" (note what is wrong on the screen, share it with a developer, check it again).

## 2026-12-25: Release 1.0.0-beta.17

- The new look of the notch (D-148, D-149), everything from the UI review and the author's feedback (U-017 to U-030, D-147 to D-153),
  and the export and icon of the shared page.
- The author tried a real build before the release and found nothing wrong. VoiceOver and a second display are still open in `TESTING.md`.

## 2026-12-25: Settings by topic, ⌃⌥N and a welcome (U-025, U-026, D-153)

- A Notch page, a shorter General, the docs folder with the data, and no large header. The three global shortcuts share one code
  path in Rust. Setup has a welcome and no box around its headings.
- Seen in WebKit, 960 and 640 px wide, in both themes and languages; the author agreed on before and after pictures. ⌃⌥N itself is not
  yet tried in a real build (`TESTING.md`).
- Next: the checks in a real build, then beta.17.

## 2026-12-25: New notes from a popped-out note (U-030, D-152)

- The author's fourth piece of feedback: a plus and ⌘N in a note's window, "New note" in the menu bar, an offer when three are out, and empty
  notes that go away. The windows themselves are not yet tried in a real build (`TESTING.md`).
- Rust 1.101 on the CI runner refused an old line in `usage/summary.rs`; fixed in #151.

## 2026-12-25: Find in a doc (U-029, D-151)

- `FindBar` in the editor (`@codemirror/search`) and in the reading view (`domFind`, CSS highlights). Tried with real keys in WebKit,
  860 and 420 px wide, in both themes and languages: ⇧⌘G did nothing from the field at first; the bar now takes that key itself.
- The header of the reading view was drawn over itself in a small window; it now goes on two lines, as in the editor.

## 2026-12-25: Dragging todos in every order (U-028, D-150)

- `useDragOrder` replaces HTML drag and drop. Tried with a real pointer in WebKit, in both panels: the first version did nothing in
  the notch, which wraps each row to animate it in; the unit tests now have such a list too.
- The name of the sort no longer pushes the filters to a second line in a narrow panel.

## 2026-12-25: Three more findings from the author (U-027 to U-029)

- ⌘A in a todo's fields, dragging todos, and search in a doc are in `UX_REVIEW.md` and the plan. ⌘A is fixed: a text
  field keeps the key (`lib/textField.ts`). The other two are only read in the code so far.

## 2026-12-25: The strip as two wings around a real notch (D-149)

- The ticks under the pointer were mostly behind the camera housing. They are now in two halves under the words of each wing.
- `NotchWings` draws both the status and the music strip; a Mac without a notch keeps `OneLine`. New tests for both.
- A failed run of CI showed a real fault: when the timer of the bird's 3 s hold ended a millisecond early, the mood never changed.
  The end of the timer now is the end of the hold.
- Seen in WebKit in English and Indonesian, with notches 32 and 38 pt high. Open: a look on a real notch (`TESTING.md`).

## 2026-12-24: The notch in ticks, "Detak" (D-148)

- The author turned down a gradient look and chose "Detak" from previews, with music looks and messages to match. Built in the
  whole notch: tabs on top, Home with the day line, todos by time, Code, notes, docs, check-in, timer, music, messages, strip and pill.
- Removed: the dock and its glow, Home's cards and banner, the clouds behind the pill, the three album colours.
- In Rust: the panel may be 580 pt high, the page reports only the body's height, and choosing "My order" is stored too.
- Seen in WebKit with made-up data in English and Indonesian. Open: the checks on a real notch in `TESTING.md`.

## 2026-12-24: UI review of beta.16 and its quick fixes (D-147)

- Every screen was seen in WebKit with made-up data; findings U-017 to U-026 are in `UX_REVIEW.md`, round 4.
- Fixed: todo rows in the sticky panel, the focus and Esc of menus, the reminder over the music, the filters in Indonesian, the
  status of shared docs, and the privacy text (About, README, PRIVACY, SECURITY, AGENTS).
- The menu bug was older than the review: the item got the focus while the menu was still hidden, which jsdom allows and a
  browser does not. The test now checks the moment of the focus.
- Next: the notch's layout (tabs, "+", banners), with a preview for the author to choose from.

## 2026-12-24: An icon for the shared page

- share.pewit.my.id has Pewit's icon in the tab and on a home screen: the head of the lapwing, cut from the app icon by
  `branding/make_favicon.py`. It is served from our own address like the script and styles, so the page's policy did not change.
- The author updated from beta.15 to beta.16 inside the app and tried the export on the live page: both work.

## 2026-12-24: Release 1.0.0-beta.16

- Version 1.0.0-beta.16: the Space menu is no longer cut off, and `sha2`, `aes-gcm`, `uuid` and `notify` are up to date.
- The first release through the new workflow (D-145). Native on `main` took 9 minutes with a filled cache.
- Published on 2026-12-24; the beta update feed and the Homebrew cask point to it.
- Tag to draft took 14 minutes (beta.15: 19) and the feed got its runner in 7 seconds. The retry restarted two runs that had
  no machine. All times are in `IMPLEMENTATION_PLAN.md`, "Faster and more reliable CI".

## 2026-12-24: Export on the shared page (D-146)

- The shared page has an Export menu with PDF and Markdown, in English and Indonesian. The printed page was redone: ticks were
  lost, wide tables were cramped, a table left an empty box, and a last sheet held only the report link.
- Fixed: the link's key was printed at the foot of every sheet; the open doc's name was unreadable in a link with several docs;
  the second line of a long task started under its box.
- The rate limit tests no longer fail when they cross into the next minute (it turned `main` red once).
- Checked with real PDFs (a long doc, a 9-column table, a list of 40 todos) and Chrome's print window. Safari's own is open.

## 2026-12-24: The hash and cipher crates are up to date (#120, #121)

- `sha2` 0.11 needed no change. `aes-gcm` 0.11 dropped `OsRng` and `from_slice`: random bytes now come from its `Generate`
  (the system's generator, as before), and keys and nonces are checked by `try_from`.
- Old data stays valid: the share vectors made by the viewer still open and seal to the same bytes, and a new test fixes the
  hash of an agent token.
- #142 is on `main`: the cache went from 8.5 to 2.2 GB. The first Native run there took 15 minutes with an empty cache.

## 2026-12-24: Faster CI with the same checks (R-031, D-145)

- The update feed, `cargo fmt`, the page build and the release's first checks run on Linux; Native runs only when Rust or what
  it reads changes, weekly and by hand; a run that got no machine starts again by itself; actions are pinned; one Rust cache.
- Tried on Linux with the real beta.15 update: the signature is accepted, a changed archive is refused (13 s for the job).
- The retry's decision was checked on real runs: one without a machine is started again, a failed test is not.
- Open until it is on `main`: the retry and the cache cleaning in real use, and the new times of Native and Release.

## 2026-12-24: Space menu cut off (found by the author on beta.15, there since beta.14 or earlier)

- The menu always lined up with the right of its button. In the notch the button is at the left, so the menu left the panel;
  in a 320 px sticky it stuck out by 24 px. It now takes an `align` side and keeps itself inside the window.
- Checked in a browser in both places; tests added for the side and the shift.

## 2026-12-24: Beta.15 published, and a plan for faster CI (R-031)

- `v1.0.0-beta.15` is published and the Homebrew cask points at it. The update feed waited for a macOS machine.
- The next task is written in the plan: what to change in the workflows, from their measured times. No workflow changed.

## 2026-12-23: Release 1.0.0-beta.15

- Version 1.0.0-beta.15: the timer, music, livelier island messages and updates in the notch (Phase 18), and the fixes since
  beta.14. The author checked VoiceOver, sleep and wake, and music in Apple Music, Safari and Chrome on a local build.
- Open: a signed build, an Intel Mac, what Next up costs, and the update from beta.14 to this version.

## 2026-12-23: Three tests no longer depend on the machine's speed

- `scheduler::debounce` failed once on a busy CI machine: a 10 ms pause took longer than its 60 ms quiet period. Pewit itself was
  right. Its loop is now a function the tests drive step by step; the real thread keeps one test with no upper time.
- The same weakness is gone from the burst tests of `docs_watch` and `usage_watch`.

## 2026-12-23: Agent connections are counted right (KI-057)

- A CI failure on `main` led to a real fault: a connection that had closed still held its slot for a moment, so an agent
  under the limit of 4 could be refused. A new connection now waits up to 0.5 s for a slot.
- Checked: the failing test repeated under the same load, 512 failures in 6,349 runs before and 0 in 6,223 after; three new
  tests (waiting for a slot, a slot back after a panic, the fifth connection still refused).

## 2026-12-23: Phase 18 review (18F, D-144)

- Turning Agent usage off now removes Pewit's line from Claude Code's settings and deletes the limits files; a line that is
  still there keeps its switch on show. A development build no longer repairs the installed app's line.
- Measured every module: 79 to 95 MB at rest, short peaks to 149 MB, CPU 0.2 to 1.7% (`PERFORMANCE.md`). A first round
  was thrown away: its preferences had no version, so the setup window was open.
- UX review round 3. Checked: `pnpm check` and all tests. Not tried by hand: the new off switch in the real app.
- Open: VoiceOver, sleep and wake, other players, Next up's cost, a signed build.

## 2026-12-23: Less memory for music in the closed notch (18F, KI-056)

- The closed notch redraws the place in the track every 5 s instead of every second (a jump or a new track still shows at
  once). WebKit now gives its 66 MB buffer back in between: Aura averages about 32 MB instead of 85 MB.
- Checked: page tests, and the graphics process measured for Aura and Sticker, before and after opening the panel.

## 2026-12-23: Music in the notch, three looks (18E, D-143)

- Aura (default), Sticker and Tape: closed notch, new-track message, Music tab, Home row, Settings → Music. The adapter is
  vendored and built with Pewit; its helper ends with Pewit.
- Checked: `pnpm check`, all page and Rust tests, every look in WebKit (long, Japanese and missing texts, live stream, floating
  notch, Reduce Motion, keyboard, click and drag), the real app with a silent test player (helper gone after quit and
  `kill -9`, CPU), and the adapter's buttons against that player.
- After a look at the real notch: Aura's line now runs at one distance inside the edge and starts under the ears.
- Open: real players other than Dia, sleep and wake, Intel, a signed build (`TESTING.md`), Aura's memory (KI-056).

## 2026-12-23: Music spike (18E, D-142)

- `mediaremote-adapter` reads and controls Now Playing on macOS 26.2; tried with a YouTube video in Dia. Go; next is the
  animated preview. Apple Music, Spotify and Safari still to check.

## 2026-12-23: Updates in the notch (D-141)

- Ask-once question, island message, Home line and dot, "what is new" card with install, later and skip, download
  progress (card, Settings, pill), and a one-time note after the restart. New commands `updater_skip`, `updater_seen`.
- Checked: `pnpm check`, `pnpm test`, the card and Home line in a browser with made-up data. Not yet with a real signed
  update (`TESTING.md`).
- Settings → About redesigned to match: one status card, preferences, About; a dot in the sidebar. Seen in a browser
  in both themes with made-up data.
- Phase 18: clipboard history, screenshot shelf and file shelf are on hold; music is next; no release until the phase is done.

## 2026-12-23: Timer on the island (Phase 18D, D-138)

- Countdown, stopwatch and Pomodoro in a new Timer tab; time left in the closed pill; one line on Home; "Focus on this" in a
  todo's menu in the notch panel. One timer, kept as a setting (no migration), its end found by the reminder scheduler.
- Phase 18's order is now timers, clipboard, file shelf, screenshot shelf, music spike, one beta each.
- Checked: `pnpm check`, `pnpm test`, and the page in a browser with a faked IPC (tab states, pill, Home line). Not yet on
  the real app: the island message, sleep and wake, CPU with a timer running (`TESTING.md`).
- Left for later: rows that are not urgent wait while a focus runs (16D); changing the Pomodoro lengths.

## 2026-12-21: Release 1.0.0-beta.14

- Version 1.0.0-beta.14 (agent edit tools D-136, attached notch D-137, Move to today). Checks: `pnpm check`, `pnpm test` and CI green on PR #128.

## 2026-12-21: Agents can edit one exact place, and the notch can attach to the top edge (D-136, D-137)

- An agent asked to add "MOB-009" to a list in a doc could only append at the end. Four new tools (off by default, not in
  "Read and add"): `todo_update`, `note_append`, `note_edit`, `doc_edit`; edits are found by exact text, never delete, refuse
  when the text is not there once, and Undo reverses exactly the edit while the text is as it was left. New `domain/textedit.rs`
  (pure, tested), migration 0017 (tool names), error code `conflict`, `updated_at` on todos.
- A Mac without a notch can attach the notch to the top edge (a virtual notch, 200 pt, as tall as the menu bar) or keep
  the floating pill; Settings → General, applied at once (`notch_style`, `attached` in the layout).
- Checks: `pnpm check`; see the release entry for the final numbers.

## 2026-12-20: Release 1.0.0-beta.13

- The stacked PRs #113 to #117 were merged into their bases from the top down (so no commit on `main` is red), then #112, which
  then held the whole of Phase 17, was squash-merged into `main` (`9ff6caa`) with CI green on the combined head.
- Branch `chore/release-1.0.0-beta.13`. Version `1.0.0-beta.13` in `package.json`, `tauri.conf.json`, `Cargo.toml`, the MCP
  helper's `Cargo.toml` and `Cargo.lock`; the changelog section is dated 2026-12-20; R-023 is Done in the roadmap.
- Next: merge, tag `v1.0.0-beta.13` on the merge commit, the `Release` workflow makes the draft (unsigned, as every beta until the
  Apple account exists), read the notes, publish, smoke test the DMG (`TESTING.md`).

## 2026-12-20: 17F, measured and fixed (D-135)

- Measured a debug bundle with the production page (`scripts/measure-cpu.sh`, new): the first read of 3.4 GB of logs takes
  about 50 s in the background (CPU peak 7.7%, SQLite 5 MB); idle CPU 0.3 to 0.8%; footprint about 70 MB with the notch
  window alone.
- Found two costs on the way and fixed them: a closed notch used 9 to 10% of a core (a pulsing dot kept animating inside a
  hidden element; hidden parts of the notch now pause their animations), and a working agent used 7.6% (the pecking moved a
  part inside an SVG, which is repainted every frame; the bird is now two HTML layers moved by the compositor): 1.3%.
- axe checks on the banner, rows, cards and island message; PRIVACY (Calendars permission row, Home's cards and clock), plan,
  `PERFORMANCE.md`, `TESTING.md` (what is left for a person) and the CHANGELOG (under Unreleased) are up to date.
- Left: real sessions, VoiceOver, a clean Mac, a release build, and the release itself (`1.0.0-beta.13`, the author's go-ahead).
- Checks: `pnpm check`; UI 1291 and Rust 976 tests.

## 2026-12-20: The menu bar icon is the notch's lapwing (D-134)

- New `branding/tray.svg` (front view, two tones through alpha) rendered to `icons/tray.png`; `make_icons.py` no longer
  makes the tray icon, and the README says how to rebuild it. The app icon is unchanged.

## 2026-12-20: The highest 5 h limit and a work clock on Home (D-133)

- *5 h limit* on Home (and the bird's sweat drop) is now the highest of every account that reported one, naming it when
  several did; a Codex window counts only when it is 5 hours long.
- The banner counts how long the lead agent has worked, from when Pewit first saw it work (no Rust, nothing stored).
- Checks: `pnpm check`; UI 1286 and Rust 976 tests.

## 2026-12-20: Every agent is seen, Home stays whole, the message is simpler (D-132)

- Found why starts came and went: the Now list is cut to four rows and a working agent ranks below finished ones, so it
  was out of sight; and a start was told only when nobody worked. The notch now reads 50 rows, notices compare row by
  row, and a task that is done but was never seen working is still told (Codex's short tasks).
- Home: a banner and three short one-line rows, "+N agents", and a scroll area above the cards, so the cards are never cut.
- The island message has no box and no tail. Codex checked on this Mac: its log is read as expected.
- KI-036 fixed: the MCP timeout test no longer races the scheduler (a lock held by the test keeps the call from finishing).
- Checks: `pnpm check`; UI 1275 and Rust 976 tests.

## 2026-12-20: Home's usage cards and a roomier island message (D-131)

- The cards under Home's list now show the 5 h limit (ring), today's todos (segments or the next reminder), tokens of the day with
  7 bars, and notes with docs, when Agent usage is on; with it off they are the old four with icons. `homeUsage.ts` and `useHomeUsage.ts`.
- The island message row keeps room for its countdown line, with a smaller bird and a two-line bubble, so nothing overlaps.
- Worked in parallel with another session on the Claude and Codex marks (D-130), splitting files so neither overwrote the other.
- Checks: `pnpm check`; see the next entry for the final numbers.

## 2026-12-20: Home banner with the lapwing, the island message as a speech bubble (D-129)

- Home: the lead agent gets a banner (bird in an outlined circle, project, existing second line, colour field, running
  line); other agents become short rows with a status dot; a request's Review sits in the banner. Pure rules in `homeLead.ts`.
- Island: `Activity` is split into `AgentStarted` and `AgentFinished`; `ActivityToast` draws the bird (perk and peck, or
  hop and a check) beside a bubble, with a countdown line that holds while the pointer is on it. Stay 2.8 s.
- Fixed while previewing: the ping ring had grown to 1.9x and was cut at the card's edge; it now grows at most 6 px.
- Not done (noted in D-129): timer and tokens on the banner, new info cards, an APX chip on the message.
- Checks: `pnpm check`; UI 1254 and Rust 976 tests. Open: look at the banner and the message in the real notch (17F).

## 2026-12-20: A moving colour field in the pill, a status line without a notch (D-128)

- Compared edge light, lines, text, a scene and moving gradients in browser previews; the author chose: clouds while
  working (amber and slower while waiting, blue at night), one green sheen when done, black at rest, and on a floating
  pill a line with who works on what, a request, a finished turn or the next timed todo.
- `ambience.ts` (pure), `PillAmbience`, `PillLine`; the start notice now uses the shared `agentName`.
- Restored the `## Open` heading in DECISIONS.md that the D-127 entry had dropped.
- Tried on a notched Mac: the clouds looked like two stray patches on the wings. A notched Mac now keeps the plain
  black pill; the colour field and the line are for a floating pill only (D-128, revised).
- KI-036 again: the MCP timing test failed once in a full run, then passed 3 of 3 alone and in the full Rust suite.
- Checks: `pnpm check`; UI 1241 and Rust 976 tests. Open: look at the clouds on a real notch and a floating pill (17F).

## 2026-12-20: The lapwing faces you and walks across the notch (D-127)

- The author found the bird frozen and the agent animations thin. Compared a side and a front view in a browser preview;
  the front view won, and the walk became a plover's gait (runs, stops, a peck, into the notch and out).
- Idle acts every 30 to 90 s (Calm) or 15 to 45 s (Lively), small most of the time, sometimes preening, fluffing or a
  trip (`stroll.ts`). The right side shows the agent's mark with a ping, then working dots; a check with a burst when done;
  a pulsing count while something waits. The island message now follows the bird's greeting.
- Settings: "Show me" plays every motion in the notch (`island_mascot_preview`).
- Checks: `pnpm check`; UI 1229 and Rust 976 tests. Open: look at it on a real notch and a floating pill (17F).

## 2026-12-20: The lapwing in the notch and Codex limits (17H, D-126)

- A lapwing sits in the pill's left slot (notch and floating pill), with a status badge on the right: still while idle, one short moment every few
  minutes (Calm) or more often (Lively), pecking while an agent works, looking up while something needs you, a hop and a check when a turn is done,
  a sweat drop near the 5 h limit, asleep at night. Pure rules in `mood.ts`, CSS keyframes only, Reduce Motion keeps poses. Pauses when locked,
  asleep, hidden, in Low Power Mode or under a full-screen app. Settings > General: Off / Calm / Lively (EN + ID).
- Short island messages when an agent starts after a quiet minute and when the last one finishes (follow "Show alerts in the notch").
- Codex limits come from its logs (only while Agent usage is on) and from APX; rings name the window ("30 days"); a free plan shows the card.
- Dropped from D-125: battery under 20% (IOKit dependency), Focus (no API), hover look, start widening. KI-055: the pill zone stays while the bird is on.
- Codex log limits are read only while Agent usage is on (found in review, now tested).
- Checks: `pnpm check`; UI 1219 and Rust 976 tests (plus MCP and smoke suites).
- Open (17F): measure idle CPU with the bird on; look at it on a real notch and a display without one.

## 2026-12-20: Code tab room, profile names on Home, plan for the mascot (D-125)

- The Code list showed about one row: the "Limits as of" line now sits in the ring card's corner (full sentence for VoiceOver and on hover), and
  with the project card beside it each window's label and number share one line, so the card is lower.
- Checked APX profile agents: the watcher already reads their folders live and Home lists their states; Home now names the profile
  ("AIF (pro) is working") instead of "Claude".
- Agreed the lapwing mascot and its agent states with the author (D-125, plan 17H); concept sheet in APX Imagine `img-fdbf58261397`.
- KI-036: an MCP timing test failed once under load, then passed 3 of 3.
- Checks: `pnpm check`, UI 1194 and Rust 967 tests.

## 2026-12-20: Limits from APX chats (D-124)

- Found why APX profiles showed no limits: APX runs `claude -p` (headless), where Claude Code never runs the status line. The usual account was also
  stale (4% in Pewit vs 28% in APX). Pewit now reads APX's `config.json` read-only (limits per account and profile names, nothing else), once an APX
  profile folder is added; per account the newer report wins. The rings say when the limits were reported and warn after 30 minutes. "Add APX
  profiles" uses APX's profile names.
- Checks: `pnpm check`, UI and Rust tests.
- Verified against the real APX file (ignored test `real_apx_smoke`): usual account 31% / 34%, AIF 99% / 38%; first read 51 ms, cached after.
- Open: confirm in the app with real APX chats.

## 2026-12-20: Phase 17G, extra log folders (D-122)

- Branch `feat/usage-extra-roots` (on top of the Code tab restyle). Add other Claude config folders (an APX profile) in Settings; sessions carry
  their origin (`source`, migration 0016); the Code tab tags them and filters by origin. Changing the list forgets the counts and reads all logs
  again. Corrected D-120: an APX profile's `settings.json` is a symlink to `~/.claude/settings.json`, so its Claude sessions run the entry too.
- Checks: `pnpm check`, UI and Rust tests.
- Open: the 17G checklist in TESTING.md with real APX profiles.

## 2026-12-20: Limits per Claude account (D-123)

- Found that each APX profile is its own Claude account but all share one `settings.json` (symlink), so one limits file mixed accounts. The helper now
  writes a file per `CLAUDE_CONFIG_DIR` (hash key), the summary carries `sourceLimits`, and the Code tab chips moved above the rings and choose the account.
  Settings shows each folder's recent projects and limits to tell profiles apart. Corrected the wrong claims in D-120 and D-122.
- Open: the D-123 checklist in TESTING.md. Not built: tokens per source, Codex limits.

## 2026-12-20: Extra log folders (D-122)

- Branch `feat/usage-extra-roots` (on top of the Code tab restyle). Folders the person adds (a Claude config folder such as an APX profile) are read like
  `~/.claude`; sessions carry a source name (migration 0016); Settings lists, renames and removes them and can add the APX profiles found; the Code
  tab tags sessions and filters by source. Corrected D-120: the APX profile's `settings.json` is a link to `~/.claude/settings.json`.
- Checks: `pnpm check`, UI and Rust tests.
- Open: the D-122 checklist in TESTING.md. Not built: per-source totals, Codex folders.

## 2026-12-20: Phase 17G, extra log folders (D-122)

- Branch `feat/usage-extra-roots` (on top of the Code tab restyle). Settings → Agent usage → Other log folders (add a folder, add APX profiles,
  rename, remove); sessions carry the folder's name (migration 0016); the Code tab tags each session and filters by origin. Counting is total across
  sources. Also corrected D-120: APX profiles' `settings.json` is a symlink to `~/.claude/settings.json`, so they share the status line entry.
- Checks: `pnpm check`, UI and Rust tests.
- Open: the 17G checklist in TESTING.md with real profiles.

## 2026-12-20: Code tab restyled after the v2 design

- Branch `feat/usage-code-design`. The rings are one card (5 hour outer, 7 day inner, the 5 hour share in the middle, each window's text beside
  them) with a "Today by project" bars card next to it; session rows show tokens and a live bars mark, a row that may be waiting has a clay
  outline. Same data and strings otherwise; no new decision.
- Follow-up: the rings are coloured by share used (green under 50%, yellow to 75%, orange to 90%, red above; no colour without a budget) with
  new `gauge-*` tokens that are the same in Paper and Ink (the notch is always black); the hero card is shorter and puts the two windows side
  by side when nothing is beside it; "last read" moved to the header and the Projects note into the tab name, so the list gets the room.
- Checks: `pnpm check`, UI tests.

## 2026-12-20: Phase 17E, Next up (D-121)

- Branch `feat/calendar-next-up` (on top of D-120). EventKit read only (`native/calendar.rs`), pure rules (`domain/calendar.rs`: events to show, the
  only links Join may open), thin commands, one stored setting; Home card with Join, Settings → Calendar; `Info.plist` usage text and the
  calendars entitlement. New dependency `objc2-event-kit` (approved by the author).
- Checks: `pnpm check`, UI tests, Rust tests.
- Open: the 17E checklist in TESTING.md (needs a Mac with calendars; the permission dialog and the signed build).

## 2026-12-20: Exact limits from Claude Code (D-120)

- Branch `feat/usage-claude-limits` (on top of 17D). Verified on Claude Code 2.1.348 that the status line input carries `rate_limits`
  (matches APX). `pewit-mcp statusline` writes the two windows; Settings adds or removes one `statusLine` entry by text edit with
  confirmation and backup; rings and the reset time use it, with the budget as the fallback. Never touches a status line of the person's.
- Checks: `pnpm check`, UI and Rust tests, `cargo test -p pewit-mcp-helper`; the helper was also run by hand on a sample input.
- Open: the D-120 checklist in TESTING.md with the built app. Not built: automatic limit from usage history, Codex limits.

## 2026-12-20: Phase 17D, the Code tab (D-119)

- Branch `feat/usage-code-tab` (on top of 17C). New dock module `code` with rings, Sessions, Today and Projects; Settings →
  Agent usage (switch, budgets, delete and read again); `useUsage`, `format.ts`, EN and ID strings. The notch window gets the
  read commands plus the switch. The generated types now use `number` (they were `bigint`).
- Checks: `pnpm check`, UI tests, Rust tests; see the PR.
- Open: the 17D checklist in TESTING.md (needs the built app). Not built: folder to Space links, providers on or off.

## 2026-12-20: Phase 17C, live status (D-118)

- Branch `feat/usage-live-status`. `domain/usage/state.rs` (working, waiting, done, idle with timeouts); `UsageSessionView.state`;
  three new Now kinds (`agent_waiting`, `agent_done`, `agent_working`) shown on Home with no button, only while the reader is
  on; only "waiting" is urgent. The Home list is read every 20 s (was 60 s) because states change with time.
- Left for 17D: opening the agent's app (the log does not name the terminal or editor).
- Open: the 17C checklist in TESTING.md (needs a real agent session).

## 2026-12-20: Phase 17B, the usage reader (D-117)

- Branch `feat/usage-reader`. Rust only: parsers (Claude Code, Codex), folding into 15-minute buckets and per-session
  totals, migration 0015, incremental reading with the offset committed with the counts, a watcher that starts only when
  the module is on, thin commands and a typed `lib/ipc/usage.ts` (no UI yet: 17D).
- D-117 amends D-103: no price list (only the cost a log reports), off by default, no path stored, many more stats
  (thinking, cache hit ratio, tool steps, sub-agents, lines changed, API and tool time, web searches).
- Checks: `pnpm check`, Rust 902 tests, UI 1,102 tests; real history of 3.3 GB read in 1.8 s (release), second pass 7 ms.
- Open: the clean-Mac permission check (TESTING.md). Next: 17C (live status), then 17D (the Code tab).

## 2026-12-20: Phase 17A, the spike on real logs (D-103)

- Branch `docs/usage-spike-17a`. Read the author's Claude Code and Codex logs for **structure only** (keys, types, token
  numbers, timestamps; a script that never printed text) and wrote D-103 from it. Facts that change the plan: an API
  message is several lines with the same usage (count by `message.id`); cache reads are 97% of tokens (so the budget
  leaves them out); sub-agents write their own files; the directory name cannot be decoded (use `cwd`); Claude's log has no
  "waiting for approval" signal; Codex 0.177.4 logs have only a token total and no model.
- Made-up fixtures with a marker string for text that must never be read: `src-tauri/tests/fixtures/usage/`.
- No code changed. Next: 17B (the reader, in Rust, pure and tested), first confirming the prices with the author.

## 2026-12-20: Release 1.0.0-beta.12

- Branch `chore/release-1.0.0-beta.12`. Version `1.0.0-beta.12` in `package.json`, `tauri.conf.json`, `Cargo.toml`, the MCP
  helper's `Cargo.toml` and `Cargo.lock`; the changelog section is dated 2026-12-20; R-022, R-025 and R-030 are Done in
  the roadmap. Phase 16 (the island round 2, the easier AI access setup, the Settings sidebar) ships in this beta.
- The 16G items that need a person (VoiceOver, the timed MCP test, the budget numbers) are in `TESTING.md` and stay
  unticked until the author reports them.

## 2026-12-20: Agent row says what is not allowed yet (16F) and the 16G checklist

- Merged #107. Branch `feat/agent-not-allowed-yet`. `AiAccessSection`: a line "Cannot add ... yet." (from
  `missingAddTools`) with "Change access", which opens the agent's access editor; not shown for a revoked agent or one
  that can already add everything. EN and ID, three tests. 16F is done.
- `TESTING.md`: Phase 16G checklist (UX review, budget, the timed MCP test, docs and release), marked where it needs
  the author. The MCP tool list stays complete, as the plan says.

## 2026-12-19: Module registry and dock tabs setting (16E, D-116)

- Merged #105 and #106. Branch `feat/island-modules`.
- Rust: `domain/island_modules.rs` (sanitising, 5 tests), `island_modules_get/set` in `native/notch.rs` (event
  `notch://modules`), the setting in `services/settings.rs`, permissions (notch: get; Settings: get and set).
- Page: `features/island/modules.ts` (registry, order, hide, move), `Dock` takes `tabs`, `useIslandModules`,
  `DockTabsSetting` in General, Home takes over when the open tab is hidden. EN and ID. Tests for each layer.
- The first 16E item (tabs in the dock, Space chip, search, scan, Settings in the header) was already in place from 16C.

## 2026-12-19: Panel height follows Home (16D, D-115)

- Branch `feat/island-panel-height`, stacked on #105. `usePanelHeight` (measures Home's column, `fitBody`), `useDockZone`
  takes `{ lift, body }` and reports the body too (shrinks after 260 ms), `notch_set_dock(dock, body)`, `body_height`
  and `BODY_HEIGHT` in `notch.rs`; the page lifts the dock and the glow. Tests for each layer.
- 16D is done except the focus/timer item (needs Phase 18).

## 2026-12-19: Home cards (16D, D-114)

- Merged #103 and #104 (squash; #104 rebased onto main first). Branch `feat/island-home-cards`.
- `features/island/HomeCards.tsx` (next reminder, today, notes, docs; one row of four), `HomeView` takes `cards`, wired in
  `NotchPanel` from the session. EN and ID strings, tests (content, quiet reminder, tab opens, tab order, a11y).
- Left for its own change: per-tab panel height (fixed window, D-108).

## 2026-12-19: The notch steps aside under a full-screen app's menu bar (D-113)

- Pointer follower: `menu_bar_revealed` and `in_menu_bar_strip` (pure, tested); event `notch://menubar`
  (`onMenuBar`); the page fades the closed notch out while that menu bar is down. Branch `feat/notch-gestures-floating-pill`.

## 2026-12-19: Phase 16C part 2, the rest (stacked on #103)

- Click-through beside the dock (D-110): `PointerZone` has an extra box (the dock) and the body without the dock band;
  `notch_set_dock` (only while open; the box is forgotten when the panel leaves the open state); the page measures the
  dock from layout offsets (`useDockZone`), and `Dock` is now as wide as its content so it can be measured. Tests for
  the zone, bad boxes and the hook.
- Swipes (D-111): `swipe.ts` (pure: distance, one swipe per gesture, direction from natural scrolling, lists keep their
  scroll), `useSwipe` on the root's `onWheel`, the setting `notch_swipe` (`notch_swipe_get/set`, `notch://swipe`),
  a switch in Settings, EN and ID. Tests for each layer and for the panel.
- Floating pill (D-112): `domain/pill.rs` (gap, clamp, parse), `Found` and `layout_of` (the layout has `gap` and
  `floatOffset`), the offset in `detect`; `notch_float_to` (moves the layout, window and zone as one, saves on release),
  `place_pill` at start, `apply_state` shared with `notch_set_state`; the pointer follower holds the zone while a drag
  goes on. Page: `useFloatDrag`, round top corners, no ears, a gap. Tests for each layer.

## 2026-12-19: Phase 16C part 2, hover waits and full screen (D-109)

- Merged #102 (closed pill, fixed notch window D-108, motion). Branch `feat/notch-hover-settings`.
- `domain/hover.rs` (limits 100 to 1000 ms, defaults 100/250, parsing, 4 tests); `Services::notch_hover_get/set` (one
  transaction); commands `notch_hover_get/set` (emits `notch://hover`); permissions: notch gets, Settings gets and sets.
- Pointer follower: `PointerZone` knows whether its state is quiet in full screen; `follow()` is pure (enter, leave, held
  until the pointer leaves, never held when open), with tests; `covers_display()` with tests; the window list is read
  once per entry. The display is also recorded on a Mac without a notch.
- UI: `useNotch` takes `openDelayMs` (a pass over the notch does not open it) and `closeDelayMs`; `useNotchHover` reads
  and follows the setting and ignores bad values; Settings → General has two rows of four steps. EN and ID.
- Not yet checked on a Mac: the full-screen guard and the waits (checklist in `TESTING.md`).

## YYYY-MM-DD: short title
- Done: ...
- Decided: ... (D-xxx)
- Changed docs: ...
- Next: ...
```

## 2026-12-19: Phase 16C part 2 (first slice), the closed status pill

- Done: new notch state `pill` (Rust frame `layout.pill`, `NotchState::Pill`, TS `useNotch(api, { pill })`: rests as
  the pill, peek returns to it, a shrink to a smaller rest size moves the window last); `NowList.urgent`; the page reads
  Now at start, on change and every 60 s; the setting `island_status` (`island_status_get/set`, event
  `island://status`); the pill's dot and count and its VoiceOver name; Settings → General switch. UI 1,033 tests,
  Rust 795 + 9 + 4 (two `crashlog` tests failed once, then passed twice: a flaky pre-existing test).
- Decided: D-107.
- Not done: the floating pill without a notch (draggable, remembers its place), hover delay settings, swipe gestures,
  hiding in a full-screen app, click-through beside the dock. All native; they need a Mac with a notch to check.
- Next: those, as their own PR, with the author checking the real panel.
- Fix after screen recordings (frames cut with ffmpeg at 60 fps): going from the peek back to the pill the shape's
  width dipped (338, 286, 228 pt) and grew to 272, and in a second recording the left edge jumped right for one frame.
  Cause: the shape was a `clip-path` inset measured from the native window's size; the window shrinks in the
  middle of a move and can lag the page by a frame, so the numbers changed under the shape. The shape and its
  ears are now placed from the window's centre and top in percentages (`inset(0 calc(50% - w/2) calc(100% - h) ...)`,
  ears `calc(50% ± w/2)`), so resizing the window changes nothing that is drawn. Measured reference notch
  (Vorssaint): open about 400 ms in all, shape about 170 ms, content fades in from about 170 ms; Pewit's is 420 ms for
  the shape and ends near 800 ms. Timing tokens not changed yet.
- Third recording (cropped to the notch, 60 fps): the pulse of the pill's dot is smooth; the glitch was a one-pixel
  hairline between an ear and the body on half-pixel positions. Each ear now reaches 1 px under the body.
- Fourth recording (both sides flicker when the pill closes): in one frame the whole window content sat about 72 px
  to the right and was clipped on the right. Cause: `notch_set_state` called `set_position` and then `set_size`,
  two AppKit frame changes, and the screen showed the narrower window's origin with the old width in between.
  The panel now moves and resizes in a single `setFrame:display:` on the main thread (`appkit_rect` converts the
  top-left frame, with a test). Not yet checked on the real notch.
- That was not it: the app ran the fix and the flicker stayed. Frame 122 shows the window already at its new size
  with the WebView's picture for the old one. A WebView repaints after its window resizes, so the window now never
  resizes (D-108): it keeps the open panel's frame, and a pointer zone per state (a polling thread that toggles
  `ignoresMouseEvents` and sends `notch://pointer`) replaces the tracking area. Page: the shape is laid out in the open
  frame in every state (new test). Not yet checked on the real notch.
- Confirmed on the real notch: the flicker is gone. Then the rhythm, closer to the reference notch (about 400 ms
  from hover to settled content): peek 260 ms and open 320 ms with a light spring (`--ease-spring`, about 5%
  overshoot, which the fixed window now has room for), close 220 ms (`COLLAPSE_MS` follows it, with a test), island
  shape 340/240 ms; content starts at 110 ms with a 30 ms stagger and shorter reveals; leaving takes 110 ms instead of
  70, so the peek's words fade with the shrinking shape instead of cutting before it. DESIGN.md motion table updated.

## 2026-12-19: Phase 16D (first slice), Home and the Now list

- Done: `domain/now.rs` (pure ranking, 6 tests), `Services::now_list`, command `now_list` (allowed for the notch window
  only, in `pewit-notch`), `useNow`, `HomeView`, the Home tab in the `Dock` and `NotchPanel` (`PanelContent` takes a
  `home` node). UI 1,027 tests, Rust 792 + 9 + 4, `check:web`, clippy and format clean.
- Decided: D-106 (a near reminder outranks overdue todos).
- Not done: the closed pill with status, the floating pill without a notch, hover and gesture settings, click-through
  (native, need a Mac with a notch to check), small cards and per-tab height.
- Next: 16C part 2 as its own PR, then 16E.

## 2026-12-19: Phase 16F, MCP onboarding

- Done: `agent_create` takes the write tools, so an agent is made with its access level; new `agent_rotate`; the first
  authenticated call sends an `agent` change event (`AgentScope.first_use`, `AgentChange::connected`). UI: `AccessPicker`,
  `ConnectPanel` (token once, setup per client, connected status, 60 s hint, setup again, new token),
  `agentAccess.ts`, `connectClients.ts`; the old Changes editor uses the picker. UI 1,013 tests, Rust 783 + 9 + 4.
- Decided: D-101 accepted. The "not allowed yet" row hint is left out (refused calls are not recorded).
- Changed docs: `MCP.md`, `TESTING.md`, plan, `DECISIONS.md`, `CHANGELOG.md`.
- Next: 16C part 2 with 16D.

## 2026-12-19: Phase 16C part 1, Ink, floating dock and glow

- Done: the notch page is always Ink (`useAppearanceSync(api, 'ink')`, applied before the saved look is read). The
  open window is 78 pt taller (`NotchLayout.dock`, Rust and TS) and the new `Dock` (tabs capsule and a "+" orb) is
  drawn in that space outside the clip-path shape; the Space moved to the header's left flank; the body is black.
  The glow shows while a todo is overdue. Tests: `Dock` (7 cases), `NotchPanel` (open panel: frame asked for,
  dock, header flanks, tab change, glow, accessibility), the Ink override, and the Rust geometry. UI 1,006
  tests, Rust 779 + 9 + 4, `check:web`, clippy and format clean.
- Not seen yet: the native panel itself (the page was exercised in jsdom only); the manual checklist in `TESTING`.
- Next: 16C part 2 (closed pill with status, floating pill without a notch, hover and gestures, VoiceOver).

## 2026-12-19: Phase 16B, island motion tokens and design

- Done: the island's motion tokens in `tokens.css` (shape grow and shrink, content in and out, reveal, delay and
  stagger, micro, status), `.island-glow` and `.island-rise` with a still version for Reduce Motion, and helpers in
  `lib/motion.ts` (`revealStyle`, `revealTransition`, `revealDelayMs`). The notch page now takes its durations from
  them (no raw value left; the island spring went from 460 to 440 ms to fit the 450 ms limit, the island content
  delay from 90 to 80 ms). A test fails on a raw duration or easing in `app/notch`, on a motion over 450 ms, on a glow
  outside 1.5 to 3 s, and when the script numbers and the tokens differ. `DESIGN.md`: motion table and the island
  shell spec (pill states, open island, dock, glow, Now list, cards). Four mockups in Imagine > UI Design.
- Checks: UI tests 991, `check:web` and format clean.
- Next: the author reviews the mockups; then 16C, the shell.

## 2026-12-19: Phase 16A, the Settings sidebar

- Done: `SettingsLayout` and one section list (`settingsSections.ts`) replace `SettingsTabs`; Appearance split out of
  General; search by name and keyword (⌘F, Enter opens the first match, Esc clears); arrows, Home and End move between
  sections; status line (AI access) and a confirmed reset (General, Appearance); icon-only below 700 px. Five icons
  added. Plans #95 and #96 merged first. Checks: UI tests 986, `check:web` and format clean. Looked at in the browser
  (the native side is missing there, so General shows its error line).
- Decided: D-102 as planned.
- Changed docs: `IMPLEMENTATION_PLAN` (16A ticked, what is left), `CHANGELOG`, `WORKLOG`.
- Next: 16B, motion tokens and the island mockups.

## 2026-12-19: Plan for the island (Phases 16 to 18)

- Done: assessed NotchOne, Vorssaint, Atoll and DynamicNotch (`ISLAND.md`: licences, motion tokens and limits, module
  rules). Wrote Phase 16 (beta.12: island shell, Home "Now", easier AI access setup), Phase 17 (beta.13: AI usage,
  agent status, Next up) and Phase 18 (beta.14: clipboard, shelves, timers, music spike). Roadmap R-022 to R-030.
- Decided: D-100 (accepted), D-101 (proposed), D-102 (accepted: Settings sidebar, first in Phase 16 as 16A). The references are GPLv3, so clean-room only.
- Changed docs: `ISLAND`, `IMPLEMENTATION_PLAN`, `ROADMAP`, `DECISIONS`, `AGENTS`, `WORKLOG`.
- Next: author approves the plan; Phase 16A (Settings shell).

## 2026-12-19: Plan and roadmap status brought up to date

- Done: checked the plan and roadmap against the CHANGELOG and the code. Roadmap: R-006 (check-in), R-007 (updater, key
  set and feed live), R-017 and R-015 (beta.6) and R-019 (beta.11) are Done; R-018 is Partly (diagrams and the CI
  deploy of Phase 12 are open). Plan: ticked the Phase 14 release, the beta.6 and beta.10 release steps and the
  updater keys; Phase 12's heading says what shipped.
- Changed docs: `IMPLEMENTATION_PLAN`, `ROADMAP`, `WORKLOG`.

## 2026-12-19: Release 1.0.0-beta.11 prepared

- Done: PRs #88 to #93 (Phase 15) merged to `main`; on `main` UI tests 980, Rust 778 + 9 + 4, checks clean. Version
  set to `1.0.0-beta.11` in the app, Tauri, Cargo and the MCP helper; `CHANGELOG` section dated, with its headings
  merged (Added, Changed, Fixed, Security). The release holds Phases 13, 14 and 15.
- Changed docs: `CHANGELOG`, `IMPLEMENTATION_PLAN` (phase headings), `ROADMAP` (the Phase 15 card done and renumbered R-021: R-017 was already the beta feedback card), `WORKLOG`.
- Next: merge the release PR, tag `v1.0.0-beta.11`, read the draft release and publish it; update the Homebrew cask.

## 2026-12-19: Phase 15F: editor review and budget (D-099 accepted)

- Done: UX review round 2 for the editor journeys (no S1; U-010 to U-013). Budget: `MarkdownEditor` chunk +36.1 kB
  (gzip +11.5 kB) against main, inside 40 kB (12 kB); jsdom: 5,000-line doc opens in 45 ms, typing p50 0.37 ms.
  KI-053 (Esc in a table), KI-054 (table source while editing). The WYSIWYG roadmap card renumbered R-020 (R-018 was
  already the shared page).
- Decided: D-099 accepted, with how it landed.
- Changed docs: `IMPLEMENTATION_PLAN` (15F), `UX_REVIEW`, `PERFORMANCE`, `KNOWN_ISSUES`, `ROADMAP`, `DECISIONS`,
  `WORKLOG`.
- Next: run the `TESTING.md` 15A to 15E lists on a build, then release with the author's go-ahead.

## 2026-12-19: Phase 15E: dragging popped notes (D-099)

- Done: the popped note's title is a button sized to its content (`DragTitle.tsx`); a press that moves more than
  4 points calls `startDragging`, a click edits it in place (Enter to the text, Esc restores). A free strip and the
  save state carry the drag region. The sticky header was checked: no field in its row, already fine. EN and ID.
  Tests: UI 980.
- Changed docs: `IMPLEMENTATION_PLAN` (15E), `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 15F (review, budget, release notes).

## 2026-12-19: Phase 15D: tables (D-099)

- Done: `tables.ts` (read the table at the cursor into cells with escapes kept; move between cells, add or delete rows
  and columns, align, delete, tidy, leave; cells from HTML and tab-separated text), `tableEditing.ts` (Tab, Shift+Tab,
  Enter, Esc in a table; `|` written `\|`; tidy once the cursor leaves; paste a spreadsheet or HTML table as plain
  text then a table, so ⌘Z gives the text back), `TableBar.tsx` (shows in a table, `⌥F10`, alignment pressed),
  `TablePicker.tsx` (8×8 grid from the toolbar and `/table`), grid cells place the cursor where clicked. Aligned
  columns are at least `:---:` wide. EN and ID. Tests: UI 976.
- Changed: paste-as-plain-text with `⌘⇧V` replaced by undo back to the plain text (no such item in the Edit menu).
- Changed docs: `IMPLEMENTATION_PLAN` (15D), `ARCHITECTURE`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 15E (dragging popped notes).

## 2026-12-19: Phase 15C: the top toolbar and the `/` menu (D-099)

- Done: `EditorToolbar` in groups with a text style menu, pressed states that follow the cursor
  (`EditorControl.state`/`subscribe`) and a "More" menu for groups that do not fit (`groupsThatFit`);
  `DropdownMenu` takes `tabIndex`/`onFocus` so it can be a toolbar stop. `SlashMenu` with `slash.ts` (opens after a
  `/` at a line start or after a space, never in code, links or tables; filters by EN and ID words; arrows,
  Enter/Tab, Esc; ARIA combobox on the text). `insertTable` (2×3 for now) and a `table` command. EN and ID. Tests:
  UI 944.
- Changed docs: `IMPLEMENTATION_PLAN` (15C), `ARCHITECTURE`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 15D (tables).

## 2026-12-19: Phase 15B: the floating toolbar (D-099)

- Done: `FloatingToolbar.tsx` over a resting selection in every editor (doc, panel note, popped note): bold,
  italic, strikethrough, code, link field in place (`linkEdit.ts`: http, https, mailto, #heading; bare domains get
  https), a text style row, quote; pressed states; hides while typing, composing, dragging, in code and tables;
  Esc closes it without reaching the note; `⌥F10` focuses it; `⌘K` with a selection opens the link field. Pure show
  and place rules in `bubble.ts`; a shared `useRovingFocus` for both toolbars. EN and ID. Tests: UI 925.
- Changed docs: `IMPLEMENTATION_PLAN` (15B), `ARCHITECTURE`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 15C (full top toolbar and the `/` menu).

## 2026-12-19: Phase 15A: cursor fix, quiet marks, one command list (D-099)

- Done: the missing cursor traced to CodeMirror drawing it only while `document.hasFocus()` is true (false in a
  non-activating panel, and not re-read when a window becomes active); `caretFocus.ts` fixes both. Marks now show
  per span (`liveMarkdown.ts`, `marksMode` facet); "Markdown marks: While editing / Never" in Settings → General,
  carried in `Appearance` (Rust `prefs.markdown_marks`, `#[serde(default)]`) so every editor follows at once; in
  Never, Backspace/Delete beside hidden marks remove letters, not marks. `commands.ts` + `commandKeys.ts` as the one
  command list; new strikethrough, code, headings, quote, code block, divider. Settings → Shortcuts lists the keys
  from the same data. EN and ID. Tests: Rust 778 + helper 13, UI 902.
- Changed docs: `IMPLEMENTATION_PLAN` (15A), `ARCHITECTURE`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 15B (floating toolbar).

## 2026-12-19: Phase 14 merged; Phase 15 planned (editor, D-099 proposed)

- Done: PRs #80 to #86 merged in order into `main`; CI and Native green on `main`. Planned Phase 15 (15A to 15F):
  cursor fix, marks per span, one command list, floating toolbar, full toolbar and `/` menu, table tools, popped note
  dragging, review and release. Found the causes: marks hide per line (`liveMarkdown.ts`), the popped note's title
  field fills its drag row (`PoppedNoteView.tsx`).
- Decided: D-099 (proposed).
- Changed docs: `IMPLEMENTATION_PLAN` (Phase 15), `ROADMAP` (R-017, R-018), `DECISIONS`, `WORKLOG`.
- Next: 15A after the author agrees with the plan.

## 2026-12-19: Phase 14F: AI access hardening (D-098)

- Done: security review of 14B to 14E against the threat model (`SECURITY.md`, F1 to F7). Fixed: tool names in the
  log (only known names), the helper's unbounded reads from the agent and from Pewit, and the helper stopping on
  invalid UTF-8. Seeded fuzz tests for the socket (3,000 requests, every tool, scope never crossed; random bytes) and
  the helper (2,000 messages); a test that doc titles stay inside their Space folder; the contract test now checks
  the tool list against `agent::TOOL_NAMES`. Budget check: idle CPU 0 ms, +0.6 MiB started, +2.4 MiB after a call.
  Tests: Rust 776 + helper 13, UI 868.
- Decided: D-098 (accepted: KI-049, KI-050, KI-051; KI-052 recorded for D-097).
- Changed docs: `SECURITY`, `PERFORMANCE`, `KNOWN_ISSUES`, `ROADMAP` (R-012 Done), `TESTING`, `CHANGELOG`,
  `DECISIONS`, `IMPLEMENTATION_PLAN` (14F), `WORKLOG`.
- Next: merge the Phase 14 PRs (#80 to #86) after review, then cut the release with the author's go-ahead.

## 2026-12-19: Phase 14E: docs and links by agents (D-097)

- Done: `doc_create`, `doc_append` (Undo only while the doc is unchanged), and `share_create`, `share_status`,
  `share_revoke` with an approval in Settings → AI access every time (Deny first and focused, 2 minutes then no,
  checked again at approval). Migration 0014; `domain/approval.rs`; `services/agent_shares.rs`; `agent_run` as the
  socket's one entry point; `docs_save` and `docs_read` gained transaction variants; a failed write puts a doc's file
  back. The island announces a request, or Settings comes forward; a new request switches Settings to AI access.
  Helper lists 16 tools. EN and ID. Tests: Rust 772 + helper 11, UI 868.
- Also fixed (14D, PR #84): the AI access screen no longer leaves an unhandled error when the change event cannot be
  heard.
- Decided: D-097.
- Changed docs: `MCP`, `DECISIONS`, `ARCHITECTURE`, `SECURITY`, `PRIVACY`, `TESTING`, `CHANGELOG`,
  `IMPLEMENTATION_PLAN` (14E), `WORKLOG`.
- Next: 14F (security review, protocol fuzzing, budget check, release docs).

## 2026-12-19: Phase 14D: careful writes by agents (D-096)

- Done: `todo_add`, `todo_complete`, `note_add` and `reminder_add`, each off per agent (Settings → AI access →
  Changes); migration 0013 (`agent_tools`, `agent_activity`); one transaction per write for the switch, the
  idempotency key, the scope, the change and the log entry; 20 writes a minute; Agent activity with Undo in Settings;
  `IslandKind::Agent` for the first change of the day; windows reload after every change. The todo, note and reminder
  services now expose `_tx` functions so a write and its log share one transaction. Helper lists 11 tools with
  `readOnlyHint: false` on the writes. EN and ID. Tests: Rust 751 + helper 11, UI 864 (each write and its undo, keys,
  scope, limits, a crash between the change and the log entry).
- Decided: D-096.
- Changed docs: `MCP`, `DECISIONS`, `ARCHITECTURE`, `SECURITY`, `PRIVACY`, `TESTING`, `CHANGELOG`,
  `IMPLEMENTATION_PLAN` (14D), `WORKLOG`.
- Next: 14E (docs and sharing by agents, with an approval in the app).

## 2026-12-19: Phase 14C: the pewit-mcp helper and APX setup (D-095)

- Done: `src-tauri/mcp-helper` (MCP over stdio: initialize with version choice, tools/list from `tools.json`, tools/call
  forwarded to the socket, clear errors for "not running", no token, versions); Cargo workspace; `scripts/build-mcp.mjs`,
  `externalBin`, a `build.rs` guard (real helper in release, a placeholder in debug); `agents_helper_path` and the
  ready-to-paste MCP settings in Settings → AI access; CI builds the helper and runs it against the real socket; EN and
  ID. Tests: Rust 731 + helper 11 (4 run the binary over stdio), UI 862.
- Decided: D-095.
- Changed docs: `MCP`, `DECISIONS`, `ARCHITECTURE`, `SECURITY`, `PRIVACY`, `TESTING`, `DEVELOPMENT`, `CHANGELOG`,
  `IMPLEMENTATION_PLAN` (14C), `WORKLOG`.
- Next: the author connects APX (checklist 14C), then 14D (careful writes).

## 2026-12-19: Phase 14B: the read-only MCP server and Settings → AI access (D-094)

- Done: migration 0012 (`agents`, `agent_spaces`); `domain/agent.rs` (wire format, token shape and hash, limits, rate
  limiter, paging, chunking); `services/agents.rs` (switch, create with a token shown once, Spaces, revoke, remove,
  authenticate with archived Spaces left out); `services/agent_tools.rs` (seven read-only tools, scope filter, out of
  scope is `not_found`); `native/mcp.rs` (private socket, bounded lines, 4 connections, 2 s per call, stale socket
  replaced, removed on off and quit); seven commands for Settings only; the AI access tab; EN and ID. Tests: Rust 729
  (socket permissions, over the wire, oversized requests, concurrent calls while writing), UI 862.
- Changed docs: `MCP`, `ARCHITECTURE`, `SECURITY`, `TESTING`, `CHANGELOG`, `IMPLEMENTATION_PLAN` (14B), `WORKLOG`.
- Next: 14C (the `pewit-mcp` stdio helper and the APX setup).

## 2026-12-19: Phase 14A: MCP design and threat model (D-094, proposed)

- Done: `docs/MCP.md` (stdio helper to a `0600` Unix socket, tokens and Space scope, read-only tool table, later write
  tools, limits, errors, versions); threat model in `SECURITY.md`; `PRIVACY.md` note; docs map in `AGENTS.md`. No code.
- Decided: D-094 (proposed; accepted when the author approves the PR).
- Changed docs: `MCP`, `DECISIONS`, `SECURITY`, `PRIVACY`, `IMPLEMENTATION_PLAN` (14A), `AGENTS`, `WORKLOG`.
- Next: 14B (read-only server and Settings → AI access).

## 2026-12-19: Phase 13G: preview before sharing (D-093)

- Done: `share_preview` (the exact payload, nothing sent, works with sharing off) with Rust tests; the page's view code moved to `viewer/page.ts` (`docView`, `listView`, `previewOf`) and used by both `main.ts` and the app; `missingParts` (pictures, diagram fences); the page's DOMPurify hook on its own instance; `SharePreview` (shadow root with the scoped page stylesheet, marks, links held, Escape, focus back) loaded lazily from the Share dialog; EN and ID strings. Tests: Rust 691, UI 857, Worker 75, viewer 355, Playwright Chromium 25.
- Decided: D-093.
- Changed docs: `IMPLEMENTATION_PLAN` (13G ticked), `DECISIONS`, `ARCHITECTURE`, `SECURITY`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: merge #77, #78 and this PR in order, redeploy the Worker (lists and the `page.ts` refactor), manual checklists, then release beta.11 (exit of Phase 13).

## 2026-12-19: Phase 13F: tick tasks in the reading view (D-092)

- Done: `render/taskToggle.ts` (boxes to source lines with the page's own renderer, quotes flagged, code ignored, the one-character edit with CRLF kept); `useTaskToggle` (save with the file's hash, conflict reload, undo); tickable boxes in `RenderedMarkdown` and `ReaderView` (named by their task, "Undo tick", ⌘Z); `docs_save` for the reader window; EN and ID strings. The editor already had boxes and ⌘Enter. UI tests 845.
- Decided: D-092.
- Changed docs: `IMPLEMENTATION_PLAN` (13F ticked), `DECISIONS`, `TESTING`, `CHANGELOG`, `SECURITY`, `WORKLOG`.
- Next: 13G (preview before sharing).

## 2026-12-19: Phase 13E: share a list of todos (D-091)

- Done: `domain/share_list.rs` (payload version 3, item keys, limits, fingerprint) and `services/share_list.rs` (offer, member checks, what a list shows); migration 0011 (`shares` rebuilt for the `todos` kind, `share_todos`), with an upgrade test that a beta.10 bundle survives; the share service now works for every kind through one `Shown` with a body per kind; todo and Space changes poke the sync; viewer `list.ts` (groups by the reader's date, priority, ticks by key, one count, Hide done, Download .md); a shared Node and Rust vector `v3.json`; "Share list…" in the todo header, `ListChoice` in the dialog, "List · N todos" in Settings; EN and ID strings. Tests: Rust 689, UI 832, Worker 75, viewer 354, Playwright Chromium 25 (WebKit clicks fail on this Mac on `main` too, so WebKit is left to CI).
- Decided: D-091.
- Changed docs: `IMPLEMENTATION_PLAN` (13E ticked), `DECISIONS`, `ARCHITECTURE`, `SECURITY`, `TESTING`, `CHANGELOG`, `services/share/README.md`, `WORKLOG`.
- Next: 13F (task lists inside Pewit), then 13G; deploy the Worker so the page can show lists before beta.11 ships the app side.

## 2026-12-19: Phase 13D: bundles (D-090)

- Done: `domain/share_bundle.rs` (finding and rewriting links); payload version 2 with a shared Node and Rust vector; migration 0010 (`share_docs`); the offer, create, update, changed-since-shared and revoke for bundles; the dialog checklist with sizes; the page's row of docs and in-place links, in jsdom and in Chromium and WebKit; EN and ID strings. PR #75 (13C) merged first, after a slow-machine timing test was loosened.
- Decided: D-090.
- Changed docs: `IMPLEMENTATION_PLAN` (13D ticked), `DECISIONS`, `ARCHITECTURE`, `TESTING`, `CHANGELOG`, `services/share/README.md`, `WORKLOG`.
- Next: deploy the Worker (viewer for bundles, 13A, 13C) and release beta.11 when the author is ready; 13E.

## 2026-12-19: Phase 13C: keep a link in sync (D-089)

- Done: migration 0009; the per-link switch and sync states in Settings; `Services::shares_sync` and a debounce thread poked by every doc and note save; one-at-a-time updates; "Updated 2 minutes ago" on the page; EN and ID strings; tests with the fake service (burst, minute limit, offline and busy recovery, too large, refused, ended, revoke race, no request when idle). PR #74 (13B) merged first; a flaky mark test in it was fixed.
- Decided: D-089.
- Changed docs: `IMPLEMENTATION_PLAN` (13C ticked), `DECISIONS`, `ARCHITECTURE`, `PRIVACY`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: deploy the Worker (13A `PATCH` and the viewer changes) with the next batch; 13D.

## 2026-12-19: Phase 13B: changed since shared, QR, copy with title (D-088)

- Done: migration 0008 and the fingerprint; `changed` on every link; the marker with Update link on doc rows, note rows, the doc window and Settings; `share_qr` with the `qrcode` crate and a drawn SVG; `share_copy_link_text`; EN and ID strings; Rust and UI tests. PR #73 (13A) merged first.
- Decided: D-088.
- Changed docs: `IMPLEMENTATION_PLAN` (13B ticked), `DECISIONS`, `ARCHITECTURE`, `CHANGELOG`, `WORKLOG`.
- Next: 13C (keep a link in sync). Scan a QR with a phone when beta.11 is built.

## 2026-12-19: Phase 13A: extend a link (D-087)

- Done: Worker `PATCH` and `expiresInDays` on `PUT` (75 Worker tests); Rust `share_extend` (transport, store, service, command, permission); "Extend link…" in the doc menu, the note menu and Settings; EN and ID strings; tests in Rust and the UI.
- Decided: D-087 (a separate `PATCH`, so extending never publishes edits).
- Changed docs: `IMPLEMENTATION_PLAN` (13A ticked), `DECISIONS`, `services/share/README.md`, `CHANGELOG`, `WORKLOG`.
- Next: the Worker is not deployed yet (deploy with the next batch); 13B.

## 2026-12-19: GitHub Actions tidy-up and share service operations

- Done: PR #70 and #71 merged; the share Worker deployed to production through the GitHub workflow (token with four permissions, scoped to `pewit.my.id`, expires 2027-12-18); smoke test 13 of 13; the smoke test now retries `/healthz` while a deploy spreads. The Native (macOS) workflow now runs on a push to `main` only when `apps/desktop/**`, `rust-toolchain.toml` or its own file changed, so Worker and docs merges no longer queue a macOS runner. An APX uptime monitor watches `https://share.pewit.my.id/healthz`; a calendar reminder is set for renewing the Cloudflare token.
- Decided: none beyond D-086.
- Changed docs: `ENGINEERING` (when CI runs), `WORKLOG`.
- Next: Phase 13.

## 2026-12-18: Phase 12E: browser tests, health check, operations (D-086)

- Done: Playwright tests in Chromium and WebKit (20 scenarios), a CI job for them, `/healthz` (49 Worker tests), a hostile corpus through the whole viewer pipeline (329 viewer tests), the written steps for CI deploy, a section in `SECURITY.md`. The tests found two real flaws (the last contents entries never marked at the end of a short page; no `lang` on the page), both fixed, and one test problem (the local rate limit stopping a run from one address).
- Decided: D-086.
- Changed docs: `IMPLEMENTATION_PLAN` (12E ticked except the CI secrets, which are the author's), `DECISIONS`, `SECURITY`, `PRIVACY`, `RELEASING`, `TESTING`, `CHANGELOG`, `services/share/README`, `WORKLOG`.
- Next: deploy `/healthz` to production and add the uptime monitor; the author adds the two CI secrets; then Phase 13.

## 2026-12-18: Phase 12A to 12D deployed; 12F and 13G proposed

- Done: PR #65 to #68 merged and the Worker deployed to `share.pewit.my.id`; the production smoke test passed. Added 12F (diagrams) and 13G (preview before sharing) to the plan as proposals, to be decided later.
- Next: 12E.

## 2026-12-18: Phase 12D: download, print, theme and text size (D-085)

- Done: Download .md, print and PDF styles, theme (Auto, Light, Dark) and text size (three steps) kept in the reader's browser, all in EN and ID; 52 new tests (viewer 290, Worker 43): byte-exact file content (non-ASCII, CRLF, 1 MB), file names, kept and refused storage, theme parity and printed colours. A test found two flaws in the file name (a leading `..` survived) and fixed. Checked on the dev service in a real browser: theme and size change at once, survive a reload, the file is the markdown, the key in the address is unchanged.
- Decided: D-085.
- Changed docs: `IMPLEMENTATION_PLAN` (12D ticked), `DECISIONS`, `DESIGN`, `TESTING`, `PRIVACY`, `CHANGELOG`, `WORKLOG`.
- Next: deploy Phase 12 so far to production (agreed to do it after 12D), then 12E. New ideas to decide: diagrams (mermaid) and a preview mode.

## 2026-12-18: Phase 12C: syntax highlighting (D-084)

- Done: highlight.js with the 20 languages as a separate file loaded on demand; output checked to be only safe spans with the same text; size, line and time limits; seven colour tokens in light and dark with a contrast test; 79 new tests (viewer 238, Worker 43) including hostile text in nine languages, a faked misbehaving library and slow-regex input. Checked on the dev service in a real browser: the highlighter is fetched only for the doc with code, the CSP holds, the console is clean, hostile HTML shows as text.
- Decided: D-084 (library, delivery, limits, no line numbers). The new dependency was agreed with the plan (D-081, Q1).
- Changed docs: `IMPLEMENTATION_PLAN` (12C ticked), `DECISIONS`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 12D download, print and theme.

## 2026-12-18: Phase 12B: reading aids on the shared page (D-083)

- Done: contents list (sticky beside the text from 64 rem, a disclosure above it on narrow screens, current section marked), copy button on code blocks with a spoken result and a select-the-text fallback, five kinds of callouts with titles in EN and ID, "N of M done" above task lists, and "Updated <date> · N min read" under the title. 64 new tests (viewer 159, Worker 42), including an out-of-range date found by a test and fixed. Checked on the dev service in a real browser (desktop light, phone dark): contents, callout colours, ticks and the unchanged key in the address.
- Decided: D-083 (footnotes and definition lists left out: each needs a new dependency).
- Changed docs: `IMPLEMENTATION_PLAN` (12B ticked), `DECISIONS`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 12C syntax highlighting.

## 2026-12-18: Phase 12A: tables, anchors, file links, fingerprinted assets (D-082)

- Done: tables in their own scrolling box with whole words, short cells kept whole, tall tables with a sticky header, alignment kept; `#` links to headings work without touching the key in the fragment; links to other files shown as muted text; the script and styles named by content fingerprint with a year of caching; 54 new tests (Worker 42, viewer 95) including a size budget. Checked on the dev service in a real browser (desktop dark, phone light), console clean.
- Decided: D-082.
- Changed docs: `IMPLEMENTATION_PLAN` (12A ticked), `DECISIONS`, `DESIGN`, `TESTING`, `CHANGELOG`, `WORKLOG`.
- Next: 12B (contents, copy button, callouts, task progress, updated date).

## 2026-12-18: Plan for Phases 12 to 14

- Done: the plan for the shared page (Phase 12: tables, anchors, file links, contents, callouts, syntax highlighting, download and print, browser tests, CI deploy, health), sharing round 2 (Phase 13: extend, "changed since shared", QR, auto-sync, bundles, checklists, ticks inside Pewit) and a local MCP server for agents such as APX (Phase 14, read-only first). Roadmap cards R-018 and R-019 added, R-012 linked to Phase 14. Open questions are listed per phase with defaults.
- Decided: D-081 answers the open questions Q1 to Q12 with the recommended defaults the author asked for. D-079 (view counts) stays deferred.
- Changed docs: `IMPLEMENTATION_PLAN`, `ROADMAP`, `WORKLOG`.
- Next: start 12A.

## 2026-12-18: Crash on a newer database, and closing Phase 11 (D-080)

- Done: found the cause of the installed beta.9 crashing at start (its database had been migrated to schema 7 by a development build of beta.10 on the same data folder; Pewit's own crash log said so). Debug builds now use their own data folder; a database from a newer Pewit is explained in a window (EN and ID) instead of an abort. Verified by launching a debug build on a throwaway folder with a future-version database: it waits in the alert and writes nothing. Phase 11 closed: beta.10 is published (DMG, update files, feed, cask).
- Decided: D-080. D-079 (view counts) stays proposed, deferred by the author.
- Changed docs: `DECISIONS`, `KNOWN_ISSUES` (KI-048), `DEVELOPMENT`, `ARCHITECTURE`, `TESTING`, `CHANGELOG`, `IMPLEMENTATION_PLAN`, `WORKLOG`.
- Next: manual Phase 11 checklist on the release build; discuss what comes after.

## 2026-12-17: Release 1.0.0-beta.10 prepared

- Done: the share Worker is deployed to `share.pewit.my.id` (production) and its smoke test passes; versions bumped to `1.0.0-beta.10`; CHANGELOG dated.
- Next: tag `v1.0.0-beta.10` on main after the merge, build with `scripts/build-release.sh` (the author types the key password), pre-release with the DMG and update files, update the cask, run the `TESTING.md` Phase 11 checklist on the release build.

## 2026-12-17: Share links, 11E: hardening and docs (D-078)

- Done: security review (logging, headers, CSP, token handling), a cron test past one page, the end-to-end run against the dev service (smoke script and the by-hand Rust test), and the docs: `PRIVACY` (no longer "planned"), `SECURITY`, `PRODUCT`, `ARCHITECTURE`, `DESIGN`, `TESTING` (Phase 11 checklist), `KNOWN_ISSUES` (KI-046, KI-047), `ROADMAP` (R-011 done), `CHANGELOG`.
- Decided: see the "11E result" list in D-078.
- Changed docs: as above.
- Next: deploy the Worker to `share.pewit.my.id`, then `chore(release): 1.0.0-beta.10` and the manual checklist in `TESTING.md`.

## 2026-12-17: Share links, 11D: the UI (D-078)

- Done: the Share menu and dialog (explainer, expiry, result, offline and error states) in the doc window, share items and the mark on notes, the mark on docs, island notices from the panels, Settings → Sharing (switch and list with Copy, Update, Remove), EN and ID strings, 20 new Vitest tests. Backend fix: an ended link no longer blocks a new one. The reader and popped-out note windows lose the sharing permission set.
- Decided: see the "11D result" list in D-078.
- Changed docs: `IMPLEMENTATION_PLAN`, `DECISIONS`, `WORKLOG`.
- Next: 11E, end to end against dev, the security review, the remaining docs, then deploy to `share.pewit.my.id` and release beta.10.

## 2026-12-17: Share links, 11C: Pewit core (D-078)

- Done: `domain/share.rs` (expiry, link, payload that matches the viewer's vector byte for byte, states), migration `0007_shares.sql` with `store/shares.rs`, `services/share.rs` (create, update, revoke, list, copy link, the retry queue, the setting) behind a `ShareTransport` trait, `services/share_http.rs` (the real transport with `reqwest`), seven commands with permissions, and the take-back hooks on every path that deletes a doc or note. 33 new tests with a fake service and a local mock HTTP server; one by-hand test makes, updates and removes a real link on the dev service from Rust.
- Decided: see the "11C result" list in D-078 (no lock while waiting for the network, one live link per item, retry rules, debug builds use dev, dependencies).
- Changed docs: `IMPLEMENTATION_PLAN`, `DECISIONS`, `WORKLOG`.
- Next: 11D, the UI (the Share menu and dialog, the Shared mark, Settings → Shared links, EN and ID strings). The seven commands are listed in `contract.test.ts` as "not called yet" until then.

## 2026-12-17: Share links, 11B: the Worker and the viewer (D-078)

- Done: `services/share/` is now a workspace package: a TypeScript Worker (create, read, update, delete, a daily clean-up of expired shares, rate limits, constant-time token check, strict headers), the viewer (reads the fragment, fetches, decrypts with the shared `format.mjs`, markdown-it with raw HTML off, then DOMPurify; EN and ID; Paper and Ink light and dark), Wrangler config for dev and production, 37 Worker tests (Miniflare), 45 viewer tests (jsdom, including a hostile-input corpus and the shared vector), a smoke script, CI steps and a deploy workflow. Deployed to `share-dev.pewit.my.id`; the smoke test passes against it and the viewer opens a real link (checked in the browser, light/dark by system setting, console clean).
- Decided: see the "11B result" list in D-078 (rate limit wording, the renamed test plugin, denied install scripts, `no-transform`).
- Changed docs: `services/share/README.md` (API table), `IMPLEMENTATION_PLAN`, `DECISIONS`, `SECURITY`.
- Next: the author creates the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets so CI can deploy dev (manual deploys from the Mac work meanwhile); then 11C, the Pewit core.

## 2026-12-17: Share links, 11A: the wire format (D-078)

- Done: `domain/share_crypto.rs` (seal, open, base64url; pure, nonce given), `services/share/format.mjs` (the same on WebCrypto), `vectors/v1.json` made by WebCrypto and checked in Rust and Node (5 and 8 tests); `aes-gcm` added (`cargo deny` clean); CI runs the Node tests; `PRIVACY.md` and `SECURITY.md` drafts marked as planned; plan 11A ticked.
- Decided: nothing new; the spike confirmed D-078.
- Next: 11B, the Worker and the viewer (needs the Cloudflare API token for CI, and deploys to `share-dev.pewit.my.id`).

## 2026-12-17: Share links planned (D-078, Phase 11)

- Done: discussed the feature with the author; D-078 proposed; Phase 11 planned (11A to 11E, beta.10). Created the R2 buckets `pewit-shares-dev` and `pewit-shares`, each with a 31-day expiry rule, after checking no other bucket has those names. The domain `pewit.my.id` is on Cloudflare.
- Decided: the author approved D-078, the new dependencies and the host names. Next: 11A.

## 2026-12-17: The updater key in the config (D-076)

- Done: building the update archive failed with "failed to decode pubkey" because `plugins.updater.pubkey` in `tauri.conf.json` was a placeholder (my D-076 change); it is now the real public key, `set-updater-key.sh` writes both copies and a test compares them. Release script: the key goes in `TAURI_SIGNING_PRIVATE_KEY` (Tauri 2).
- Next: beta.9 is the first release with update files, so beta.8 can update to it (the first real updater test).

## 2026-12-17: Local release script, sealed bundles

- Done: `scripts/build-release.sh` builds the DMG and the signed update archive on this Mac like the workflow; RELEASING.md "On your own Mac". Found that the DMGs built locally for beta.6 and beta.7 had an unsealed app bundle (no `APPLE_SIGNING_IDENTITY=-`); beta.8's DMG was rebuilt and replaced, and the cask updated.
- Next: build beta.8's update archive with the script and publish the feed; beta.6 and beta.7 stay as they are (superseded).

## 2026-12-17: Notch tabs fold to icons (D-077)

- Done: beside the notch only the selected tab shows its name, the others are icons; same layout with and without a notch; panel height unchanged.
- Decided: D-077 (supersedes the header part of D-075). A full tab row under the strip was tried first and dropped: it cost the list 30 pt.

## 2026-12-17: Check for updates crashed the app (D-076)

- Done: found from the crash report (`logs/crash-*.log`: `state() called before manage() for UpdaterState`); registered the updater plugin with a config entry; two tests, one proven to fail without the fix.
- Decided: D-076 (amends D-061).
- Next: release beta.8; publish the `updater-feed` release so a check has something to read; then the first real update test (beta.8 to the next).

## 2026-12-17: Notch header without a notch, taller notes, move a note (D-075)

- Done: the notch header uses the whole width without a notch and tabs never wrap; "Move to…" on a note (with Undo); a taller writing area toggle for notes.
- Decided: D-075.
- Next: beta feedback.

## 2026-12-16: Phase 10J, hardening: the budget, journeys and docs (D-074)

- Done:
  - Measured memory with 5,000 todos (`scripts/measure-memory.sh`, a temp data dir): each panel took about 1.2 GB.
  - Fixed it: lists mount 50 rows at a time (`pagedList.ts`, `MoreRows.tsx`, "Show N more todos") and a row's actions are made on first pointer or focus. Auto with 5,000 todos is now 75 MB idle.
  - Bulk limit 1,000 to 10,000, so Cmd+A on a long list works (amends D-065).
  - Journey tests in `services/journeys.rs` (paste a list, repeat on 1, 4, 8, delete many then restore), a 5,000-todo scale test (`services/scale.rs`) and sort timing in `sort.test.ts`.
  - Docs: PERFORMANCE (Beta.6), ARCHITECTURE, CHANGELOG, KNOWN_ISSUES (KI-044, KI-045), ROADMAP, TESTING (10J), the plan.
- Decided: D-074.
- Open: Both mode with 5,000 todos (124 to 143 MB idle, 162 to 165 with a window) and popped notes (+46 MB each) are above budget, brought back to the author.
- Next: the beta.6 PR, then `chore(release): 1.0.0-beta.6` after merge.

## 2026-12-16: Phase 10I, the notch as an island (D-073)

- Done:
  - Rust:
    - `domain/island.rs`: the queue, times, one-line text, and the island-or-notification rule.
    - `native/island.rs`: posting, routing to the notch page or the native island, timers and watchdog, hover and click, five commands.
    - `native/island_panel.rs`: a native black island grown from the notch, replacing `toast.rs`.
    - `native/screen_watch.rs`: locked, asleep, another session, hidden.
    - Reminders, check-ins and the daily update check go through the island first.
    - The notch layout gets an `island` frame and state.
    - A setting stored in `settings`.
  - UI:
    - `useIsland` (show, hold, hover, wait while the panel is open) and `IslandView` (Done and 10 min).
    - `useNotch` gets `showIsland` and `hideIsland`.
    - Scans post to the island from both panels.
    - A Settings switch, `motion.island`, a Reduce Motion crossfade, new icons, EN and ID strings.
- Tests:
  - Rust: queue, policy, layout, frames, and class registration.
  - Vitest: the hook, the notch states, the settings switch and the sticky scan.
  - `pnpm check`, Vitest and `cargo test` pass.
- Not done here: the on-screen checks (60 fps, idle CPU, no-notch Mac, native island) in the TESTING checklist.
- Changed docs: DECISIONS (D-073), IMPLEMENTATION_PLAN, TESTING (10I checklist), CHANGELOG, DESIGN, ARCHITECTURE, PRODUCT.
- Next: 10J, hardening and release.

## 2026-12-16: Phase 10H, repeat series (D-072)

- Done: `domain/series.rs` (dates of a rule, month ends, ends, next after a date not before today, index and total), `start` on weekly and monthly rules, store and `services/series.rs` (advance on completion, retract on undo, delete and restore follow the series, set repeat, skip and unskip, update for the next ones, badges), completion, delete, restore and bulk wired to them, quick add repeat phrases (EN and ID), six commands with permissions. UI: `RepeatField` with `DatesCalendar` and a shared `WeekdayPicker`, the scope question in the editor, the "2/3" repeat chip, "Skip this one" and "Delete the repeat" in the row menu, undo kinds, the repeat in the quick add preview, EN and ID strings.
- Tests: Rust for the domain (1-4-8, month ends, leap year, ends), services (advance, retract, skip, delete, scope, rule change) and the parser; Vitest for the draft helpers, the editor (weekly, scope question, stop repeating), the row chip and menu, the calendar keyboard, the hook (skip undo, scope) and the quick add preview. `pnpm check`, Vitest (768) and `cargo test` (540) pass.
- Changed docs: DECISIONS (D-072), IMPLEMENTATION_PLAN, TESTING (10H checklist), CHANGELOG, DESIGN, ARCHITECTURE, PRODUCT, ROADMAP (R-014 done).
- Next: 10I, the notch as an island.

## 2026-12-16: Phase 10G part 3, popped-out notes (D-071)

- Done: `domain/pop.rs` (limit, frame JSON, fit and cascade; `placement::fit_within`), store and services (`notes_get`, pop out/in with the limit, frames; delete puts a note back), `native/note_window.rs` (windows, debounced frame save, restore at start, pin), `capabilities/note.json`, `usePoppedNote` + `PoppedNoteView` + `NoteWindow` (lazy), Pop out / Put back and ⌘⇧P in the note list, EN and ID strings.
- Tests: Rust for the limit, delete, frames and their parsing; Vitest for the hook (debounced save, follow changes, echo, failed save, pin), the window view, the list actions and the error; permission and security tests list the new window. `pnpm check`, Vitest (754) and `cargo test` (522) pass.
- Not done here: the memory measurement of one to three windows (needs the built app; in the TESTING checklist).
- Next: 10H, repeat series.

## 2026-12-16: Phase 10G part 2, the note and doc editor (D-070)

- Done: `formatting.ts` (toggle bold/italic, link, three list kinds; pure, with keys), `EditorToolbar`, `MarkdownEditor` gained a control ref, `onSubmit`, `takeFocus`, a placeholder and a `compact` look; the note body is the lazy `NoteBodyEditor`; docs show the toolbar; the editor and reader windows are lazy in `main.tsx` (panels' bundle 1,181 kB to 500 kB). Keyboard map and PRODUCT table list the keys.
- Tests: Vitest for the formatting functions, the editor's keys and ref, the toolbar (names, keys, roving focus) and the note editor; note list tests use a stub editor. `pnpm check`, Vitest (742) pass.
- Next: 10G part 3, pop-out notes.

## 2026-12-16: Phase 10G part 1, note colours (D-069)

- Done: `notes_set_color` (store, service, command, permission; no change to `updated_at`), `useNotes.setColor`, the note "⋯" menu (Colour with swatches, Turn into a doc, Delete), `noteColors.ts`, `DropdownMenu` swatches, EN and ID colour names.
- Tests: Rust for the colour and the list order; Vitest for the menu and the tinted card, and the moved promote and delete. `pnpm check`, Vitest (724) and `cargo test` (516) pass.
- Next: 10G part 2, the live-preview editor.

## 2026-12-16: Phase 10F, steps inside a task (D-068)

- Done: `services/steps.rs` and `commands/steps.rs` (list, counts, add, rename, tick, reorder, delete, restore, to tasks), store functions in `store/steps.rs`, `MAX_STEPS` (100), permissions for the panels. UI: `StepsEditor` in the todo editor (Enter, Alt+arrows, drag handle, Backspace on empty, Undo, make a task, make all tasks), `useSteps`, "2/3" on the row from `stepCounts`, "Complete it too?" toast, `stepsToTasks` with one undo, note checklists for "Make tasks" (`features/notes/checklist.ts`). Shortcuts list and PRODUCT updated; EN and ID strings.
- Tests: Rust for every step action, limits, a deleted todo's steps, steps to tasks with order and due, restore, and the check-in counting the task only; Vitest for the editor (add, tick and offer, move, rename, delete and undo, to tasks), the row label, the toast, the workspace counts and undo, the checklist helper and the note flow. `pnpm check`, Vitest (723) and `cargo test` (515) pass.
- Decided: D-068.
- Not verified: on a real Mac (`TESTING.md` Phase 10F checklist).
- Next: 10G, notes: colours, editor, pop-out.

## 2026-12-16: Phase 10E, smart paste (D-067)

- Done: `domain/paste.rs` (markers, checkboxes, indented steps, 100 lines and 1,000 characters), `todos_parse_paste` (each line read by the quick-add parser) and `todos_create_many` (tasks and steps in one transaction, reminders as quick add, all lines checked first); permissions for the panels. UI: `PastePreview` in quick add (editable rows, checkboxes, due chips re-read on edit, "N tasks" / "1 task with N steps", Enter adds, Esc pastes as text), `pastePlan.ts` (pure), `addMany` with one undo, "Make tasks" in the note editor (selection or whole note, saved first) and on a capture result through the panel session. Shortcuts list and PRODUCT updated; EN and ID strings.
- Tests: Rust for the splitter (numbered, bullets, checkboxes, indents, Windows endings, false markers, limits, ID lines) and the service (preview, order, steps, reminders, all-or-nothing, limits); Vitest for the plan, the quick-add flow (Enter, mode, edit, Esc, one line, incoming), undo, Make tasks from a note and a capture, the session hand-over. `pnpm check`, Vitest (709) and `cargo test` (506) pass.
- Decided: D-067.
- Not verified: on a real Mac (`TESTING.md` Phase 10E checklist).
- Next: 10F, steps inside a task.

## 2026-12-16: Phase 10D, lists you can see (D-066)

- Done: "Open" is shown as "All Tasks" (key unchanged). Show or hide completed per view: `todos_done_hidden_get`/`_set` (setting `todo_done_hidden`, unknown views dropped), Today and Upcoming now load the last day's completed todos too, "Show completed" in the sort menu with ⌘⇧H, a "N completed · Show" line, an "All done" empty state, dimmed completed rows. Links: `lib/linkify.ts` (http(s) and www., punctuation and brackets trimmed), `LinkedText` in todo titles and notes, ⌘-click opens through `open_link` (`lib/openLink.ts`) while ⌘-click elsewhere still selects, a Cmd-held hint (`lib/metaHint.ts`), "Open link" in the row menu and a link button on notes. Shortcuts list and PRODUCT keyboard map updated; EN and ID strings.
- Tests: Rust for the per-view setting; Vitest for the linkifier, the workspace filter, the section toggle and footer, row and note links (⌘-click, plain click, menu). `pnpm check`, Vitest (693) and `cargo test` (490) pass.
- Decided: D-066.
- Not verified: on a real Mac (`TESTING.md` Phase 10D checklist).
- Next: 10E, smart paste.

## 2026-12-16: Esc layers and focus rings

- Done: `lib/escapeLayers.ts` (`useEscapeLayer`): the open view (search, todo or note editor, a selection) gets Esc on `document` before the panel's `window` listener, wherever the focus is; the panels also ignore an Esc already handled. Field and editor rings are inset (`.field`, `.ring-inset`), scrolling lists keep 4 px on the sides, and the sticky content has 4 px on top, so rings are not cut off.
- Verified: `pnpm check` and Vitest (677) pass, with tests for the layer order and for search losing the focus.
- Next: 10D.

## 2026-12-16: Phase 10C polish after the author's screenshots

- Done: the sticky header measures its room and folds actions into "⋯" one by one (`app/sticky/headerFit.ts`, tested) instead of a fixed wide layout that pushed the close button out; `DropdownMenu` renders in a portal with a fixed position and opens upwards near the bottom (`menuPlacement`, tested), fixing the row menu cut off by the list's scroll; quick add (todos, notes, docs) follows the list, and the sticky's resize grip sits over the corner instead of taking a footer row; a row's hover actions are an overlay, so due pills line up.
- Verified: `pnpm check` and Vitest (673) pass. Not verified on a real Mac yet.
- Next: 10D.

## 2026-12-16: Phase 10C, managing tasks (D-065)

- Done: `todos_bulk` (complete, star, delete, restore, move, place; returns the before state for one undo), star in `todos_set_flags`, `todos_duplicate` (open steps, placed under the original), remembered sorts (`todos_sorts_get`/`todos_sort_set`), Recently deleted (`trash_list`, `trash_restore`, `trash_delete_now` for todos, notes and docs), purge also in the hourly backup check; permissions for the notch, sticky and Settings windows. UI: row menu (⋯) with keys S, M, ⌘D, ⌫, the star as importance and a sun for up next, sort menu with "Starred only", selection with a bar and one undo, Settings → Data → Recently deleted; `DropdownMenu` gained separators, hints, checkbox items and a second level. EN and ID strings.
- Tests: Rust for bulk actions and undo, moves with reminders and series, archived Spaces, duplicate, sorts, trash list/restore/delete now, sort keys and bulk limits; Vitest for the sort module, the workspace undo, row keys and menu, selection, the submenu and Recently deleted. `pnpm check`, Vitest (666) and `cargo test` (489) pass.
- Decided: D-065 (the star means important; one bulk command; sorts in the UI, remembered in Rust; sidebar drag dropped; purge in the backup thread).
- Not verified: on a real Mac (`TESTING.md` Phase 10C checklist).
- Next: 10D, completed tasks and "All" view.

## 2026-12-16: Phase 10B, the beta.6 data foundation (D-064)

- Done: migration `0006_beta6.sql` (star and series link on todos, colour, popped and window frame on notes, `todo_steps`, `todo_series`, sort indexes); `NoteColor`, `TodoStep`, `TodoSeries`, `SeriesRule` and `SeriesEnd` with `ts-rs` bindings; `store/steps.rs`, `store/series.rs`; `validation::step_title` and `series_rule`; export version 2 with steps and series (import order and orphan handling); purge removes old series; Settings import preview lists Steps and Repeating tasks.
- Tests: an upgrade from a beta.5 database with data, the new checks, purge cascade, rule validation and JSON shape, version 1 compatibility, the export round trip with steps, series, star and colour, orphans on import. `pnpm check`, Vitest (644) and `cargo test` (473) pass.
- Decided: D-064.
- Next: 10C, managing tasks (move, star, duplicate, sort, select, Recently deleted).

## 2026-12-16: Phase 10A, sticky window bugs and sizes (D-063)

- Done: the unpinned sticky floats while Pewit is active (`native/activation.rs`) and is made key on activation; a Dock click brings back the sticky (unfolded) or opens the notch; collapse (Cmd+Shift+M) and expand (Cmd+Shift+F) with header buttons and a double-click, frames in `domain/placement.rs` (tested); new command `sticky_set_size` with its permission; EN and ID strings.
- Decided: D-063.
- Verified: `pnpm check`, Vitest (650) and `cargo test` pass. Not verified: the behaviour on a real Mac (installed Pewit was running, so the dev build was not started); `TESTING.md` Phase 10A checklist.
- Next: 10B, the data foundation migration.

## 2026-12-16: Beta feedback round 1 planned (D-062)

- Done: the author's 16 feedback items discussed and confirmed; Phase 10 (10A to 10J) written into `IMPLEMENTATION_PLAN.md`, with smart paste, Recently deleted and steps-to-tasks added; branch `feat/beta-6-feedback` from `main`.
- Decided: D-062 (scope, interpretations, one PR at the end, memory budget kept with a pop-out tier, editor direction).
- Changed docs: IMPLEMENTATION_PLAN, DECISIONS, ROADMAP, WORKLOG.
- Next: mockups for the new UI (selection bar, sort menu, paste preview, steps, note colours, pop-out, island, collapsed sticky), then 10A.

## 2026-12-16: Phase 9C, in-app updater (D-061)

- Done: `native/updater.rs` (check, install, settings, optional daily check; the plugin is a library, not registered); Settings, About "Updates" (check, notes, install and restart, daily switch off by default, Stable/Beta); `release.yml` builds and names the signed update archive when the key secret exists; `update-feed.yml` verifies it and writes the feed on publish; `scripts/make-update-feed.sh` (tested) and `scripts/set-updater-key.sh`; PRIVACY, SECURITY, README, AGENTS and RELEASING updated.
- Decided: D-061. Left for the author: generate the key, set the two secrets, run `set-updater-key.sh` (RELEASING.md, "Updater key"). Asking about the daily check in onboarding is left to 9D.
- Not verified: a real update end to end (needs the key and two published betas).
- Next: open the PR for 9A to 9C, then the key and the beta releases.

## 2026-12-16: Phase 9B, Check-in v1 (D-060)

- Done: migration 0005 (templates, check-ins, `up_next` and `blocked` on todos); `domain/checkin.rs` (occurrences with daylight saving time, first period, sections, Text, Markdown and Slack in EN and ID); `services/checkins.rs`; scheduler makes drafts and notifies; Check-in tab with editable draft, Copy, Save, history, banner; Settings tab with the standup preset and an editor; star and block buttons on todo rows; the notch panel also on Macs without a notch.
- Decided: the model (D-060). Not done: a doc per check-in, export of check-ins (KI-043).
- Tests: Rust 442, Vitest 629 pass; `pnpm check` clean. Not yet run by hand on the Mac.
- Next: 9C, the in-app updater (needs a yes for `tauri-plugin-updater`, rule 11).

## 2026-12-16: Phase 9A, beta polish (D-059)

- Done: a todo with a time makes a reminder (bell in the quick add preview, setting, edits follow); move to tomorrow or next Monday (row button, Alt+Right, Alt+Shift+Right) and "Move N overdue to today"; a slimmer notch peek; the sticky panel remembers if it was hidden and Both mode follows the panel used last; KI-014 and KI-037 closed as stale.
- Not done: clicking a notification opens the item (KI-039), see D-059.
- Tests: Rust 415, Vitest 617 pass; `pnpm check` clean.
- Next: 9B Check-in v1.

## 2026-12-16: Roadmap, UX review and the beta plan (D-058)

- Done: `docs/ROADMAP.md` (cards R-001 to R-016, the scoring and the update rules), `docs/UX_REVIEW.md` (ten journeys, five criteria, round 1 from the code with findings U-001 to U-009), Phase 9 re-planned as 9A to 9E with tasks, acceptance and exit criteria, GitHub issue forms (bug, ux, idea).
- Decided: Check-in v1 (the daily standup) and the in-app updater ship as betas; only the signed 1.0 needs the Apple account (D-058).

## 2026-12-16: 1.0.0-beta.2 released

- Done: tag `v1.0.0-beta.2`; the Release workflow passed (tests, build, seal check); the DMG is a pre-release with a matching SHA-256; the bundle is sealed; a quarantined copy shows "Not Opened" (Apple could not verify), not "damaged" (D-057 works); the cask in the tap is at beta.2 and `brew upgrade` from beta.1 worked (sealed, runs, both panels).
- Fixed on the way: the release notes took the wrong part of the changelog (the heading was used as a regular expression), and said "right click, Open"; both corrected in the workflow and in the notes of this release. The cask uses `depends_on macos: :sonoma` (the old form is deprecated in Homebrew 7). `postflight` is also deprecated there (`postflight_steps`) but is kept so that older Homebrew still works.

## 2026-12-16: Version 1.0.0-beta.2 prepared

- Done: the three version files and `Cargo.lock` at `1.0.0-beta.2`; the changelog section groups what is new since beta.1 (ad-hoc seal, copy notice, one Dock tile, one instance, app and menu bar icons).
- Next: tag `v1.0.0-beta.2`, check the draft, the checksum and a quarantined copy ("Not Opened", not "damaged"), publish as pre-release, update the cask.

## 2026-12-16: Repository public, install paths tested, bundle seal (D-057)

- Done: git uses the noreply email (global and repo); the repository is public with `main` protected (pull request required, no force push, secret scanning and push protection on); tap `irfanfaiz25/homebrew-pewit` created from beta.1. Tested for real: the install command (latest version found, checksum, a missing version refused, update, uninstall) and `brew install --cask` (installs, no quarantine flag, opens, both panels, upgrade says up to date).
- Found: a browser download of beta.1 is "damaged" (broken bundle seal). Fixed with an ad-hoc signature for unsigned builds (D-057); needs `beta.2`.
- Note: GitHub's included Actions minutes for private repositories ran out (macOS minutes cost 10x); a public repository's Actions are free.

## 2026-12-16: Path to a signed 1.0 (D-056)

- Decided: Jalan A: 1.0 is signed and notarized; the Apple account is bought near the end of the beta; betas stay unsigned.
- Done: `release.yml` preflight (stable tag without secrets, or half set of secrets, stops the build), `scripts/check-signing.sh` with its test (4 checks) run after a signed build, notes that say whether the build is signed, `docs/PRIVACY.md`, plan and acceptance wording.
- Open: buy the account, create the certificate and set the six secrets (`RELEASING.md`); first signed run on a beta tag.

## 2026-12-16: Install by command (D-055)

- Done: `scripts/install.sh` and its test (8 checks, a fake release), `scripts/make-cask.sh`, README install section, `RELEASING.md`. The repository audit before going public found no secrets.
- Open: make the repository public, protect `main`, create the tap, first real run of the command (the author decides, see D-055).

## 2026-12-15: Copy notice after a scan (D-054)

- Done: `copyNotice` (one rule for both panels), the notch strip shows the notice, a native toast (`native/toast.rs`) for the sticky panel and Macs without a notch, `sticky_show`, ACL and tests (Rust 403, web 611).
- Open: the author checks the strip and the toast on a real scan, with VoiceOver, with Reduce Motion and in Paper and Ink (`TESTING.md`).

## 2026-12-15: Two Dock tiles for one process (D-053)

- Found by the author (quit with Cmd+Q, open again: two icons, one process). Reproduced, traced to `no_activate(true)` in the panel builders, removed it; one tile now at first open and after quit and reopen.
- Open: check that the panels still do not take the focus from the app in front (checklist).

## 2026-12-15: Single instance (D-052)

- Found by the author: two Pewit icons in the Dock. Fixed with a lock file in the data folder (`native/instance.rs`); `rust-version` is now 1.89.
- Open: PR #32 (menu bar icon) was merged while its Native check was still queued (a slow macOS runner, KI-020); check the result on main.

## 2026-12-15: Menu bar icon made bolder

- Found by the author: the menu bar lapwing looked thin and small next to other icons. Fixed: no legs, closed gaps, thicker, filling the width (`make_icons.py`, `tray.png`); the app icon is unchanged.

## 2026-12-15: App icon and menu bar icon (D-051)

- Done: the lapwing chosen by the author; `branding/` holds the source, the 1024 master and `make_icons.py` (reproducible); the full set in `src-tauri/icons/` and a new `tray.png` silhouette. KI-016 closed.
- Open: see the icon in Finder, the Dock and both menu bar looks (checklist in `TESTING.md`); a vector redraw later for the smallest sizes.

## 2026-12-15: Version 1.0.0-beta.1 prepared

- Done: the three version files and `Cargo.lock` at `1.0.0-beta.1`; `CHANGELOG.md` has the `[1.0.0-beta.1]` section. A local release build makes `Pewit_1.0.0-beta.1_aarch64.dmg` (3.1 MB).
- Next: tag `v1.0.0-beta.1` on main (the first real run of the release workflow), read the draft release, publish it as a pre-release.

## 2026-12-15: Public README (beta)

- Done: README rewritten for users (what it does, privacy, install without a signature, license); the developer instructions moved to `docs/DEVELOPMENT.md`.
- Corrected: D-048 had made the Mac App Store sound like a variant build; D-011 means it needs a native rewrite of the notch layer, so it is a later, separate project (D-048 and `RELEASING.md` fixed).
- Open: screenshots and the logo.

## 2026-12-15: Release workflow and name check (D-050)

- Done: `.github/workflows/release.yml` builds the DMG from a `vX.Y.Z` tag, checks the tag against the app version, writes the SHA-256 and creates a draft GitHub Release with the changelog notes; it signs once the Apple secrets exist. First name and domain check recorded.
- Decided: the Apple Developer account waits a few versions; the first betas are unsigned (D-050).
- Open: buy a domain; a formal trademark search; the first real run of the workflow (tag a beta).

## 2026-12-15: License, brand and versioning (D-048, D-049)

- Decided: Apache-2.0 with the name and logo kept apart; direct release first, Mac App Store later; SemVer with `vX.Y.Z` tags and GitHub Releases (beta `1.0.0-beta.N`).
- Done: `LICENSE`, `NOTICE`, `TRADEMARKS.md`, license fields, `docs/RELEASING.md`, a test that keeps the three version numbers equal.
- Open: the App Store feasibility check (sandbox, private API); the trademark and domain check for the name (D-008).

## 2026-12-15: `chrono` replaced by `jiff` (D-047)

- Done: `domain/civil.rs` over `jiff`'s civil types; zone, clock, date parser, recurrence, reminders, validation, backups and services moved over; `chrono` and its audit exception removed (`cargo deny` clean). 393 Rust tests pass (6 new, including real-zone DST checks against New York).
- Found by the guard tests: ISO week equality, and impossible dates (now `None`).
- Open: use it for a few days (reminders across a time zone change) during the beta.

## 2026-12-15: Step 8.3 closed

- Done: shortcut to panel measured by the author after the panel grew: 15 / 18 / 26 ms (budget 100 ms). DMG built: 3.1 MB. `PERFORMANCE.md` has every number of the budget.
- Open: the DMG is unsigned; signing and notarization are Phase 9.

## 2026-12-15: Per-window command permissions (KI-041, D-046)

- Done: `build.rs` registers the 87 commands; permission sets in `permissions/`; one capability per window kind (`default.json` is gone, `main` and `notch` are new). `permissions.test.ts` pins what each window may call; `security.test.ts` updated.
- Proved: a release build with the notch commands removed from its capability does not open the notch; restored, it does.
- Open: the author opens each window once (checklist in `TESTING.md`).

## 2026-12-15: Step 8.5 signed off

- Done: the author ran the native checks (full-screen apps, other Desktops, external display, menu bar items beside the notch, Paper in the notch, display changes) and every manual checklist in `TESTING.md` on a real Mac; nothing failed. KI-003 and KI-012 closed.
- Next: the `chrono` to `jiff` migration (D-044), then Phase 9 and Track I.

## 2026-12-15: Step 8.4 closed

- Done: the author did the VoiceOver pass and signed off the EN/ID copy; step 8.4 is complete.
- Decided: step 8.5 (native checks and sign-off on a real Mac) is done later, by the author.

## 2026-12-15: Shortcut reference and the notch header

- Done: Settings > Shortcuts now lists every keyboard shortcut (`features/settings/KeyboardMap.tsx`, one list in `keyList.ts`, EN + ID); `PRODUCT.md` keyboard map updated from the code.
- Fixed: on the expanded notch the Space pill went under the notch and the Settings button was clipped (found by the author on a notch Mac). The notch sheet is 640 wide (was 560), the two sides of the header can no longer push the gap away from the notch, and the Space name is cut at 84 px there.
- Open: the author should check the notch header on a real Mac, and with a long Space name.

## 2026-12-15: Phase 8 step 8.4, automated accessibility checks

- Done: `styles/contrast.test.ts` (WCAG AA for text, pills and the focus ring in Paper and Ink), `test/a11y.ts` (names, ids, labels, tabs on Settings, setup and sticky panel), Increase Contrast in `tokens.css` (secondary text primary, hairlines strong), Reduce Motion now also stops the sticky tilt (`lib/motion.ts`), and `<html lang>` follows the language shown.
- Fixed by the checks: Paper `ink.secondary` on the sunken surface (4.25), `accent.text` on `accent.soft` (4.46) and white text on `accent.fill` (3.95) were under 4.5:1. New values: `#6A655B`, `#B33F1A` (also the focus ring), fill `#C94D24`, hover `#B8421C` (`DESIGN.md` updated).
- Open: VoiceOver pass and the copy review need the author; the notch, editor and reader screens are not covered by the automated checks.

## 2026-12-15: Panels visible at start again (D-045)

- Found: after D-045 the notch and sticky stayed off screen until a click (app not active). Fixed in `native/panels.rs` (activate and show again after launch).
- Open: the author should confirm on a real Mac, also on a Mac without a notch.

## 2026-12-15: Settings button in the panels

- Done: `settings_open` command and an "Open Settings" button (new `settings` icon, EN + ID) in the notch and the sticky header; tests for the header and the panel.
- Open: pressing it in the real app is for the author's checklist (UI clicks could not be automated here).

## 2026-12-15: Settings window made on demand (D-045)

- Done: no window at start; `native/main_window.rs` opens the Pewit window for first-run setup and from the tray, and it is destroyed on close. Idle memory 189 MB to about 100 MB; with Settings open about 149 MB.
- Open: time to first open of Settings not measured; the TESTING checklist for it needs a run by the author;

## 2026-12-15: Phase 8 step 8.3, performance against the budget

- Done: measured the release build and wrote `docs/PERFORMANCE.md`; cached `Intl` formatters in `features/todos/due.ts` (toggle at 1,000 rows about 15% faster).
- Found: idle memory about 189 MB vs 100 MB budget (three webviews alive at start), logged as KI-042. Scroll at 5,000 todos is 60 fps, no windowing needed.
- Open: shortcut-to-panel latency and memory with one window need a real-Mac run; list numbers came from Chrome, not WebKit.

## 2026-12-16: Phase 8 step 8.2, crash safety and security

- Done: crash reports in a local `logs/` folder (shown in About); a force-quit test that kills a writer with SIGKILL 16 times
  and checks the data (and fails on a deliberate non-atomic write); `time` updated (its fix needed `rust-version` 1.88);
  `deny.toml`, an Audit workflow and a license check of the shipped JavaScript; window permissions named one by one, CSP
  tightened, and a test that pins both. 387 Rust and 556 web tests pass.
- Found: three advisories that cannot be fixed from here (two `quick-xml`, through Tauri; `chrono` unmaintained): listed with
  reasons in `deny.toml` and KI-040; and that every window can call every command of Pewit (KI-041).
- Decided: D-043. Decided afterwards (D-044): `jiff` replaces `chrono` after 8.5 and before the beta; branch protection and secret scanning
  stay off for now. The author checked every window by hand.
- Next: 8.3, performance against the budget.

## 2026-12-16: Phase 8 step 8.1, plan and core-flow journeys

- Done: the Phase 8 plan in order of risk (8.1 to 8.5, with priorities); six journey tests for the core flows against real
  SQLite, files and `Services`; a contract test that keeps the command names of the page and of Rust equal; removed the dead
  `app_info` command it found. 381 Rust and 540 web tests pass.
- Decided: D-042 (what E2E means here, and why no WebDriver or Playwright).
- Next: 8.2, crash safety (panic hook with a local log, force-quit test) and security (audits in CI, capabilities and CSP
  review).

## 2026-12-16: Phase 7 step 3b, first-run setup and KI-008

- Done: the three-step setup (panels, shortcut, first Space; skippable; marked done once; old preferences count as done),
  and the notch layout following the displays (looked at every 2 seconds, the page moves the window). 376 Rust and 533 web
  tests pass.
- Decided: D-041. Phase 7 is complete except the author's manual checklists.
- Not verified here: the real display changes and the setup on a clean data folder.
- Next: open the PR for Phase 7 step 3; then Phase 8 (hardening) and Track I (name, license, logo).

## 2026-12-16: Phase 7 step 3a, Settings tabs, docs folder, appearance, about

- Done: Settings split into five tabs; look and language saved and applied in every window; the docs folder move (preview,
  verified copy that never overwrites, applied at the next start) and "use the default"; an About box; `app_restart`.
  375 Rust and 516 web tests pass.
- Decided: D-040.
- Not verified here: the real folder dialog, a restart onto a moved folder, and the look in the notch and sticky windows.
- Next: step 3b, the 3-step onboarding and KI-008 (notch geometry follows display changes).

## 2026-12-16: Phase 7 step 2, export and import

- Done: export everything to a new folder (JSON + the docs as `.md`), import with record-by-record validation, a
  preview that is the same code as the import (undone), merge without overwriting, native folder dialogs, and the
  Settings section. 360 Rust and 499 web tests pass, including the lossless round trip.
- Decided: D-039.
- Not verified here: the real folder dialogs and a round trip with the author's own data (checklist in TESTING.md).
- Next: Phase 7 step 3, the Settings sections (F9), onboarding, docs folder setting and about box, with KI-008.

## 2026-12-16: Phase 7 step 1, backups

- Done: daily database snapshots (keep 7, checked before they count), "Back up now", a list in Settings, and restore
  through a staged file applied at the next start (the replaced database is kept); hostile ids refused. 340 Rust and
  488 web tests pass.
- Decided: D-038. Phase 7 is split in three PRs: backups (this), export/import, then Settings sections, onboarding,
  docs folder and about (with KI-008).
- Not verified here: a real restart after a restore.
- Next: export all / import all with a dry run.

## 2026-12-16: Phase 5 Capture, production version

- Done: a second global shortcut for capture (default Control+Option+C) that brings the panel up and starts the
  capture there; the auto-copy preference and its switch in Settings (KI-028); "Save as note" and "Try again" on the
  result card; one capture at a time; startup sweep of leftover screenshots; preferences and shortcut code now carry
  two shortcuts. 325 Rust and 479 web tests pass.
- Decided: D-037.
- Changed docs: IMPLEMENTATION_PLAN (Phase 5 ticked except the signed-build check and the stretch), KNOWN_ISSUES
  (KI-028 fixed, KI-030), TESTING (capture checklist), CHANGELOG, DECISIONS.
- Not verified here: the real crosshair, Screen Recording prompts and Vision results (they need a person at the screen).
- Next: the author runs the capture checklist; then Phase 7 (data safety, Settings, onboarding).

## 2026-12-16: Phase 6 Reminders (rules, storage, scheduler, notifications, UI)

- Done: wall-clock reminders with a zone abstraction (DST gap and fold handled), daily, weekday and weekly
  repeats, snooze presets, migration 0004, store, service and `reminders_*` commands; a scheduler thread (30 s
  safety tick, poked by changes) with `tauri-plugin-notification`; quick-add "remind me ..." in English and
  Indonesian; the UI: a reminders bar (waiting reminders with Snooze and Done, next-reminder line and list), a
  reminder field in the todo and note forms, a bell on todo rows. 324 Rust tests and 466 web tests pass.
- Decided: wall-clock time, not an instant (D-033); a fired reminder waits for the user and missed ones fire once
  (D-034); 30 s tick and a click only brings the app forward (D-035); how reminders are made and seen (D-036).
- Changed docs: ARCHITECTURE (data model, reminders engine), IMPLEMENTATION_PLAN (Phase 6 ticked), TESTING (two
  checklists), KNOWN_ISSUES (KI-039), CHANGELOG, DECISIONS.
- Not verified here: notifications on a real Mac (permission prompt, sleep and wake, time zone change); the
  checklists in TESTING.md are for the author.
- Next: the author runs the Phase 6 checklists; then Phase 5 (Capture, production version).

## 2026-12-16: Phase 4.5, quick wins (branch `feat/quick-wins-search-errors`)

- Done: the plan was re-planned (order, Phase 4.5, identity track, known issues folded in). Docs in search: migration 0003
  (`docs_fts`), index kept on create, save, rename, sync and purge, filled at startup for docs without an entry, search
  hits of kind `doc` that open the editor. Settings shows an inactive shortcut (`shortcut_state`). The editor link
  failure is shown. KI-011, KI-031 and KI-038 closed or narrowed. 265 Rust tests, 431 UI tests.
- Checked on the real app: a copy of a version-2 database migrated to 3 with a backup, and the existing doc was indexed
  at startup and found by a word from its text (queried with Python's SQLite, the system `sqlite3` has no FTS5).
- Audit result for silent failures: only the editor link was swallowed; the sticky pin flips back visibly and a failed
  resize means the panel is gone, so those were left.
- A name clash found by the compiler: the plugin already has a `ShortcutState`; mine is `ShortcutStatus`.
- Next: Phase 6, Reminders.

## 2026-12-16: Sticky panel in a narrow window (same branch and PR #12)

- Found by the author's screenshot at the minimum size (300 px): the header row overflowed, the Space pill covered a tab,
  the pin and close buttons were cut off, "Done" was clipped and a count wrapped.
- Done: three size classes measured with a `ResizeObserver` (`features/panel/panelSize.ts`, 460 and 340 px) given to
  the components through a context that is "wide" by default, so the notch is untouched; `DropdownMenu` primitive
  (ExportMenu now uses it); `StickyHeader` (tabs menu, "more" menu, the close button never folded away);
  `TodoViews` as a menu, todo row with the due label under the title, short add-line hints, shorter Space pill;
  minimum width 300 to 320. Layout looked at in headless Chrome at 320, 380 and 520 px with the real components.
  421 UI tests.
- Chose a context over CSS container queries so the folding is testable and the accessible structure changes with it
  (a menu is not the same element as four buttons).
- Not looked at: the real window with the real tilt and shadow.

## 2026-12-16: Phase 4 step 5, promote a note and the doc list (same branch and PR #12)

- Done: `domain/promote.rs` (title and text of the doc), `services/promote.rs` (`notes_promote`, `notes_unpromote`, one
  transaction each), `create_doc` and `delete_doc` extracted so they run inside another transaction, two commands,
  a button on each note, an "Open / Undo" offer, "Edited … ago" on each doc row. 251 Rust tests (one forces the doc
  step to fail and checks the note is still there and no file was left), 388 UI tests.
- Exit check of Phase 4: the data-safety criteria are covered by tests (hash on every save, conflict, watcher,
  atomic writes, no overwrite, symlinks refused, sanitizer with 40 attacks). Left to a person: the manual checklists
  for the editor, watcher, export, reading view, PDF and promote. Open items: KI-038 (docs not in search, Finder
  rename), the share-sheet stretch.
- Decided: D-032.
- Next: mark PR #12 ready after the manual checks; then Phase 5 (Capture, production version) or the share link
  discussion.

## 2026-12-16: Editor text pushed out of the window by a wide table (same branch and PR #12)

- Found by the author's screenshot, reproduced in headless Chrome with long table cells: the table grid is as wide as
  its text (`width: max-content`), which widened the whole CodeMirror text area, so the centred 720 px column
  drifted to the right, out of the window, and the grid ran off the edge. My earlier check used short cells, so it
  did not show.
- Fix: the text area is `width: 100%; min-width: 0`, and table cells set `word-break: normal` (the text area breaks
  words anywhere, which split "Website" and "Recommended"). Looked at again at 700 and 1100 px. A test now guards the
  rules, since jsdom has no layout.
- Lesson: check layout with the author's real worst case (long cells), not a tidy sample.

## 2026-12-16: Reading view fixes and direct PDF (same branch and PR #12)

- Done: tables use the window width and keep whole words (reading view and editor grid); heading anchors (GitHub
  slugs, `user-content-` ids, only ours survive the sanitizer), working `#section` links in the reading view and
  Cmd+click in the editor, no link styling on dead links; "Export as PDF…" straight to a file and "Print…" with an
  explicit paper size (D-031). 236 Rust tests, 375+ UI tests.
- Found by looking at the real thing: the author's 160-page print preview was a 60 x 40 mm paper from a missing
  printer, not a layout problem; the PDF of the author's own doc is now 7 A4 pages, which I looked at page by page.
  A debug-only self-test hook (`PEWIT_SELFTEST_PDF`) made that possible without clicking.
- Mistake of mine, again: I stopped a test instance by name (`pkill`) and it also ended the author's dev app. Now
  only by the PID I started.
- Not checked by hand: the save dialog and the print panel themselves.

## 2026-12-16: Phase 4 step 4, export and the reading view (same branch and PR #12)

- Done: `markdown-it` + DOMPurify (approved) in `features/docs/render` (renderer, sanitizer, the one
  `RenderedMarkdown` component); Export menu in the editor (save a copy as `.md` through NSSavePanel with an
  atomic write, copy as Markdown, copy as rich text through the pasteboard as HTML + text, reading view); the
  reading view window (`reader_open`, `reader.json`, print CSS, `reader_print` for the macOS print panel,
  where PDF is "Save as PDF"). 235 Rust tests, 348 UI tests.
- Checked for real: the rich text really puts `HTML` and `utf8` on the macOS pasteboard (ignored test, which also
  replaced my clipboard). The sanitizer is tested with 40 attack inputs.
- Not checked by hand: the save dialog, the print panel and the PDF, which need a person at the screen
  (checklist in `docs/TESTING.md`).
- Decided: D-030.
- Next: promote a note to a doc, and the doc list polish in the panels; then the Phase 4 exit check.

## 2026-12-16: Phase 4 step 3, the file watcher (same branch and PR #12)

- Done: `notify` 8 (approved), `native/docs_watch.rs` (events settle 300 ms, bursts over 50 files become a
  folder scan, starts only when a Space has a docs folder), `services/docs_sync.rs` (per-file reconcile,
  adopt new files, hide and revive, startup catch-up), `domain::docpath::sync_target` and `title_from_file`,
  `useDocEditor` reaction (adopt silently, conflict prompt, missing, own-save echo recognised by hash). 230 Rust
  tests (one with a real file-system event), 275 UI tests.
- Checked in the real app on a copy of the data: a file present at launch was adopted; a file added while it ran
  appeared; an edit changed the stored hash to the file's SHA-256; a delete hid the doc; a hidden file and a
  `.txt` changed nothing.
- Decided: D-029 (index-only sync; delete-and-recreate returns the same doc; no rename guessing).
- Mistake of mine: stopping my test instance with `pkill -f debug/pewit` also ended the author's own dev app.
- Next: export (.md, PDF, copy as Markdown and rich text) with sanitized rendering; promote a note to a doc;
  the doc list in the panels.

## 2026-12-16: Table grid and line breaks (same branch and PR #12)

- Done: tables the cursor is not in are drawn as a grid (block widget from a state field: GitHub-style
  parsing with alignment, inline bold, italic, strike, code and links as text-only DOM, no HTML), shown as text
  again when a selection touches the table or the grid is clicked; only whole-line tables, so tables in quotes
  and lists stay styled text. 266 UI tests.
- Found by checking my own claim: the editor wrote `\n` for every line break (CodeMirror normalises), so a
  CRLF or CR file became LF on its first save. Now the file's own line break is detected and kept
  (`lineBreaks.ts`, `sliceDoc`); removing the fix makes three tests fail.
- Not verified by eye: the grid in the real window (browser tool unavailable); checklist in `docs/TESTING.md`.
- Next: step 3, the file watcher (`notify`, approval asked).

## 2026-12-16: Editor polish (same branch and PR #12)

- Done: hidden marks on inactive lines (atomic, so the cursor jumps over them), task checkboxes and
  Cmd+Enter, table style, strikethrough, Cmd+click on http(s) links through the existing native
  `open_link`. No new package. 238 UI tests (styling with and without the cursor on a line, task toggling,
  link safety, the editor in jsdom). Not looked at on screen after this change: the browser tool was
  unavailable.
- Found by the tests: `markdown()` alone is plain CommonMark; tables, tasks, strikethrough and bare addresses
  need the GFM base (`markdownSupport.ts`). Without it the real editor would not have styled them.
- Not verified by hand: real clicks and Cmd+click in the Tauri window (checklist in `docs/TESTING.md`).
- Next: step 3, the file watcher (`notify` crate, approval asked).

## 2026-12-16: Phase 4 step 2, the editor (same branch and PR #12)

- Done: CodeMirror 6 (five packages, approved), `liveMarkdown` decorations and theme from tokens,
  `useDocEditor` (500 ms autosave, one save at a time, conflict, missing, error, flush on close),
  `DocEditorView` (title rename, status, conflict prompt), editor window (`editor_open`, `editor.json`
  capability), Docs rows open the editor. 204 Rust, 211 UI tests; looked at in a browser in Ink with the
  conflict banner.
- Found by a test: Escape in the title field still renamed (the blur after it used the old value). Fixed.
- Not verified by hand: the real window opening, close-after-save, and the conflict with another editor
  (checklist in `docs/TESTING.md`); the dev binary cannot be driven by the computer tools.
- Decided: D-028.
- Next: step 3, the file watcher (so edits from other editors appear without a conflict first).

## 2026-12-16: Phase 4 step 1, docs storage and the Docs tab (branch `feat/docs-storage`)

- Done: PR #11 merged. Migration 0002 (`docs`, `doc_folders`), `domain/docpath.rs`, `store/docfiles.rs`
  (atomic, no overwrite, no symlinks), `store/docs.rs`, `services/docs.rs`, seven `docs_*` commands, the
  `Conflict` error, Docs tab (list, create, delete + undo), shared `useUndoOffer` for todos, notes and docs.
  202 Rust tests, 175 UI tests. A version-1 database upgraded in the real app (backup made, data kept).
- Decided: D-027. The Docs rows do not open yet; the editor is step 2.
- Known gap: if the database update fails right after a file write, the index hash is stale until the next
  read; the save check uses the file, not the index, so no data is lost.
- Next: step 2, the editor (CodeMirror 6: needs a dependency, to be approved), then watcher, export, promote.

## 2026-12-16: Refactor before Phase 4 (branch `refactor/panel-content-and-workspace-hooks`)

- Done: PR #9 merged into main (squash). Shared `features/panel` (`usePanelSession`, `PanelContent`) replaces
  the copied wiring in the notch and sticky panels; capture files moved to `features/capture`;
  `useWorkspace` split into the loader (kept whole so Spaces and todos are still read in one moment)
  and `useTodoActions`, with the view rules in `todoListing.ts`; `UNDO_MS` moved to `features/data/undo.ts`
  so notes no longer import from todos. No behavior change: the 151 existing tests pass unchanged, 7 added.
- Decided: not to split Spaces and todos into two loading hooks; two independent loads could show the
  todos of a Space that was just archived for a moment.
- Next: Phase 4 (Docs).

## 2026-12-16: Panel mode setting and drag feedback (same branch and PR #9)

- Done: `panel_mode_get` and `panel_mode_set` (native/panel_mode.rs), a Panels control in Settings with a
  "restart to apply" note, `restart_needed` in `domain/placement.rs` (tested). Drag feedback: insertion line,
  dimmed dragged row, settle pop on the moved todo. 151 UI tests.
- Decided: the mode applies at the next start, not live (D-026).
- Not verified by eye: the drag animation in the real app.

## 2026-12-16: Drag to reorder did not start in the real WebView

- Found: on macOS, Tauri's drag-drop handler (on by default) answers every drag over the WebView itself,
  so the page never receives its own drag events (wry `dragging_entered` returns Copy without asking
  WebKit). The jsdom test could not show this. Fix: `disable_drag_drop_handler()` on the notch and sticky
  panels (Pewit takes no file drops). Alt+Up and Alt+Down reorder was never affected.
- Needs a manual check in the real app; if drag still fails, switch to pointer-event dragging.

## 2026-12-16: Primitives, keyboard map and VoiceOver (same branch and PR #9)

- Done: all of Phase 3 now goes in one PR (#9; #10 was folded into it). Primitives `Icon`, `IconButton`,
  `SegmentedControl`, `Switch`, `KeyHint` replace copied markup in both panels, notes, todos, spaces and
  settings. `useEscape` replaces the `role="presentation"` workaround in search and the Space menu.
  Tabs follow the ARIA tabs pattern with tab panels; lists and the search landmark are named.
  Keyboard map written in `docs/PRODUCT.md`. 146 UI tests.
- Not verified: a real VoiceOver run (checklist in `docs/TESTING.md`).
- Next: manual checks, then mark PR #9 ready.

## 2026-12-16: Todos: views, edit and reorder (branch `feat/todos-edit-reorder-views`)

- Done: views Open, Today, Upcoming and Done (the backend answers Today and Upcoming); inline editor
  (title, notes, date, time, clear due); reorder with Alt+Up and Alt+Down plus drag, with an
  aria-live announcement; only the Open list can be reordered. No backend change: the commands
  `todos_update`, `todos_move` and the views already existed and were tested. 131 UI tests.
- Not verified by hand: drag and drop inside the real Tauri WebView (tested only in jsdom).
- Branched from `feat/spaces-notes` because PR #9 was still open.
- Next: design-system primitives, then the keyboard map and VoiceOver pass.

## 2026-12-15: Phase 3 step 3, settings, shortcut, menu bar icon, launch at login (same PR #9)

- Done: preferences moved to SQLite (the old `preferences.json` is imported once, then renamed to
  `preferences.json.migrated`); configurable global shortcut (new one registered before the old one is
  released, so a refused combination keeps the old one); launch at login through
  `tauri-plugin-autostart` (never registered by a debug build); menu bar template icon with show or
  hide, open window and quit; settings section in the Pewit window. 109 UI tests, 167 Rust tests.
- Found: the earlier `beforeDevCommand` failure was a leftover Vite server on port 1420; a clean run
  starts and creates the database.
- Decided: default shortcut Control+Option+Space because Option+Space belongs to the ChatGPT app.
- Not verified by hand: clicking the menu bar icon and recording a new shortcut in the live app;
  login item needs a release build.
- Next: mark PR #9 ready after the manual checks below.

## 2026-12-15: Phase 3 step 2, Spaces and search (same branch and PR #9)

- Done: Space menu (switch, create, rename, recolor, reorder, archive, restore, Cmd+1..9), search view across Spaces.
  The user asked for all three steps in one PR (#9). 101 UI tests.
- Next: step 3, menu bar icon, launch at login, configurable shortcut, settings in SQLite (KI-035).

## 2026-12-15: Phase 3 step 1, Notes tab (branch `feat/spaces-notes`)

- Done: PR #8 merged. Tabs (Todos, Notes; Docs disabled until Phase 4) in both panels, `useNotes`, `NotesSection`,
  `NoteRow`, shared `useReloadOnChange`. 85 UI tests.
- Next: step 2 Space management (create, rename, color, order, archive) and search; step 3 menu bar icon, settings in SQLite.

## 2026-12-15: Data core and real todos (branch `feat/data-core`)

- Done: SQLite store (migrations, backup, soft delete, FTS5), pure domain (validation, ordering, EN and
  ID date parser), services with injected clock and ids, async typed commands, `items:changed`, TS types
  from Rust, shared `TodoSection` and `SpacePill`, both panels on real data. 155 Rust and 77 UI tests;
  the dev app starts and creates `pewit.sqlite3` with the default Spaces.
- Decided: D-023 (ts-rs instead of tauri-specta), D-024 (data layer rules).
- Changed docs: ARCHITECTURE, IMPLEMENTATION_PLAN (Phase 2 done), DECISIONS, KNOWN_ISSUES (KI-036, KI-037), TESTING, README, CHANGELOG.
- Next: Phase 3 (Space management, notes UI, search UI, settings in SQLite); the author clicks through todos (KI-036).

## 2026-12-15: Sticky panel and global shortcut (branch `feat/sticky-spike`)

- Merged PR #6 (capture) after the user confirmed scan works; its macOS run passed in 1 min 12 s,
  which also validated `native.yml` for the first time.
- Done: `domain/placement.rs` and `store/prefs.rs` (pure logic and the preferences file, 18 Rust tests);
  `app_state.rs`; `native/sticky.rs` (panel, drag via the UI, resize command with native limits,
  settle on screen, pin, debounced save per display), `native/shortcut.rs` (Control+Option+Space),
  `native/perf.rs` (shortcut to painted frame); `?w=sticky` view with a resize grip (pointer and arrow
  keys), shared `SampleTodoRow`, notch toggled by the shortcut. 61 web tests, 32 Rust tests.
- Verified with real input in debug and release builds: shortcut toggles the notch and the sticky
  panel (latency release: min 5, median 13, max 24 ms over 14 runs), drag and resize are exact when the
  mouse events are steady, limits clamp at 300 x 320 and 720 x 900, an off-screen saved frame is pulled
  back after a restart, settle moves the panel back after a resize at the edge, pin changes the window
  level and is saved, Esc hides, all four modes show the right panels, forced no-notch gives the sticky
  panel.
- Found and fixed while testing: the grip did not take focus on click (preventDefault), so the arrow
  keys did nothing; a resize could leave the panel half off screen (now settled when the resize ends).
- Not verified: the look of the panel (screen capture failed in this session, KI-033), full-screen apps,
  other Desktops and an external display (KI-003).
- Decided: D-021 (sticky, shortcut, preferences), D-022 (Phase 1 outcome: the stack is kept). New known
  issues KI-031 to KI-035; KI-005 fixed.
- Next: PR; the user looks at the sticky panel and runs the manual checks; then Phase 2 (data core).

## 2026-12-15: Screen Recording permission confusion

- Found (from the user's screenshots): the Screen & System Audio Recording list had iTerm switched
  off and no Pewit entry (the user had removed it). The user starts `pnpm dev` from iTerm, so the
  permission belongs to iTerm, not Pewit; Pewit only has its own entry when the built `Pewit.app` is
  used. Removing an entry makes macOS forget the decision, and it only comes back when the app asks
  again.
- Done: the permission error card in development builds now says that a terminal holds the permission
  when Pewit was started from one (EN and ID); README table of which app to allow, the Quit and
  Reopen step, how to bring a removed entry back (`+`, or `tccutil reset ScreenCapture
app.pewit.desktop`). Nothing was changed in the user's privacy settings.
- Next: the user switches iTerm on, restarts iTerm and retries.

## 2026-12-15: Dev server orphan, second fix

- Found: the user hit "A Pewit dev server is already running (PID 18751)". The Vite server was fine
  but its parent, my `dev-web.mjs` wrapper, had itself become an orphan (parent PID 1, 9 minutes
  old, still on the user's terminal): when `tauri dev` stopped, no signal reached the wrapper, so
  it and Vite stayed, and the failed next run also left an orphaned debug app. My first fix only
  covered signals that arrive.
- Done: stopped the three orphans. The wrapper now has a parent watchdog (exits and stops Vite
  within about 1 s when its parent dies) and treats a server owned by an orphaned wrapper as stale;
  the debug app has the same watchdog (debug builds only, `std::os::unix::process::parent_id`, no
  unsafe). Tested by hard-killing the parent: wrapper and Vite gone in 1 s, app gone in 1 s. 43 web
  tests.
- Lesson: test process cleanup with a hard kill of the parent, not only with Ctrl+C. Recorded in
  KI-022 (now fixed twice).

## 2026-12-15: OCR and QR spike (branch `feat/capture-spike`)

- Merged PR #5 to `main` (squash) after the user chose to skip waiting for the queued macOS run
  (GitHub's macOS runners were full; the run was cancelled, `main` runs it on its own).
- Done: `native/ocr.rs` (Vision text and barcode recognition via `objc2-vision`),
  `native/capture.rs` (permission check, `screencapture -i`, private temp folder with guaranteed
  deletion, clipboard, http(s) link check, commands), scan button and `CaptureCard` in the panel,
  EN and ID strings, fixtures plus a generator script. The expanded panel now becomes the key
  window so Esc and click-away work after a programmatic open. 40 web tests; 11 Rust tests plus 4
  Vision tests that need real hardware.
- Verified on the real Mac with synthetic mouse input: text read and copied (English), Indonesian
  text read, QR read with "Open link", Esc cancels, permission denied shows the explainer, no temp
  files left. Release app timings: QR 145 ms, Indonesian 212 ms, first read 640 ms.
- Side effects to know about: the permission test made macOS open System Settings (Screen & System
  Audio Recording) on the user's screen, and the clipboard now holds the last test text.
- Decided: D-020. New known issues KI-024 to KI-030.
- Next: PR for the capture spike; sticky spike; manual native checks (KI-003).

## 2026-12-15: CI cost: split workflows

- Read the user's billing screenshots: GitHub Free, compute $2.52 of $12.00 included, billable $0,
  resets in 18 days; `pewit` accounts for $1.86 (a jump on Dec 14). Not at the limit, but at that pace
  the allowance would last about a week. At about $0.22 per macOS run, around 43 runs remain.
- Done: `ci.yml` now runs format, types, lint and Vitest on Ubuntu (skips docs-only changes);
  new `native.yml` runs `cargo fmt`, clippy and tests on macOS only for `src-tauri/` changes on
  non-draft PRs, on `main`, or by hand, and builds the bundle only on `main`; Rust cache saved
  only from `main`; new script `check:web`; ENGINEERING section "When CI runs, and what it costs".
- Decided: D-019; KI-023 fixed. PR #5 set to draft to stop macOS runs while it is in progress.
- Next: mark PR #5 ready and run `native.yml` once before merging; OCR and sticky spikes.

## 2026-12-14: Dev server cleanup, CI cost question

- Found: the user hit "Found another Vite dev process" again (PID 9368, parent gone, 10 minutes
  old) plus two orphaned debug app processes, left by earlier `pnpm dev` runs that were not stopped
  cleanly. Stopped them.
- Done: `apps/desktop/scripts/dev-web.mjs` (and `dev-lock.mjs`) now start Vite for `tauri dev`: it
  stops a stale Vite server of this project (detected by parent gone and project path or working
  directory), refuses with a clear message if a live dev server or another program holds the
  port, and forwards Ctrl+C, SIGTERM and terminal close to Vite. 8 unit tests; verified by hand:
  stale server cleaned, live server not killed, and a real Ctrl+C on the process group leaves no
  leftovers (a signal to only one process still can, as expected).
- Answered: every push runs CI (that is the point of CI). It is not free: macOS minutes count 10x on
  private repos. Logged KI-023 with a plan to cut it (web checks on Ubuntu, macOS only for native
  changes and `main`, skip docs-only, bundle build only on `main`). Not applied yet: waiting for the
  user's go-ahead.
- Next: decide on the CI split; OCR and sticky spikes; manual native checks (KI-003).

## 2026-12-14: Notch motion v2 from the reference video

- Studied the user's reference recording frame by frame (extracted frames with AVFoundation, no
  ffmpeg): growth from the center in width and height together, blur-to-sharp content, instant
  content exit on close, about 0.25 to 0.4 s.
- Done: new timings (peek 340, open 420, close 260 ms, ease-out), content reveal with blur and
  center-out slide, synchronous commit instead of a two-frame wait (about 30 ms less lag). Tried
  an expo curve first; recorded my own screen video and saw the shape jump in under 50 ms, so it
  was replaced. Final recording shows a progressive grow and a blur-in text stagger like the
  reference. 22 web and 6 Rust tests pass.
- Decided: D-018.
- Next: the user feels it; tune if needed; OCR and sticky spikes; manual native checks (KI-003).

## 2026-12-14: Smoother hover (clip-path), Vite port error

- Found: the `pnpm dev` error the user hit ("Found another Vite dev process ... PID 3761") came from
  an orphaned Vite server left behind by one of my earlier dev tests (its parent was gone, so it
  kept port 1420). Stopped it and two orphaned debug app processes; added a troubleshooting note to
  the README.
- Done: reworked the notch animation to a `clip-path` over content laid out once, with a paint frame
  between window and shape changes; quicker fade-out of old content; fixed the re-peek after Esc
  (shrink-echo guard). Tests: 22 web, 6 Rust. Verified on the real Mac, 3 of 3 rounds of hover,
  click and Esc, and frame captures of open and close.
- Decided: D-017. Fixed KI-006; noted a single unreproduced flake as KI-021.
- Next: the user feels the new hover; OCR and sticky spikes; manual native checks (KI-003).

## 2026-12-14: Smoother notch, checkbox animation, memory correction

- Found: the CI failure on PR #5 was GitHub not providing a macOS runner ("job was not acquired
  by Runner"), not a code problem; the first run of the same PR passed. Re-ran the job (KI-020).
- Corrected: memory was measured with RSS (263 MB). Real footprint is about 106 MB with the
  window open and about 75 MB with only the notch panel; the 120 MB budget is met. Budget now
  defined as footprint with two levels (D-015, KI-001 fixed).
- Done: motion language (D-016): slower ease-out open, quicker close, staggered content reveal,
  ears that scale in, soft pulse on the next reminder; `Checkbox` and `StrikeText` components
  (pop, drawn tick, ring ping, strikethrough) used in the notch rows and the foundation page.
  Verified frame by frame on screen. 20 web tests and 6 Rust tests pass.
- Next: OCR and sticky spikes; the user's manual checks (KI-003).

## 2026-12-14: Notch ears, known issues, standards, run guide

- Done: concave top corners ("ears", 14 pt) on the peek and expanded panel, verified by
  screenshot (D-013); `docs/KNOWN_ISSUES.md` with 19 items (KI-001 to KI-019);
  `docs/ENGINEERING.md`; `CHANGELOG.md`; PR template; README "Run and test it" and a notch manual
  checklist in `TESTING.md`; the main window is brought forward at startup (mitigates KI-004).
- Verified: `pnpm dev` starts both windows, hover peeks (448 x 40 including ears), click expands
  (588 x 440); `pnpm check` and `pnpm test` pass (17 web, 6 Rust tests).
- Decided: D-013, D-014.
- Next: the user checks the manual list (KI-003); then OCR and sticky spikes.

## 2026-12-14: Phase 1 notch spike (branch `feat/notch-spike`)

- Done: native notch panel (`native/notch.rs`: geometry from `NSScreen`, frames for collapsed,
  peek and expanded, `notch_layout` and `notch_set_state` commands, 5 Rust tests); UI
  (`NotchPanel`, `useNotch` state machine, 8 tests); `?w=notch` routing in one bundle.
  Tested for real on this Mac by moving the mouse and reading window bounds and screenshots.
- Found and fixed: WebView hover stops working while the app is inactive, so hover now uses
  native tracking areas; the first click on an inactive panel did nothing, fixed with
  `accept_first_mouse`.
- Result: hover peek, click expand, Esc and click-away collapse all work; native resize about 1 ms.
- Decided: D-011 (private API, no Mac App Store), D-012 (notch panel design and open risks).
- Not done: full-screen apps, other Desktops, external display and menu bar clickability need a
  manual check; sticky and OCR spikes; memory is about 263 MB vs the 120 MB budget (two WebViews).
- Note: launched from a background shell the app starts hidden until activated (`open` again);
  a normal double click does not have this problem.
- Next: finish the manual checks, then the sticky and OCR spikes.

## 2026-12-14: Dependabot cleanup

- Done: closed PR #4 (TypeScript 6.0.3 to 7.0.2, CI failed because typescript-eslint does not
  support TS 7) and deleted its branch; merged PR #1 (`pnpm/action-setup` 6), #2
  (`actions/checkout` 7) and #3 (`actions/setup-node` 7) after their CI passed, using squash
  merges. `dependabot.yml` now ignores major `typescript` updates.
- Decided: TypeScript stays on 6.0.x (D-009); recorded macOS 14.0 minimum (D-010).
- Next: confirm CI on `main` after the three action bumps, then Phase 1 notch spike.

## 2026-12-14: First commit and CI green

- Done: first commit `chore: initial project foundation` pushed to `origin/main` (no AI
  co-author). The first CI run passed on a macOS runner in about 3 minutes: install, check
  (types, lint, format, clippy), tests (vitest and cargo) and the unsigned app build.
- Noted: GitHub warns that Node 20 based actions (`checkout`, `setup-node`, `pnpm/action-setup`
  at v4) are forced to Node 24; bump them to the next major when available. Dependabot is active
  and may open PRs.
- Next: Phase 1 notch spike.

## 2026-12-14: Renamed to Pewit, GitHub repo

- Done: checked "Pewit" (no Mac or iOS App Store app with that name; a web search found no macOS
  app either; `pewit.dev`, `.io`, `.co` look free). Renamed everything from Perch to Pewit:
  Cargo package and lib (`pewit`, `pewit_lib`), `tauri.conf.json` (product name, window title,
  bundle ID `app.pewit.desktop`), npm package name, HTML title, i18n strings, tests and docs.
  Historical entries below keep the old name on purpose.
- Done: created the private GitHub repo `irfanfaiz25/pewit` and set it as `origin`. Nothing is
  committed or pushed yet. After the rename, `pnpm check` and `pnpm test` still pass.
- Decided: product name Pewit (D-008). Repo starts private; public or open source is decided later.
- Next: first commit and push (conventional commit, no AI co-author); CI first run; then Phase 1
  notch spike.

## 2026-12-14: Name check ("Perch" is taken in our category)

- Done: checked the Mac App Store (US storefront), DNS and GitHub for "Perch" and for candidate
  names (Dogear, Kertas, Coret, Corbel, Tern, Finch and others). Quick checks only; no trademark
  search yet.
- Finding: at least 6 Mac apps are already called "Perch" in Productivity or Developer Tools,
  including sticky notes, menu bar reminders, an agent status notch, drag-and-drop shelves and
  clipboard history. This overlaps directly with our feature set. `perch.com`, `.app`, `.dev`,
  `.io` and `.co` are all registered.
- Decided: "Perch" is not a good final name; it stays a codename only until a new name is chosen.
- Open: final name (shortlist: Dogear, Kertas, Coret, Corbel; bird-themed: Tern, Finch).

## 2026-12-14: Phase 0 foundation complete (local)

- Done: installed Rust (rustup, stable); `git init` on `main`; scaffolded Tauri v2 + React 19 +
  TypeScript strict + Vite 8 + Tailwind v4 in `apps/desktop`; removed unused template files and the
  opener plugin; added ESLint (with jsx-a11y), Prettier, `cargo fmt`, `clippy -D warnings`
  (`unwrap`, `expect`, `panic` denied); wrote `tokens.css` (Paper and Ink), i18n (EN + ID), a
  foundation page, 9 web tests and 1 Rust test; wrote CI and Dependabot configs.
- Verified: `pnpm check` and `pnpm test` pass; unsigned `Perch.app` builds (3 MB) and launches
  (about 105 MB RSS with one window, measured once, not yet a valid budget number).
- Decided: macOS minimum is 14.0 (Sonoma). `light-dark()` is avoided in CSS because macOS 14.0
  WebKit lacks it. TypeScript is pinned to 6.0.x until typescript-eslint supports 7.
- Not done: no commit yet; CI has not run (no remote); icons are Tauri defaults.
- Next: decide the final name, create the GitHub repo, first commit, then Phase 1 notch spike.

## 2026-12-14: Design locked, mockups

- Done: mocked option A "Quiet Glass", option B "Paper & Ink", and an Ink (dark) check in APX UI Design.
- Decided: B as the single design language with two themes, Paper and Ink (D-006); system fonts
  only (D-007).
- Changed docs: `DESIGN.md` rewritten with both token sets; `AGENTS.md` stack line.

## 2026-12-14: Planning

- Done: wrote `AGENTS.md`, `CLAUDE.md`, `README.md`, `DESIGN.md` and the docs under `docs/`
  (PRODUCT, ARCHITECTURE, IMPLEMENTATION_PLAN, SECURITY, TESTING, DECISIONS).
- Decided: MVP first, roadmap after v1.0 release (D-001); Tauri v2 + React (D-002); local-first
  with no network in the MVP (D-003); Spaces are manual in the MVP (D-004).
- Open: final name, license (MIT vs AGPL/open-core).
