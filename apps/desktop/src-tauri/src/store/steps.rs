//! SQL for the steps of a todo's checklist. No rules here (those are in `services`).

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{StepCount, TodoStep};

const COLUMNS: &str = "id, todo_id, title, done_at, position, created_at, updated_at";

fn from_row(row: &Row<'_>) -> rusqlite::Result<TodoStep> {
    Ok(TodoStep {
        id: row.get(0)?,
        todo_id: row.get(1)?,
        title: row.get(2)?,
        done_at: row.get(3)?,
        position: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

pub fn insert(conn: &Connection, step: &TodoStep) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO todo_steps (id, todo_id, title, done_at, position, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            step.id,
            step.todo_id,
            step.title,
            step.done_at,
            step.position,
            step.created_at,
            step.updated_at
        ],
    )?;
    Ok(())
}

/// The steps of every todo that is not deleted, grouped by todo and in order (the export).
pub fn list_of_live_todos(conn: &Connection) -> rusqlite::Result<Vec<TodoStep>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM todo_steps
         WHERE todo_id IN (SELECT id FROM todos WHERE deleted_at IS NULL)
         ORDER BY todo_id, position, created_at"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// The steps of one todo, in order.
pub fn list_of(conn: &Connection, todo_id: &str) -> rusqlite::Result<Vec<TodoStep>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM todo_steps WHERE todo_id = ?1 ORDER BY position, created_at"
    ))?;
    statement.query_map([todo_id], from_row)?.collect()
}

/// One step, whatever its todo's state.
pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<TodoStep>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM todo_steps WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()
}

pub fn set_title(conn: &Connection, id: &str, title: &str, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todo_steps SET title = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, title, now],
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
        "UPDATE todo_steps SET done_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, done_at, now],
    )?;
    Ok(())
}

pub fn set_position(conn: &Connection, id: &str, position: i64, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todo_steps SET position = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, position, now],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM todo_steps WHERE id = ?1", [id])?;
    Ok(())
}

/// How many steps a todo has, and how many are ticked.
pub fn count_of(conn: &Connection, todo_id: &str) -> rusqlite::Result<usize> {
    conn.query_row(
        "SELECT COUNT(*) FROM todo_steps WHERE todo_id = ?1",
        [todo_id],
        |row| row.get::<_, i64>(0),
    )
    .map(|n| usize::try_from(n).unwrap_or(usize::MAX))
}

/// The ticked and total steps of every todo that has steps and is not deleted, in a Space or all.
pub fn counts(conn: &Connection, space_id: Option<&str>) -> rusqlite::Result<Vec<StepCount>> {
    let mut statement = conn.prepare(
        "SELECT s.todo_id, COUNT(s.done_at), COUNT(*)
         FROM todo_steps s JOIN todos t ON t.id = s.todo_id
         WHERE t.deleted_at IS NULL AND (?1 IS NULL OR t.space_id = ?1)
         GROUP BY s.todo_id
         ORDER BY s.todo_id",
    )?;
    statement
        .query_map([space_id], |row| {
            Ok(StepCount {
                todo_id: row.get(0)?,
                done: row.get(1)?,
                total: row.get(2)?,
            })
        })?
        .collect()
}
