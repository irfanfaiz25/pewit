//! SQL for the values of secret text (D-200). They are read one at a time, when the person asks.

use rusqlite::{Connection, OptionalExtension, params};

use crate::domain::secrets::SecretRow;

pub fn insert(conn: &Connection, row: &SecretRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO note_secrets (id, note_id, value, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![row.id, row.note_id, row.value, row.created_at],
    )?;
    Ok(())
}

pub fn value(conn: &Connection, note_id: &str, id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT value FROM note_secrets WHERE id = ?1 AND note_id = ?2",
        [id, note_id],
        |row| row.get(0),
    )
    .optional()
}

pub fn taken(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM note_secrets WHERE id = ?1)",
        [id],
        |row| row.get(0),
    )
}

/// The secrets that live notes refer to, for an export that was asked to have them.
pub fn in_use(conn: &Connection) -> rusqlite::Result<Vec<SecretRow>> {
    let mut statement = conn.prepare(
        "SELECT s.id, s.note_id, s.value, s.created_at FROM note_secrets s JOIN notes n ON n.id = s.note_id
         WHERE n.deleted_at IS NULL AND instr(n.body, '{{secret:' || s.id || '}}') > 0
         ORDER BY s.created_at, s.id",
    )?;
    statement
        .query_map([], |row| {
            Ok(SecretRow {
                id: row.get(0)?,
                note_id: row.get(1)?,
                value: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?
        .collect()
}

/// Removes the values no text refers to any more, once neither they nor their note changed since `before`: until then an
/// Undo may bring the reference back.
pub fn sweep(conn: &Connection, before: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM note_secrets WHERE created_at < ?1 AND id IN (
             SELECT s.id FROM note_secrets s JOIN notes n ON n.id = s.note_id
             WHERE n.updated_at < ?1 AND instr(n.body, '{{secret:' || s.id || '}}') = 0)",
        [before],
    )
}

/// Whether the person was told already that this note looks like it holds a password; from now on they were.
pub fn ask_once(conn: &Connection, note_id: &str) -> rusqlite::Result<bool> {
    let first = conn.execute(
        "UPDATE notes SET secret_asked = 1 WHERE id = ?1 AND secret_asked = 0 AND deleted_at IS NULL",
        [note_id],
    )?;
    Ok(first > 0)
}
