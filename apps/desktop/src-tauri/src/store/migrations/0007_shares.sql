-- 0007: links to a shared doc or note (Phase 11, D-078).
--
-- One row per link made. `id` is the id the share service gave it (the link is `<host>/d/<id>#<key>`). `key` is the
-- 32-byte encryption key and `delete_token` the secret that takes the link back, both base64url; they sit here, in
-- the same file as the documents they unlock, so the Keychain would add a dependency and no protection (D-078).
-- `item_id` has no foreign key on purpose: a doc is an index row plus a file, a note may be purged, and the link
-- has to outlive the item long enough for its take-back to reach the service.
-- `state` is 'active', or 'removing' when the link was taken back (or its item deleted) and the service has not
-- confirmed yet (no connection): the row is kept and retried, then deleted.
-- At most one live link per item (the partial index); a second one needs the first to be taken back.

CREATE TABLE shares (
    id           TEXT PRIMARY KEY NOT NULL,
    item_kind    TEXT NOT NULL CHECK (item_kind IN ('doc', 'note')),
    item_id      TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    key          TEXT NOT NULL,
    delete_token TEXT NOT NULL,
    expires_at   INTEGER NOT NULL,
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    state        TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'removing'))
) STRICT;
CREATE UNIQUE INDEX shares_one_live_per_item ON shares (item_kind, item_id) WHERE state = 'active';
CREATE INDEX shares_by_item ON shares (item_kind, item_id);
CREATE INDEX shares_by_state ON shares (state);
