-- 0029: the daily work of AI agents, and findings (Phase 22G and 22H, D-202, D-211).
--
-- `agent_tools` gains the names of both parts, and `agent_activity.item_kind` gains 'finding'. SQLite cannot change a
-- CHECK constraint in place, so both tables are rebuilt with their rows: what each agent may do stays as it was, and the
-- new tools are off until the person turns them on. Nothing refers to either table, so dropping them deletes nothing else.
--
-- 'reminders_list' and 'findings_list' only read. They have a switch all the same, off for every agent that exists.

CREATE TABLE agent_tools_next (
    agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool     TEXT NOT NULL CHECK (tool IN ('todo_add', 'todo_complete', 'todo_reopen', 'todo_update', 'todo_steps',
                                           'todo_move', 'note_add', 'note_append', 'note_edit', 'doc_create',
                                           'doc_append', 'doc_edit', 'reminders_list', 'reminder_add',
                                           'reminder_update', 'reminder_complete', 'findings_list', 'finding_ready',
                                           'finding_reply', 'share_create')),
    PRIMARY KEY (agent_id, tool)
) STRICT;
INSERT INTO agent_tools_next (agent_id, tool) SELECT agent_id, tool FROM agent_tools;
DROP TABLE agent_tools;
ALTER TABLE agent_tools_next RENAME TO agent_tools;

CREATE TABLE agent_activity_next (
    id              TEXT PRIMARY KEY NOT NULL,
    agent_id        TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool            TEXT NOT NULL,
    item_kind       TEXT NOT NULL CHECK (item_kind IN ('todo', 'note', 'reminder', 'doc', 'share', 'finding')),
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

-- Agents that exist read more from now on (the note and steps of a todo, whole notes, the list of docs). Settings says so
-- once, and only to someone who has such an agent.
INSERT OR REPLACE INTO settings (key, value)
    SELECT 'agents.reads_more', 'new' WHERE EXISTS (SELECT 1 FROM agents WHERE revoked_at IS NULL);
