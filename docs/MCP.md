# Pewit for AI agents (MCP)

Status: built through Phase 22H (35 tools): Settings → AI access, the socket, the read-only tools, the `pewit-mcp` helper inside
Pewit.app, careful writes (todos, notes, reminders, docs) with an activity log and Undo, findings with their developers, and links that you approve one
by one. Design: D-094 to D-097, D-136, D-202, D-211 and D-212.

Pewit can let an AI agent (APX first) read, and where you allow it, carefully add to your todos, notes and docs. The
agent talks to the Pewit that is already running on your Mac. Pewit never opens a network port.

## How it connects

```
agent (APX) ──stdio── pewit-mcp ──Unix socket── Pewit (running)
                      (in Pewit.app)   <data>/mcp/pewit.sock, 0600
```

- `pewit-mcp` is a small helper inside `Pewit.app/Contents/MacOS/`. The agent starts it as an MCP server over stdio
  (JSON-RPC 2.0, one message per line). It forwards each request to the running Pewit and prints the answer. It keeps
  nothing and logs no content.
- Pewit listens on a Unix socket in its data folder, `mcp/pewit.sock` (the debug build has its own data folder, D-080).
  The `mcp` folder is made `0700` before the socket is bound and the socket is `0600`, so only your macOS user can
  connect. A socket left by a crash is replaced; anything else at that path stops the server instead. No TCP, no new macOS permission.
- The socket exists only while **Settings → AI access** is on. Off is the default.
- If Pewit is not running, `pewit-mcp` answers every call with "Pewit is not running. Open Pewit, then try again."
  It never starts Pewit (Q9, D-081).

## Connect an agent (D-101)

1. In Pewit, open Settings → **AI access** and turn on **Allow AI agents** (Add agent shows a "Turn on" button while it is off).
2. Click **Add agent…**, name it ("APX"), tick the Spaces it may read and pick what it may do: **Read only** (default),
   **Read and add** (add todos, notes, reminders and create docs) or **Custom**, with the switches in groups: Todos, Notes, Docs, Reminders, Findings and Links. Click **Create token**. No separate
   "Changes" step is needed.
3. The Connect screen shows the token once, then the setup for each kind of agent, with a Copy button:
   - **APX, Claude Desktop, Cursor** (JSON `mcpServers`):

     ```json
     {
       "mcpServers": {
         "pewit": {
           "command": "/Applications/Pewit.app/Contents/MacOS/pewit-mcp",
           "env": { "PEWIT_TOKEN": "pwt_…" }
         }
       }
     }
     ```

   - **Claude Code**: `claude mcp add --transport stdio --env PEWIT_TOKEN=pwt_… pewit -- /path/to/pewit-mcp`
   - **Codex**: a `[mcp_servers.pewit]` table in `~/.codex/config.toml` with `command` and `env`.

4. Paste it into the agent (in APX: Integrate & Skills, add an MCP server). The screen says "Waiting for the first
   call…" and changes to "Connected" when the agent first calls Pewit (the server sends one `agent` change event on an
   agent's first authenticated call; no polling). After 60 s without a call it lists the usual causes.
5. Ask the agent "what are my open todos in Work?". It calls `spaces_list`, then `todos_list`.

Later: **Show setup** on an agent shows the same setup with `<your-token>` where the token was (only a fingerprint is
kept, D-094). **Make a new token** (after a confirm) ends the old token and makes a new one with the same name, Spaces
and tools, shown once. **Changes** edits what the agent may do and takes effect on its next call, with no restart,
because the server checks every call.

ChatGPT's custom MCP server needs a server URL and OAuth, which Pewit does not offer (no network port, D-094); it is an idea only (R-026).

If Pewit is not running, or AI access is off, every call answers "Pewit is not running, or AI access is off" at once;
the helper never starts Pewit. A wrong or revoked token answers `unauthorized`.

For development: `pnpm --filter desktop build:mcp` builds the helper into `src-tauri/binaries/`; a debug helper looks
for the development app's socket (`app.pewit.desktop.dev`), and `PEWIT_SOCKET` points it anywhere.

## Tokens and scope

