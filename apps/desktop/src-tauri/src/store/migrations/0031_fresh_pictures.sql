-- 0031: pictures the person did not save yet (Phase 22H, D-212).
--
-- A picture added to a finding is kept at once, so nothing is lost if Pewit stops. `fresh` is 1 from then until the card is
-- saved with it: what is on it may still get a cover, so an AI agent does not see it. The pictures there are were all saved.

ALTER TABLE finding_pictures ADD COLUMN fresh INTEGER NOT NULL DEFAULT 0 CHECK (fresh IN (0, 1));
