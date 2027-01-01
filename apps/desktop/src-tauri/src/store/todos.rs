//! SQL for todos. No rules here (those are in `services`); only reading and writing rows.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{Todo, TodoCounts, TodoView};

const COLUMNS: &str = "id, space_id, title, notes, done_at, due_date, due_time, position, created_at, updated_at, up_next, blocked, starred, series_id";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Todo> {
    Ok(Todo {
        id: row.get(0)?,
        space_id: row.get(1)?,
        title: row.get(2)?,
        notes: row.get(3)?,
        done_at: row.get(4)?,
        due_date: row.get(5)?,
        due_time: row.get(6)?,
        position: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        up_next: row.get(10)?,
        blocked: row.get(11)?,
        starred: row.get(12)?,
        series_id: row.get(13)?,
    })
}

pub fn insert(conn: &Connection, todo: &Todo) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO todos (id, space_id, title, notes, done_at, due_date, due_time, position, created_at, updated_at, up_next, blocked, starred, series_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            todo.id, todo.space_id, todo.title, todo.notes, todo.done_at, todo.due_date,
            todo.due_time, todo.position, todo.created_at, todo.updated_at, todo.up_next,
            todo.blocked, todo.starred, todo.series_id
        ],
    )?;
    Ok(())
}

/// A todo that has not been deleted.
pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<Todo>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM todos WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// A todo that was deleted and can still be restored.
pub fn get_deleted(conn: &Connection, id: &str) -> rusqlite::Result<Option<Todo>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM todos WHERE id = ?1 AND deleted_at IS NOT NULL"),
        [id],
        from_row,
    )
    .optional()
}

pub fn list(
    conn: &Connection,
    space_id: Option<&str>,
    view: TodoView,
    include_done: bool,
    today: &str,
) -> rusqlite::Result<Vec<Todo>> {
    let (filter, order) = match view {
        TodoView::Today => (
            "due_date IS NOT NULL AND due_date <= ?2",
            "done_at IS NOT NULL, due_date, due_time IS NULL, due_time, position, done_at DESC",
        ),
        TodoView::Upcoming => (
            "due_date IS NOT NULL AND due_date > ?2",
            "done_at IS NOT NULL, due_date, due_time IS NULL, due_time, position, done_at DESC",
        ),
        // `?2` is unused here; SQLite accepts the unused parameter.
        TodoView::All => (
            "?2 IS NOT NULL",
            "done_at IS NOT NULL, position, done_at DESC",
        ),
    };
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM todos
         WHERE deleted_at IS NULL AND (?1 IS NULL OR space_id = ?1)
           AND ({filter}) AND (?3 OR done_at IS NULL)
         ORDER BY {order}"
    ))?;
    statement
        .query_map(params![space_id, today, include_done], from_row)?
        .collect()
}

/// The ids of open todos due before `today`, oldest first.
pub fn overdue_ids(
    conn: &Connection,
    space_id: Option<&str>,
    today: &str,
) -> rusqlite::Result<Vec<String>> {
    let mut statement = conn.prepare(
        "SELECT id FROM todos
         WHERE deleted_at IS NULL AND done_at IS NULL AND due_date IS NOT NULL AND due_date < ?2
           AND (?1 IS NULL OR space_id = ?1)
         ORDER BY due_date, due_time IS NULL, due_time, position",
    )?;
    statement
        .query_map(params![space_id, today], |row| row.get(0))?
        .collect()
}

pub fn counts(
    conn: &Connection,
    space_id: Option<&str>,
    today: &str,
) -> rusqlite::Result<TodoCounts> {
    conn.query_row(
        "SELECT
             COALESCE(SUM(done_at IS NULL AND due_date IS NOT NULL AND due_date <= ?2), 0),
             COALESCE(SUM(done_at IS NULL AND due_date IS NOT NULL AND due_date > ?2), 0),
             COALESCE(SUM(done_at IS NULL AND due_date IS NOT NULL AND due_date < ?2), 0),
             COALESCE(SUM(done_at IS NULL), 0),
             COALESCE(SUM(done_at IS NOT NULL), 0)
         FROM todos WHERE deleted_at IS NULL AND (?1 IS NULL OR space_id = ?1)",
        params![space_id, today],
        |row| {
            Ok(TodoCounts {
                today: row.get(0)?,
                upcoming: row.get(1)?,
                overdue: row.get(2)?,
                open: row.get(3)?,
                done: row.get(4)?,
            })
        },
    )
}

