-- 0005: check-ins (the daily standup and other scheduled summaries).
-- A template says when (days of the week as a bit mask, Monday is bit 0, and a local wall-clock
-- time), for which Spaces (a JSON list of ids; empty means all), which sections, and the format
-- the copy is made in. `last_fired_for` is the instant (UTC ms) of the last occurrence that made a
-- check-in, so each occurrence makes one, and one missed while the Mac slept makes one, not many.
-- A check-in is the draft made at that moment ('pending') until the user saves it ('saved').
-- `period_start` is the end of the previous saved check-in of the template: Monday covers Friday
-- and the weekend. `sections` is the draft as JSON; `body` is the text as saved.
-- Todos get two flags: up next (planned for today) and blocked.

ALTER TABLE todos ADD COLUMN up_next INTEGER NOT NULL DEFAULT 0 CHECK (up_next IN (0, 1));
ALTER TABLE todos ADD COLUMN blocked INTEGER NOT NULL DEFAULT 0 CHECK (blocked IN (0, 1));

CREATE TABLE checkin_templates (
    id             TEXT PRIMARY KEY NOT NULL,
    name           TEXT NOT NULL,
    days           INTEGER NOT NULL CHECK (days BETWEEN 1 AND 127),
    time           TEXT NOT NULL,   -- 'HH:MM', local wall clock
    space_ids      TEXT NOT NULL DEFAULT '[]',
    sections       TEXT NOT NULL,   -- JSON list: done, plan, blockers, notes
    format         TEXT NOT NULL CHECK (format IN ('text', 'markdown', 'slack')),
    enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
    last_fired_for INTEGER NOT NULL DEFAULT 0,
    created_at     INTEGER NOT NULL,
    updated_at     INTEGER NOT NULL,
    deleted_at     INTEGER
) STRICT;

CREATE TABLE checkins (
    id           TEXT PRIMARY KEY NOT NULL,
    template_id  TEXT NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('pending', 'saved')),
    period_start INTEGER NOT NULL,
    period_end   INTEGER NOT NULL,
    late         INTEGER NOT NULL DEFAULT 0 CHECK (late IN (0, 1)),
    sections     TEXT NOT NULL,
    body         TEXT NOT NULL DEFAULT '',
    created_at   INTEGER NOT NULL,
    updated_at   INTEGER NOT NULL,
    saved_at     INTEGER,
    deleted_at   INTEGER
) STRICT;

CREATE INDEX checkins_by_template ON checkins (template_id, period_end)
    WHERE deleted_at IS NULL;
