# Pewit for AI agents (MCP)

Status: built through Phase 14D: Settings → AI access, the socket, the read-only tools, the `pewit-mcp` helper inside
Pewit.app, and careful writes (todos, notes, reminders) with an activity log and Undo. Docs and sharing by agents come
in 14E. Design: D-094, D-095 and D-096.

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

## Connect an agent (APX)

1. In Pewit, open Settings → **AI access** and turn on **Allow AI agents**.
2. Click **Add agent…**, name it ("APX"), tick the Spaces it may read and click **Create token**.
3. Click **Copy settings**. They look like this, with your token in them:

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

4. In APX, open **Integrate & Skills**, add an MCP server and paste them (other agents that speak MCP over stdio take
   the same settings). The token is shown only once; if you lose it, revoke the agent and make a new one.
5. Ask the agent "what are my open todos in Work?". It calls `spaces_list`, then `todos_list`.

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
- **Nothing deletes or rewrites your text.** `todo_complete` on a todo that is already done answers with the todo and
  logs nothing. A todo can have one open reminder; a second answers `invalid`.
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

## Coming in 14E

| Tool           | What it does                                                                       | Undo         |
| -------------- | ---------------------------------------------------------------------------------- | ------------ |
| `doc_create`   | a new doc in a chosen Space; never overwrites                                      | Activity log |
| `doc_append`   | text added at the end of a doc, with the file's hash                               | Activity log |
| `share_create` | asks you in Pewit every time (1 or 7 days, Deny by default, 2 minutes then denied) | Remove link  |
| `share_revoke` | takes back a link the agent made                                                   | none needed  |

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
