//! SQL for notes. No rules here (those are in `services`); only reading and writing rows.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{Note, NoteColor};
use crate::domain::secrets::ids_from;

const COLUMNS: &str = "id, space_id, title, body, pinned, created_at, updated_at, color, popped, private, \
     (SELECT group_concat(id) FROM note_secrets WHERE note_id = notes.id)";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        space_id: row.get(1)?,
        title: row.get(2)?,
        body: row.get(3)?,
        pinned: row.get::<_, i64>(4)? != 0,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        color: NoteColor::parse(&row.get::<_, String>(7)?).unwrap_or_default(),
        popped: row.get::<_, i64>(8)? != 0,
        private: row.get::<_, i64>(9)? != 0,
        secrets: ids_from(row.get(10)?),
    })
}

pub fn insert(conn: &Connection, note: &Note) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO notes (id, space_id, title, body, pinned, created_at, updated_at, color, popped,
             private)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![
            note.id,
            note.space_id,
            note.title,
            note.body,
            note.pinned,
            note.created_at,
            note.updated_at,
            note.color.as_str(),
            note.popped,
            note.private
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<Note>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM notes WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

pub fn get_deleted(conn: &Connection, id: &str) -> rusqlite::Result<Option<Note>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM notes WHERE id = ?1 AND deleted_at IS NOT NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// Pinned notes first, then the most recently changed.
pub fn list(conn: &Connection, space_id: Option<&str>) -> rusqlite::Result<Vec<Note>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM notes WHERE deleted_at IS NULL AND (?1 IS NULL OR space_id = ?1)
         ORDER BY pinned DESC, updated_at DESC, created_at DESC"
    ))?;
    statement.query_map([space_id], from_row)?.collect()
}

pub fn update_fields(conn: &Connection, note: &Note) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET space_id = ?2, title = ?3, body = ?4, updated_at = ?5 WHERE id = ?1",
        params![
            note.id,
            note.space_id,
            note.title,
            note.body,
            note.updated_at
        ],
    )?;
    Ok(())
}

pub fn set_pinned(conn: &Connection, id: &str, pinned: bool, now: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET pinned = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, pinned, now],
    )?;
    Ok(())
}

/// The paper colour. The note keeps its place in the list (`updated_at` is about its words).
pub fn set_color(conn: &Connection, id: &str, color: NoteColor) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET color = ?2 WHERE id = ?1",
        params![id, color.as_str()],
    )?;
    Ok(())
}

/// Whether only the person may see the note (D-199). Its words did not change, so neither does `updated_at`.
pub fn set_private(conn: &Connection, id: &str, private: bool) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET private = ?2 WHERE id = ?1",
        params![id, private],
    )?;
    Ok(())
}

/// Whether the note is out in a window of its own. Does not touch `updated_at` either.
pub fn set_popped(conn: &Connection, id: &str, popped: bool) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET popped = ?2 WHERE id = ?1",
        params![id, popped],
    )?;
    Ok(())
}

/// How many live notes are out.
pub fn count_popped(conn: &Connection) -> rusqlite::Result<usize> {
    conn.query_row(
        "SELECT COUNT(*) FROM notes WHERE popped = 1 AND deleted_at IS NULL",
        [],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| usize::try_from(count).unwrap_or(usize::MAX))
}

/// The live notes that are out, oldest first, each with its stored window frame (JSON).
pub fn popped(conn: &Connection) -> rusqlite::Result<Vec<(Note, Option<String>)>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS}, pop_frame FROM notes WHERE popped = 1 AND deleted_at IS NULL
         ORDER BY created_at, id"
    ))?;
    statement
        .query_map([], |row| Ok((from_row(row)?, row.get("pop_frame")?)))?
        .collect()
}

/// The stored window frame of a note (JSON), deleted or not.
pub fn pop_frame(conn: &Connection, id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT pop_frame FROM notes WHERE id = ?1", [id], |row| {
        row.get(0)
    })
    .optional()
    .map(Option::flatten)
}

pub fn set_pop_frame(conn: &Connection, id: &str, frame: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET pop_frame = ?2 WHERE id = ?1",
        params![id, frame],
    )?;
    Ok(())
}

/// Deletes (a time) or restores (`None`) a note. A deleted note is no longer out in a window: it
/// comes back in the list when restored (D-071).
pub fn set_deleted(
    conn: &Connection,
    id: &str,
    deleted_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE notes SET deleted_at = ?2, updated_at = ?3,
             popped = CASE WHEN ?2 IS NULL THEN popped ELSE 0 END
         WHERE id = ?1",
        params![id, deleted_at, now],
    )?;
    Ok(())
}
