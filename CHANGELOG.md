# Changelog

All notable changes to Pewit are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/). Add an entry in the same PR as the change.

## [Unreleased]

## [1.0.0-beta.22] - 2027-01-01

### Added

- Notes: hide a password in a note. Select it and press ⇧⌘H, or use the toolbar or `/`: it shows as dots with Show and Copy. Agents read `[secret]`; links, docs, search and exports have dots. Show ends after 10 seconds, and what you copied leaves the clipboard after a minute.
- Notes: secret text is encrypted with a key that only this Mac's chip can use. macOS asks for Touch ID or your password before you see or copy it; one answer counts for 5 minutes, or until the screen locks. Settings → General turns the question off. On another Mac it cannot be opened: export it with a password to move it.
- Export: secret text comes along when you choose a password for it, and import asks for that password.
- Notes: when you close a note that looks like it holds a password, Pewit offers once to hide it. Settings → General turns that off.
- Notes: make one private from its menu. AI agents, links and check-ins do not get it, and the list shows only its title. A link it had is removed first.
- AI access: agents can read a note to its end, a todo with its note, steps and reminder, and the list of docs, and can search todos, all only in the Spaces you chose. If you have agents already, Settings tells you once.
- AI access: turn on more for an agent: steps, opening a done todo again, moving a todo to another Space, a todo's note, and reminders (read, move, mark as done). Each is off until you turn it on, nothing deletes, and each has Undo. The switches are in groups now.
- AI access: let an agent help with findings. It can read them with their pictures and messages, mark one as ready to check, and answer a developer. Each has a switch, off until you turn it on; only you close a finding, and what you covered stays covered. The page and Pewit say when an answer came through your agent. An answer is sent at once, so Undo works only until it has left.
- AI access: an agent can ask for a link to a list of todos. You see their titles before you say yes.
- Prayer times: in Ramadan the tab and Home count down to imsak and to breaking the fast. A few days before, Pewit asks once when it begins; Settings can change the first and last day or turn it off. Reminders before imsak and at Maghrib are off until you pick them.
- Prayer times: on Fridays Dhuhr is called Jumuah (Indonesian: Jumat) everywhere. Settings → Prayer times turns that off.
- Todos: an open todo has the whole panel, with its note, steps, day, reminder and repeat. It saves by itself, and one Undo brings it back as it was.
- Findings: "What it should be" takes several lines. It grows while you write, ⇧Enter starts a line and Enter still saves. The check, the developer's page, print and PDF show them as you wrote them.
- Findings: record the screen, up to 30 seconds without sound, when a fault only shows in motion. Drag over an area or click a window, as for a screenshot, and it starts after three seconds. Stop in the notch or beside the area, play it on the card and cut its start and end before you save. Its first frame is a picture you can draw on. In a link the developer plays it on the page. Nothing in a recording can be covered, and the card says so.
- Findings: after ⌃⌥B, press 2 to record instead of taking a picture, and 1 to go back. A small hint at the bottom of the screen says so until you begin to select.
- Findings: look closely at a picture. Click it in the check, or press Space on the card, and it opens as large as your screen, up to 400%: pinch, ⌘+ and ⌘−, a double click, and ← and → for the next one. What you covered stays covered. Opened from the card you can draw there too, with the same tools and the same undo. Developers can do the same on their page, also on a phone.

### Changed

- Findings: on the developer's page a picture that is still loading has a calm place of its own size with a small ring, instead of a broken picture.
- Findings: new pictures in a link are up to 2,560 pixels wide instead of 1,600, so small text can be read. Links you made before keep the pictures they have.
- Findings: a tall picture, such as a phone's screen, stands beside the form and is about half as wide again. It also gets more height in the check and on the developer's page.

### Fixed

- AI access: a reminder that an agent added or moved could ring up to five minutes late. It rings on time.
- Todos: opening a done todo that repeats no longer removes the next one when you had given it steps or a reminder, or when a later one was done. Moving a done one to another Space no longer moves the repeat.
- Notes and docs: bold, italic and strikethrough over several lines give each line its own marks, so a whole list can be struck, and unstruck again with the same key. Cells of a table too. A list broken by the old marks is mended when you press the button on it.

## [1.0.0-beta.21] - 2026-12-30

### Added

- When Pewit stopped by itself, it says so at the next start and has a short report in Settings → About that you can read and copy. Pewit sends nothing.
- Findings: mark one as urgent, with the switch on its card, ⌘U or its menu. It comes first in its project and on the developer's page until it is done.
- Findings: up to 6 pictures in one finding, in the order of the steps, each with its own marks and covers. "Add picture" on the card takes the next one; drag to change the order. Developers see one large and the others small under it.
- Findings: put numbers and short texts on a picture. A number counts by itself; "Number again from 1" closes a gap. Both read on any picture, and look the same on the card, in the list and on the developer's page.
- Findings: "Start testing", in the tab or the menu bar, chooses the project once. Every new finding goes there until you finish, or after 4 hours without one, and the end tells you how many you found, with the link and the summary at hand.
- Findings: "Copy summary" for a project or a Space, to paste in a chat: how many are done, ready to check, returned and urgent, and the link when there is one.
- Findings: a developer can ask something, or say that it is meant to be like this, on the shared page. It comes first in Not done, with one message and a row on Home, and you reply on its row or card. Only you close a finding.
- Sharing: "Developers can ask and write" for each link of findings. It is on for new links and off for those you already have.
- Notes and docs: blocks of code with a language and a "Copy" button. Three backticks make one, and Enter on its empty last line leads out.
- Notes and docs: ⌥⇧↑ and ⌥⇧↓ move a block. In a doc window a handle beside it does the same by dragging, and turns, copies or deletes it.
- Notes and docs: paste from a web page, Notion or Google Docs keeps headings, lists, links, bold, code and tables. An address pasted over words makes a link. ⇧⌘V pastes plain text.
- Prayer times: "Prayed Asr yet?" before the time of a prayer ends, for the prayers you pick in Settings, with Done and Later. You can mark a prayer in the tab before, and pause the questions for up to 15 days. Nothing is counted, and marks are deleted at the next Fajr.
- Prayer times: with the calendar on, a message ten minutes before a meeting that falls over a prayer you picked in Settings, with both times. Home says it beside the meeting.

