-- 0017: edit tools for AI agents (D-136).
--
-- `agent_tools` gains 'todo_update', 'note_append', 'note_edit' and 'doc_edit'. SQLite cannot change a CHECK
-- constraint in place, so the table is rebuilt with its rows (what each agent may do stays as it was: the new
-- tools are off until the person turns them on). Nothing refers to `agent_tools`, so dropping it deletes nothing
-- else. `agent_activity.tool` has no CHECK, so the log needs no change.

CREATE TABLE agent_tools_next (
    agent_id TEXT NOT NULL REFERENCES agents (id) ON DELETE CASCADE,
    tool     TEXT NOT NULL CHECK (tool IN ('todo_add', 'todo_complete', 'todo_update', 'note_add', 'note_append',
                                           'note_edit', 'reminder_add', 'doc_create', 'doc_append', 'doc_edit',
                                           'share_create')),
    PRIMARY KEY (agent_id, tool)
) STRICT;
INSERT INTO agent_tools_next (agent_id, tool) SELECT agent_id, tool FROM agent_tools;
DROP TABLE agent_tools;
ALTER TABLE agent_tools_next RENAME TO agent_tools;
