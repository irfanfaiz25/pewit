-- 0008: what a link shows, as a fingerprint (Phase 13B).
--
-- `shared_hash` is the SHA-256 (hex) of the title and text a link last showed, so Pewit can tell that the doc or
-- note was edited since ("changed since shared") without keeping a second copy of its text. Null for links made
-- before this existed: for those Pewit cannot tell, so it says nothing until the link is next updated.

ALTER TABLE shares ADD COLUMN shared_hash TEXT;