### Changed

- Notch: the first four tabs and a menu "More" with the others and their names. The last one you opened from there stays in the row, and a dot says where something waits, findings too. Settings, Notch decides which four come first.
- Findings: the message about a developer's answer says who did what, then which finding and in which project. It stays longer, and a click, also on a macOS notification, brings you to that finding.
- Findings: the card, shared pages and copied text name only the project, no longer your Space. Links you already have change with "Update link".
- Notes and docs: lists and quotes write as in Notion. Tab and Shift+Tab move an item in and out, Enter on an empty one ends the list, Backspace at its start makes it plain, and `[]` with a space makes a task. To leave the text with the keyboard, press Esc and then Tab.
- Notes and docs: any block can be turned into any other one, over a selection too. The `/` menu shows what you use most first.
- Notes save by themselves while you write, and Esc keeps what you wrote. "Saved" has Undo, which brings the text from before back.
- An open note uses the whole width of the panel, with its buttons in two tidy rows and a real "Done" button.
- Song titles are shown whole: on up to two lines on the Music tab, with "Remastered", "feat." or "Live" smaller below. A longer one glides to its end when the song starts and when you point at it.

### Fixed

- Notes: closing a note no longer touches its reminder when you did not change it there, also when it was done or moved meanwhile.
- Findings: a picture added to a finding that was done long ago stays for 30 days, instead of going within the hour.
- Home: "Tomorrow" no longer lies over the title of a todo. It takes the place of the date.
- Clicking the message about findings opens the list also when Home was on show and Findings was the tab before it.
- A menu that is longer than the notch panel can be used to its last item: a note's colour, Spaces, and the menus of the editor no longer close the panel.
- Findings: the check shows its pictures whole, no longer cut off at the bottom.
- Prayer times on a slow connection: Pewit waits longer and tries once more before it says that something is wrong.
- Check-in: the days in Settings have the right names in America.
- Notes and docs: after you choose a heading, list, task, quote or code block, what you type goes into it, and no longer in front of its mark.
- Notes and docs: the `/` menu shows its choices again, with small icons.

## [1.0.0-beta.20] - 2026-12-28

### Fixed

- Findings: on a MacBook Pro with a Touch Bar, Pewit no longer quits when you save or close a finding.

## [1.0.0-beta.19] - 2026-12-27

### Added

- Prayer times, off until you turn them on in Settings → Prayer times and pick your city: the official times of the Ministry of Religious Affairs (Kemenag) for every city and regency in Indonesia, kept on your Mac for this year and the next. Pewit never asks where you are; only the city's id and the month are sent, to myQuran.
- Prayer times have a tab with the day as an arc and how long until the next prayer, pins on Home, and the last ten minutes in the closed notch.
- Choose which prayers remind you: 5, 10, 15 or 30 minutes before, at the time, or both. The message makes no sound and comes only once.
- A mirror: look at yourself from the notch, or with "Check camera" beside Join when a meeting is near. The camera is on only while you see it, and nothing is recorded, kept or sent. macOS asks for the camera the first time you use it, and may ask again after an update.

### Changed

- The open notch fades from black into dark glass. Choose solid black in Settings → Notch → Background; it is always solid with Reduce Transparency or Increase Contrast on.

## [1.0.0-beta.18] - 2026-12-26

### Added

- Findings: see something wrong, press Control+Option+B and select it. A card opens beside the pointer: draw a box or an arrow, cover what is private, write one sentence and press Enter. The new Findings tab, which shows from your first finding on, lists them by project: not done, ready to check and done. Copy them for an AI agent, add pictures from files, or write one without a picture. Everything stays on this Mac until you share it.
- A finding notes where you saw it: the address and title of the page, your macOS version and the size of the display. macOS asks once per browser (Chrome, Edge, Brave, Arc, Dia and Safari), only after you click "Fill in from …". The part of an address after `?` is left out, and you can change or remove everything on the card.
- Share findings: one encrypted link for a project or for everything in a Space, with the pictures as you marked them. It works until everything is done, or for 1, 7 or 30 days. See first what a developer will see. Done and returned reach the link by themselves; Pewit tells you when a link still shows something you covered later.
- Shared page for findings: a developer opens the link without an account, sees each picture, and marks what is fixed with their name. Filters, progress, Undo, PDF, Markdown, and "Copy for an AI agent".
- Ready to check: what a developer marks as fixed comes back into Pewit by itself, with one message, a number in the notch and a row on Home. Go through them one by one: Done, Still wrong with a note and a new picture, or Skip. Pewit asks for answers only while a shared list has something not done.

### Changed

- Messages under the notch show the time they have left as a ring around their picture, instead of a line of ticks. Keep the pointer on a message to hold it.

### Fixed

- A reminder that came due while Pewit was closed no longer leaves its message on the screen after Pewit starts, even when it was marked as done.
- Sharing from the notch: the buttons at the bottom of the share window also work when the list is short.
- A message under the notch can be clicked anywhere, the notch included.
- Shared page: Increase Contrast works in the dark theme too, and links open in Safari 15.

## [1.0.0-beta.17] - 2026-12-25

### Added

- A shortcut for a new note from any app: Control+Option+N opens it in its own window. Change it or turn it off in Settings → Shortcuts.
- Notes: a popped-out note has a plus (⌘N) that opens a new note beside it, and the menu bar icon has "New note" too. With three notes out, Pewit offers to put one back and use its place.
- Docs: find with ⌘F, while you write and in the reading view, with the number of matches; Enter goes to the next one.
- Shared page: an **Export** menu saves the doc as a PDF or as Markdown. The PDF is tidier: page numbers, whole tables, ticks that show. Links you already shared have it too.
- Shared page: Pewit's lapwing in the browser tab, and on the home screen of an iPhone or iPad.

