//! SQL for the projects of findings (D-155). No rules here (those are in `services`).

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::findings::{Project, name_key};

const COLUMNS: &str = "id, space_id, name, created_at, updated_at";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        space_id: row.get(1)?,
        name: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
    })
}

pub fn insert(conn: &Connection, project: &Project) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO projects (id, space_id, name, name_key, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            project.id,
            project.space_id,
            project.name,
            name_key(&project.name),
            project.created_at,
            project.updated_at
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<Project>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM projects WHERE id = ?1"),
        [id],
        from_row,
    )
    .optional()
}

/// The project of a Space with this name, whatever its upper and lower case.
pub fn by_name(conn: &Connection, space_id: &str, name: &str) -> rusqlite::Result<Option<Project>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM projects WHERE space_id = ?1 AND name_key = ?2"),
        params![space_id, name_key(name)],
        from_row,
    )
    .optional()
}

/// Every project, by name.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<Project>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM projects ORDER BY name_key, id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

pub fn rename(conn: &Connection, id: &str, name: &str, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects SET name = ?2, name_key = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, name, name_key(name), now],
    )?;
    Ok(())
}

/// Its findings stay, without a project (`ON DELETE SET NULL`).
pub fn remove(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    Ok(conn.execute("DELETE FROM projects WHERE id = ?1", [id])? > 0)
}
