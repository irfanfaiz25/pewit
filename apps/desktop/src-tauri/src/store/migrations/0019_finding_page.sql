-- 0019: where a finding was seen (Phase 19, D-160).
--
-- `address` is a web address without its query, or whatever the person typed; `page_title` the title of the page or
-- window; `system` the macOS version and the size of the display. All may be empty, and the person can remove them.

ALTER TABLE findings ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN page_title TEXT NOT NULL DEFAULT '';
ALTER TABLE findings ADD COLUMN system TEXT NOT NULL DEFAULT '';
