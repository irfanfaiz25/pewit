-- 0032: a screen recording in a finding (Phase 22J, D-204, D-214).
--
-- A recording belongs to the picture made from its first frame, so it is moved, removed, let go and exported with it. `video`
-- is the name of its file in the folder of the finding, and gets a new one whenever the recording is cut or taken anew. A
-- finding has at most one.

ALTER TABLE finding_pictures ADD COLUMN video TEXT;
ALTER TABLE finding_pictures ADD COLUMN video_ms INTEGER NOT NULL DEFAULT 0 CHECK (video_ms >= 0);
ALTER TABLE finding_pictures ADD COLUMN video_bytes INTEGER NOT NULL DEFAULT 0 CHECK (video_bytes >= 0);
CREATE UNIQUE INDEX finding_pictures_one_video ON finding_pictures (finding_id) WHERE video IS NOT NULL;