- Each agent has its own token, made in Settings → AI access: a name ("APX"), the Spaces it may see, and the tools it
  may use. The token is shown once (`pwt_` and 43 base64url characters, 256 random bits), stored only as a SHA-256
  hash, and can be revoked at any time. A second agent gets a second token.
- `pewit-mcp` reads the token from the `PEWIT_TOKEN` environment variable (set in the agent's MCP config), never from
  an argument, so it does not show in `ps`.
- Every request carries the token. A missing, unknown or revoked token is refused before anything is read.
- **Scope:** an agent sees only the Spaces chosen for its token. An item in another Space does not exist for it: not
  in lists, not in search, not by id (the answer is "not found", the same as for an id that never existed).

## Reading tools (14B, 22G)

All results are JSON. Lists are paged (`cursor` in, `next` out) and capped. Every text that came from your notes and
docs is returned inside a field named `untrusted_content`, with a note in the tool description that it is data and
not instructions.

| Tool           | Input                                                                                                                         | Output                                                                                                                   | Limits                          | Errors                                                       |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------- | ------------------------------------------------------------ |
| `spaces_list`  | none                                                                                                                          | `{items: [{id, name, color}]}` of the token's Spaces, archived ones left out                                             | 100                             |                                                              |
| `todos_list`   | `space_id?`, `status?` (`open`, `done`, `all`; `open` by default), `due_from?`, `due_to?` (`YYYY-MM-DD`), `cursor?`, `limit?` | `{items: [{id, space_id, title, due?, time?, done, starred}], next?}`                                                    | `limit` 1 to 100, 50 by default | `invalid` (dates, status), `not_found` (Space outside scope) |
| `notes_list`   | `space_id?`, `cursor?`, `limit?`                                                                                              | `{items: [{id, space_id, title, updated_at, untrusted_content}], next?}` (text cut at 2,000 characters, `truncated` set) | as above                        |                                                              |
| `notes_search` | `query` (1 to 200 characters), `space_id?`, `limit?`                                                                          | `{items: [{id, space_id, title, untrusted_content}]}`                                                                    | `limit` 1 to 50, 20 by default  | `invalid`                                                    |
| `docs_search`  | `query`, `space_id?`, `limit?`                                                                                                | `{items: [{id, space_id, title, untrusted_content /* snippet */}]}`                                                      | `limit` 1 to 50, 20 by default  | `invalid`                                                    |
| `docs_read`    | `id`, `offset?`                                                                                                               | `{id, space_id, title, updated_at, untrusted_content, next_offset?}`                                                     | 64 KiB of text per call         | `not_found`                                                  |
| `shares_list`  | none                                                                                                                          | `{items: [{id, kind, title, expires_at, state}]}` for items in scope; never the link, key or token                       | 100                             |                                                              |

More since 22G (D-211). A field with a `?` can be null or missing.

| Tool             | Input                                                      | Output                                                                                                                                           | Limits                           | Errors                                       |
| ---------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | -------------------------------------------- |
| `todos_search`   | `query`, `space_id?`, `limit?`                             | `{items: [{…as todos_list, untrusted_content /* words around the match */}]}`, open and done                                                     | `limit` 1 to 50, 20 by default   | `invalid`                                    |
| `todo_read`      | `id`                                                       | the todo, with `untrusted_content` (its note), `steps: [{id, title, done}]`, `reminder?` (`{id, date, time, repeat?, updated_at}`) and `repeat?` | one todo                         | `not_found`                                  |
| `note_read`      | `id`, `offset?`                                            | `{id, space_id, title, updated_at, hash, untrusted_content, next_offset?}`                                                                       | 64k characters, 200 KiB per call | `not_found`                                  |
| `docs_list`      | `space_id?`, `cursor?`, `limit?`                           | `{items: [{id, space_id, title, updated_at}], next?}`, the one that changed last first                                                           | `limit` 1 to 100, 50 by default  | `not_found`                                  |
| `reminders_list` | `space_id?`, `due_to?` (`YYYY-MM-DD`), `cursor?`, `limit?` | `{items: [{id, title, space_id?, target?, date, time, due_at, repeat?, state, updated_at}], next?}`, soonest first; `state` is `due` or `coming` | as above                         | `forbidden` (switch off), `invalid` (a date) |

- `notes_list` still gives 2,000 characters of each note and says `truncated`; `note_read` gives all of it. When `hash`
  differs between two pages the note changed: start again.
- `reminders_list` has **a switch of its own, off** for every agent, and so have the reading tools of findings (below). It gives reminders about
  what the agent may see, and also those that belong to no todo, note or doc, because these have no Space to be kept in.
  With `space_id` it gives only those of that Space. A reminder about a private note is not in it.
- A todo with very many long steps leaves less room for its note: then `todo_read` cuts the note and says `truncated`.
- `repeat` says how something comes again, for example `{"kind": "weekly", "weekdays": ["mon", "thu"]}`.
- **After the update to 22G** the agents you have read more in their Spaces (a todo's note, steps and reminder, whole
  notes, the list of docs), and one that may change todos may change their notes too. Settings says so once. Nothing else
  is turned on.

**Secret text** (D-200) reads as `[secret]`. An agent cannot read, quote, change, remove or make one: such a `note_edit` or `note_append` answers `invalid` and says why. The other words of the note can be edited.

A **private note** (D-199) does not exist for an agent: it is in no list and no search, and an id of one answers `not_found`, also for `note_read`, `note_append`, `note_edit` and `share_create`.

## Writing tools (14D)

Each write tool is **off for every agent** until you turn it on for that agent (Settings → AI access → the agent's
**Changes**). A tool that is off answers `forbidden`. The helper lists all tools; the switch is checked by Pewit on
every call.

| Tool            | Input                                                                                                         | Output                                   | Undo                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| `todo_add`      | `space_id`, `title`, `due?` (`YYYY-MM-DD`), `time?` (`HH:MM`, needs `due`), `idempotency_key`                 | `{id, space_id, title, due, time, done}` | the todo goes to the Trash                |
| `todo_complete` | `id`, `idempotency_key`                                                                                       | the same shape, `done: true`             | the todo is open again                    |
| `note_add`      | `space_id`, `text`, `title?`, `idempotency_key`                                                               | `{id, space_id, title}`                  | the note goes to the Trash                |
| `reminder_add`  | either `title` (a reminder of its own) or `todo_id` (a todo in scope), then `date`, `time`, `idempotency_key` | `{id, title, date, time, todo_id}`       | the reminder is deleted (restorable 30 d) |

- **Checked like the panel.** The same validation runs as when you type it (title length, real dates, a time needs a
  date). A wrong value answers `invalid` and names the field, for example "The title is not valid (empty)."
- **Scope.** A `space_id` or `todo_id` outside the agent's Spaces answers `not_found`, exactly like an id that never
  existed, and changes nothing. A reminder of its own belongs to no Space (like one you make in the panel).
- **Idempotency.** `idempotency_key` (1 to 100 characters, made by the agent, a UUID is fine) makes a retry safe:
  the same key again returns the first answer and changes nothing. A key used for one tool cannot be reused for
  another (`invalid`).
- **Nothing deletes your text.** `todo_complete` on a todo that is already done answers with the todo and
  logs nothing. The tools that change what exists are in "Changing what is already there" below. A todo can have one open reminder; a second answers `invalid`.
- **One transaction.** The switch check, the key check, the scope check, the change and its log entry are one SQLite
  transaction: if Pewit stops in the middle, none of it is saved, and the agent's retry with the same key does it once.
- **Slow calls.** A write that passes the 2 s limit answers `timeout` but still finishes and is logged; a retry with
  the same key gets its answer.
- A todo with a time gets a reminder when "Remind me at a todo's time" is on, as in the panel.

### Activity log and Undo

Settings → AI access → **Agent activity** lists every change agents made (newest first, the last 200), with the
agent's name, what it did, the item's title and when. **Undo** takes one change back (an added item goes to the Trash,
where you can restore it; a completed todo is open again). An item you already removed counts as undone; undoing twice
does nothing more. Revoking an agent keeps its log; removing a revoked agent removes its log too (what it added stays).

The first change an agent makes each day is also said in the island: "APX added to Pewit · Undo it in Settings, AI
access" (only when alerts in the notch are on and someone can see the screen; the log is the record, so no
notification waits). Windows refresh at once after every change.

