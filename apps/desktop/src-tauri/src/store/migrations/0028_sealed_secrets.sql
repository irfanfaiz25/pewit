-- Secret text is sealed (D-201, D-210). Each value has a random key of its own, and that key is sealed for a key in the
-- Secure Enclave of the Mac it was written on. `blob` is what that chip gave out for its key: useless anywhere else.
CREATE TABLE secret_locks (
    id         TEXT PRIMARY KEY NOT NULL,
    blob       BLOB NOT NULL,
    -- Whether the chip has macOS ask for Touch ID or the password first.
    asks       INTEGER NOT NULL CHECK (asks IN (0, 1)),
    created_at INTEGER NOT NULL
) STRICT;

-- `value` is the plain text of before, until it is sealed (soon after start). A row has the one or the other.
CREATE TABLE note_secrets_sealed (
    id         TEXT PRIMARY KEY NOT NULL,
    note_id    TEXT NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    value      TEXT,
    lock_id    TEXT REFERENCES secret_locks (id),
    sealed_key BLOB,
    sealed     BLOB,
    created_at INTEGER NOT NULL,
    CHECK ((value IS NULL) = (sealed IS NOT NULL)
       AND (sealed IS NULL) = (sealed_key IS NULL)
       AND (sealed IS NULL) = (lock_id IS NULL))
) STRICT;
INSERT INTO note_secrets_sealed (id, note_id, value, created_at)
    SELECT id, note_id, value, created_at FROM note_secrets;
DROP TABLE note_secrets;
ALTER TABLE note_secrets_sealed RENAME TO note_secrets;
CREATE INDEX note_secrets_by_note ON note_secrets (note_id);
