-- 0011: share a checklist of todos (Phase 13E, D-091).
--
-- A link can now show a list of a Space's todos: `shares.item_kind` gains 'todos' (its `item_id` is the Space) and
-- `share_todos` lists the todos the link shows, in the order the author chose them. Like `share_docs`, `todo_id`
-- has no foreign key: a todo deleted later just leaves the list when the link is next updated.
--
-- SQLite cannot change a CHECK constraint in place, so `shares` is rebuilt. Foreign keys stay on while migrations
-- run, and dropping `shares` would delete the rows of `share_docs` (ON DELETE CASCADE), so those are kept aside in a
-- temporary table first and put back after. Nothing else refers to `shares`.

CREATE TEMP TABLE share_docs_kept AS SELECT share_id, doc_id, position FROM share_docs;
DROP TABLE share_docs;

CREATE TABLE shares_next (
    id           TEXT PRIMARY KEY NOT NULL,
    item_kind    TEXT NOT NULL CHECK (item_kind IN ('doc', 'note', 'todos')),
    item_id      TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    key          TEXT NOT NULL,
    delete_token TEXT NOT NULL,
    expires_at   INTEGER NOT NULL,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    state        TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'removing')),
    shared_hash  TEXT,
    auto_sync    INTEGER NOT NULL DEFAULT 0 CHECK (auto_sync IN (0, 1)),
    sync_issue   TEXT CHECK (sync_issue IN ('offline', 'too_large', 'refused'))
) STRICT;
INSERT INTO shares_next (id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
                         state, shared_hash, auto_sync, sync_issue)
    SELECT id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
           state, shared_hash, auto_sync, sync_issue
    FROM shares;
DROP TABLE shares;
ALTER TABLE shares_next RENAME TO shares;
CREATE UNIQUE INDEX shares_one_live_per_item ON shares (item_kind, item_id) WHERE state = 'active';
CREATE INDEX shares_by_item ON shares (item_kind, item_id);
CREATE INDEX shares_by_state ON shares (state);

CREATE TABLE share_docs (
    share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    doc_id   TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 1),
    PRIMARY KEY (share_id, doc_id)
) STRICT;
CREATE UNIQUE INDEX share_docs_by_position ON share_docs (share_id, position);
INSERT INTO share_docs (share_id, doc_id, position) SELECT share_id, doc_id, position FROM share_docs_kept;
DROP TABLE share_docs_kept;

CREATE TABLE share_todos (
    share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    todo_id  TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 1),
    PRIMARY KEY (share_id, todo_id)
) STRICT;
CREATE UNIQUE INDEX share_todos_by_position ON share_todos (share_id, position);
