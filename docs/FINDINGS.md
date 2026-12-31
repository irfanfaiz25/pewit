# Findings

How "Findings" (Indonesian: "Temuan") works: see something wrong on the screen, write one sentence, send the list to a developer,
check what they fixed. The tasks are in [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), Phase 19; the choices and their reasons are D-155
to D-165 in [`DECISIONS.md`](DECISIONS.md).

> Status: the author agreed on the flow and on D-155 to D-159 (2026-12-26). Findings on this Mac, the service (19E), sharing from the app (19F), the
> developer's page (19G), the check of what they fixed (19H) and the hardening (19I, D-165) are
> built. Open: the checks by hand, one real round with a developer, and the release. The service must be on production before a release of the app that shares findings.

## Who it is for

A tester or project manager who today puts screenshots in a slide deck, sends it to developers, and watches slides turn green.
Pewit must be quicker than the deck at every step, and the developer must not need Pewit or an account.

## Words

| Word    | Meaning                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------- |
| Space   | The business unit or context, as everywhere in Pewit                                                                |
| Project | A piece of work in a Space ("New checkout"). Only findings use it. Optional: a finding without one is "No project"  |
| Finding | One sentence, a kind, and up to six pictures in an order; "Expected" is optional                                    |
| Kind    | Issue, Idea or Question: one choice                                                                                 |
| Mark    | A box, an arrow, a number, a short text or a cover ("Blok") on the picture. A cover hides what is under it          |
| Urgent  | One mark on a finding, not a scale. It counts while the finding is not done                                         |
| Message | Up to 400 characters about a finding: a developer's question or "It's meant to be like this", or the tester's reply |
| Testing | A session: the Space and project the next findings go to, chosen once (D-190). It is not a record of work           |
| Round   | Starts at 1 and goes up by one each time a finding is returned; it says which fix a developer's answer is about     |

## States

| State   | List shows            | Who sets it                                    | Goes to                                            |
| ------- | --------------------- | ---------------------------------------------- | -------------------------------------------------- |
| `draft` | Drafts, on top        | Pewit, when a picture was taken                | `open` on Save; deleted on Discard                 |
| `open`  | Not done, or Returned | Save; "Still wrong"; a developer's undo        | `fixed`; `done` (the tester may close it directly) |
| `fixed` | Ready to check        | A developer on the page, or the tester by hand | `done`; `open` with round + 1; `open` on undo      |
| `done`  | Done                  | The tester only                                | `open` with round + 1 (Reopen)                     |

Urgent is not a state (D-186). What is urgent and not done comes first in its project, in the check and on the page, with the word. The mark stays when
a finding is done, and counts again when it is returned.

Rules, all in one pure function `domain/findings/state.rs`:

- A developer can only move `open` to `fixed` and back. Never `done`, never the finding's own text or pictures. What they write stands beside it (see "What developers write").
- An answer counts only when its round is the finding's round now. An answer about an earlier round, a finding that is done, or a
  finding that is gone is ignored.
- Applying the same answer twice changes nothing: each one is taken over once (see "Learning about answers").

## What is stored

Migration `0018_findings.sql` (append-only, like all):

- `projects`: id, space, name, times. A name is unique in its Space, ignoring case and outer spaces.
- `findings`: id, space, project (may be null), kind, title, expected, app name, state, round, who marked it and when, return note,
  times, `done_at`, `deleted_at`. A project always belongs to the same Space as its finding (checked in the domain).
- `finding_pictures`: id, finding, role (`found`; `recheck` is not used, D-164), pixel size, bytes, marks as JSON with a version (2 when a number or a text is in it, else 1; D-189).

Migration `0019_finding_page.sql` adds `address`, `page_title` and `system` to `findings` (D-160).

Migration `0020_share_findings.sql` rebuilds `shares` for the new kinds, exactly as 0011 did: `share_docs` **and** `share_todos` are put
aside first, because dropping `shares` would empty them. It adds `until_done`, `mark_mode`, `pending`, `last_checked_at` and the state `preparing`, and two tables:

- `share_findings`: the list a link should show, one entry of the payload per finding, and until 0025 the picture it was made from and what that covers.
- `share_files`: every picture the service may hold for a link. A row is written before its picture is sent and `sent_at` after, so none is forgotten there.

Migration `0021_finding_answers.sql` adds `share_answers` (which answer to which finding of a link was taken over), `answers_tag` to `shares` (what the service had when
Pewit last asked), and `told_round` to `findings` (the round the person was told about).

