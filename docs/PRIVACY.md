# Privacy

Pewit is made to keep what you write on your own Mac. This page says exactly what it stores, what
it can reach, and how you can check it yourself. It is the long form of the promises in
[SECURITY.md](SECURITY.md).

## The short version

- Everything stays on your Mac. The app has **no account, no analytics, no telemetry** and no
  crash upload.
- The app uses the network for **three things only**: the update check, when you ask for it or switch the daily check on,
  share links, when you share something (encrypted on your Mac first), and prayer times, once you switch them on and pick a city. Each is described below. Nothing else is sent.
- It asks for **Screen Recording** only the first time you read text from the screen or take a finding, and
  **Notifications** only for reminders.
- Your docs are plain `.md` files in a folder you can open with any app.

## What Pewit stores, and where

| What                                      | Where                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------- |
| Spaces, todos, notes, reminders, settings | One SQLite file in `~/Library/Application Support/app.pewit.desktop/`                         |
| Daily backups (the last 7)                | `backups/` in the same folder                                                                 |
| Crash reports (only if Pewit crashes)     | `logs/` in the same folder, the newest 10; shown in Settings, About; never sent               |
| Docs                                      | `~/Documents/Pewit/` by default, or the folder you choose in Settings                         |
| Web view caches                           | `~/Library/WebKit/app.pewit.desktop` and `~/Library/Caches/app.pewit.desktop` (system)        |
| A picture of the screen area you select   | To read text: a temporary file, deleted at once, whatever happens next                        |
| Prayer times of the city you picked       | In the same SQLite file; last year, this one and the next, and one city only                  |
| Pictures and recordings of findings       | `findings/` in the data folder, until 30 days after the finding was done and last changed     |
| Secret text in notes                      | In the same SQLite file, encrypted for this Mac's chip; an export has it only with a password |
| What developers wrote about a finding     | In the same SQLite file with your replies, at most 50 for one finding                         |

What you export (Settings, Data) goes where you choose.

**Agent usage (off until you turn it on).** Pewit reads, on this Mac only, the log files that Claude Code
(`~/.claude/projects`) and Codex (`~/.codex/sessions`) keep, and stores counts: tokens, messages, times, the model name,
the last folder name of the project and the cost the log itself reports. It never reads, shows or keeps what you or the
agent wrote, tool output or file contents, and never stores a log's path (except a folder you add yourself). Turning it off deletes everything it stored.

**Other log folders (off until you add one, D-122).** In Settings → Agent usage you can add the logs of another Claude config folder, for
example an APX Terminal AI profile. Pewit reads it exactly like `~/.claude`: counts only, never what you or the agent wrote. The folder's path and
the name you gave it are kept in Pewit's settings, and each session keeps the name of its folder; removing the folder or turning usage off deletes
what was counted. "Add APX profiles" looks at folder names under APX Terminal's `ai-profiles`, and nothing is read until you save the list.

**Limits from APX (once you add an APX profile, D-124).** APX Terminal runs Claude Code in a way that never reports limits to Pewit, so Pewit
reads APX's own settings file (`~/Library/Application Support/APX Terminal/config.json`), read-only. It keeps only the 5 hour and 7 day limit
of each Claude account and the names of APX's Claude Code profiles (used to name the folders you add). Everything else in that file, such as
keys and hosts, is dropped while reading and never stored or logged. Pewit never writes to APX's folder. Removing every APX profile folder stops it.
APX also records Codex's limits; Pewit keeps those numbers the same way (D-126).

**Codex limits (while Agent usage is on, D-126).** Codex writes its plan limits into its session logs. Pewit reads the end of the newest log
(at most 256 KB) and keeps only the percentages, window lengths and reset times, in memory; nothing you or Codex wrote.

**The lapwing in the notch (D-125).** The bird reacts to what Pewit already knows: agent states and, while Agent usage is on, the 5 hour
limit. To rest while you are away it asks macOS whether the screen is locked or asleep and whether Low Power Mode is on. Nothing is stored
except the setting (Off, Calm or Lively).