### Changed

- A new look for the notch panel, built from the ticks of a clock. The tabs are at the top with their names, and the panel is taller, so lists have more room.
- Todos are listed by time, with a line where now is. **Your list may look different after this update:** "My order" is in the sort menu, and Pewit remembers what you choose.
- Drag a todo to put it where you want, whatever the list is sorted by. The list then is in "My order", with an undo; dates and times stay as they are.
- Home shows your day as a line with the lapwing at now: choose a pin to see what it is. One thing leads, with its button; the other things and your agents' limits are below.
- The small notch shows your day, the 5 hour limit while an agent works, or the song. On a MacBook with a notch it stands on both sides of the camera, so nothing is hidden behind it.
- Messages under the notch count down with ticks, in orange only when they need you.
- Code: the 5 hour and the 7 day limit in one dial, with a mark that shows if you use it faster than the time goes by.
- Music: Aura, Sticker and Tape show the song as ticks of two seconds. Press or drag them to move through the song.
- Notes are sheets of paper side by side. Docs, check-ins and the timer have a new look too.
- Settings are sorted by topic: everything about the notch has its own page, General has the language and the look, and the docs folder is in Docs and data. Your choices stay as they are.
- The first setup has a welcome with the lapwing.
- A popped-out note that you close without a title or text is not kept.

### Fixed

- ⌘A while you write in a todo selects the text you are writing, not every todo in the list.
- The lapwing no longer stays in its old pose now and then when an agent starts or needs you.
- Sticky panel: a todo's title no longer disappears next to its due time and reminder; they move to a second line. Rows keep their height in a long list.
- Menus: the arrow keys work again after opening one, and Esc closes the menu (also the Space menu) instead of the whole panel.
- Music tab: the next reminder is no longer written over the song's title.
- Reading view: in a small window the buttons go below the title instead of over it.
- Sticky panel in Indonesian: the filters stay inside their box.
- Shared docs: the link's status no longer pushes the doc's title out of a small window or a narrow panel.
- About and the privacy page say that shared links use the network too, not only the update check.
- Shared page: printing no longer puts the link's key on the paper or in the PDF.

## [1.0.0-beta.16] - 2026-12-24

### Changed

- The parts that encrypt shared links and hash agent tokens are up to date. Links and tokens you already have keep working.

### Fixed

- The Space menu is no longer cut off: in the notch panel it now opens towards the right, and in a narrow sticky panel it stays inside the window.

## [1.0.0-beta.15] - 2026-12-23

### Added

- Music in the notch (off until you turn it on, Settings → Music): what plays on this Mac, also YouTube in a browser, with the album, play and pause, next, previous and the place in the track. Three looks to choose from: **Aura** (the edge of the notch glows with the song), **Sticker** and **Tape**. It shows in the closed notch, in a **Music** tab, on Home and, if you like, in a short message when a new track starts. What plays is never saved or sent, and no permission is needed. It uses a private part of macOS, so an update of macOS can end it; the rest of Pewit is not affected.
- Timer on the island: a **Timer** tab with a countdown (presets or your own minutes), a stopwatch and a Pomodoro (25 minutes of focus, 5 of break, 15 after every fourth). The closed notch shows the time left, Home shows the running timer, and the island or a notification says when time is up, also after the Mac slept or Pewit was restarted. In the notch panel a todo's menu has "Focus on this (25 min)". The tab can be hidden like any other (Settings → General).

### Changed

- Updates are shown in the notch: a newer version is a line on Home and a dot on the Settings button, with a card that lists what is new, installs it with a progress bar, or skips that version. After the restart the notch says once that Pewit was updated. Pewit asks once whether to check every day; the check stays off unless you say yes.
- Settings → About: updates are one card at the top that says where Pewit stands (the running version, a newer one with its changes, downloading, failed or just updated), with Skip and Install; a dot marks About while a newer version waits.
- Messages from the notch look livelier: each kind has its own colour and one short motion, an agent that starts shows Claude's or Codex's mark, the lapwing brings a small burst when the agents finish or a timer runs out, and a thin line shows how long the message stays. New buttons in the message: +5 min, Start break or Close for a timer, Open, View or Review for a check-in, an update or an agent's change. Reduce Motion keeps them still.

### Fixed

- Notes and docs: pressing Enter right after bold, italic, strikethrough or code now starts a new line outside it, instead of splitting the marks and showing `**` in the text.
- The notes list shows its previews as plain words, without Markdown marks.
- Turning Agent usage off now also takes Pewit's line out of Claude Code's settings and deletes the limits it had reported. Before, both stayed behind while their switch was hidden. If you turned Agent usage off in an earlier version, open Settings → Agent usage once: a line that is still there is shown with its switch.
- AI access: an agent that opened several short connections in a row could be told "Too many connections" on a busy Mac although it was under the limit. A new connection now waits up to half a second for one that is just closing.
- A plan limit that resets after more than a day is said in days and hours ("6 d 4 h", not "148 h").

## [1.0.0-beta.14] - 2026-12-21

### Added

- AI access: an agent can now change what is already there, if you turn it on for that agent (Settings → AI access → Custom; off by default and not part of "Read and add"). `todo_update` changes a todo's title, date, time or star (only if the todo is as the agent read it); `note_append` adds to the end of a note; `note_edit` and `doc_edit` replace one exact snippet or add new lines after a line (for example a new item in a list). The text must be found exactly once, nothing is ever deleted, and every change is in Agent activity with Undo (Undo refuses once you changed that part yourself).
- Todos: the row menu has "Move to today" (Alt+←) for a todo that is not due today yet (an undated one, a later one or an overdue one), next to "Move to tomorrow".
- Settings → General: on a Mac without a notch, "The notch on this Mac" chooses between the floating pill (the default) and a notch attached to the top edge in the middle of the menu bar, like the notch of other Macs.