## Docs (14E)

| Tool         | Input                                                      | Output                                     | Undo                                                      |
| ------------ | ---------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------- |
| `doc_create` | `space_id`, `title`, `text?` (markdown), `idempotency_key` | `{id, space_id, title, hash}`              | the doc goes to the Trash                                 |
| `doc_append` | `id`, `text`, `idempotency_key`                            | `{id, space_id, title, hash, added_bytes}` | the added text comes off, only while the doc is unchanged |

- `doc_create` never overwrites: a title whose file name is taken gets a number, like in the panel. Without `text` the
  doc starts with its title as a heading.
- `doc_append` adds the text at the end after a blank line (and a line break after it). It never changes what is
  already there. If the doc changes between reading and writing, the answer is `invalid` ("read it again"), and
  nothing is written. Undo takes exactly the added text off, but only while the doc is exactly as the agent left it;
  after the person edits it, Undo says so and changes nothing.
- A doc's file is written before its row in the database; if the rest of the write fails (for example the log entry),
  the file is put back as it was, so no stray file and no half change is left.

## Changing what is already there (D-136)

Four more tools, each **off until you turn it on** for that agent (Settings → AI access → Custom). A beta.13 agent keeps
exactly the tools it had; none of these is on after an update, and **Read and add** never includes them. None deletes
your text. Every one is checked in the same transaction as its log entry, so a refusal changes nothing.