**Home's cards and clock (D-131, D-133).** With Agent usage on, Home's cards show the 5 hour limit, the tokens of today and of the
last 7 days. They come from the counts Pewit already keeps (one summary read while Home is open) and are never sent anywhere. The clock
on the banner ("2 min 14 s") is worked out in memory from when Pewit first saw an agent working; nothing is stored.

**Next up (off by default, D-121).** If you turn it on in Settings → Calendar, macOS asks once for access to your calendars. Pewit
then reads the title and time of events in the next 12 hours (and the event's link, location and notes to find a meeting link, and
whether you declined it). It reads about once a minute for as long as this is on, also while the notch is closed, when the panel opens, and
when macOS says that a calendar changed. It keeps none of it: nothing is written to disk or logs, and Pewit never creates, changes or deletes an event. The Join
button opens only an `https` link of a known video-call service. Turning it off stops all reading; you can also withdraw access in System
Settings → Privacy & Security → Calendars.

**Meetings over a prayer (off until you pick a prayer, D-178).** Offered in Settings → Prayer times while Next up is on. The same events are
compared, on your Mac, with the times of the prayers. What is kept is the id macOS gives an event that was announced and when it starts, so it
is not said twice: never its title, and deleted after about a day. It is not in an export, in a shared link or told to an AI agent.

**"Prayed Asr yet?" (off until you pick a prayer, D-177).** Pewit remembers which prayers of today it asked about and which you marked, until
the next Fajr begins, and until when you paused the questions, never why. There is no history and no count. None of it is in an export, in a shared link or told to an AI agent.

**Exact limits from Claude Code (off by default, D-120).** If you turn it on, Pewit adds one `statusLine` entry to Claude Code's `settings.json` (after showing you the line and saving a copy). Claude Code then gives that command the percent of your 5 hour and weekly limit used and when they reset; Pewit keeps only those numbers and the time, in `usage/claude-limits.json` in its data folder (one more file per Claude config folder). Turning it off, or turning Agent usage off, removes the entry again and deletes those files. If you edited the entry yourself, Pewit does not touch it: the switch stays on show and tells you to delete it. The copy of the settings file (`settings.json.pewit-backup`) stays beside it. Nothing is sent anywhere.

**The timer (D-138).** One timer at a time is kept in Pewit's settings: its kind, its times and, if you started it on a
todo, that todo's id and title. Stopping or closing it removes them. Nothing is sent anywhere.

**Music (off by default, D-143).** When you turn it on, Pewit reads what macOS knows about the current player: title,
artist, album, artwork, position and which app plays, also when that is a browser. It is held in memory while it plays and
never written to disk or sent anywhere; only your choices (on or off, the look, the message) are saved. Pewit does not
capture sound and needs no permission. Turning it off stops the helper that reads it.

**Findings (D-156).** Only the area you select is taken, when you press the shortcut or the button. Pewit also notes the name of the app in front,
the title of its window or page, your macOS version and the size of the display. In a browser you allowed, it notes the address of the page too, without what comes after `?`,
which can hold private data (D-160). You see all of it on the card and can change or remove it. It keeps the
picture as it was, a copy with your marks and covers drawn in, and a small one, on this Mac only. A cover hides what is under it in the copies; the
original still has it, so you can move the cover later, and an export of your data has the originals. "Copy for an AI agent" puts text with the path of the
marked copy on the clipboard; Pewit sends it nowhere. Settings → Docs and data shows how much room the pictures take.

**A recording** of a finding is of the area you draw, for as long as you let it run and 30 seconds at most, without sound. You see how long it runs and can stop it at any time; it stops by itself when the screen locks or sleeps, and none starts then. Nothing in it can be covered, and Pewit tells you before you save it. What you cut away is gone.
It is kept and deleted with the finding's pictures, and is in an export of your data. In a link it is sent whole, encrypted the same way. AI agents get only its first picture.
While you are testing, Pewit keeps which Space and project you chose and when that began, until you finish; there is no record of your hours.

