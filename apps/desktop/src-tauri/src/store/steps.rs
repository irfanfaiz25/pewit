//! SQL for the steps of a todo's checklist. No rules here (those are in `services`).

use rusqlite::{Connection, Row, params};

use crate::domain::model::TodoStep;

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
