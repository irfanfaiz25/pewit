-- 0002: markdown docs.
-- The text of a doc is a `.md` file in the docs folder; these tables only index the files. A
-- Space gets a folder the first time it holds a doc, and keeps that folder name for life (renaming
-- the Space does not move files the user may have linked to or opened elsewhere).

CREATE TABLE doc_folders (
    space_id TEXT PRIMARY KEY NOT NULL REFERENCES spaces (id) ON DELETE RESTRICT,
    folder   TEXT NOT NULL
) STRICT;
-- The Mac file system ignores case, so `Work` and `work` are the same folder.
CREATE UNIQUE INDEX doc_folders_name ON doc_folders (folder COLLATE NOCASE);

CREATE TABLE docs (
    id           TEXT PRIMARY KEY NOT NULL,
    space_id     TEXT NOT NULL REFERENCES spaces (id) ON DELETE RESTRICT,
    title        TEXT NOT NULL,
    file_name    TEXT NOT NULL,   -- inside the folder of the Space, for example 'plan.md'
    content_hash TEXT NOT NULL,   -- SHA-256 (hex) of the file as last seen
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    deleted_at   INTEGER          -- the file then waits in the trash folder until it is purged
) STRICT;
CREATE INDEX docs_by_space ON docs (space_id, deleted_at, updated_at);
-- Only live docs own a file name; a deleted one lives under its id in the trash folder.
CREATE UNIQUE INDEX docs_live_file ON docs (space_id, file_name COLLATE NOCASE)
    WHERE deleted_at IS NULL;
