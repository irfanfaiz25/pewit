//! SQL for Spaces. No rules here (those are in `services`); only reading and writing rows.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{Space, SpaceColor};

const COLUMNS: &str = "id, name, color, position, archived_at, created_at, updated_at";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Space> {
    let color: String = row.get(2)?;
    Ok(Space {
        id: row.get(0)?,
        name: row.get(1)?,
        // An unknown color (a file edited by hand) must not make the list unreadable.
        color: SpaceColor::parse(&color).unwrap_or_default(),
        position: row.get(3)?,
        archived: row.get::<_, Option<i64>>(4)?.is_some(),
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

pub fn insert(conn: &Connection, space: &Space) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO spaces (id, name, color, position, archived_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, NULL, ?5, ?6)",
        params![
            space.id,
            space.name,
            space.color.as_str(),
            space.position,
            space.created_at,
            space.updated_at
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<Space>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM spaces WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()
}

/// In the user's order. Archived Spaces only when asked for.
pub fn list(conn: &Connection, include_archived: bool) -> rusqlite::Result<Vec<Space>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM spaces WHERE (?1 OR archived_at IS NULL) ORDER BY position, created_at"
    ))?;
    statement.query_map([include_archived], from_row)?.collect()
}

pub fn update(
    conn: &Connection,
    id: &str,
    name: &str,
    color: SpaceColor,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE spaces SET name = ?2, color = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, name, color.as_str(), now],
    )?;
    Ok(())
}

pub fn set_archived(
    conn: &Connection,
    id: &str,
    archived_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE spaces SET archived_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, archived_at, now],
    )?;
    Ok(())
}

pub fn set_position(conn: &Connection, id: &str, position: i64, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE spaces SET position = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, position, now],
    )?;
    Ok(())
}

/// `(id, position)` of the active Spaces, in order.
pub fn active_positions(conn: &Connection) -> rusqlite::Result<Vec<(String, i64)>> {
    let mut statement = conn.prepare(
        "SELECT id, position FROM spaces WHERE archived_at IS NULL ORDER BY position, created_at",
    )?;
    statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect()
}

pub fn count_all(conn: &Connection) -> rusqlite::Result<i64> {
    conn.query_row("SELECT COUNT(*) FROM spaces", [], |row| row.get(0))
}

pub fn max_position(conn: &Connection) -> rusqlite::Result<Option<i64>> {
    conn.query_row("SELECT MAX(position) FROM spaces", [], |row| row.get(0))
}