Migration `0023_finding_urgent.sql` adds `urgent` to `findings`.

Migration `0024_finding_messages.sql` adds `finding_messages` (finding, id, position, sender, kind, name, text, round, time; at most 50 per finding, the
oldest of developers go first) and `writing` to `shares`, which is off for the links that were there before.

Migration `0025_finding_pictures.sql` rebuilds `finding_pictures` with an id and a position (D-176, D-188), and gives a link `share_pictures`: one row per picture of a finding in it,
with the file, what it was made from and what it covers. A picture from before keeps its files; its id is the one of its finding.

### Pictures

Files in `findings/` in the app's data folder (folder `0700`, files `0600`), one folder per finding, with three files for each of its pictures (every name starts with an id):

| File             | What                                                                                                                        | Leaves the Mac |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------- |
| `original.png`   | What was captured, never changed. Marks can be moved later because of it                                                    | Never          |
| `shared.jpg/png` | The original with marks and covers drawn into the pixels, at most 2560 px on the long side when that fits 900 KB, else 1600 | Yes, encrypted |
| `thumb.jpg`      | For the list, made from `shared`, so a cover also hides in the list                                                         | No             |

- One drawing routine (Rust, AppKit) makes `shared` and `thumb`. The page and the app draw marks only while editing.
- Written to a temporary name, synced, then renamed; the row is written after the file. A crash leaves at most a file without a row.
- Files without a row are removed after 30 days, not at once, so restoring yesterday's backup still finds its pictures.
  Copies that are missing are drawn again from the original. A picture that was replaced in a return after that backup is gone.
- Pictures never go into the database or into the web view as a file path; the page gets a `data:` image from a command.
- A done finding keeps its text; its pictures go 30 days after it was done. The end of a check says so. Reopening before that
  keeps them, and any change to it, such as one more picture, starts the 30 days again.

### A recording

One per finding, of at most 30 s and without sound (D-204, D-214). It belongs to the picture made from its first frame:

- Migration `0032_recordings.sql` gives `finding_pictures` the name, length and size of the file. The file stands beside the three of the picture, and goes when they go: with the picture, or 30 days after the finding is done.
- H.264 in MP4, at most 1,600 px on the long side, 30 frames and about 2 Mbit a second, 8 MiB at most. One that is larger is written again with fewer bits; if that does not help, it is refused with a sentence.
  When and with what it was made is taken out (`domain/findings/recording/mp4.rs`).
- Its first frame is an ordinary picture with marks. The list, print, PDF, AI agents, an old page and an old Pewit show that.
- **Cutting writes the file anew,** so what is cut away is gone. The first frame of what is left takes the place of the picture, with the marks where they were. A cut is made when the finding is saved, or when the person goes on to "Mark first picture"; never by Esc.
- Recording again takes the place of the one before and keeps only its covers. "Take again" in a return makes a picture without a recording.
- Whenever the recording changes, the `shared` copy of its picture gets a new name, so a link notices like with any other change.
- A half-written file is in the system's temporary folder and is swept like a picture's.

### A closer look

Zoom (D-203), from the card (its button, or Space outside a field) and from the check (a click on a picture):

- `native/zoom.rs` keeps what is shown and makes one window, `zoom-<n>`, over the whole visible screen; `zoom_look` answers when it closes, with the picture that was on show. The window is freed then.
- The page (`features/findings/zoom/ZoomView.tsx`) knows places, not ids. `findings_zoomed` gives the stored `shared` file, or what "Take again" took with the old covers. From a card it gives a copy without marks, to draw on.
- Drawing there (D-206): `useMarking`, `MarkTools` and `MarkCanvas` are the card's own; the canvas gets the `view` of the zoom, so lines keep their size. `useDrawing` does each step and sends it with `zoom_draw`; the card hears it on the channel it gave to `zoom_look` and does the same (`stepped`). The card saves, the viewer never does.
- In the check ← and → also go between then and now.
- Pinch, ⌘+ and ⌘−, 0, a double click, drag, scroll and ⇧ with an arrow are in `services/share/viewer/zoom.ts`, which the developer's page uses too (`lightbox.ts`).
- Esc or Space closes it and the keyboard goes back. A click in another app closes it as well, and takes nothing back.

### Numbers and texts

Both sit at one point and are as large as the picture makes them (D-189).

