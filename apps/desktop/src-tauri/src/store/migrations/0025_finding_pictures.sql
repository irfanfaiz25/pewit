-- 0025: several pictures in a finding, in an order (Phase 21G, D-176).
--
-- `finding_pictures.id` stays with a picture when it is moved, drawn on or taken anew; `original` changes when it is taken
-- anew, so marks never land on another picture. The one picture a finding had until now is its first and gets the
-- finding's own id. 'recheck' was never written (D-164). The files on disk keep their names.
--
-- `share_pictures` says for each picture of a published finding which file it was made from, what that one covers, and
-- under which id the service has it (none when the file could not be read). It takes over from `share_findings.source` and
-- `covers`, which knew one picture.

CREATE TABLE finding_pictures_next (
    id         TEXT PRIMARY KEY NOT NULL,
    finding_id TEXT NOT NULL REFERENCES findings (id) ON DELETE CASCADE,
    position   INTEGER NOT NULL CHECK (position >= 1),
    original   TEXT NOT NULL,
    shared     TEXT NOT NULL,
    thumb      TEXT NOT NULL,
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    marks      TEXT NOT NULL
) STRICT;
INSERT INTO finding_pictures_next (id, finding_id, position, original, shared, thumb, width, height, marks)
    SELECT finding_id, finding_id, 1, original, shared, thumb, width, height, marks
      FROM finding_pictures WHERE role = 'found';
DROP TABLE finding_pictures;
ALTER TABLE finding_pictures_next RENAME TO finding_pictures;
CREATE UNIQUE INDEX finding_pictures_by_position ON finding_pictures (finding_id, position);

CREATE TABLE share_pictures (
    share_id   TEXT NOT NULL REFERENCES shares (id) ON DELETE CASCADE,
    finding_id TEXT NOT NULL,
    position   INTEGER NOT NULL CHECK (position >= 1),
    picture_id TEXT NOT NULL,
    source     TEXT NOT NULL,
    covers     TEXT NOT NULL DEFAULT '',
    file_id    TEXT,
    PRIMARY KEY (share_id, finding_id, position)
) STRICT;
INSERT INTO share_pictures (share_id, finding_id, position, picture_id, source, covers, file_id)
    SELECT share_id, finding_id, 1, finding_id, source, covers, json_extract(item, '$.picture.file')
      FROM share_findings WHERE source IS NOT NULL;
ALTER TABLE share_findings DROP COLUMN source;
ALTER TABLE share_findings DROP COLUMN covers;
