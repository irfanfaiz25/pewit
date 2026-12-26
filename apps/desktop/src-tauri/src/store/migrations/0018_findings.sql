-- 0018: findings (Phase 19, D-155, D-156).
--
-- `projects` are pieces of work inside a Space, used by findings only. A name is unique in its Space without looking
-- at upper and lower case: `name_key` is the lowercase name (SQLite's own NOCASE knows only ASCII).
-- `findings.state`: 'draft' (a picture was taken, nothing saved yet), 'open', 'fixed' (a developer says so) or 'done'
-- (the tester checked it). `round` goes up by one each time a finding is returned.
-- Deleting a project keeps its findings; that a project belongs to the Space of its finding is checked in the services.
--
-- `finding_pictures` names files in `findings/<finding id>/` in the data folder: `original` never leaves the Mac,
-- `shared` and `thumb` are drawn from it with the marks and can be made again. `role` is 'found' now; 'recheck' is
-- for the picture taken when a finding is returned.

CREATE TABLE projects (
    id         TEXT PRIMARY KEY NOT NULL,
    space_id   TEXT NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    name_key   TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX projects_by_name ON projects (space_id, name_key);

CREATE TABLE findings (
    id          TEXT PRIMARY KEY NOT NULL,
    space_id    TEXT NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    project_id  TEXT REFERENCES projects (id) ON DELETE SET NULL,
    kind        TEXT NOT NULL DEFAULT 'issue' CHECK (kind IN ('issue', 'idea', 'question')),
    title       TEXT NOT NULL DEFAULT '',
    expected    TEXT NOT NULL DEFAULT '',
    app         TEXT NOT NULL DEFAULT '',
    state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('draft', 'open', 'fixed', 'done')),
    round       INTEGER NOT NULL DEFAULT 1 CHECK (round >= 1),
    marked_by   TEXT,
    marked_at   INTEGER,
    return_note TEXT NOT NULL DEFAULT '',
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    done_at     INTEGER,
    deleted_at  INTEGER
) STRICT;
CREATE INDEX findings_by_space ON findings (space_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX findings_by_project ON findings (project_id);

CREATE TABLE finding_pictures (
    finding_id TEXT NOT NULL REFERENCES findings (id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('found', 'recheck')),
    original   TEXT NOT NULL,
    shared     TEXT NOT NULL,
    thumb      TEXT NOT NULL,
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    marks      TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (finding_id, role)
) STRICT;
