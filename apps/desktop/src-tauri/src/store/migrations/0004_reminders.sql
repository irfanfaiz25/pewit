-- 0004: reminders.
-- A reminder keeps the wall-clock time the user asked for (`fire_date` + `fire_time`, local, as for
-- due dates), so "every day at 9:00" stays 9:00 when the time zone or daylight saving time
-- changes; the instant is worked out when it is needed. Instants (`snoozed_until`, `notified_at`)
-- are UTC milliseconds.
--
-- Life of a reminder: scheduled (`notified_at` is null) -> notified (it fired and waits for the
-- user) -> done. A snooze sets `snoozed_until` and makes it scheduled again. A repeating reminder
-- that is done moves to its next occurrence instead.

CREATE TABLE reminders (
    id            TEXT PRIMARY KEY NOT NULL,
    -- What it is about: a todo, a note or a doc; both null for a standalone reminder.
    target_kind   TEXT CHECK (target_kind IN ('todo', 'note', 'doc')),
    target_id     TEXT,
    -- Only for a standalone reminder; a linked one shows the title of its target.
    title         TEXT NOT NULL DEFAULT '',
    fire_date     TEXT NOT NULL,   -- 'YYYY-MM-DD'
    fire_time     TEXT NOT NULL,   -- 'HH:MM'
    repeat        TEXT NOT NULL DEFAULT 'none'
                  CHECK (repeat IN ('none', 'daily', 'weekdays', 'weekly')),
    -- Days of the week for 'weekly': bit 0 is Monday ... bit 6 is Sunday. Zero otherwise.
    repeat_days   INTEGER NOT NULL DEFAULT 0 CHECK (repeat_days BETWEEN 0 AND 127),
    snoozed_until INTEGER,
    notified_at   INTEGER,
    done_at       INTEGER,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL,
    deleted_at    INTEGER,
    CHECK ((target_kind IS NULL) = (target_id IS NULL)),
    CHECK ((repeat = 'weekly' AND repeat_days > 0) OR (repeat <> 'weekly' AND repeat_days = 0))
) STRICT;

CREATE INDEX reminders_active ON reminders (fire_date, fire_time)
    WHERE done_at IS NULL AND deleted_at IS NULL;
-- One open reminder per todo, note or doc.
CREATE UNIQUE INDEX reminders_one_per_target ON reminders (target_kind, target_id)
    WHERE target_kind IS NOT NULL AND done_at IS NULL AND deleted_at IS NULL;
