# Pewit for AI agents (MCP)

Status: built through Phase 14E: Settings → AI access, the socket, the read-only tools, the `pewit-mcp` helper inside
Pewit.app, careful writes (todos, notes, reminders, docs) with an activity log and Undo, and links that you approve one
by one. Design: D-094, D-095, D-096 and D-097.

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
   **Read and add** (add todos, notes, reminders and create docs) or **Custom**. Click **Create token**. No separate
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

## Reading tools (14B)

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

**Secret text** (D-200) reads as `[secret]`. An agent cannot read, quote, change, remove or make one: such a `note_edit` or `note_append` answers `invalid` and says why. The other words of the note can be edited.

A **private note** (D-199) does not exist for an agent: it is in no list and no search, and an id of one answers `not_found`, also for `note_append`, `note_edit` and `share_create`.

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

| Tool          | Input                                                                                                    | Output                                                 | Undo                                                        |
| ------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------- |
| `todo_update` | `id`, `if_updated_at`, at least one of `title`, `due`, `time`, `clear_due`, `starred`, `idempotency_key` | the todo, with `updated_at` and `before`               | title, date, time and star come back, only while unchanged  |
| `note_append` | `id`, `text`, `idempotency_key`                                                                          | `{id, space_id, title, updated_at, hash, added_bytes}` | the added text comes off, only while the note is unchanged  |
| `note_edit`   | `id`, then either `old_text` and `new_text` or `insert_after` and `text`, `idempotency_key`              | `{id, …, hash, edit}`                                  | the edit is reversed, only while the note is as it was left |
| `doc_edit`    | the same as `note_edit`                                                                                  | `{id, …, hash, edit}`                                  | the edit is reversed, only while the doc is as it was left  |

- **`todo_update`** changes a title, a due date and time, or the star. It never touches the todo's notes or steps and
  cannot move it to another Space. `if_updated_at` is the `updated_at` that `todos_list` gave: if the todo changed since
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

## Links, with your approval every time (14E)

| Tool           | Input                                                              | Output                                                                                                                                 |
| -------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `share_create` | `kind` (`doc` or `note`), `id`, `days` (1 or 7), `idempotency_key` | at once: `{request_id, status: "waiting", expires_at, title, days}`                                                                    |
| `share_status` | `request_id`                                                       | `{status, …}`: `waiting`, `approved` (with `link`, `share_id`, `link_expires_at`), `denied`, `expired`, `changed`, `failed`, `removed` |
| `share_revoke` | `share_id`                                                         | `{share_id, status: "removed"}`                                                                                                        |

- `share_create` never makes a link by itself. Pewit shows the request in Settings → AI access (and says so in the
  island; when the island cannot show, Settings comes forward): who asks, what, how big, for how long. **Deny** is
  first and has the focus, so Enter says no. No answer in **2 minutes** counts as no. The agent learns the answer with
  `share_status`, and only an approved request carries the link.
- Only the person approves, with a click in Settings. No tool approves, and an agent sees only its own requests.
- The item is checked when the agent asks (in its Spaces, sharing on, no live link yet, not too large) and again when
  the person approves: if it changed, or left the agent's Spaces, the answer is `changed` and nothing is shared. A
  link carries that one doc or note only, never the docs it links to.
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
| One request   | 64 KiB; one answer 256 KiB                                                   |
| Time per call | 2 s (then `timeout`; the app keeps going)                                    |
| Connections   | 4 at once                                                                    |

## Errors

`{code, message}` where `code` is one of `not_running` (from the helper), `unauthorized`, `forbidden` (tool switched
off), `not_found`, `invalid`, `rate_limited`, `too_large`, `timeout`, `version`, `internal`. The message is short
English, safe to show; no paths, no SQL.

## Versions

The helper and the app speak a small internal protocol with a version number. The helper sends it first; a mismatch
answers `version` with "Update Pewit" or "This helper is older than Pewit", never a hang.

## Privacy

The data goes from Pewit to the agent on your Mac. What the agent does with it afterwards (for example sending it to a
model provider) is the agent's side; Settings says this plainly next to the switch.
