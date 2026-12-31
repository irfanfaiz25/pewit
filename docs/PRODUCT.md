# Product spec (MVP v1.0)

## Vision

A quiet companion in the notch that keeps the small things of work (todos, notes, docs,
text you need from the screen, things to remember) one shortcut away, organized by the
part of life they belong to. Light enough to never think about, private enough to trust.

## Users

1. **Primary: the author.** Full-stack developer juggling several office projects and
   freelance work; switches context often; lives in the keyboard.
2. **Later: developers.** Same pains, want speed and keyboard control.
3. **Later: non-developers.** Want a tidy, pretty place for todos and notes; no setup,
   no jargon, mouse-friendly.

## Core concepts

- **Space**: a user-defined context ("Office", "Lunasin", "Personal"). Every item belongs to
  one Space. One Space is active at a time; there is also an "All" view.
- **Item types**: Todo, Note, Doc. Reminders attach to a Todo or Note (or stand alone).
- **Capture**: anything that turns screen content into text or a link (OCR, QR).

## MVP scope

### F1. Panels and shell

- Notch panel on Macs with a notch: hover to peek, click or shortcut to expand, Esc to collapse.
- Sticky (floating) panel on any Mac; user picks notch, sticky, or both.
- Menu bar icon with quick actions; launch at login (opt-in); global shortcuts (configurable).
- Panel never steals focus until the user interacts; works in full-screen apps and all Desktops.
- The island (D-073): copies, reminders (Done, 10 min), check-ins and updates grow out of the notch one at a time,
  with any panel mode and on Macs without a notch; a setting turns alerts there off.

### F2. Spaces

- Create, rename, recolor, reorder, archive Spaces. Switch with click or `⌘1..9`.
- Default Spaces on first run: "Personal", "Work" (editable).

### F3. Todos

- Quick add from the input bar; natural date parsing ("tomorrow 9am", "besok jam 9") and repeats
  ("every monday", "every weekday", "tiap senin", "tiap hari kerja").
- Repeat a todo on chosen dates, weekly or monthly, with an optional end; only the next date shows (D-072).
- Complete, edit, delete (with undo), reorder, optional due date, optional reminder.
- Views: Today, Upcoming, All per Space. Completed hidden, viewable.

### F4. Notes

- Short plain-text/markdown notes, pin to top, search across Spaces.
- Promote a note into a Doc.
- Secret text in a note (D-200): dots with Show and Copy; agents, links, docs, search and exports do not get the value. Pewit offers it once when a closed note looks like it holds a password. It is encrypted for this Mac's chip, and macOS asks for Touch ID or the password before it shows or copies one (D-210).
- Private notes (D-199): no agent, link, doc or check-in gets them, and lists show only the title.

### F5. Docs (markdown)

- Open in a dedicated editor window; live markdown styling; autosave.
- Stored as plain `.md` files in a user-visible folder (default `~/Documents/Pewit/`), one
  sub-folder per Space, so they work with any other editor.
- Share: export `.md`, export PDF, copy as Markdown, copy as rich text; macOS share sheet if
  feasible in time (stretch).
- Share link (D-078, beta.10): an end-to-end encrypted link to a doc or a note that works for 1, 7 or 30 days, opens
  in any browser without Pewit, and can be updated or removed at any time. It uses the network
  only when you create, update or remove a link, and it can be turned off in Settings → Sharing.

### F6. Capture: text and QR reader

- After a scan that only copied text, a short notice says so instead of opening the panel (D-054).
- Shortcut -> select a screen region -> recognized text is copied and shown in a small result
  card with actions: Copy, Save as note, Open link (if URL).
- QR codes in the region are decoded automatically; URLs offer "Open".
- Runs fully on-device (Apple Vision). Languages: system-supported, including English and Indonesian where available.
- Stretch: clipboard -> QR code (show a QR for the current clipboard text).

### F7. Reminders

- Time-based reminders on todos, notes, or standalone; repeat (daily, weekdays, weekly).
- Native macOS notification; click opens the item; snooze 10 min / 1 hour / tomorrow from the panel.
- Missed reminders (Mac asleep or app closed) surface on next wake/launch.

### F8. Data safety

- Export everything to a folder (JSON + `.md`) and import it back.
- Automatic daily local backup, keep last 7.

### AI access (D-094, D-136, D-202, D-211, D-212)

- Off by default. An agent reads the Spaces chosen for it: todos with their note, steps and reminder, whole notes and docs. Never a private note or secret text.
- What it may change is chosen per agent, in groups (Todos, Notes, Docs, Reminders, Findings, Links). Each switch is off at first, nothing deletes, and every change is in a log with Undo. The one exception to Undo is a reply that was sent, and its switch says so.
- Findings are read, with their pictures and messages, only with their own switch. An agent can answer a developer and mark a finding ready to check, each with a switch; only the person closes one. The page and the app say which replies came through an agent.
- Reminders are read only with their own switch. A link, also to a list of todos, is approved by the person each time, who sees what would be shared.

### F9. Settings and onboarding

