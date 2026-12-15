-- 0003: full-text search over the title and the text of docs.
-- The text of a doc lives in its file, so this table is filled by the app when a doc is created, saved,
-- renamed, adopted from a file, and once at startup for docs that have no entry yet. The row id is the
-- `docs.rowid`. Soft-deleted docs stay in the index and are filtered out by the queries, as for todos
-- and notes.
CREATE VIRTUAL TABLE docs_fts USING fts5 (
    title, body,
    tokenize = 'unicode61 remove_diacritics 2'
);
