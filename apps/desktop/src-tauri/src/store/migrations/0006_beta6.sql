-- 0006: the data of beta.6 (Phase 10, D-062), in one migration so the schema changes once.
--
-- Todos: a star, and the repeat series a todo belongs to (10H). `series_id` has no foreign key on
-- purpose (like `checkins.template_id`): a series is soft-deleted, and a todo keeps working when
-- its series is gone.
-- Notes: a colour (the note colours of DESIGN.md §3, or 'none'), whether the note is popped out
-- as its own window (10G), and that window's last frame as JSON `{x, y, width, height}`.
-- Steps (10F): a short checklist inside a todo. A step goes with its todo when the todo is purged
-- for good (ON DELETE CASCADE); while the todo is only soft-deleted its steps stay untouched, so a
-- restore brings them back.
-- Series (10H): one task on a set of dates. `rule` is JSON, checked by the app:
-- `{"kind": "dates", "dates": ["2027-01-01", ...]}`, `{"kind": "weekly", "days": 0..127}` (a bit mask,
-- Monday is bit 0) or `{"kind": "monthly", "days": [1..31]}`; weekly and monthly may end with
-- `"end": {"on": "YYYY-MM-DD"}` or `"end": {"after": n}`. `rule_kind` repeats the kind for queries.

ALTER TABLE todos ADD COLUMN starred INTEGER NOT NULL DEFAULT 0 CHECK (starred IN (0, 1));
ALTER TABLE todos ADD COLUMN series_id TEXT;

ALTER TABLE notes ADD COLUMN color TEXT NOT NULL DEFAULT 'none'
    CHECK (color IN ('none', 'sage', 'butter', 'lilac', 'peach', 'sky', 'rose', 'teal', 'stone'));
ALTER TABLE notes ADD COLUMN popped INTEGER NOT NULL DEFAULT 0 CHECK (popped IN (0, 1));
ALTER TABLE notes ADD COLUMN pop_frame TEXT;

CREATE TABLE todo_steps (
    id         TEXT PRIMARY KEY NOT NULL,
    todo_id    TEXT NOT NULL REFERENCES todos (id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    done_at    INTEGER,
    position   INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX todo_steps_by_todo ON todo_steps (todo_id, position);

CREATE TABLE todo_series (
    id         TEXT PRIMARY KEY NOT NULL,
    space_id   TEXT NOT NULL REFERENCES spaces (id) ON DELETE RESTRICT,
    title      TEXT NOT NULL,
    notes      TEXT NOT NULL DEFAULT '',
    due_time   TEXT,   -- 'HH:MM', local wall clock, for every occurrence
    rule_kind  TEXT NOT NULL CHECK (rule_kind IN ('dates', 'weekly', 'monthly')),
    rule       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
) STRICT;
CREATE INDEX todo_series_by_space ON todo_series (space_id) WHERE deleted_at IS NULL;

-- The new sorts of 10C (starred first, due date, created) within a Space, and a series' todos.
CREATE INDEX todos_by_space_starred ON todos (space_id, starred) WHERE deleted_at IS NULL;
CREATE INDEX todos_by_space_due ON todos (space_id, due_date) WHERE deleted_at IS NULL;
CREATE INDEX todos_by_space_created ON todos (space_id, created_at) WHERE deleted_at IS NULL;
CREATE INDEX todos_by_series ON todos (series_id) WHERE series_id IS NOT NULL;
