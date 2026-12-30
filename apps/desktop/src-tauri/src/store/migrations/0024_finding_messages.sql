-- 0024: what developers and the tester wrote about a finding (Phase 21F, D-179).
--
-- `finding_messages.position` is the order they arrived in on this Mac, which is the order they are shown in. `id` is what the page
-- called a developer's text, so one that arrives twice is stored once; a reply has an id of Pewit. `round` is the round the finding
-- was in when the message arrived.
-- `shares.writing` says whether readers may write. Off for the links there are: whoever has one was not meant to write.

CREATE TABLE finding_messages (
    finding_id TEXT NOT NULL REFERENCES findings (id) ON DELETE CASCADE,
    id         TEXT NOT NULL,
    position   INTEGER NOT NULL,
    sender     TEXT NOT NULL CHECK (sender IN ('developer', 'tester')),
    kind       TEXT NOT NULL CHECK (kind IN ('question', 'intended', 'reply')),
    name       TEXT NOT NULL DEFAULT '',
    text       TEXT NOT NULL,
    round      INTEGER NOT NULL CHECK (round >= 1),
    at         INTEGER NOT NULL,
    PRIMARY KEY (finding_id, id)
) STRICT;
CREATE UNIQUE INDEX finding_messages_by_position ON finding_messages (finding_id, position);

ALTER TABLE shares ADD COLUMN writing INTEGER NOT NULL DEFAULT 0 CHECK (writing IN (0, 1));