**Secret text in a note (D-200, D-210).** What you hide is taken out of the note's text and kept apart, encrypted with a key that only the chip of
this Mac can use. macOS asks for Touch ID or your password before it is shown or copied; Pewit never sees either. AI agents, links, docs and search
do not get it. A link you made before still has it until you update or remove it, and older backups have it as text until they are deleted (after 7
days, or at once with "Delete old backups"). What you copy leaves the clipboard after a minute, but another app can read it until then. On another Mac it
cannot be opened: an export with a password is the only way to move it, and a forgotten password cannot be recovered. To offer once to hide a password,
Pewit looks at the note's text on your Mac when you close it, and keeps only that it asked.

**Private notes (D-199).** A private note is not given to AI agents and cannot be shared; a link it had is removed first. It is not encrypted: the
database, backups and an export hold it as text. What an agent read before you made it private is not taken back.

## What can leave your Mac

**Nothing is sent by Pewit.** Things that look like contact with the outside, and are not:

- **Open link.** When a QR code or a text holds a web link and you press "Open link", Pewit asks macOS to
  open it in your default browser. The browser then connects, not Pewit. Only `http` and `https`
  links can be opened.
- **Copying.** With "Copy what is read" on, the text of a scan is put on the clipboard. Other apps
  (a clipboard manager, for example) can see the clipboard. Turn the setting off if that matters to
  you.
- **Reminders** are notifications made on your Mac by macOS.
- **Launch at login** is off until you turn it on.

## Share links (D-078, from `1.0.0-beta.10`)

> This applies only to a version that has a **Share** menu; no version before beta.10 sends anything for sharing.

When you press **Create link** on a doc, a note, a list of todos or findings, and only then:

- **What is sent:** the item, encrypted on your Mac with a key made for that link (AES-256-GCM). The server stores
  the encrypted bytes, when they expire and a fingerprint of the token that lets Pewit remove them. It never has the
  key, so it cannot read the title or the text.
- **Where the key is:** only in the link you copy (after the `#`), which browsers do not send to a server, and in
  Pewit's database on your Mac. Anyone with the full link can read the item; share it like a secret.
- **To whom:** a small service run by the author on Cloudflare (a Worker and storage). Like any web request, it sees
  your IP address and when you connected. There are no cookies, no analytics and no view counts, on the service or on
  the page that opens the link.
- **For how long:** 1, 7 (default) or 30 days (findings can also last until done, see below), then it is deleted; storage also deletes everything after 31 days.
  You can remove a link at any time (Settings, Sharing), and deleting the doc or note removes its links too.
- **Updating by itself:** only for a link whose "Update automatically when I save" you turned on (off by default). Then Pewit sends the new encrypted copy about a minute after you save, at most once a minute, and nothing while the text has not changed.
- **Findings:** a link of findings sends the text, the project, where each was seen (app, page, address, system) and the picture with your marks, encrypted the same way; what you
  covered is not in it, and the original never leaves. A recording is sent whole, since nothing in one can be covered; the link says how many there are before you make it. It works for 1, 7 or 30 days or until everything is done: then Pewit keeps it alive while something is not
  done, and it ends 30 days after Pewit last ran. "Done", "returned" and deletions are sent by themselves; other changes when you press Update link.
- **Off switch:** a setting turns sharing off; then Pewit never contacts the share service. Offline, the button
  says it needs internet and everything else works as usual.
- **On the page that opens a link:** a reader can tick the boxes of a task list. The ticks stay in that reader's
  browser only, are never sent, and do not change the doc. They are forgotten after about a month.
- **Marking a finding as fixed:** the page asks the developer for a name, keeps it in that browser (`pewit.share.name`) and sends it with the
  answer, encrypted with the link's key, only when they press the button. Everyone with the link can read it. The service sees when an answer
  came and for which finding (a random code), not what it says. The answer goes with the link.