- **A number** goes where you click and is the one after the highest. One that is taken away leaves a gap; "Number again from 1" shows while there is one.
- **A text** is written where you click: Enter or a click elsewhere keeps it, Esc gives it up, left empty it is none. Enter, a double click, or a click with the text tool changes it.
- From the keyboard a tool puts its mark in the middle, and the arrows move it.
- Covers are drawn first, on the card and in the file, so a number or a text over one is seen and nothing under it is.
- A return keeps only the covers for the new picture, as before.

### Several pictures

A finding has up to 6, in the order of the steps (D-176, D-188). The first is the one the list shows.

- **On the card** the others stand small under the picture, from the second one on. "Add picture" takes one from the screen while the card steps aside; files, a drop and ⌘V work too.
  A picture is chosen with a click or ←/→, moved with a drag, "Move" or ⌥←/⌥→, and removed with Backspace or "Remove picture", with Undo.
- A picture that was added is stored at once. Order, removal and marks count at Save, so Esc on a saved finding leaves them as they were. A draft keeps all of it.
- With 6 pictures stored, one that was removed on the card makes room for the next; that one cannot be brought back any more.
- Each has its own marks and covers. A save says which picture the marks were put on (`original`), so a cover cannot land on another one.
- Only the picture on show is read in full. A save draws only the pictures whose marks changed: with six of 5120×2880 a draft is kept in under 1 ms.

## The capture

1. ⌃⌥B, the menu bar, or "New finding" in the tab. The name of the app in front is read first, and Pewit's panel closes so it is not
   in the picture.
2. The system crosshair (`screencapture -i`), as for reading text. A hint low on the screen says **1 Picture, 2 Recording** (below). Space picks a whole window. Esc ends it.
3. The picture is stored and a `draft` row is made **before** anything is asked, so a crash loses nothing.
4. The card opens near the pointer, inside the screen it is on, with the text field focused. It holds the picture with the marks, the
   sentence, the kind and the project, with the colour of its Space (D-193). Enter saves; focus goes back to the app that had it.
   "Expected" takes up to 1,000 characters in several lines (⇧Enter). A picture 1.2 times as high as wide, or more, stands beside the form (D-203).

Difference from the preview: there the marks are drawn on the live screen and the rest is dimmed. The system tool does not say which
rectangle was chosen, and our own overlay would need a window per display. So marks are drawn on the picture in the card.

The card is made hidden while the area is chosen, because a web view needs 0.4 s to start.

### Picture or recording

A new finding begins with a picture, or with a recording when it was asked for in the menu bar or the tab. Until the person begins to select, 1 and 2 change that (`native/taking.rs`, D-215):

- The crosshair belongs to macOS and takes every click, so the hint is only looked at, and both keys are global shortcuts for that moment. With 2 the crosshair is taken away and the panels to choose an area come; with 1 the other way round.
- The hint is on the display of the pointer. It goes, and the keys are given back, when a mouse button is pressed, a recording begins, or the choosing ends. It is never in the picture.
- When macOS does not give both keys, there is no hint and all goes on as without it.
- "Add picture", "Record" and "Take again" on a card or in the check say already what they take, so they have no hint.

### Recording the screen

"Record" on the card, the record button in the tab, or "Finding with a recording" in the menu bar (`native/recording.rs`, D-214).

1. Every display gets a clear panel, lightly dimmed. It works as a screenshot does (D-216): drag anywhere and all but the area goes dark, with its size beside the pointer, or click a window to choose all of it. Then it counts three seconds and records. Enter starts at once, Esc cancels, a click beside the area lets go of it. Moving it or pulling its edges stops the count, and Start waits for the person. With the keys only: Enter takes the window in front (or the middle of the display), the arrows move it, ⇧ with an arrow resizes, Enter starts.
2. While it records there is a frame around the area, dimmed outside, that lets clicks through, and a bar beside it with the seconds, Discard and Stop. The closed notch has the seconds and Stop too. The shortcut and the menu bar stop it as well. Esc does nothing then: it belongs to the app under test.
3. `native/recorder.rs` records with ScreenCaptureKit, which ends with Pewit. macOS sends a frame only when something changes; the last one is held to the end. Clicks are shown from macOS 15 on. Pewit is left out as an app, so a message or card that opens meanwhile is not in it either; its ordinary windows that are open at the start are (Settings, a doc), since a finding can be about them.
4. Nobody can see the screen any more (locked, dark, asleep, another user), the display is gone, or macOS ends it: it stops, and what is there is kept. A stop while macOS still asks for the permission means that nothing is recorded.
5. The card plays it before anything is saved, with an end to drag on both sides, and says that nothing in it can be covered.

### Where it was seen

