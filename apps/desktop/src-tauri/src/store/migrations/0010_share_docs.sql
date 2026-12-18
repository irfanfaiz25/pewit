-- 0010: the docs that travel with a shared doc (Phase 13D, D-090).
--
-- A link to a doc can carry the docs that doc links to: one link, one key, one end. `share_docs` lists the docs
-- of one link besides the first one; `position` is the number the page uses for it (`?doc=<position>`), 1 up.
-- Like `shares.item_id`, `doc_id` has no foreign key: a doc deleted later just stops being part of the link
-- when it is next updated. The rows go with their link.

CREATE TABLE share_docs (
    share_id TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    doc_id   TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position >= 1),
    PRIMARY KEY (share_id, doc_id)
) STRICT;
CREATE UNIQUE INDEX share_docs_by_position ON share_docs (share_id, position);