- 3-step onboarding: choose mode (notch/sticky), set shortcut, create first Space.
- Settings: general (language EN/ID, look, panels, writing), notch, shortcuts, check-in, prayer times, music, docs and data
  (docs folder, backups, trash, export), sharing, AI access, agent usage, calendar, about (D-153).

### F10. Findings (D-155, D-156, D-160, D-162 to D-165, D-175, D-176, D-179, D-186 to D-190, D-204, D-214)

- Shortcut, menu bar or tab -> select a screen region -> a card beside the pointer with the picture: box, arrow, number, text and cover, one sentence, an
  optional "what it should be", Issue, Idea or Question, and the project. Enter saves; Esc keeps a draft of anything written.
- The card notes where it was seen: the app, the address and title of the page (Chrome, Edge, Brave, Arc, Dia, Safari; macOS asks once per browser), the
  macOS version and the display. All but the app's name can be changed or removed. "Open the page" in the list goes back there.
- A list per Space, by project: Not done, Ready to check, Done. Drafts wait on top.
- A finding can be marked urgent: it comes first in its project and on the developer's page until it is done.
- "Start testing" chooses the Space and project once: every new finding goes there until "Finish", or 4 hours without one. The end says how many, with the link and the summary at hand.
- "Copy summary" of a project or a Space: how many are done, ready, returned and urgent, the urgent ones by name, and the link when there is one.
- Up to 6 pictures in a finding, in the order of the steps, each with its own marks. They also come from files, by dropping, and with paste. A finding can have none.
- While choosing a part of the screen, 1 takes a picture (as it begins) and 2 a recording. A hint low on the screen says so until the person begins to select.
- One recording of the screen in a finding, up to 30 s without sound, of an area the person draws or a window they click. It starts by itself after three seconds. It is played on the card before it is saved, and its start and end can be cut. Nothing in it can be covered, and the card says so. The developer plays it on the page.
- A number on a picture counts by itself (1 to 99), and a text has up to 40 characters. Both read on any picture and look the same on the card, in the list and on the page.
- "Copy for an AI agent" gives text with the path of each marked picture and asks to talk before code is changed.
- Pictures go from this Mac 30 days after a finding is done and was last changed.
- A project or a whole Space can be shared as one encrypted link, until everything is done or for 1, 7 or 30 days, with a preview. States reach the link by themselves,
  other changes with "Update link".
- The developer opens the link in any browser, without an account: cards with pictures, filters, progress, "Mark as fixed" with their name and Undo, PDF, Markdown and "Copy for
  an AI agent".
- What they fixed comes back by itself: one message for all that came together, a number in the notch and a row on Home. The check goes through them one by one: Done, Still wrong with
  a note and a new picture, or Skip.
- A developer can also ask, or say that it is meant to be like this, in up to 400 characters. The finding comes first in Not done, and the tester replies on its row or card. Only the
  tester closes a finding. A switch per link turns writing off; links from before the update have it off.

### F11. Prayer times (D-168, D-169, D-171, D-177, D-178, D-205)

- Off until switched on in Settings and a city is picked from the list in the app. Pewit never asks where the person is.
- The official times of the Ministry of Religious Affairs, through myQuran, for this year and the next, checked before they are kept. They work offline; without this year's times, last
  year's show as an estimate, and it says so.
- A tab with the day from Subuh to Isya, the next prayer and how long until it. Pins and a headline on Home, the last ten minutes in the closed notch.
- A message for the prayers that were picked: 5, 10, 15 or 30 minutes before, at its time, or both. Quiet, never twice, never more than ten minutes late.
- For the prayers that were picked: "Prayed Asr yet?" before its time ends, with Done and Later. It can be marked in the tab before, and paused for up to 15 days. Nothing is counted, and marks are gone at the next Subuh.
- With the calendar on, for the prayers that were picked: ten minutes before a meeting that falls over a prayer, one message with both and their times. The headline of the meeting on Home says it too.
- On Fridays Dzuhur is called Jumat, with a switch.
- In Ramadan, once the person confirmed its first day: a countdown to imsak and to Maghrib in the tab and on Home, and a reminder for each when picked.

### F12. Mirror (D-170, D-172)

- A button in the notch, and "Check camera" beside Join, show the person their camera as in a mirror, with a choice when there is more than one.
- The camera is on only while the mirror is seen, for five minutes at most. Nothing is kept or sent, no sound. macOS asks after our own sentence and a click.

## Keyboard map

Also shown to the user in Settings > Shortcuts (`features/settings/keyList.ts` is the one list; this
table copies it). The four global shortcuts are set in the same tab.

