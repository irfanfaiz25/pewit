//! SQL for the pictures of a finding, in their order (D-156, D-176). The files themselves are in `store::pictures`.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Row, params};

/// The files of a picture, in the finding's folder. `marks` is the stored text (`domain::findings::marks`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PictureRow {
    /// Stays the same when the picture is moved, drawn on or taken anew.
    pub id: String,
    pub original: String,
    pub shared: String,
    pub thumb: String,
    pub width: u32,
    pub height: u32,
    pub marks: String,
    /// Added to the finding, but not saved with it yet: a cover may still come (D-212).
    pub fresh: bool,
}

impl PictureRow {
    pub fn files(&self) -> [&str; 3] {
        [&self.original, &self.shared, &self.thumb]
    }
}

const COLUMNS: &str =
    "p.id, p.original, p.shared, p.thumb, p.width, p.height, p.marks, p.finding_id, p.fresh";

fn from_row(row: &Row<'_>) -> rusqlite::Result<PictureRow> {
    Ok(PictureRow {
        id: row.get(0)?,
        original: row.get(1)?,
        shared: row.get(2)?,
        thumb: row.get(3)?,
        width: row.get(4)?,
        height: row.get(5)?,
        marks: row.get(6)?,
        fresh: row.get(8)?,
    })
}

/// The pictures of one finding, the first one first.
pub fn of(conn: &Connection, finding_id: &str) -> rusqlite::Result<Vec<PictureRow>> {
    conn.prepare_cached(&format!(
        "SELECT {COLUMNS} FROM finding_pictures p WHERE p.finding_id = ?1 ORDER BY p.position"
    ))?
    .query_map([finding_id], from_row)?
    .collect()
}

/// The pictures of the findings of one Space, or of all, by finding.
pub fn by_finding(
    conn: &Connection,
    space_id: Option<&str>,
) -> rusqlite::Result<HashMap<String, Vec<PictureRow>>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM finding_pictures p JOIN findings f ON f.id = p.finding_id
          WHERE f.deleted_at IS NULL AND (?1 IS NULL OR f.space_id = ?1)
          ORDER BY p.finding_id, p.position"
    ))?;
    let mut found: HashMap<String, Vec<PictureRow>> = HashMap::new();
    for row in statement.query_map([space_id], |row| {
        Ok((row.get::<_, String>(7)?, from_row(row)?))
    })? {
        let (finding, picture) = row?;
        found.entry(finding).or_default().push(picture);
    }
    Ok(found)
}

/// A picture and the finding it is of, unless that is deleted.
pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<(String, PictureRow)>> {
    conn.query_row(
        &format!(
            "SELECT {COLUMNS} FROM finding_pictures p JOIN findings f ON f.id = p.finding_id
              WHERE p.id = ?1 AND f.deleted_at IS NULL"
        ),
        [id],
        |row| Ok((row.get(7)?, from_row(row)?)),
    )
    .optional()
}

/// Makes these the pictures of a finding, in this order.
pub fn set(conn: &Connection, finding_id: &str, pictures: &[PictureRow]) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM finding_pictures WHERE finding_id = ?1",
        [finding_id],
    )?;
    for (index, picture) in pictures.iter().enumerate() {
        conn.execute(
            "INSERT INTO finding_pictures (id, finding_id, position, original, shared, thumb, width, height, marks, fresh)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                picture.id,
                finding_id,
                index as i64 + 1,
                picture.original,
                picture.shared,
                picture.thumb,
                picture.width,
                picture.height,
                picture.marks,
                picture.fresh
            ],
        )?;
    }
    Ok(())
}

/// Names new drawn copies of a picture, unless it was drawn or taken anew meanwhile. Says whether it did.
pub fn set_copies(
    conn: &Connection,
    before: &PictureRow,
    shared: &str,
    thumb: &str,
) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "UPDATE finding_pictures SET shared = ?2, thumb = ?3 WHERE id = ?1 AND shared = ?4 AND marks = ?5",
        params![before.id, shared, thumb, before.shared, before.marks],
    )? > 0)
}