## [1.0.0-beta.13] - 2026-12-20

### Added

- Agent usage (off until you turn it on, Settings → Agent usage): Pewit reads the log files that Claude Code and Codex keep on this Mac and stores counts only (tokens, messages, times, the model name, the last folder name of a project), never what you or the agent wrote. A **Code** tab in the notch dock shows your 5 hour and 7 day limits as rings, today by project, your sessions and your projects over 7 days, and lets you set a token budget of your own. Turning it off deletes everything it stored.
- Limits that match the real ones: "Exact limits from Claude Code" (off by default) adds one status line to Claude Code's settings; the limits of each Claude account are kept apart; for APX Terminal profiles Pewit reads the limits APX recorded; Codex's limits come from its logs or APX, with the window's length ("5 hours", "7 days", "30 days").
- Other log folders: add the logs of another Claude config folder, such as an APX Terminal AI profile ("Add APX profiles" finds them), and each shows under its own name on Home and in the Code tab.
- Live agent status on Home: an agent that is working, one that may be waiting for a yes, and one that finished its turn, with the project and the tool. With Agent usage off, Pewit reads nothing of your agents.
- Next up (off by default, Settings → Calendar): your next meeting on Home, with a Join button for a known video-call service. Pewit only reads the next 12 hours and stores nothing.
- A small lapwing lives in the closed notch (and in the floating pill on a Mac without a notch). It faces you, blinks, looks around, preens and now and then walks across the notch; it pecks while an agent works, nods while something needs you, hops when a turn is done, sweats near your 5 hour limit and sleeps at night. Settings → General has Off, Calm (the default) and Lively, and "Show me" plays every motion once. It rests when the Mac is locked, asleep or in Low Power Mode, and stops moving under Reduce Motion.
- Notch: the closed pill shows the real Claude or Codex mark when an agent starts, three waving dots while it works, a check when it is done, and the count when something needs you. A short message under the notch says when an agent starts and when the last one finishes.
- Home: the agent that matters most gets a banner with the lapwing, the project, what it is doing and how long it has worked; the other agents are one-line rows, and "+N agents" counts the rest. The cards under the list show your 5 hour limit as a ring, today's todos, the tokens of today with the last week as bars, and notes with docs (with Agent usage off they are the next reminder, today, notes and docs, now with icons).
- Menu bar: the icon is the same front-facing lapwing as in the notch.

### Changed