- **Writing about a finding (D-179):** where the link allows it, a developer can send up to 400 characters, encrypted the same way with the link's key, and
  everyone with the link can read them, as they can your reply. A draft stays in that browser until it is sent. You can switch writing off for each link.
- **Asking for answers:** while a link of findings takes answers and something in it is not done, Pewit asks the service for them every 5 minutes, and when it starts, the Mac
  wakes or you open Findings. The request has the link's id and nothing about you beyond what any web request shows. It waits 10 seconds after a wake. Without such a link, with sharing off,
  or in Low Power Mode (until you open Findings), nothing is asked. The name a developer typed is kept with the finding on your Mac.
- **Theme and text size:** a reader can choose the theme (auto, light, dark) and the text size on the page. The choice
  stays in that reader's browser only (one entry, `pewit.share.prefs`), is never sent, and applies to every shared
  page they open. Choosing the defaults again removes it.
- **Export:** the PDF and the Markdown file are made in the reader's browser from the text just decrypted; nothing is sent. While
  the page prints, the key is taken out of its address and links, so it is on no sheet and in no PDF (D-146).
- **Health check:** `/healthz` answers `ok` or `unavailable` and nothing else. It does not mention any link or reader.
  Cloudflare keeps its usual aggregate request counts for the service; the service itself stores no log of readers.
- **Not shared:** images in a doc, and anything else in Pewit.
- **Cloudflare:** the service runs on Cloudflare, which, like any host, may keep its own network logs and sends its
  standard error-reporting header (NEL). Pewit adds nothing to them.
- **When Pewit stops by itself** it looks for the report macOS wrote about it (only files of Pewit, in `~/Library/Logs/DiagnosticReports`) and makes a short text of it for Settings, About. No name, folder or id of your Mac is in it. You read it and copy it, or not; Pewit sends it nowhere.
- **Debug builds** talk to a separate development service, never to the real one.

## Prayer times (D-168)

Off until you switch them on and pick a city. The list of cities is in the app, so looking for yours sends nothing.

- **What is sent:** the city's id and a month, to [myQuran](https://api.myquran.com/), which passes on the times of the Ministry of Religious Affairs, and `Pewit/<version>` as
  the app's name. Like any web request it shows your IP address. No cookies, nothing about you, and never where you are: Pewit does not ask for your location.
- **When:** 24 months after you pick a city, 12 more each new year, and both years again when you press "Update times". When a try fails, or a month is not there
  or not right yet, it is asked for again later. Otherwise nothing.
- **What is kept:** the times, on your Mac. They work without a connection. Another city replaces them; switching prayer times off stops every request and leaves the times.
- **Ramadan:** the days come from the calendar in macOS, so nothing is asked of a server. The first day you confirm is kept on your Mac until the next Ramadan and is not in an export.
- **"Ask whether you have prayed"** (off until you pick a prayer): what you marked as prayed is kept until the next Subuh and then deleted. There is no count and no history. The day a pause ends is kept until then; Pewit does not
  ask why. Neither is in an export, in a shared link or told to an AI agent. A daily backup of the database, on your Mac, may hold the marks of the day it was made, until it is replaced after 7 days.
- **Export:** your choices are in it, the times are not. An import keeps prayer times off until you switch them on there.

## AI agents (Phase 14, D-094)

Off by default. When you turn it on in Settings → AI access, an AI agent you set up (such as APX) can read the todos (with their notes, steps and
reminders), notes and docs of the Spaces you choose, never a private note or secret text, through a local
connection on your Mac only: no network port, off by default, one revocable token per agent. Pewit sends nothing
anywhere for this; what the agent then does with what it read (for example sending it to its model provider) is up to
the agent, and Settings says so next to the switch. An agent can add todos, notes and reminders or complete todos only
when you turn that on for it; every change is kept in an activity log in Pewit's own database (on this Mac) with
Undo, and removing the agent removes its log. An agent can also create docs or add to their end, and ask for a link
to one doc, one note or a list of todos; nothing is shared until you click Share in Pewit, and no answer in two minutes means no. Only if you
turn it on for an agent can it also change what is already there: a todo's title, date, time, star, steps or Space, a reminder's time, whether a todo or reminder is done, or one exact place in
a note, a doc or the note of a todo (never a deletion, and never a whole text at once); each of these is in the log with Undo too (D-136, D-211). The list of your reminders, also those without a Space, is read only by an agent you turn that on for.