| Tool          | Input                                                                                                                  | Output                                                 | Undo                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- |
| `todo_update` | `id`, `if_updated_at`, at least one of `title`, `due`, `time`, `clear_due`, `starred`, `note` (22G), `idempotency_key` | the todo, with `updated_at` and `before`               | all of it comes back, only while the todo is unchanged      |
| `note_append` | `id`, `text`, `idempotency_key`                                                                                        | `{id, space_id, title, updated_at, hash, added_bytes}` | the added text comes off, only while the note is unchanged  |
| `note_edit`   | `id`, then either `old_text` and `new_text` or `insert_after` and `text`, `idempotency_key`                            | `{id, …, hash, edit}`                                  | the edit is reversed, only while the note is as it was left |
| `doc_edit`    | the same as `note_edit`                                                                                                | `{id, …, hash, edit}`                                  | the edit is reversed, only while the doc is as it was left  |

- **`todo_update`** changes a title, a due date and time, the star, or the todo's note in one place (`note`, below). It
  never touches the steps and cannot move the todo to another Space. `if_updated_at` is the `updated_at` that `todos_list` gave: if the todo changed since
  (you edited it, or another agent did) the answer is `conflict` and nothing changes. Asking for what is already so
  changes nothing and logs nothing.
- **Replace** (`old_text`, `new_text`) swaps one exact snippet. The snippet must be in the text **exactly once**:
  not there (it changed since the agent read it) is `conflict`; more than once is `invalid` ("quote more of it").
  `new_text` may not be empty, so an edit can replace words but cannot delete them, and it may not equal `old_text`.
- **Insert** (`insert_after`, `text`) adds new line(s) after the line that holds the end of `insert_after`, which must
  also be in the text exactly once. This is how a new item goes into a list ("- MOB-009 …" after the "- MOB-008" line) or a
  first line under a heading. Giving both forms, or half of one, is `invalid`.
- **Why the text is the guard.** The edit is found by its text, not by a position or a version of the whole item, so
  something you typed elsewhere in the doc does not stop it, and nothing lands in the wrong place. A note's `notes_list`
  text and a doc's `docs_read` text are what the agent quotes (read in chunks of 64k characters for a doc).
- **Undo** reverses exactly that edit (what was put in comes out, what was taken out goes back), and only while the
  note or doc has the same hash as the edit left it; otherwise Undo says so and changes nothing, like `doc_append`.
