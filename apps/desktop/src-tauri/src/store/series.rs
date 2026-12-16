//! SQL for repeat series. No rules here (those are in `services`). The rule is stored as JSON and
//! read back through serde; a rule that no longer parses makes the row unreadable, not silently
//! changed.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{SeriesRule, TodoSeries};

const COLUMNS: &str = "id, space_id, title, notes, due_time, rule, created_at, updated_at";

fn from_row(row: &Row<'_>) -> rusqlite::Result<TodoSeries> {
    let rule: String = row.get(5)?;
    let rule: SeriesRule = serde_json::from_str(&rule).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(5, rusqlite::types::Type::Text, Box::new(error))
    })?;
    Ok(TodoSeries {
        id: row.get(0)?,
        space_id: row.get(1)?,
        title: row.get(2)?,
        notes: row.get(3)?,
        due_time: row.get(4)?,
        rule,
        created_at: row.get(6)?,
        updated_at: row.get(7)?,
    })
}

pub fn insert(conn: &Connection, series: &TodoSeries) -> rusqlite::Result<()> {
    let rule = rule_text(&series.rule)?;
    conn.execute(
        "INSERT INTO todo_series (id, space_id, title, notes, due_time, rule_kind, rule, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            series.id,
            series.space_id,
            series.title,
            series.notes,
            series.due_time,
            series.rule.kind(),
            rule,
            series.created_at,
            series.updated_at
        ],
    )?;
    Ok(())
}

/// Every series that is not deleted (the export).
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<TodoSeries>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM todo_series WHERE deleted_at IS NULL ORDER BY created_at, id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// A series follows its todo to another Space, so the next occurrence lands there too.
pub fn set_space(conn: &Connection, id: &str, space_id: &str, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todo_series SET space_id = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, space_id, now],
    )?;
    Ok(())
}

fn rule_text(rule: &SeriesRule) -> rusqlite::Result<String> {
    serde_json::to_string(rule)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))
}

/// A series that is not deleted.
pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<TodoSeries>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM todo_series WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// Title, notes, time and rule (the Space follows its todo through `set_space`).
pub fn update(conn: &Connection, series: &TodoSeries) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todo_series SET title = ?2, notes = ?3, due_time = ?4, rule_kind = ?5, rule = ?6,
             updated_at = ?7
         WHERE id = ?1",
        params![
            series.id,
            series.title,
            series.notes,
            series.due_time,
            series.rule.kind(),
            rule_text(&series.rule)?,
            series.updated_at
        ],
    )?;
    Ok(())
}

/// Deletes (a time) or restores (`None`) a series.
pub fn set_deleted(
    conn: &Connection,
    id: &str,
    deleted_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE todo_series SET deleted_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, deleted_at, now],
    )?;
    Ok(())
}

/// Whether a series exists but is deleted.
pub fn is_deleted(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM todo_series WHERE id = ?1 AND deleted_at IS NOT NULL)",
        [id],
        |row| row.get(0),
    )
}

/// The todos of live series (of one Space, or all) that are not deleted, with their due date and
/// their series: what the list's "2 of 3" badges are worked out from.
pub fn occurrences(
    conn: &Connection,
    space_id: Option<&str>,
) -> rusqlite::Result<Vec<(String, Option<String>, TodoSeries)>> {
    let columns = COLUMNS
        .split(", ")
        .map(|column| format!("s.{column}"))
        .collect::<Vec<_>>()
        .join(", ");
    let mut statement = conn.prepare(&format!(
        "SELECT {columns}, t.id, t.due_date FROM todos t JOIN todo_series s ON s.id = t.series_id
         WHERE t.deleted_at IS NULL AND s.deleted_at IS NULL AND (?1 IS NULL OR t.space_id = ?1)"
    ))?;
    statement
        .query_map([space_id], |row| {
            Ok((row.get(8)?, row.get(9)?, from_row(row)?))
        })?
        .collect()
}
