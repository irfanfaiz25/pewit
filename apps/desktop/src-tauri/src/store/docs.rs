//! SQL for the doc index and the Space folders. No rules and no file access here.

use rusqlite::{Connection, OptionalExtension, Row, params};

/// One row of the index. `folder` is the folder of the doc's Space.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocRow {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub file_name: String,
    pub content_hash: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub folder: String,
}

const SELECT: &str = "SELECT d.id, d.space_id, d.title, d.file_name, d.content_hash, d.created_at,
        d.updated_at, f.folder
    FROM docs d JOIN doc_folders f ON f.space_id = d.space_id";

fn from_row(row: &Row<'_>) -> rusqlite::Result<DocRow> {
    Ok(DocRow {
        id: row.get(0)?,
        space_id: row.get(1)?,
        title: row.get(2)?,
        file_name: row.get(3)?,
        content_hash: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        folder: row.get(7)?,
    })
}

pub fn folder_of(conn: &Connection, space_id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT folder FROM doc_folders WHERE space_id = ?1",
        [space_id],
        |row| row.get(0),
    )
    .optional()
}

/// The Space that owns a folder (the file system ignores case, so does this).
pub fn space_of_folder(conn: &Connection, folder: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT space_id FROM doc_folders WHERE folder = ?1 COLLATE NOCASE",
        [folder],
        |row| row.get(0),
    )
    .optional()
}

pub fn folder_names_with_spaces(conn: &Connection) -> rusqlite::Result<Vec<(String, String)>> {
    let mut statement = conn.prepare("SELECT folder, space_id FROM doc_folders ORDER BY folder")?;
    statement
        .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect()
}

/// The live doc of a Space that has this file name.
pub fn live_by_name(
    conn: &Connection,
    space_id: &str,
    file_name: &str,
) -> rusqlite::Result<Option<DocRow>> {
    conn.query_row(
        &format!(
            "{SELECT} WHERE d.space_id = ?1 AND d.file_name = ?2 COLLATE NOCASE AND d.deleted_at IS NULL"
        ),
        params![space_id, file_name],
        from_row,
    )
    .optional()
}

/// The most recently deleted doc of a Space that had this file name (to bring it back when the
/// file reappears).
pub fn deleted_by_name(
    conn: &Connection,
    space_id: &str,
    file_name: &str,
) -> rusqlite::Result<Option<DocRow>> {
    conn.query_row(
        &format!(
            "{SELECT} WHERE d.space_id = ?1 AND d.file_name = ?2 COLLATE NOCASE
             AND d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC LIMIT 1"
        ),
        params![space_id, file_name],
        from_row,
    )
    .optional()
}

/// The live docs of a Space.
pub fn live_in_space(conn: &Connection, space_id: &str) -> rusqlite::Result<Vec<DocRow>> {
    list(conn, Some(space_id))
}

/// Every Space folder name, lowercase (the file system ignores case).
pub fn folder_names(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut statement = conn.prepare("SELECT lower(folder) FROM doc_folders")?;
    statement.query_map([], |row| row.get(0))?.collect()
}

pub fn set_folder(conn: &Connection, space_id: &str, folder: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO doc_folders (space_id, folder) VALUES (?1, ?2)",
        params![space_id, folder],
    )?;
    Ok(())
}

/// The file names (lowercase) of the live docs of a Space.
pub fn file_names(conn: &Connection, space_id: &str) -> rusqlite::Result<Vec<String>> {
    let mut statement = conn
        .prepare("SELECT lower(file_name) FROM docs WHERE space_id = ?1 AND deleted_at IS NULL")?;
    statement.query_map([space_id], |row| row.get(0))?.collect()
}

pub fn insert(conn: &Connection, row: &DocRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO docs (id, space_id, title, file_name, content_hash, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            row.id,
            row.space_id,
            row.title,
            row.file_name,
            row.content_hash,
            row.created_at,
            row.updated_at
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<DocRow>> {
    conn.query_row(
        &format!("{SELECT} WHERE d.id = ?1 AND d.deleted_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

pub fn get_deleted(conn: &Connection, id: &str) -> rusqlite::Result<Option<DocRow>> {
    conn.query_row(
        &format!("{SELECT} WHERE d.id = ?1 AND d.deleted_at IS NOT NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// The most recently changed first.
pub fn list(conn: &Connection, space_id: Option<&str>) -> rusqlite::Result<Vec<DocRow>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE d.deleted_at IS NULL AND (?1 IS NULL OR d.space_id = ?1)
         ORDER BY d.updated_at DESC, d.created_at DESC"
    ))?;
    statement.query_map([space_id], from_row)?.collect()
}

/// After a save: the new hash and time.
pub fn set_content(
    conn: &Connection,
    id: &str,
    content_hash: &str,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE docs SET content_hash = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, content_hash, now_ms],
    )?;
    Ok(())
}

/// After a rename: the new title and file name.
pub fn set_name(
    conn: &Connection,
    id: &str,
    title: &str,
    file_name: &str,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE docs SET title = ?2, file_name = ?3, updated_at = ?4 WHERE id = ?1",
        params![id, title, file_name, now_ms],
    )?;
    Ok(())
}

pub fn set_deleted(
    conn: &Connection,
    id: &str,
    deleted_at: Option<i64>,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE docs SET deleted_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, deleted_at, now_ms],
    )?;
    Ok(())
}

/// Puts the title and the text of a doc in the search index, replacing what was there.
pub fn index_put(conn: &Connection, id: &str, title: &str, body: &str) -> rusqlite::Result<()> {
    index_remove(conn, id)?;
    conn.execute(
        "INSERT INTO docs_fts (rowid, title, body) SELECT rowid, ?2, ?3 FROM docs WHERE id = ?1",
        params![id, title, body],
    )?;
    Ok(())
}

/// Changes only the title in the index (a rename); nothing happens if the doc is not indexed yet.
pub fn index_title(conn: &Connection, id: &str, title: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE docs_fts SET title = ?2 WHERE rowid = (SELECT rowid FROM docs WHERE id = ?1)",
        params![id, title],
    )?;
    Ok(())
}

pub fn index_remove(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM docs_fts WHERE rowid = (SELECT rowid FROM docs WHERE id = ?1)",
        [id],
    )?;
    Ok(())
}

/// Live docs that have no entry in the search index yet.
pub fn unindexed(conn: &Connection) -> rusqlite::Result<Vec<DocRow>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE d.deleted_at IS NULL AND d.rowid NOT IN (SELECT rowid FROM docs_fts)"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// The ids of docs that were deleted before `cutoff`.
pub fn purgeable(conn: &Connection, cutoff: i64) -> rusqlite::Result<Vec<String>> {
    let mut statement =
        conn.prepare("SELECT id FROM docs WHERE deleted_at IS NOT NULL AND deleted_at < ?1")?;
    statement.query_map([cutoff], |row| row.get(0))?.collect()
}

pub fn remove(conn: &Connection, id: &str) -> rusqlite::Result<()> {
    index_remove(conn, id)?;
    conn.execute("DELETE FROM docs WHERE id = ?1", [id])?;
    Ok(())
}
