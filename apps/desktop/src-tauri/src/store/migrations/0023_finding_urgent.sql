-- 0023: a finding that cannot wait (Phase 21E, D-175).
--
-- `findings.urgent` is one mark, 0 or 1. It stays when the finding is done, and means something again when it is returned.

ALTER TABLE findings ADD COLUMN urgent INTEGER NOT NULL DEFAULT 0 CHECK (urgent IN (0, 1));