| Keys                      | Where                           | Does                                           |
| ------------------------- | ------------------------------- | ---------------------------------------------- |
| Control+Option+Space      | Anywhere (settable)             | Open or close the panel                        |
| Control+Option+C          | Anywhere (settable)             | Read text or a QR code from the screen         |
| Control+Option+N          | Anywhere (settable)             | Open a new note in its own window (can be off) |
| Control+Option+B          | Anywhere (settable)             | Take a finding (can be off)                    |
| Esc                       | Panel                           | Close search or a menu first, then the panel   |
| Cmd+1 to Cmd+9            | Panel                           | Switch to the Space in that place              |
| Left, Right, Home, End    | Section tabs                    | Switch between Todos, Notes and Docs           |
| Tab, Shift+Tab            | Everywhere                      | Move through controls in reading order         |
| Enter                     | Quick add, a title              | Add the todo, or save the title and close      |
| Cmd+Enter                 | An open todo, a note            | Save it and close it                           |
| Esc                       | An open todo                    | Save it and go back to where it was opened     |
| Esc                       | Note editor                     | Save the note and close it                     |
| Option+Up, Option+Down    | A todo                          | Move the todo up or down (All Tasks only)      |
| Cmd+Shift+H               | Todos                           | Show or hide completed todos in this view      |
| Enter, Esc                | A pasted list                   | Add the tasks, or paste it as one line         |
| Enter, Option+Up/Down     | A step                          | Next step, or move the step                    |
| Backspace                 | An empty step                   | Delete the step                                |
| Cmd+click                 | Todo or note text               | Open a link                                    |
| Cmd+Enter                 | Doc editor                      | Tick or untick the task on the line            |
| Cmd+click                 | Doc editor                      | Open a link                                    |
| Cmd+Shift+P               | Note row or editor              | Pop the note out into its own window           |
| Cmd+N                     | A popped-out note               | A new note beside it                           |
| Cmd+F, Cmd+G, Shift+Cmd+G | Doc window                      | Find in the doc, next and previous match       |
| Cmd+B / Cmd+I / Cmd+K     | Note or doc editor              | Bold, italic, link (also on the toolbar)       |
| Cmd+Shift+7 / 8 / 9       | Note or doc editor              | Numbered, bulleted or task list                |
| Tab, Shift+Tab            | Note or doc editor              | Move a list item or code in and out            |
| Option+Shift+Up/Down      | Note or doc editor              | Move the block up or down                      |
| Shift+Cmd+V               | Note or doc editor              | Paste as plain text                            |
| Esc, then Tab             | Doc editor                      | Leave the text                                 |
| Enter, Esc                | Doc title                       | Save the title, or give it up                  |
| Enter, Cmd+Enter          | A finding's card                | Save                                           |
| Esc                       | A finding's card                | Close; what was written stays as a draft       |
| Cmd+Z, Shift+Cmd+Z        | A finding's card                | Undo or redo a mark                            |
| Cmd+U                     | A finding's card                | Urgent, or not any more                        |
| 1, 2                      | A new finding, before selecting | Take a picture, or a recording                 |
| Enter, Esc                | Choosing an area                | Take the front window, then start; or cancel   |
| Arrows, Shift+arrows      | Choosing an area                | Move the area, or resize it                    |
| Space                     | A new recording                 | Play or pause                                  |
| Arrows, Shift+arrows      | A mark                          | Move it, or resize it                          |
| Enter, double click       | A text on a picture             | Change it; Enter keeps it, Esc gives it up     |
| Backspace                 | A mark                          | Remove it                                      |
| Left, Right               | A small picture                 | Show the one before or after                   |
| Option+Left, Option+Right | A small picture                 | Move it                                        |
| Backspace                 | A small picture                 | Remove it; Undo brings it back                 |
| Up, Down, Home, End, Esc  | Menus                           | Move through the items, close the menu         |
| Cmd+F                     | Settings                        | Search the settings                            |
| Up, Down, Home, End       | Settings sections               | Switch between the sections                    |

Every pointer action has a keyboard path. Icon-only buttons have an accessible name and a tooltip;
lists are named; a todo move is announced ("Moved X to 2 of 5").

## Non-goals for v1.0

AI features, MCP server, context auto-detection (git/app), context-based reminders,
cloud sync, accounts, collaboration, mobile app, plugins, Windows/Linux, encryption at rest
beyond FileVault.

## Performance budget (release blocker)

Memory is the **footprint** summed over Pewit and its WebKit helper processes (WebContent, GPU,
Networking), as shown by Activity Monitor's Memory column or `footprint -p <pid>`. Do not use RSS
(`ps`): it counts shared system pages and overstates by about 2.5x (see D-015).

| Metric                                      | Target                 |
| ------------------------------------------- | ---------------------- |
| Cold start to menu bar ready                | < 1.0 s                |
| Shortcut to panel visible and input focused | < 100 ms               |
| Idle CPU                                    | ~0% (no polling loops) |
| Memory footprint, idle (panel only)         | <= 100 MB total        |
| Memory footprint, with one window open      | <= 150 MB total        |
| List with 5,000 todos                       | 60 fps scroll          |
| Installer size                              | < 20 MB                |

## Release acceptance (v1.0)

- All F1 to F9 acceptance criteria in `IMPLEMENTATION_PLAN.md` pass.
- Two weeks of daily use by the author with no data loss and no crash.
- Signed and notarized DMG installs on a clean Mac without Gatekeeper warnings (checked by `scripts/check-signing.sh`; the betas before it are unsigned, D-050, D-056).
- Security checklist in `SECURITY.md` complete.
