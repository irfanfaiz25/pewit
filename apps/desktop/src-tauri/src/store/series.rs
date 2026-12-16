//! SQL for repeat series. No rules here (those are in `services`). The rule is stored as JSON and
//! read back through serde; a rule that no longer parses makes the row unreadable, not silently
//! changed.

use rusqlite::{Connection, Row, params};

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
    let rule = serde_json::to_string(&series.rule)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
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