/// Saves the up next, blocked and starred flags.
pub fn set_flags(conn: &Connection, todo: &Todo) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET up_next = ?2, blocked = ?3, starred = ?4, updated_at = ?5 WHERE id = ?1",
        params![
            todo.id,
            todo.up_next,
            todo.blocked,
            todo.starred,
            todo.updated_at
        ],
    )?;
    Ok(())
}

pub fn update_fields(conn: &Connection, todo: &Todo) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET title = ?2, notes = ?3, due_date = ?4, due_time = ?5, updated_at = ?6 WHERE id = ?1",
        params![todo.id, todo.title, todo.notes, todo.due_date, todo.due_time, todo.updated_at],
    )?;
    Ok(())
}

pub fn set_done(
    conn: &Connection,
    id: &str,
    done_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET done_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, done_at, now],
    )?;
    Ok(())
}

pub fn set_deleted(
    conn: &Connection,
    id: &str,
    deleted_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET deleted_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, deleted_at, now],
    )?;
    Ok(())
}

pub fn set_position(conn: &Connection, id: &str, position: i64, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET position = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, position, now],
    )?;
    Ok(())
}

/// `(id, position)` of the todos of one Space that are not deleted, in order.
pub fn positions_in_space(
    conn: &Connection,
    space_id: &str,
) -> rusqlite::Result<Vec<(String, i64)>> {
    let mut statement = conn.prepare(
        "SELECT id, position FROM todos WHERE space_id = ?1 AND deleted_at IS NULL ORDER BY position, created_at",
    )?;
    statement
        .query_map([space_id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect()
}

pub fn max_position(conn: &Connection, space_id: &str) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT MAX(position) FROM todos WHERE space_id = ?1 AND deleted_at IS NULL",
        [space_id],
        |row| row.get(0),
    )
}

/// Moves a todo to another Space, at `position` there.
pub fn set_space(
    conn: &Connection,
    id: &str,
    space_id: &str,
    position: i64,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET space_id = ?2, position = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, space_id, position, now],
    )?;
    Ok(())
}

/// The open (not done, not deleted) todos of a series, oldest first. Normally one at most.
pub fn open_in_series(conn: &Connection, series_id: &str) -> rusqlite::Result<Vec<Todo>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM todos
         WHERE series_id = ?1 AND done_at IS NULL AND deleted_at IS NULL
         ORDER BY created_at, id"
    ))?;
    statement.query_map([series_id], from_row)?.collect()
}

/// Whether another todo of the series was completed after `at`, also one in the Trash.
pub fn done_after(conn: &Connection, series_id: &str, at: i64) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM todos WHERE series_id = ?1 AND done_at > ?2)",
        params![series_id, at],
        |row| row.get(0),
    )
}

/// Whether something was put on a todo that its own row does not show: a step, or a reminder other than the one it was
/// made with, as that was made.
pub fn has_additions(conn: &Connection, todo: &Todo) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM todo_steps WHERE todo_id = ?1)
             OR EXISTS (SELECT 1 FROM reminders WHERE target_kind = 'todo' AND target_id = ?1
                        AND (created_at <> ?2 OR updated_at <> created_at))",
        params![todo.id, todo.created_at],
        |row| row.get(0),
    )
}

/// Links a todo to a series, or unlinks it.
pub fn set_series(
    conn: &Connection,
    id: &str,
    series_id: Option<&str>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todos SET series_id = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, series_id, now],
    )?;
    Ok(())
}
