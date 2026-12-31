//! SQL for Recently deleted: the todos, notes and docs that were deleted and can still be brought
//! back. No rules here (those are in `services`).

use rusqlite::{Connection, Row, params};

use crate::domain::model::TrashKind;
use crate::domain::secrets::{DOTS, ids_from, mask};

/// A deleted row as stored; the services turn it into a `TrashItem`.
pub struct TrashRow {
    pub kind: TrashKind,
    pub id: String,
    pub space_id: String,
    pub title: String,
    /// The body of a note (its first line names an untitled note); empty for the others.
    pub body: String,
    pub deleted_at: i64,
}

fn kind_of(raw: &str) -> TrashKind {
    match raw {
        "note" => TrashKind::Note,
        "doc" => TrashKind::Doc,
        "finding" => TrashKind::Finding,
        _ => TrashKind::Todo,
    }
}

fn from_row(row: &Row<'_>) -> rusqlite::Result<TrashRow> {
    Ok(TrashRow {
        kind: kind_of(&row.get::<_, String>(0)?),
        id: row.get(1)?,
        space_id: row.get(2)?,
        title: row.get(3)?,
        body: {
            let secrets = ids_from(row.get(6)?);
            mask(&row.get::<_, String>(4)?, &secrets, DOTS)
        },
        deleted_at: row.get(5)?,
    })
}

/// Every deleted todo, note, doc and finding, the most recently deleted first.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<TrashRow>> {
    let mut statement = conn.prepare(
        "SELECT 'todo', id, space_id, title, '', deleted_at, NULL FROM todos WHERE deleted_at IS NOT NULL
         UNION ALL
         SELECT 'note', id, space_id, title, CASE WHEN private = 1 THEN '' ELSE body END, deleted_at,
                (SELECT group_concat(id) FROM note_secrets WHERE note_id = notes.id) FROM notes WHERE deleted_at IS NOT NULL
         UNION ALL
         SELECT 'doc', id, space_id, title, '', deleted_at, NULL FROM docs WHERE deleted_at IS NOT NULL
         UNION ALL
         SELECT 'finding', id, space_id, title, '', deleted_at, NULL FROM findings WHERE deleted_at IS NOT NULL
         ORDER BY 6 DESC, 2",
    )?;
    statement.query_map([], from_row)?.collect()
}

/// Removes a deleted todo or note for good, with its reminders (a todo's steps go by cascade).
/// Returns whether there was such a deleted row. Docs and findings have files and go through the services.
pub fn remove(conn: &Connection, kind: TrashKind, id: &str) -> rusqlite::Result<bool> {
    let (table, target) = match kind {
        TrashKind::Todo => ("todos", "todo"),
        TrashKind::Note => ("notes", "note"),
        TrashKind::Doc | TrashKind::Finding => return Ok(false),
    };
    let removed = conn.execute(
        &format!("DELETE FROM {table} WHERE id = ?1 AND deleted_at IS NOT NULL"),
        [id],
    )?;
    if removed > 0 {
        conn.execute(
            "DELETE FROM reminders WHERE target_kind = ?1 AND target_id = ?2",
            params![target, id],
        )?;
    }
    Ok(removed > 0)
}
