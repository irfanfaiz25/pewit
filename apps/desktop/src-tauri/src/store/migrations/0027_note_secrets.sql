-- Secret text (D-200). The text of a note holds only `{{secret:<id>}}`; the value lies here and goes with its note.
CREATE TABLE note_secrets (
    id         TEXT PRIMARY KEY NOT NULL,
    note_id    TEXT NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    value      TEXT NOT NULL,
    created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX note_secrets_by_note ON note_secrets (note_id);

-- Whether Pewit already said that this note looks like it holds a password. It says so once.
ALTER TABLE notes ADD COLUMN secret_asked INTEGER NOT NULL DEFAULT 0 CHECK (secret_asked IN (0, 1));

-- Words taken out of a note leave the search table too, instead of staying in it until it is tidied. The rebuild drops
-- what earlier edits left there.
INSERT INTO notes_fts (notes_fts, rank) VALUES ('secure-delete', 1);
INSERT INTO notes_fts (notes_fts) VALUES ('rebuild');