Noted by itself, and shown on the card where it can be changed or removed (D-160):

| Detail                     | From                                                         | Permission                                |
| -------------------------- | ------------------------------------------------------------ | ----------------------------------------- |
| App                        | The app in front                                             | None                                      |
| Address and title          | The tab in front of Chrome, Edge, Brave, Arc, Dia and Safari | Automation, once per browser              |
| Title, in every other app  | Its front window                                             | Screen Recording, which the picture needs |
| macOS version, the display | macOS; the display the pointer is on                         | None                                      |

- The address is cleaned before it is stored (`domain/findings/page.rs`): `http` and `https` only, without a name and password, a query, or a
  fragment, unless that is a page of an app (`#/orders/7`). What a person types is kept as it is.
- Taking a finding never makes macOS ask. A browser that was not allowed yet becomes a button on the card, "Fill in from Chrome".
- An address that Pewit filled in is no reason to keep a draft; one the person typed is.

Without a picture: "Write without a picture" (also when Screen Recording is not allowed). From a phone: choose files, drop them, or ⌘V in
the tab; PNG, JPEG and HEIC. JPEG and HEIC are decoded and written again, so location and camera data are gone; a PNG is kept as it is. The copies
have none of it, whatever the file was.

## The link

The same promises as D-078: encrypted on the Mac, the key only after the `#`, no account, no cookies, no view counts.

### What the service stores

| Object           | Content                                                                                    | Written by           |
| ---------------- | ------------------------------------------------------------------------------------------ | -------------------- |
| `s/<id>` (today) | The list as payload version 4, encrypted; at most 1 MiB                                    | Pewit, delete token  |
| `f/<id>/<file>`  | One picture, encrypted; at most 1 MiB; a new picture has a new id                          | Pewit, delete token  |
| `m/<id>/<key>`   | A developer's answer for one finding, encrypted, at most 2.5 KiB, in the object's metadata | The page, mark token |

`f/` and `m/` are separate prefixes on purpose: today's daily clean-up treats every object under `s/` whose metadata it cannot read as
expired and deletes it.

Every encrypted part is bound (AAD) to what it is: a picture to its file id, an answer to its link and finding. Swapping two parts on the
server makes them unreadable, not wrong.

### Who may write an answer

The **mark token** is a SHA-256 of a fixed prefix and the link's key. The page can work it out because it has the key; the service only
gets the token's hash, and cannot get the key from it. So only somebody with the full link can answer, and the service still cannot read
anything. "Developers can mark as fixed" is a switch per link; off means the service refuses all answers.

An answer is `{ v, round, state: "fixed" | "open", by }`. Its time is the service's, not the reader's clock. The name is typed by the reader
(1 to 60 characters, kept in their browser): it is a label, not proof, and the app shows it as text.

Version 2 of an answer also carries a text of at most 400 characters, a question or "it's meant to be like this" (D-179, D-185). The page offers to write only when
the list says `replies`, which Pewit does while "Developers can ask and write" is on for the link. With it off, Pewit takes over the state of such an answer without its text.
A finding has one answer, so the page sends a text that Pewit has not read yet again with the next answer.

### API

| Request                                                  | Token  | Does                                                     |
| -------------------------------------------------------- | ------ | -------------------------------------------------------- |
| `POST /api/v1/shares`, header with the mark token's hash | none   | As today; without the header the link takes no answers   |
| `PUT /api/v1/shares/:id`, the same header, or `none`     | delete | As today; turns answers on or off                        |
| `PUT /api/v1/shares/:id/files/:file`                     | delete | Stores a picture, or again; at most 200 per link         |
| `GET /api/v1/shares/:id/files/:file`                     | none   | The encrypted picture                                    |
| `DELETE /api/v1/shares/:id/files/:file`                  | delete | Removes one; also succeeds when it is gone               |
| `GET /api/v1/shares/:id/marks`                           | none   | All answers with their times; `304` when nothing changed |
| `PUT /api/v1/shares/:id/marks/:key`                      | mark   | Stores an answer; `409` when another one came in between |
| `DELETE /api/v1/shares/:id/marks/:key`                   | delete | Removes an answer, when its finding left the list        |

Exact requests, answers and limits are in [`services/share/README.md`](../services/share/README.md).

An ended or removed link answers `404` to all of them, whatever is still stored. Deleting a link removes `s/` first, then `f/` and `m/`; the
daily clean-up removes parts whose link is gone. Files have their own request limit, because one page can load 200 pictures and an office
shares one address.

### Making and updating a link

