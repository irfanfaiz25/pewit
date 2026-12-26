-- 0021: what developers answered (Phase 19H, D-159, D-164).
--
-- `share_answers` holds, for each finding of a link, the version (`rev`) of the last answer Pewit took over. The list says
-- which one that was, so the page knows that a newer state of the list is not to be covered by an older answer.
-- `shares.answers_tag` is the ETag of the answers as they were read last; none means "read them all".
-- `findings.told_round` is the last round in which "ready to check" was announced.

CREATE TABLE share_answers (
    share_id   TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    finding_id TEXT NOT NULL,
    rev        TEXT NOT NULL,
    PRIMARY KEY (share_id, finding_id)
) STRICT;

ALTER TABLE shares ADD COLUMN answers_tag TEXT;
ALTER TABLE findings ADD COLUMN told_round INTEGER NOT NULL DEFAULT 0;