- The 5 hour limit on Home (and the bird's sweat drop) is the highest of every account that reported one, and names the account when several did.
- The Now list on Home reads every agent, so a working agent is no longer hidden behind four finished ones, and a new agent is told even while others work.

### Fixed

- Notch: a closed notch used about 9% of a core because a hidden, pulsing dot kept the page painting; hidden parts of the notch no longer animate.
- The lapwing's pecking cost about 7% of a core while an agent worked; it now costs about 1%.
- Home no longer pushes its cards out of the panel when several agents are listed.

## [1.0.0-beta.12] - 2026-12-20

### Added

- AI access: an agent row says what the agent cannot do yet ("Cannot add notes, reminders, docs yet.") with a "Change access" link to its access level.
- Settings → General has "Dock tabs": choose which tabs the notch panel's dock shows (Todos, Notes, Docs, Check-in) and in what order. Home is always first. Hiding a tab does not delete anything.
- Notch panel: Home is only as tall as what it shows, so a quiet day no longer leaves a big black panel. The other tabs keep their full height, and the dock moves up with Home.
- Notch panel: Home has four small cards under the "Now" list: your next reminder, today's todos, notes and docs. The last three open their tab.
- Notch: on a Mac without a notch the closed notch is a floating pill, a capsule just under the top edge that you can slide sideways. It remembers where you left it.
- Notch: two fingers down on the notch open the panel and two fingers up on the open panel close it. Settings → General has "Swipe to open and close" to turn it off. A list that can still scroll keeps its own swipe.
- Notch: while something needs you (a request from an agent, a reminder within the hour, an overdue todo), the closed notch widens a little to show a dot and a count. Hover shows the usual peek. Settings → General has "Show status in the closed notch" to turn it off.
- Notch panel: a Home tab, first in the dock, with a short "Now" list of what needs you: a request from an agent, a reminder due within the hour, overdue todos and todos due today. Each row has its action (Done, Tomorrow, Review), and "N more" opens your todos.
- AI access: connecting an agent works in one step. Pick what it may do (Read only, Read and add, or Custom) when you add it, then copy the setup for APX, Claude Desktop, Cursor, Claude Code or Codex. The screen says "Waiting for the first call…" and turns to "Connected" when the agent calls Pewit.
- Notch: Settings → General has "Open the peek after" and "Close the peek after" (0.1 to 1 second), so passing over the notch on the way to the menu bar no longer opens it, and a small slip no longer closes it.
- AI access: "Show setup" on an agent shows its setup again, and "Make a new token" replaces a lost token (the old one stops working).

### Changed

- Notch panel: the empty space beside the dock under the open panel now lets clicks through to the apps below it.
- Notch: while an app is in full screen, hovering the notch no longer opens the peek, and the app's own menu bar stays reachable at the top of the screen. The shortcut still opens Pewit.
- Notch: opening, peeking and closing are quicker, with a light spring, and the notch no longer flickers at its sides when it closes.
- Notch panel: it is always dark now, in both themes (it hangs from a black notch). The tabs (Todos, Notes, Docs, Check-in) moved into a floating dock under the panel, next to a round "+" that starts a new todo; the Space picker is on the left of the top row. While a todo is overdue, a soft glow shows between the panel and the dock.
- Settings: the sections are now in a sidebar with a search (⌘F), grouped as App and Data and AI, instead of eight tabs. Appearance (language, theme, Markdown marks) has its own section, each section has a "Reset this section" where it has defaults, and AI access shows whether agents are allowed and how many there are. In a narrow window the sidebar shows only icons.

## [1.0.0-beta.11] - 2026-12-19

### Added

- Editor: tables you can work with. Pick the size from a grid (toolbar or `/table`); Tab, Shift+Tab and Enter move between cells and add rows; a bar over the table adds or removes rows and columns, aligns a column and deletes the table; the columns line up when you leave it; clicking a cell of a drawn table puts the cursor there; a table copied from a spreadsheet or a web page pastes as a table (⌘Z gives the plain text back).
- Editor: type `/` at the start of a line (or after a space) for a list of blocks: text, headings, lists, quote, code block, divider and table. It filters as you type, in English or Indonesian.
- Editor: the toolbar now has every format (text style menu, strikethrough, code, quote, code block, divider, table), shows which ones are on where the cursor is, and folds the rest into "More" in a narrow note.
- Editor: a toolbar over the selected text, in notes and docs: bold, italic, strikethrough, code, link (type the address in place, or ⌘K), headings and quote. ⌥F10 reaches it from the keyboard.
- Editor: strikethrough (⇧⌘X), inline code (⌘E), headings 1 to 3 (⌥⌘1/2/3, ⌥⌘0 for text), quote (⌥⌘Q) and code block (⌥⌘C) in notes and docs.
- AI access, docs and links: an agent can create docs and add to their end (Undo takes the text off while the doc is unchanged), and ask to share one doc or note for 1 or 7 days. Nothing is shared until you click Share in Settings → AI access; Deny is the default and no answer in two minutes means no.
- AI access, careful writes: an agent can add todos, notes and reminders and complete todos, each only after you turn it on for that agent. Agent activity in Settings lists every change with Undo; the first change of the day is said in the notch. A retried request never adds twice, and an agent never deletes or rewrites your text.
- Settings → AI access (off by default): let an AI agent on this Mac, such as APX, read the Spaces you choose, through a local connection only (no network port). Each agent gets its own token, shown once, which you can revoke at any time. Copy settings gives the ready-to-paste MCP settings for APX or any MCP agent; the `pewit-mcp` helper ships inside Pewit.app.
- Share dialog: "Preview" shows the doc, note, bundle or list exactly as a reader will see it, before any link is made and without internet. It lists what the reader will not get: pictures, diagrams, links to docs you left out, or that the text is too large.
- Reading view: task boxes can be ticked. A click (or Space) changes `[ ]` to `[x]` in the file and saves it, with "Undo tick" and ⌘Z. If another app changed the doc meanwhile, nothing is overwritten: the reader shows the new text.
- Share a list of todos: "Share list…" in the Share menu next to the todo list makes a link to a checklist of the open todos you choose (titles, due dates and stars; never notes). The page groups them by due date, readers tick items off for themselves and can hide what is done. Update link shows what you completed since.
- Share a doc together with the docs it links to: the dialog lists them with their sizes and you choose which come along. One link, one key, one end for all of them; the page has a row of names to move between docs, and Update and Remove act on the whole link. Up to 20 docs and 1 MB in all.
- Settings → Sharing: a switch per link, "Update automatically when I save" (off until you turn it on). A save brings the link up to date about a minute later, at most once a minute, and only while there is something new. It waits for internet, stops with a clear message if the item is too large, and switches off when the link ends.
- Shared page: a recent update reads "Updated 2 minutes ago" (older ones show the date).
- A shared doc or note that you edit after sharing now says "Changed since shared", with "Update link" beside it (in the lists, the doc window and Settings → Sharing).
- A QR code for a shared link, after you make it and in Settings → Sharing, to open it on a phone.
- "Copy link with title" in the Share menus, for chat apps ("Plan: https://…").
- "Extend link…" for a shared doc or note (in the doc menu, the note menu and Settings → Sharing): keep it for 1, 7 or 30 more days from now without changing the address or what it shows. It needs internet and never shortens a link.
- Shared page: a "Download .md" button, a theme choice (Auto, Light, Dark) and a text size (three steps), kept only in the reader's browser, and a clean light layout for printing and PDF (no side list or buttons, tables and code that fit the page, the address written after outside links).
- Shared page: code blocks with a language (JavaScript, TypeScript, JSON, bash, SQL, YAML, HTML, CSS, PHP, Python, diff, Markdown, Go, Rust, Dockerfile, Swift, Kotlin, Java, INI/TOML, nginx) are now coloured, in light and dark. Copying a block still gives the original text.
- Shared page: an "On this page" list (beside the text on wide screens, above it on narrow ones, with the current section marked), a Copy button on code blocks, GitHub-style callouts (`> [!NOTE]`, TIP, IMPORTANT, WARNING, CAUTION), "N of M done" above checklists, and "Updated <date> · N min read" under the title. English and Indonesian.

### Changed

- Editor: Markdown marks (`**`, `_`, `#`) now show only on the part the cursor is in, not on the whole line. Settings → General → "Markdown marks" can hide them always.

### Fixed

- Popped notes: the window moves when you grab anywhere on its title row, including the title itself; a click on the title still renames it.
- Editor: the cursor no longer goes missing in a note in the notch or sticky panel, or after switching back to a window.
- Shared page: in a short document the last sections of "On this page" could never be marked as the one you are reading; they now are when you reach the end. The page now declares its language (English or Indonesian), so screen readers read it in the right voice.
- Shared page: tables no longer cut words in the middle, scroll on their own when wide (with the header kept in long ones) and keep their column alignment; links to a heading of the same doc now work; links to other files show as muted text instead of looking clickable. A new version of the page now shows at once instead of after five minutes.
- If Pewit finds data that a newer version of Pewit made (for example after going back to an older version), it now says so in a window, with a button to the download page, instead of crashing. Your data is not touched.
- Development builds (`pnpm dev`) now keep their data in their own folder, so running them can no longer upgrade the database of the installed app.

### Security

- AI access hardening: the `pewit-mcp` helper limits the size of what it reads from an agent and from Pewit, skips a message that is too large or not valid text and keeps working; Pewit's log shows only known tool names. The socket protocol is now fuzz-tested in every test run.

## [1.0.0-beta.10] - 2026-12-17

### Added

- Share a doc or a note as an end-to-end encrypted link that works for 1, 7 or 30 days (a Share menu in the doc window, Share in a note's menu). The text is encrypted on your Mac; the key stays in the link after the `#` and never reaches the server. The link opens in any browser, can be updated or removed at any time, and ends on its own. Settings → Sharing lists your links and can turn sharing off. On the page that opens a link, task lists (`- [ ]`, `- [x]`) show as boxes that a reader can tick (kept only in their browser), and web addresses are clickable. This is the only feature that uses the network apart from the opt-in update check.

## [1.0.0-beta.9] - 2026-12-17

### Changed

- Updates from inside Pewit now work: Settings, About, "Check for updates" finds a newer beta, shows its notes, and "Install and restart" installs it (checked against Pewit's own key first). This is the first version published with update files, so beta.8 can update to it.

## [1.0.0-beta.8] - 2026-12-17

### Fixed

- The notch panel's tabs ("Check-in" was half hidden by the notch) now fit beside the notch on every Mac: the selected tab shows its name and the others are icons with a tooltip. The list keeps its full height.
- "Check for updates" no longer crashes Pewit. In beta.7 the updater was used without being registered, so the first check (and the daily check, when on) aborted the app. The update feed is still to be published, so for now a check ends with a "could not check" message.

## [1.0.0-beta.7] - 2026-12-17

### Added

- Move a note to another Space from its "⋯" menu ("Move to…"), with Undo.
- A button under a note being edited makes its writing area taller (and back), for long notes.

### Fixed

- On a Mac without a notch, the notch panel's header no longer cuts off the tabs ("Check-in" was clipped): the tabs and the buttons share the whole width, and tab names never wrap.

## [1.0.0-beta.6] - 2026-12-16

### Added

- A todo with a time reminds you: quick add shows a bell you can turn off for that todo, and Settings has "Remind me at a todo's time" (on by default). Editing the time moves the reminder.
- Move a todo to tomorrow (the arrow on the row, or Alt+Right) or to next Monday (Alt+Shift+Right), and "Move to today" for todos that are overdue.

- Check-in: a daily standup (or any summary) drafted on the days and time you choose from the todos you completed, what is due and what you marked up next or blocked. Edit it, copy it as Text, Markdown or Slack, and keep it in the history. Set it up in Settings, Check-in.

- Updates from inside Pewit: Settings, About has "Check for updates" (notes, then "Install and restart"), an optional daily check (off by default) and a Stable or Beta channel. The download is checked against Pewit's own key first. This is the only network request Pewit makes.

- Collapse the sticky panel to its title row (Cmd+Shift+M) or expand it to the screen's height (Cmd+Shift+F), from the buttons next to the pin.

- Manage todos: star the important ones (S), move a todo to another Space (M or the row menu), duplicate it (Cmd+D) and delete it from the menu or with Backspace. Each row has a menu (⋯) with all of these.
- Sort a list by your order, starred first, A to Z, due date or newest, remembered for each Space and view, and show only starred todos.
- Select many todos (Cmd-click, Shift-click, Cmd+A) and complete, star, move or delete them at once, with one Undo.
- Settings, Data, Recently deleted: todos, notes and docs deleted in the last 30 days, to restore or delete for good.
- Show or hide completed todos in each view (the sort menu or Cmd+Shift+H), remembered per view; a line under the list says how many are hidden.
- Note colours: give a note one of eight paper colours from its new "⋯" menu (which also holds Turn into a doc and Delete).
- Pop out a note into a small window of its own (the note menu or Cmd+Shift+P), with its own pin; up to three at once, reopened where you left them when Pewit starts. Closing one puts the note back in the list.
- Notes edit like docs: live Markdown as you type, and bold, italic, link and bulleted, numbered or task lists from a small toolbar or Cmd+B, Cmd+I, Cmd+K and Cmd+Shift+7/8/9. Docs get the same toolbar and keys.
- The notch becomes an island: a copied scan, a reminder (with Done and 10 min), a ready check-in and an update found grow out of the notch one at a time and go back in. Hover to keep one, click to open it. It works on Macs without a notch and with the sticky panel alone. Settings, General, "Show alerts in the notch" turns it off. While the Mac is locked, alerts still go to Notification Center.
- Repeat a todo on chosen dates (from a small calendar), every week on some days, or every month on some days, with an optional end. Only the next date shows, with "1/3"; completing it brings the next one, missed dates are skipped. Edit "this one" or "this and the next ones", skip one from the row menu, and type `every monday` or `tiap senin` in quick add.
- Steps inside a todo: add them in the todo's editor, tick, reorder (drag or Alt+Up/Down), delete with Undo; the row shows "2/3". Turn a step (or all of them) into todos, and ticking the last step offers to complete the todo. "Make tasks" on a note takes its checklist.
- Smart paste: paste a list into quick add and Pewit shows the tasks it would make first (numbers, bullets and checkboxes removed, dates read on each line), as separate tasks or as one task with steps; Enter adds them all, with one Undo, Esc pastes the text as before. "Make tasks" does the same from a note (the selected lines) and from a screen capture.
- Web addresses in todo titles and notes open with Cmd-click (a plain click still edits); the row menu and a note's link button open them by keyboard.

### Changed

- The "Open" view is now called "All Tasks". Completed todos are dimmed as well as struck through.

### Fixed

- Esc with search (or a todo or note editor) open closes that view, even after a click on empty space, instead of hiding the whole sticky panel.
- Focus rings around fields and editors are no longer cut off at the edges of the panel and lists: they are drawn over the box's border.
- The sticky header no longer pushes the close button out of the panel: the actions that do not fit move into a "more" menu one by one (expand first, search last).
- A row's menu near the bottom of the list is no longer cut off: menus open above their button when there is no room below.
- The add line follows the list instead of sitting at the bottom of the panel, and the empty strip under it is gone; the due date and bell line up on every row.
- An unpinned sticky panel no longer drops behind a full-screen app when you switch to Pewit with Cmd+Tab or the Dock; it falls behind only when you click another app.
- Clicking Pewit in the Dock brings back a hidden, closed or collapsed sticky panel (or opens the notch).
- Long lists use far less memory: a list of 5,000 todos took about 1.2 GB per panel and now adds about 15 to 20 MB. Rows are shown 50 at a time (more appear as you scroll, or with "Show N more todos"), and a row's buttons are made when you first point at it or reach it by keyboard.
- Selecting more than 1,000 todos (Cmd+A on a long list) and changing them at once no longer fails; up to 10,000 change in one step with one Undo.

### Changed

- The star on a todo now marks it important. "Up next" for the check-in is a sun, shown while it is on, and is set from the row menu.
- The delete button left the row: delete from the row menu or with Backspace.
- The export file is now version 2: it also holds the steps of todos and repeating tasks. Exports from earlier betas still import; an earlier beta cannot import a version 2 file and says so.
- A Mac without a notch can now choose the Notch panel too (Settings, Panels): it is drawn as a small pill at the top center of the screen. Automatic still uses the sticky panel there.
- The notch peek strip is narrower, so it covers less of the menu bar.
- The sticky panel stays hidden after a restart if you hid it, and in Both mode the shortcut toggles the panel you used last.

## [1.0.0-beta.2] - 2026-12-16

### Added

- The Pewit app icon (a lapwing on a paper tile) and a matching menu bar icon (a bold silhouette that stays readable at menu bar size), instead of the default ones.

### Changed

- Reading text from the screen no longer opens the panel when the text was only copied: the notch strip says "Text copied" for a moment, and the sticky panel or a Mac without a notch shows a small notice at the top right. The panel still opens when there is a link to open, an error, or nothing was copied.

### Fixed

- A copy of Pewit downloaded in a browser no longer shows "damaged and can't be opened" (the bundle is now sealed with an ad-hoc signature); it shows the usual window with Open Anyway in System Settings.
- A second Pewit icon no longer shows in the Dock after quitting and opening Pewit again.
- Opening Pewit a second time no longer starts a second copy (two Dock icons, a taken shortcut, double reminders): the new copy quits at once.

## [1.0.0-beta.1] - 2026-12-15

The first beta. Everything below is new since the project began; the sections group it by kind.

### Fixed

- Tighter security: each window gets only the permissions it uses, the content policy no longer allows an unused image
  source and forbids forms, and a dependency with a known vulnerability (`time`) was updated.
- Editor: the cursor is always visible when a doc opens (it is drawn by the editor, and the window gives it the focus),
  and a new doc opens with the cursor under its title. Windows line breaks no longer put the start position out of range.
- Settings: each choice (language, look, panels) has a row of its own with the choices across the full width, instead of
  wrapping under its name.
- The notch panel now follows display changes: plugging a display in or out, changing the resolution and closing or
  opening the lid no longer leave it in the wrong place (it used to be placed once at start).
- Sticky panel in a narrow window: the header no longer overflows (the close and pin buttons were cut off). It folds
  with the room it has: below 460 px the tabs become one menu button, below 340 px search, scan and pin move into a
  "more" menu (the Space and the close button always stay); todo views become one menu, the due label goes under the
  title, and the add line gets a short hint. The smallest window is now 320 px wide.
- Editor: a very wide table no longer pushes the text out of the window. The text area stays as wide as the
  window, the text keeps its centred column, and the table grid fits the window (words stay whole).
- PDF export: "Export as PDF…" in the reading view saves a PDF straight to a file (no print panel), on A4 or US Letter
  with proper margins. Before, the print panel could offer hundreds of tiny pages when no printer was set up.
- Reading view and editor: a wide table now uses the width of the window instead of being squeezed into the text
  column (words are no longer split in the middle), while the text keeps a comfortable column.
- Links to a heading of the same doc (`[MOB-007](#mob-007-...)`, as GitHub writes them) now work: they scroll to the
  heading in the reading view, and Cmd+click goes to it in the editor. Headings get GitHub-style anchors; a link that
  leads nowhere is shown as plain words, not as a dead link.

### Added

- If Pewit ever crashes it now writes a report to a folder on your Mac (Settings, About shows where and how many).
  Nothing is sent anywhere.
- A weekly check of the dependencies for known vulnerabilities and licenses.
- First-run setup: a new install starts with three short steps (which panels, the shortcut, the name of the first
  Space), each of which can be skipped.
- Settings is organised in tabs (General, Shortcuts, Docs, Data, About). The look (System, Paper, Ink) and the language
  (Mac, English, Indonesia) are now remembered and applied in every window. The docs folder can be moved: Settings
  shows what would be copied first, never overwrites, keeps the old folder, and switches at the next start. There is an
  About box with the version and where your data is.
- Export and import: Settings can export everything to a folder (a JSON file for your data and your docs as plain
  `.md` files) and import such a folder back. An import first shows what it would do, never overwrites anything, and
  skips what is damaged instead of stopping.
- Backups: Pewit saves a copy of your data once a day and keeps the last 7. Settings lists them, has "Back up now",
  and can restore one (after asking; Pewit restarts and keeps what it replaced, so a restore can be undone).
- Capture: a global shortcut (Control+Option+C by default, changeable in Settings) reads text or a QR code from a
  region of the screen and shows the result in the panel. The result card can save the text as a note, and offers
  Try again after a failure. Settings has a switch for copying what is read to the clipboard automatically.
- Reminders: set a reminder on a todo or a note (a date, a time, and a repeat: every day, weekdays or chosen days of
  the week), or type "remind me to call vendor tomorrow 9am" (or "ingatkan ...") in the todo line for a standalone
  one. A reminder shows a notification at its time; at the top of the panel it waits with Snooze (10 minutes, 1 hour,
  tomorrow morning) and Done, and one line shows the next reminder and opens the list. Reminders keep the wall-clock
  time across daylight saving and time zone changes, and ones missed while the Mac slept or Pewit was closed fire once.
- Search finds docs by their title and their text (in the notch and the sticky panel); a result opens the editor.
- Settings tells you when the global shortcut is not working because another app uses it, and opening a link from the
  editor tells you when it cannot be opened.
- Turn a note into a doc: a button on each note makes a markdown doc in the same Space (the note's title becomes the
  heading) and removes the note, with "Open" and "Undo" for a few seconds. The Docs list shows when each doc was
  edited.
- Export from the editor (Export menu): save a copy as a `.md` file, copy as Markdown, copy as rich text for
  Mail, Pages or Docs, and a reading view window with "Print or save as PDF". Rendering never shows raw HTML
  from a doc and removes anything that could run or load from the network.
- Docs follow the files: a markdown file edited, added, renamed or deleted by another app shows up in the Docs
  list within a moment, and an open editor window loads the new text (or asks which text to keep when you
  have unsaved changes). Pewit never changes your files to do this.
- Tables in the Docs editor are drawn as a real grid (aligned columns, borders, header, bold and code in
  cells, sideways scroll for wide tables) while the cursor is elsewhere; clicking a grid or moving the cursor
  into it shows the markdown again to edit. The file's text is never changed by this.

### Fixed

- Docs keep their line breaks: a file with Windows (`\r\n`) or old Mac (`\r`) line breaks is no longer turned
  into a Unix file the first time it is saved in the editor.
- Docs editor polish: markdown marks (`#`, `**`, backticks, link addresses, `>`) are hidden on lines the cursor
  is not in and come back under it; `- [ ]` and `- [x]` show clickable checkboxes (Cmd+Enter ticks the task on
  the cursor's line); tables use a fixed-width face with dimmed pipes; strikethrough is styled; Cmd+click opens
  a web link (http and https only). The text of the file is never changed by the styling.
- Docs editor: open a doc from the Docs tab in its own window, with markdown shown as you write (headings,
  bold, italic, code, quotes, links), autosave half a second after you stop typing, and a prompt when the
  file was changed by another app ("Load their version" or "Keep mine").
- Docs tab in both panels: create a markdown doc with a name, see the docs of the Space with their file
  path, delete with undo. Docs are plain `.md` files in `~/Documents/Pewit/<Space>/`; writes are atomic
  and an existing file is never overwritten. The editor comes next.
- Panels setting (Automatic, Notch, Sticky, Both) in the Pewit window; it is saved at once and applies the
  next time Pewit starts. Macs without a notch only offer Automatic and Sticky.
- Dragging a todo now shows a clay insertion line where it will land, dims the dragged row, and the moved
  todo settles with a short pop (also after Alt+Up or Alt+Down). Reduce Motion shortens it to nothing.
- The focus ring of quick add, search and the note and todo editors now surrounds the whole box instead of
  the input inside it; the off state of a Switch is easier to see.
- Keyboard and VoiceOver pass: section tabs follow the WAI-ARIA tabs pattern (arrow keys, Home, End),
  tab panels, a search landmark, named todo and note lists, and a spoken position after a move.
- Todos can be edited in place (title, notes, due date and time), reordered with Alt+Up and Alt+Down or by
  dragging, and shown as Open, Today, Upcoming or Done.
- Menu bar icon with a menu (show or hide the panel, open the Pewit window, quit), a configurable
  global shortcut (default Control+Option+Space) and a launch-at-login switch in the Pewit window.
  Preferences now live in the local database; the old preferences file is imported once.
- Space menu on the Space pill: switch, create, rename, recolor, reorder, archive and restore Spaces;
  Cmd+1 to Cmd+9 switch to the first nine.
- Search in both panels over todos and notes in every Space; a result opens its Space and tab.
- Notes tab in both panels: add a note with one line, open it to edit (Cmd+Enter saves, Esc cancels),
  pin, delete with undo. Notes belong to the active Space.
- Real todos: both panels show the todos of the active Space from a local SQLite database, with
  quick add ("call vendor tomorrow 9am", also in Indonesian), complete, delete with undo, a Space
  pill that switches Space, and a count and next due time in the peek strip. Data stays on the Mac.
- Data core: spaces, todos and notes with ordering, soft delete, full-text search, versioned
  migrations with a backup before each one, and typed commands with a change event.
- Project foundation: Tauri v2, React 19 and TypeScript app shell, Paper and Ink design tokens,
  English and Indonesian strings, lint, format and test tooling, CI.
- Notch panel spike: a native panel on the hardware notch with collapsed, peek and expanded
  states, hover, click, Escape and click-away handling, and concave top corners.
- Sticky note panel: a floating, draggable, resizable panel that can be pinned above other windows,
  remembers its place per display and appears automatically on a Mac without a notch.
- Global shortcut Control+Option+Space opens and closes the panel from any app (median 13 ms to the
  first painted frame).
- Read text or a QR code from the screen: a scan button in the panel selects a region, reads it
  on device with Apple Vision (English, Indonesian and more), copies the result and offers to open
  QR links.
- `pnpm dev` cleans up leftover Vite servers, and both the dev server and the debug app exit by
  themselves when `tauri dev` dies, even if it is killed hard or the terminal is closed.
- Notch grows from the center of the notch with blur-in content, modeled on a reference recording.
- Hover and open animate a clip-path instead of the size, and the panel no longer re-opens after Esc.
- Smoother notch motion (staggered reveal, ears, soft pulse) and an animated checkbox with a
  drawn tick and strikethrough.
- Engineering standards, a known issues register, a PR template and a run and test guide.