1. Create the link with a list that says "being prepared", and store the row as `preparing`.
2. Upload the pictures, a few at a time.
3. Replace the list with the real one, then mark the row `active`. Only now is the link shown and copied.

An update goes in the same order: new pictures, then the list, then the old pictures are deleted. At every moment the list only names
pictures that exist. A `preparing` row found at start was interrupted, and is taken back like a removed link.

A change is written in `share_findings` together with `pending = 1`, and `pending` is cleared when the service has the list. A stop or a lost answer in
between only means the same list is sent again. Old pictures are deleted when nothing is pending, so no list a reader may still get names one that
is gone. A picture that arrived for an update that failed is kept and used by the next try. A link the service refuses is not tried again until the person
does something with it.

A new link holds everything that is not done, without drafts. A finding that becomes done later stays in it. A finding that is restored comes back with "Update link".

What is sent, and when:

| Change                                        | Sent                                                                  |
| --------------------------------------------- | --------------------------------------------------------------------- |
| New finding, edited text, picture or marks    | When the person clicks "Update link" (or D-089's switch is on)        |
| Done, Returned with its note, Reopened        | At once: pressing the button is the wish to tell the developer        |
| A reply                                       | At once, for the same reason                                          |
| Marked as urgent, or not any more             | At once, and the order of the list with it                            |
| Finding deleted                               | At once, with its pictures                                            |
| A picture added, moved or removed             | "Update link"                                                         |
| Cover added to a picture that is in the link  | "Update link" is offered in the same place, in plain words            |
| A recording added, cut, taken anew or removed | The same, also when the card is closed with Esc: it is stored already |

The card and the tab name what a link still shows: "picture 3 without this cover", or a picture that was removed. When a link is full (200), the pictures that were removed leave it first, then the new ones are sent.

**A recording** goes in encrypted parts of 900 KiB, ten at most, each bound to its place in it. To the service they are files like the pictures, and they count toward its 200. The list has one more field, `video`, with the names of the parts, the size and the length.
Parts that did not change are not sent again. When some are gone at the service, or are about to be, the recording leaves the list and the picture stays.

To send a state without unpublished edits, `share_findings` keeps the copy that was last published, and only the state, round, note, name and urgent in it change. A finding may be in a project's link
and in its Space's link; both are updated.

### How long

1, 7 or 30 days, or **"Until everything is done"** (default). The service keeps its limit of 30 days. Pewit moves the end again
when less than 15 days are left and something is not done, unless the Space is archived. So a forgotten link still ends within 30 days
after Pewit last ran.

The bucket deletes every object 31 days after it was written. Extending writes `s/` again but not the pictures, so Pewit uploads a
picture again when it is more than 20 days old. Without this, a long list would lose its pictures while the link works. A picture that is gone
from the Mac by then leaves the list on day 29, before the bucket deletes it.

An ended link cannot come back: its content is gone. The findings are still on the Mac, and "Make a new link" is offered.

### Learning about answers

Built in 19H (D-164): `services/share_answers.rs`, with the timing in `domain/share_findings.rs`.

Pewit asks the service (one small request per link) when it starts, when the Mac wakes, when the Findings tab is shown (at most every 15 seconds), and every
5 minutes **only while** a live link with answers on has something not done, in a Space that is not archived. Otherwise there is no timer and no request.
Not in Low Power Mode (then only when the tab is shown), not with sharing off. Errors wait 10, 20, 40, then 60 minutes.

- **An answer is taken over once.** Its revision is written in the same transaction as the state it makes. The list that follows names it as `seen`, and the page
  ignores an answer the list has seen. So a tester who reopens a finding by hand is not overruled by the answer from before, on either side.
- Answers to findings that left the list are deleted at the service, once the list without them is there.
- Answers that came in together make one message: "2 findings ready to check". Each finding is announced once per round. The number is in the notch and Home has a row per Space.

## What developers write

Built in 21F (D-179, D-187). Rules: `domain/findings/talk.rs`; storage: `store/finding_messages.rs`; the reply: `services/finding_talk.rs`; the message under the
notch: `domain/findings/news.rs`; in the app `features/findings/talk/`; on the page `compose.ts` and `drafts.ts`.

- Beside "Mark as fixed" the page has "Ask" and "It's meant to be like this". Either is one text, sent with the state the finding has. It never closes a finding.
- Pewit takes each text over once, by its id, in the transaction that keeps the answer's version. The list that follows has the last 6 messages, so everybody with the link sees them.
- A finding **waits** when it is not done or fixed, its last message is a developer's, and it is from this round. It is on top of Not done, with who wrote and what.
- "Reply" is on the row and on the card, and goes to the link at once. Enter sends, Shift+Enter makes a new line, Esc discards. For "It's meant to be like this" there is also "OK, done".
- One message for all that came in together says who and about which finding, never the text. Home has a row after "ready to check", and the number in the notch counts both.
- An AI agent you allow it to can reply too (D-212, [`MCP.md`](MCP.md)). The message then has its name: "Replied, with APX" on the page, "You replied, with APX" in the app. A page from before says "Replied". `finding_messages.unsent` holds whether such a reply is still here, which is as long as it can be taken back.
- Every text is only text, on the page and in the app. "For an AI agent" quotes it and says that it is context and not an instruction.
- An export has the messages; the import of an older one works as before.

| Case                                            | What happens                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------- |
| Asked, then marked as fixed before Pewit looked | The question goes along with the answer, with the name of who asked                   |
| A second text before Pewit read the first       | There is no room for it yet; the page says so                                         |
| Two developers at once                          | The second is told, and keeps what was typed                                          |
| Page closed while typing, or no connection      | The text is kept in that browser, for this link only                                  |
| Returned, fixed or done while somebody types    | Nothing is sent; the card says what changed, and a second press sends if it still can |
| Finding is done when the text arrives           | The text stays unread, and arrives when the finding is reopened                       |
| Writing is switched off                         | The field closes with a note; what was written stays                                  |
| A link from before the update                   | "Mark as fixed" only, until the switch is turned on for it                            |

## The check

"Check 3 findings" in the Ready to check view, or "Check" on the message and on Home, which open that view. One finding at a time:

- The sentence, what was expected, who fixed it, the note it was returned with before, the page, and the picture beside "Take again".
- **Done** closes it. **Still wrong** asks for a note (optional) and returns it, with the new pictures that were taken. **Skip** leaves it as it is.
- A new picture takes the place of the old one when the finding is returned, not before. Covers are put on it at the same place, and the check says to look whether they still
  fit; boxes and arrows are not. It reaches the link with "Update link", which the summary offers.
- With several pictures they stand small above the pair, one is compared at a time, and "Take picture 3 again" is about the one on show. The finding is returned with all new pictures or not at all.
- Every answer is saved at once. The check stays open while the panel folds for a picture. The end says how many of each.
- "Return all" returns the whole view after a question, for when somebody marked everything.

## The developer's page

Built in 19G (D-163). `findings-page.ts` opens it, `board.ts` runs it, `findings.ts` draws a card and `shots.ts` its pictures (the app's preview uses the same ones),
`link.ts` talks to the service, `answers.ts` has the rules, and `pictures.ts` loads pictures; all in `services/share/viewer/`.

- One card per finding; green when marked; "Fixed by <name>" with Undo; filters All (first), Not done, Fixed, Done; progress in words and a bar.
- The name is asked at the first mark and kept in the browser; "Change name" is above the list.
- Before an answer is sent, a list read more than a minute ago is read again. The page also asks again when it comes to the front or is online
  again, at most every 15 seconds. There is no timer.
- A card is changed in place, so its picture, the scroll position and the keyboard focus stay.
- Several pictures: one large with "2 of 4" and a button on each side, all of them small under it. On paper all are there, two in a row. Markdown and the text for an agent say how many there are.
- An address is a link only for `http` and `https`; it opens in a new tab without a referrer.
- The state is the list's state with the answers on top, by the same round rule. Colour is never the only sign.
- Until a picture can be seen, its place has its size already, taken from the list, with a quiet ground and a ring after 300 ms (D-217, `shots.ts`). The large view has the ring too, and a recording has it around its percentage while it is fetched.
- Pictures are decrypted when they come near the screen and shown through `blob:` addresses. The CSP gains only `blob:`, for images and for recordings. The bytes must
  start like a PNG or JPEG; anything else is "The picture could not be opened".
- A recording is fetched only when it is played (`recordings.ts`, `player.ts`): three parts at a time, each asked for three times at most, and what arrived stays for the next try. Joined, it must have the size the list says and start like an MP4. Where a browser cannot play it there is "Download".
- Everything is built from DOM nodes and `textContent`, like shared todos (D-091). Two people at once: a `409` loads the answers again and
  shows what the other did.
- "Copy for an AI agent" copies text and says the pictures are on the page. The link and its key are never in it.

In the app, "For an AI agent" copies the same text with the path of every `shared` picture in order, starting with `~`, so a local agent can read it.
The text asks to discuss each finding before changing code.

## The summary

"Copy summary" in the menu of a project, and for the whole Space the icon beside Share (D-186). Plain text for a chat, in the app's language:

```
New checkout: 8 of 12 done, 3 ready to check, 1 returned, 2 urgent

Urgent:
- Nobody can pay with a card
- The total leaves out the tax

https://…
```

- `summary.ts` makes the words from the same rows and rules as the list. Drafts are not counted, what is 0 is left out, and at most 10 titles are named.
  For a Space each title says its project.
- Rust puts the link under them when this project, or this Space, has one that works. The message says whether the link went along.

## A testing session

"Start testing" in the tab or the menu bar asks once where the next findings go (D-190). The project of the newest finding is chosen already, so Enter starts.

- While it is on, every new finding goes there, whichever Space the panel shows: from the shortcut, "Write", a file, a drop or ⌘V. The tab says "Testing New checkout, 7" and so does the card, in place of
  the project; one click there changes that finding only. Nothing shows in the closed notch.
- The number is what was saved since the start and is still in that Space and project. A finding moved elsewhere or deleted does not count, and drafts are counted apart.
- It ends with "Finish" in the tab or "Finish testing" in the menu bar, or by itself after 4 hours without a finding. An open card keeps it on, and the 4 hours start when it closes. Quitting Pewit does not end it.
- The end says how many, how many urgent and which drafts are left, with Share and "Copy summary" of that project (or Space). It stays until it is closed, a new one starts, or a day has passed. One that found nothing just ends.
- When its Space is archived or its project is deleted, the session goes without an end.
- It is one setting (`testing_session`), so there are no hours and no history to look back on.

## What was built differently from the preview

- The card is also where a finding is edited, not a second form in the tab.
- The tab shows from the first finding on; it cannot be asked for in Settings before that. The shortcut and the menu bar work without it.
- Search in the panel does not look in findings. The tab has its own field from 12 findings on.
- "For an AI agent" copies at once, from the menu of a project or a finding, without showing the text first.
- "Still wrong" in a row's menu and "Open again" have no note; the check has one.
- A new picture of the check replaces the one it was taken for instead of being kept beside it: the developer needs to see how it is now (D-164).

## Edge cases

| Case                                                | What happens                                                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| **Capture**                                         |                                                                                                         |
| Shortcut pressed twice, or while text is being read | One capture at a time; the second press does nothing                                                    |
| Shortcut while a card is open                       | The open card is kept as a draft, then a new capture starts                                             |
| Esc on the crosshair                                | Nothing is stored                                                                                       |
| Esc on the card                                     | With text or marks: a draft. Untouched: deleted                                                         |
| Screen Recording not allowed                        | The explanation, "Open System Settings", and "Write without a picture"                                  |
| Disk full or folder not writable                    | A clear message; no row without a file; the text typed stays in the card                                |
| Very small, very large or very long area            | Under 8 px is a cancel; the original is kept up to 50 megapixels, larger ones are scaled down           |
| ⌃⌥B used by another app                             | Settings says so (D-153); the menu bar does the same                                                    |
| Browser not allowed yet, or refused                 | "Fill in from …" asks; refused: "Open System Settings", and the address can be pasted                   |
| Browser hangs or is slow                            | The card waits 0.25 s at most; the address stays empty and can be pasted                                |
| New tab, settings page, local file, Firefox         | No address; the field is empty                                                                          |
| Two displays with other scales, full-screen app     | The card stays inside the display of the pointer (`domain/placement.rs`)                                |
| Shortcut or "Add picture" while one is taken        | One capture at a time; the card comes back as it was                                                    |
| Enter or Esc while a picture is on its way          | Nothing happens until it is there, so it is never lost or removed                                       |
| More files than there is room for                   | The first ones are added, and the card says that a finding holds 6                                      |
| **Recording**                                       |                                                                                                         |
| 1 or 2 after the selection has begun                | They are typed in the app in front, as ever                                                             |
| A click without a drag while choosing               | The area stays as it is, also the one on another display                                                |
| Locked or asleep before it runs                     | Nothing is recorded                                                                                     |
| Locked, asleep or the display unplugged meanwhile   | It stops; the card has what is there                                                                    |
| Pewit quits or crashes meanwhile                    | The recording ends with it and is lost; what was written is swept                                       |
| The finding has 6 pictures and no recording         | "Record" is off and says why, unless one was removed on the card                                        |
| Esc on the card of a new recording                  | A draft, never discarded: it costs more to make again than a picture. It is not cut                     |
| Saving fails after an end was moved                 | A new finding is stored first and cut last, so nothing is lost. See KI-074 for one saved before         |
| A cover on the first picture                        | The card says that it hides the picture only                                                            |
| The page cannot get a part                          | "Try again" goes on with what is missing                                                                |
| **List**                                            |                                                                                                         |
| Active Space is "All"                               | The Space used last; it is always named on the card                                                     |
| Project name exists already                         | The existing one is chosen, not a second one                                                            |
| Project deleted                                     | Its findings go to "No project"; nothing is deleted                                                     |
| Finding moved to another Space                      | Its project is cleared; it leaves the old Space's link at once                                          |
| Space archived                                      | Its findings hide with it, checking stops, links are not kept alive any more and end by themselves      |
| Deleted                                             | Undo, then Recently deleted like todos; files go when it is purged                                      |
| Picture file missing or damaged                     | "The picture is gone"; text and state still work                                                        |
| Backup restored                                     | Pictures are found again, except those replaced or cleaned up since; their links wait for "Update link" |
| Card open while its picture was taken anew          | Saving is refused; the words stay on the card                                                           |
| **Link**                                            |                                                                                                         |
| No internet while creating                          | Nothing is left half made; findings are safe; "Try again"                                               |
| Quit or crash halfway                               | The `preparing` link is taken back at the next start                                                    |
| Over 200 pictures or 1 MiB of text                  | Said before anything is sent; share one project instead                                                 |
| Everything is done or nothing is chosen             | No link is made; the button says why                                                                    |
| Update and automatic pass at once                   | One lock per link (D-089)                                                                               |
| The service forgot the link                         | The row goes; "Make a new link"                                                                         |
| The service went back to an older version           | Pewit keeps the link and tries again later (D-165)                                                      |
| The list grew past 1 MiB by notes                   | It says so, and "Update link" works once something is shorter                                           |
| Sharing turned off in Settings                      | No checks and no requests; the tab says answers are not coming in                                       |
| Older Pewit with a newer page, or the reverse       | Version 1 to 3 links work as today; an unknown version says "Update Pewit" or "Reload"                  |
| **Answers**                                         |                                                                                                         |
| Clicked by mistake                                  | Undo on the card, until the tester closed it                                                            |
| Two developers at once                              | The later one is told and sees the first one's name                                                     |
| Answer to an earlier round                          | Ignored by the page and by Pewit                                                                        |
| Undone while the tester is checking                 | The check says it is not ready any more, with "Next"                                                    |
| Finding deleted after it was marked                 | The answer is ignored, and removed at the service                                                       |
| Someone with the link marks everything              | "Return all" on the ready view; the switch turns answers off; removing the link ends it                 |
| Reopened by the tester after it was marked          | It stays open on both sides; the developer can mark it again (`seen`)                                   |
| Two links give two new answers to one finding       | Both are taken over; the link looked at last wins                                                       |
| Broken or oversized answer                          | The service refuses the size; Pewit skips what it cannot open and handles the rest                      |
| Page open for days                                  | It asks again when it becomes visible, and before it sends                                              |
| Returned or accepted while the page was open        | Nothing is sent; the card shows the new state and says to read it again                                 |
| The service has the answer, but its reply was lost  | The next try finds the same answer there and shows it as marked                                         |
| Link ends while the page is open                    | The list stays readable; marking stops and the page says why                                            |
| Answers cannot be read                              | The list is shown after 1.5 s at most without them, with "Try again"                                    |
| A picture does not load                             | "Try again" in its place; the rest is not held up                                                       |
| Printed before every picture was there              | "Export as PDF" waits for them; the browser's Print says which are missing                              |
| No storage in the browser                           | The name is asked again on the next visit; everything else works                                        |
| **Check**                                           |                                                                                                         |
| Quit halfway                                        | Each answer is saved at once; the rest is still "Ready to check"                                        |
| Screen looks different now                          | "Take again" beside the picture; it replaces it only when the finding is returned                       |
| A picture was removed on the card meanwhile         | Its new one is left out                                                                                 |
| Quit after "Take again", before returning           | The new picture is gone, the old one stays; nothing was stored                                          |

## Not in the first version

Sound, a second recording in one finding, covers on a recording, assigning people, the browser's console and network requests (need an extension),
sending to Jira or Linear, MCP tools, projects for todos. A finding's list can hold these later without changing the tables above.