Findings are read only by an agent you turn that on for: their texts, where they were seen, what developers wrote, and their
pictures with your marks and covers, never the originals (D-212). With another switch it can say that a finding is ready to check, and with a
third it can answer a developer. **Such an answer leaves your Mac at once,** encrypted like the rest of the link, to everybody who has that
link, with the name you gave the agent. Undo works only until it has left. Details:
[`MCP.md`](MCP.md).

## Permissions

| Permission       | When it is asked                                     | Why                                                                                                                       |
| ---------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Screen Recording | The first time you read the screen or take a finding | For the area you select: to read text or a QR code, which is not kept, or for a finding's picture or recording, which is. |
| Notifications    | The first time you add a reminder                    | To show the reminder when it is due                                                                                       |
| Calendars        | Only if you turn on Next up                          | To show your next meeting on Home, and a prayer in it. Events are not stored.                                             |
| Automation       | Only from "Fill in from …"                           | To note the address of the page you found something on. Asked per browser.                                                |
| Login item       | Only if you turn it on in Settings                   | To start Pewit when you log in                                                                                            |
| Camera           | Only from the button in the mirror                   | To show you yourself. Nothing is recorded, kept or sent.                                                                  |

Pewit does not ask for Accessibility, Full Disk Access, contacts, location or microphone.

**The mirror** shows the picture of your camera and forgets it: no photo, no recording, no sound, nothing sent. The camera is on only while you see the mirror. It goes off when you close it or the panel, when the Mac is locked or sleeps, and after five minutes, and it never
starts by itself.

## Installing and updating

The install command (`scripts/install.sh`) and Homebrew
download from GitHub Releases, and so GitHub sees that download like any other. Each download is
checked against its SHA-256 before it is installed.

**The update check** (D-061) is, besides [share links](#share-links-d-078-from-100-beta10) and [prayer times](#prayer-times-d-168), the only thing Pewit uses
the network for. It is a plain GET of one small
file from GitHub Releases that names the latest version, with no data about you or your Mac in it
(GitHub sees your IP address and the app's user agent, like any download). It happens only when you
press "Check for updates" in Settings, About, or after you switch on "Check once a day" (off by
default; Pewit asks once in the notch whether to switch it on). Nothing is installed without your click, and the download is checked against Pewit's own
signing key before it is used. A build without that key makes no request at all.

## Check it yourself

- **Read the code.** It is open source. Only three files make requests: `native/updater.rs` (the update check),
  `services/share_http.rs` (share links) and `services/prayer_http.rs` (prayer times). The windows cannot: their content policy only allows its own local files (`src-tauri/tauri.conf.json`; the tests in
  `apps/desktop/src/lib/security.test.ts` keep it that way).
- **Watch the network.** A tool such as Little Snitch, or `sudo lsof -i -a -p $(pgrep -x pewit)`,
  should show no connection from Pewit, except during an update check, while it makes, changes or removes a link, or while it downloads prayer times.
- **Look at your data.** The database and the backups are ordinary SQLite files; the docs are text files.

## Deleting your data

Quit Pewit, then remove `~/Library/Application Support/app.pewit.desktop` and, if you want, your docs
folder (`~/Documents/Pewit` by default). With Homebrew, `brew uninstall --zap --cask pewit` removes
the app data and caches (not your docs folder). The install command's `--uninstall` removes the app
and leaves your data.

## Questions

Open an issue in the [repository](https://github.com/irfanfaiz25/pewit/issues). Please do not put
private data in an issue.
