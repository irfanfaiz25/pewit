-- 0013: careful writes by AI agents (Phase 14D, D-096).
--
-- `agent_tools` holds the write tools a person turned on for an agent; each one is off until it has a row. Reading
-- tools need no row. `agent_activity` is the log of every change an agent made, with what Undo needs: the kind and id
-- of the item, and when it was undone. `result` is the answer the agent got, kept so a retry with the same
-- idempotency key gets the same answer instead of a second change. Removing an agent removes its log with it.

CREATE TABLE agent_tools (
    agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool     TEXT NOT NULL CHECK (tool IN ('todo_add', 'todo_complete', 'note_add', 'reminder_add')),
    PRIMARY KEY (agent_id, tool)
) STRICT;

CREATE TABLE agent_activity (
    id              TEXT PRIMARY KEY NOT NULL,
    agent_id        TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool            TEXT NOT NULL,
    item_kind       TEXT NOT NULL CHECK (item_kind IN ('todo', 'note', 'reminder')),
    item_id         TEXT NOT NULL,
    summary         TEXT NOT NULL,
    result          TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at      INTEGER NOT NULL,
    undone_at       INTEGER,
    UNIQUE (agent_id, idempotency_key)
) STRICT;

CREATE INDEX agent_activity_by_time ON agent_activity (created_at DESC);
