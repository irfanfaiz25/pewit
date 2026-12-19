-- 0014: docs and links by AI agents (Phase 14E, D-097).
--
-- `agent_tools` gains 'doc_create', 'doc_append' and 'share_create', and `agent_activity.item_kind` gains 'doc' and
-- 'share'. SQLite cannot change a CHECK constraint in place, so both tables are rebuilt with their rows. Nothing
-- refers to either table, so dropping them deletes nothing else.

CREATE TABLE agent_tools_next (
    agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool     TEXT NOT NULL CHECK (tool IN ('todo_add', 'todo_complete', 'note_add', 'reminder_add', 'doc_create',
                                           'doc_append', 'share_create')),
    PRIMARY KEY (agent_id, tool)
) STRICT;
INSERT INTO agent_tools_next (agent_id, tool) SELECT agent_id, tool FROM agent_tools;
DROP TABLE agent_tools;
ALTER TABLE agent_tools_next RENAME TO agent_tools;

CREATE TABLE agent_activity_next (
    id              TEXT PRIMARY KEY NOT NULL,
    agent_id        TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool            TEXT NOT NULL,
    item_kind       TEXT NOT NULL CHECK (item_kind IN ('todo', 'note', 'reminder', 'doc', 'share')),
    item_id         TEXT NOT NULL,
    summary         TEXT NOT NULL,
    result          TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at      INTEGER NOT NULL,
    undone_at       INTEGER,
    UNIQUE (agent_id, idempotency_key)
) STRICT;
INSERT INTO agent_activity_next (id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key,
                                 created_at, undone_at)
    SELECT id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key, created_at, undone_at
    FROM agent_activity;
DROP TABLE agent_activity;
ALTER TABLE agent_activity_next RENAME TO agent_activity;

CREATE INDEX agent_activity_by_time ON agent_activity (created_at DESC);