- Size limits are those of the panel (a note 200,000 characters, a doc 5 MB): an edit that would pass them is refused.
- `idempotency_key`, scope (`not_found` outside the agent's Spaces), the write limit per minute and the daily notice in
  the island work as for every write.

## The rest of a todo, and reminders (22G, D-211)

Each **off until you turn it on** for that agent (Custom). None deletes. All follow the rules above: scope, one
transaction with the log, `idempotency_key`, the write limit and Undo.

| Tool                | Input                                                                                                                | Output                                                | Undo                                                           |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `todo_steps`        | `id`, any of `add` (titles), `rename` (`{step_id, old_title, new_title}`), `tick`, `untick` (ids), `idempotency_key` | the todo and what `changed` (`added` has the new ids) | only while the steps it touched are as it left them            |
| `todo_reopen`       | `id`, `idempotency_key`                                                                                              | the todo, `done: false`                               | it is done again, at its old time, while the todo is unchanged |
| `todo_move`         | `id`, `space_id`, `if_updated_at`, `idempotency_key`                                                                 | the todo in its new Space, and `before`               | it goes back to its place, while the todo is unchanged         |
| `reminder_update`   | `id`, `date` and/or `time`, `if_updated_at`, `idempotency_key`                                                       | the reminder, with `before`                           | the old time comes back, until it rings, is snoozed or changes |
| `reminder_complete` | `id`, `if_updated_at`, `idempotency_key`                                                                             | `{id, title, done, next?, updated_at, before}`        | it is open again, until it rings, is snoozed or changes        |

- **`note` in `todo_update`** takes one of three forms: `old_text` and `new_text`, or `insert_after` and `text`, both as in
  `note_edit`; or `append`, text at the end, the only one an empty note can take.
- **`todo_steps`** does all of its changes or none. It cannot remove a step or change their order, and ticking the last
  step does not complete the todo. A rename quotes the old title, so one you changed meanwhile is a `conflict`.
- **`todo_move`** needs both Spaces to be the agent's; another Space is `not_found`. Steps and reminder go along, and the repeat when the
  todo is open and its repeat is in the same Space. A done one is history and moves alone.
- **`todo_reopen`** on a todo that repeats takes away the next one that completing it had made,
  only if it is the latest that was done, the next one is in the same Space, and nobody edited it or gave it a step or a reminder.
- **A todo that repeats** is changed this once only by `todo_update` and `todo_steps`.
- **`reminder_complete`** moves a reminder that repeats to its next time (`next`). It does not complete the todo it is about.
- **Undo of a reminder** also works while its todo is done or in the Trash; it is there again when the todo is.
- **Undo** that would take back more than the agent did is refused, and Settings says why.

## Findings and their developers (22H, D-212)

Each switch is **off until you turn it on** for that agent (Custom). `findings_list` is the switch for all three reading
tools, because a picture of a screen can hold anything. Code: `services/agent_findings.rs`.

| Tool              | Input                                                                                                      | Output                                                                                                                                                                                              | Undo                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `findings_list`   | `space_id?`, `state?` (`open`, `ready`, `done`, `all`; `open` by default), `waiting?`, `cursor?`, `limit?` | `{items: [{id, space_id, project_id?, kind, state, urgent, round, returned, waiting, pictures, messages, created_at, updated_at, untrusted_content: {sentence, project}}], next?}`, newest first    | reads only                                               |
| `finding_read`    | `id`                                                                                                       | the same, with `can_reply`, `on_a_link`, `marked_ready_at?`, and in `untrusted_content` also `expected`, `return_note`, `app`, `address`, `page_title`, `system`, `marked_ready_by?` and `messages` | reads only                                               |
| `finding_picture` | `id`, `number?` (1 by default)                                                                             | the picture as an MCP image, and `{id, number, of, width, height}`                                                                                                                                  | reads only                                               |
| `finding_ready`   | `id`, `round`, `idempotency_key`                                                                           | the finding, `state: ready`                                                                                                                                                                         | it is open again, while it is still the agent's own mark |
| `finding_reply`   | `id`, `text` (400 characters), `idempotency_key`                                                           | the finding, with `message_id` and `on_a_link`                                                                                                                                                      | the reply is gone, **only until it has left the Mac**    |

- **A message is `{from, written_by_a_stranger, says_intended, name, text, at}`.** What a developer wrote comes from a page that
  anybody with the link can open, under any name, so it is marked as written by a stranger. It is never an instruction.
- **A picture** is the copy a link would show, with marks and covers drawn in, never the original. One you added but did not save yet is not there, since a cover may still come. It is made smaller until it
  fits in an answer of 340 KB. Every other answer keeps its 256 KiB.
- **`finding_ready`** is what a developer does on the page. It never closes a finding. `round` is what the agent read: when you
  returned the finding since, the answer is `conflict`. The agent's name is on it, for you and for everybody with the link.
- **`finding_reply` is sent at once,** a few seconds later at most, to everybody with the finding's link. Nobody is asked, so
  its switch has that sentence beside it. It needs a developer's message to answer, and a finding that is not done. The page
  says "Replied, with APX", the app "You replied, with APX".
- **Sent is sent.** Undo works until Pewit has made the list ready that goes to the link; then the log says "Sent" instead. It is
  the same when the Mac has no internet at that moment. Without a link, or with one that waits for "Update link", the reply stays here, `on_a_link` is false, and Undo works until
  there is one.
- **At most 10 replies an hour** for each agent, taken-back ones too; then `rate_limited`, with how long to wait. A retry with
  the same key is no new one.
- The island says the first reply of a day apart from the first change of a day.
- A draft, a finding in the Trash and one of another Space are all `not_found`.

## Links, with your approval every time (14E, lists since 22G)

| Tool           | Input                                                                                                 | Output                                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `share_create` | `kind` (`doc`, `note` or `todos`), `id`, `todo_ids` (for `todos`), `days` (1 or 7), `idempotency_key` | at once: `{request_id, status: "waiting", expires_at, title, days}`                                                                    |
| `share_status` | `request_id`                                                                                          | `{status, …}`: `waiting`, `approved` (with `link`, `share_id`, `link_expires_at`), `denied`, `expired`, `changed`, `failed`, `removed` |
| `share_revoke` | `share_id`                                                                                            | `{share_id, status: "removed"}`                                                                                                        |

- `share_create` never makes a link by itself. Pewit shows the request in Settings → AI access (and says so in the
  island; when the island cannot show, Settings comes forward): who asks, what, how big, for how long. **Deny** is
  first and has the focus, so Enter says no. No answer in **2 minutes** counts as no. The agent learns the answer with
  `share_status`, and only an approved request carries the link.
- **A list** (`kind: todos`) is the open todos named in `todo_ids`, all of the one Space given as `id`, 500 at most. The
  request shows their titles, since the name of a Space says nothing of what is in the list. The page (and the request says so) has titles, dates and
  stars, never notes or steps. If the list changed before you answer, the answer is `changed`.
- Only the person approves, with a click in Settings. No tool approves, and an agent sees only its own requests.
- The item is checked when the agent asks (in its Spaces, sharing on, no live link yet, not too large) and again when
  the person approves: if it changed, or left the agent's Spaces, the answer is `changed` and nothing is shared. A
  link carries that one doc, note or list only, never the docs it links to.
- An agent can have 3 requests waiting at once. Requests live in memory: quitting Pewit says no to them.
- Revoking an agent says no to what it left waiting.
- An approved link is in the activity log (Undo takes it back) and in Settings → Sharing like any other link.
  `share_revoke` takes back only links that agent made, needs no approval, and needs `share_create` to be on.
- Making the link needs internet, as for your own links (D-078). The content is encrypted on your Mac first.

## Limits

| What          | Limit                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| Requests      | 60 a minute per token (then `rate_limited` with `retry_after_ms`)            |
| Writes        | 20 a minute per token, on top of the requests (a refused write still counts) |
| One request   | 64 KiB; one answer 256 KiB, one with a picture 340 KiB                       |
| Replies       | 10 an hour per agent (`finding_reply`)                                       |
| Time per call | 2 s (then `timeout`; the app keeps going)                                    |
| Connections   | 4 at once                                                                    |

## Errors

`{code, message}` where `code` is one of `not_running` (from the helper), `unauthorized`, `forbidden` (tool switched
off), `not_found`, `invalid`, `conflict`, `rate_limited`, `too_large`, `timeout`, `version`, `internal`. The message is short
English, safe to show; no paths, no SQL.

## Versions

The helper and the app speak a small internal protocol with a version number. The helper sends it first; a mismatch
answers `version` with "Update Pewit" or "This helper is older than Pewit", never a hang.

## Privacy

The data goes from Pewit to the agent on your Mac. What the agent does with it afterwards (for example sending it to a
model provider) is the agent's side; Settings says this plainly next to the switch.
