-- 0001: spaces, todos, notes, settings and full-text search.
-- Rules: migrations are append-only (a shipped file is never edited; add a new one) and every
-- table is STRICT. Times are UTC milliseconds. Due dates are wall-clock text, not instants, so
-- "9:00 tomorrow" stays 9:00 when the time zone changes.

-- Spaces: the user's own contexts ("Work", "Personal", ...).
CREATE TABLE spaces (
    id          TEXT PRIMARY KEY NOT NULL,
    name        TEXT NOT NULL,
    color       TEXT NOT NULL,
    position    INTEGER NOT NULL,
    archived_at INTEGER,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL
) STRICT;
CREATE INDEX spaces_order ON spaces (archived_at, position);

CREATE TABLE todos (
    id         TEXT PRIMARY KEY NOT NULL,
    space_id   TEXT NOT NULL REFERENCES spaces (id) ON DELETE RESTRICT,
    title      TEXT NOT NULL,
    notes      TEXT NOT NULL DEFAULT '',
    done_at    INTEGER,
    due_date   TEXT,   -- 'YYYY-MM-DD', local calendar date
    due_time   TEXT,   -- 'HH:MM', local wall clock; only together with due_date
    position   INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER,
    CHECK (due_time IS NULL OR due_date IS NOT NULL)
) STRICT;
CREATE INDEX todos_by_space ON todos (space_id, deleted_at, position);
CREATE INDEX todos_by_due ON todos (due_date, due_time)
    WHERE deleted_at IS NULL AND done_at IS NULL;

CREATE TABLE notes (
    id         TEXT PRIMARY KEY NOT NULL,
    space_id   TEXT NOT NULL REFERENCES spaces (id) ON DELETE RESTRICT,
    title      TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL DEFAULT '',
    pinned     INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
) STRICT;
CREATE INDEX notes_by_space ON notes (space_id, deleted_at, pinned, updated_at);

-- Small key-value settings; the value is JSON text.
CREATE TABLE settings (
    key   TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
) STRICT;

-- Full-text search: external-content FTS5 tables kept in sync by triggers. Soft-deleted rows stay
-- in the index and are filtered out by the queries.
CREATE VIRTUAL TABLE todos_fts USING fts5 (
    title, notes,
    content = 'todos', content_rowid = 'rowid',
    tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER todos_fts_insert AFTER INSERT ON todos BEGIN
    INSERT INTO todos_fts (rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;
CREATE TRIGGER todos_fts_delete AFTER DELETE ON todos BEGIN
    INSERT INTO todos_fts (todos_fts, rowid, title, notes)
    VALUES ('delete', old.rowid, old.title, old.notes);
END;
CREATE TRIGGER todos_fts_update AFTER UPDATE OF title, notes ON todos BEGIN
    INSERT INTO todos_fts (todos_fts, rowid, title, notes)
    VALUES ('delete', old.rowid, old.title, old.notes);
    INSERT INTO todos_fts (rowid, title, notes) VALUES (new.rowid, new.title, new.notes);
END;

CREATE VIRTUAL TABLE notes_fts USING fts5 (
    title, body,
    content = 'notes', content_rowid = 'rowid',
    tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER notes_fts_insert AFTER INSERT ON notes BEGIN
    INSERT INTO notes_fts (rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;
CREATE TRIGGER notes_fts_delete AFTER DELETE ON notes BEGIN
    INSERT INTO notes_fts (notes_fts, rowid, title, body)
    VALUES ('delete', old.rowid, old.title, old.body);
END;
CREATE TRIGGER notes_fts_update AFTER UPDATE OF title, body ON notes BEGIN
    INSERT INTO notes_fts (notes_fts, rowid, title, body)
    VALUES ('delete', old.rowid, old.title, old.body);
    INSERT INTO notes_fts (rowid, title, body) VALUES (new.rowid, new.title, new.body);
END;
