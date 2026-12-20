-- Phase 17G (D-122): where a session's log was found. '' is the usual place (~/.claude or ~/.codex); anything else is the
-- name the person gave to a log folder they added (for example an APX profile). A name only: never a path.
ALTER TABLE usage_sessions ADD COLUMN source TEXT NOT NULL DEFAULT '';
