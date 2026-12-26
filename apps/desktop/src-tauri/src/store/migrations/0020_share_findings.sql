-- 0020: links that show findings (Phase 19F, D-157, D-162).
--
-- A link can now show the findings of one project ('project', its `item_id` is the project) or of a whole Space
-- ('findings', its `item_id` is the Space). `shares` gains:
--   state 'preparing'   the link exists, but its pictures are still being sent; it is never shown, and one found later was
--                       interrupted and is taken back
--   until_done          the end is moved again while something is not done
--   mark_mode           whether readers may mark a finding as fixed ('fix') or not ('off')
--   pending             the service may not have the list of `share_findings` yet; it is sent again until it does
--   last_checked_at     when the answers were last asked for (19H)
--
-- SQLite cannot change a CHECK constraint in place, so `shares` is rebuilt, as in 0011: dropping it deletes the rows of
-- `share_docs` and `share_todos` (ON DELETE CASCADE), so both are kept aside first and put back after.

CREATE TEMP TABLE share_docs_kept AS SELECT share_id, doc_id, position FROM share_docs;
CREATE TEMP TABLE share_todos_kept AS SELECT share_id, todo_id, position FROM share_todos;
DROP TABLE share_docs;
DROP TABLE share_todos;

CREATE TABLE shares_next (
    id              TEXT PRIMARY KEY NOT NULL,
    item_kind       TEXT NOT NULL CHECK (item_kind IN ('doc', 'note', 'todos', 'findings', 'project')),
    item_id         TEXT NOT NULL,
    title           TEXT NOT NULL DEFAULT '',
    key             TEXT NOT NULL,
    delete_token    TEXT NOT NULL,
    expires_at      INTEGER NOT NULL,
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL,
    state           TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('preparing', 'active', 'removing')),
    shared_hash     TEXT,
    auto_sync       INTEGER NOT NULL DEFAULT 0 CHECK (auto_sync IN (0, 1)),
    sync_issue      TEXT CHECK (sync_issue IN ('offline', 'too_large', 'refused')),
    until_done      INTEGER NOT NULL DEFAULT 0 CHECK (until_done IN (0, 1)),
    mark_mode       TEXT NOT NULL DEFAULT 'off' CHECK (mark_mode IN ('off', 'fix')),
    pending         INTEGER NOT NULL DEFAULT 0 CHECK (pending IN (0, 1)),
    last_checked_at INTEGER
) STRICT;
INSERT INTO shares_next (id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
                         state, shared_hash, auto_sync, sync_issue)
    SELECT id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
           state, shared_hash, auto_sync, sync_issue
    FROM shares;
DROP TABLE shares;
ALTER TABLE shares_next RENAME TO shares;
CREATE UNIQUE INDEX shares_one_live_per_item ON shares (item_kind, item_id) WHERE state IN ('preparing', 'active');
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
INSERT INTO share_todos (share_id, todo_id, position) SELECT share_id, todo_id, position FROM share_todos_kept;
DROP TABLE share_todos_kept;

-- The list a link shows, or will as soon as `pending` is sent: `item` is one entry of the payload as JSON, `source` the
-- picture file it was made with and `covers` what that picture hides. `finding_id` has no foreign key: a finding that is
-- gone leaves the list when the link is next looked after.
CREATE TABLE share_findings (
    share_id   TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    finding_id TEXT NOT NULL,
    item       TEXT NOT NULL,
    source     TEXT,
    covers     TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (share_id, finding_id)
) STRICT;
CREATE INDEX share_findings_by_finding ON share_findings (finding_id);

-- Every picture the service may hold for a link. A row is written before its picture is sent, and `sent_at` after, so a
-- picture is never forgotten there: what no list names any more is deleted, and then its row.
CREATE TABLE share_files (
    share_id   TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    file_id    TEXT NOT NULL,
    finding_id TEXT NOT NULL,
    source     TEXT NOT NULL,
    sent_at    INTEGER,
    PRIMARY KEY (share_id, file_id)
) STRICT;
