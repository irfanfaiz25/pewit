//! SQL for findings and the names of their pictures (D-155, D-156). No rules here (those are in `services`).

use rusqlite::{Connection, OptionalExtension, Row, params};

use super::finding_messages as messages;
use crate::domain::findings::state::FindingState;
use crate::domain::findings::talk::Message;
use crate::domain::findings::{FindingKind, KEEP_DONE_PICTURES_MS};

/// A finding as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FindingRow {
    pub id: String,
    pub space_id: String,
    pub project_id: Option<String>,
    pub kind: FindingKind,
    pub title: String,
    pub expected: String,
    pub app: String,
    pub address: String,
    pub page_title: String,
    pub system: String,
    pub state: FindingState,
    pub round: u32,
    pub urgent: bool,
    pub marked_by: Option<String>,
    pub marked_at: Option<i64>,
    pub return_note: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub done_at: Option<i64>,
    pub picture: Option<PictureRow>,
    /// Read and inserted with the finding; `update` leaves them alone (`store::finding_messages`).
    pub talk: Vec<Message>,
}

/// The files of a picture, in the finding's folder. `marks` is the stored text (`domain::findings::marks`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PictureRow {
    pub original: String,
    pub shared: String,
    pub thumb: String,
    pub width: u32,
    pub height: u32,
    pub marks: String,
}

const SELECT: &str =
    "SELECT f.id, f.space_id, f.project_id, f.kind, f.title, f.expected, f.app, f.state, f.round,
        f.marked_by, f.marked_at, f.return_note, f.created_at, f.updated_at, f.done_at,
        p.original, p.shared, p.thumb, p.width, p.height, p.marks, f.address, f.page_title, f.system, f.urgent
   FROM findings f LEFT JOIN finding_pictures p ON p.finding_id = f.id AND p.role = 'found'";

fn from_row(row: &Row<'_>) -> rusqlite::Result<FindingRow> {
    let picture = match row.get::<_, Option<String>>(15)? {
        Some(original) => Some(PictureRow {
            original,
            shared: row.get(16)?,
            thumb: row.get(17)?,
            width: row.get(18)?,
            height: row.get(19)?,
            marks: row.get(20)?,
        }),
        None => None,
    };
    Ok(FindingRow {
        id: row.get(0)?,
        space_id: row.get(1)?,
        project_id: row.get(2)?,
        kind: FindingKind::parse(&row.get::<_, String>(3)?).unwrap_or_default(),
        title: row.get(4)?,
        expected: row.get(5)?,
        app: row.get(6)?,
        address: row.get(21)?,
        page_title: row.get(22)?,
        system: row.get(23)?,
        state: FindingState::parse(&row.get::<_, String>(7)?).unwrap_or(FindingState::Open),
        round: row.get(8)?,
        urgent: row.get(24)?,
        marked_by: row.get(9)?,
        marked_at: row.get(10)?,
        return_note: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
        done_at: row.get(14)?,
        picture,
        talk: Vec::new(),
    })
}

/// Adds a finding with its messages and, when it has one, its picture.
pub fn insert(conn: &Connection, finding: &FindingRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO findings (id, space_id, project_id, kind, title, expected, app, state, round, marked_by, marked_at,
                               return_note, created_at, updated_at, done_at, address, page_title, system, urgent)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)",
        params![
            finding.id,
            finding.space_id,
            finding.project_id,
            finding.kind.as_str(),
            finding.title,
            finding.expected,
            finding.app,
            finding.state.as_str(),
            finding.round,
            finding.marked_by,
            finding.marked_at,
            finding.return_note,
            finding.created_at,
            finding.updated_at,
            finding.done_at,
            finding.address,
            finding.page_title,
            finding.system,
            finding.urgent
        ],
    )?;
    if let Some(picture) = &finding.picture {
        set_picture(conn, &finding.id, picture, finding.created_at)?;
    }
    for message in &finding.talk {
        messages::add(conn, &finding.id, message)?;
    }
    Ok(())
}

pub fn set_picture(
    conn: &Connection,
    finding_id: &str,
    picture: &PictureRow,
    now: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO finding_pictures (finding_id, role, original, shared, thumb, width, height, marks, created_at)
         VALUES (?1, 'found', ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (finding_id, role) DO UPDATE SET original = excluded.original, shared = excluded.shared,
             thumb = excluded.thumb, width = excluded.width, height = excluded.height, marks = excluded.marks",
        params![
            finding_id,
            picture.original,
            picture.shared,
            picture.thumb,
            picture.width,
            picture.height,
            picture.marks,
            now
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<FindingRow>> {
    let found = conn
        .query_row(
            &format!("{SELECT} WHERE f.id = ?1 AND f.deleted_at IS NULL"),
            [id],
            from_row,
        )
        .optional()?;
    found
        .map(|row| {
            Ok(FindingRow {
                talk: messages::of(conn, id)?,
                ..row
            })
        })
        .transpose()
}

/// The live findings of one Space, or of all of them, newest first.
pub fn list(conn: &Connection, space_id: Option<&str>) -> rusqlite::Result<Vec<FindingRow>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE f.deleted_at IS NULL AND (?1 IS NULL OR f.space_id = ?1)
         ORDER BY f.created_at DESC, f.id DESC"
    ))?;
    let mut talks = messages::by_finding(conn, space_id)?;
    statement
        .query_map([space_id], from_row)?
        .map(|row| {
            let row = row?;
            Ok(FindingRow {
                talk: talks.remove(&row.id).unwrap_or_default(),
                ..row
            })
        })
        .collect()
}

/// Whether there is a live finding in a Space that is not archived.
pub fn any(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM findings f JOIN spaces s ON s.id = f.space_id
                         WHERE f.deleted_at IS NULL AND s.archived_at IS NULL)",
        [],
        |row| row.get(0),
    )
}

/// The project of the newest finding of a Space: what a new one starts with.
pub fn last_project(conn: &Connection, space_id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT project_id FROM findings WHERE space_id = ?1 AND deleted_at IS NULL
         ORDER BY created_at DESC, id DESC LIMIT 1",
        [space_id],
        |row| row.get(0),
    )
    .optional()
    .map(Option::flatten)
}

/// Writes everything but the picture, the messages and the time it was made.
pub fn update(conn: &Connection, finding: &FindingRow) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE findings SET space_id = ?2, project_id = ?3, kind = ?4, title = ?5, expected = ?6, state = ?7, round = ?8,
             marked_by = ?9, marked_at = ?10, return_note = ?11, updated_at = ?12, done_at = ?13,
             address = ?14, page_title = ?15, system = ?16, urgent = ?17
         WHERE id = ?1",
        params![
            finding.id,
            finding.space_id,
            finding.project_id,
            finding.kind.as_str(),
            finding.title,
            finding.expected,
            finding.state.as_str(),
            finding.round,
            finding.marked_by,
            finding.marked_at,
            finding.return_note,
            finding.updated_at,
            finding.done_at,
            finding.address,
            finding.page_title,
            finding.system,
            finding.urgent
        ],
    )?;
    Ok(())
}

/// Deletes (a time) or restores (`None`). Says whether there was such a finding.
pub fn set_deleted(
    conn: &Connection,
    id: &str,
    deleted_at: Option<i64>,
    now: i64,
) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE findings SET deleted_at = ?2, updated_at = ?3
         WHERE id = ?1 AND (deleted_at IS NULL) = (?2 IS NOT NULL)",
        params![id, deleted_at, now],
    )?;
    Ok(changed > 0)
}

/// Removes a draft at once: nobody wrote anything in it.
pub fn remove_draft(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "DELETE FROM findings WHERE id = ?1 AND state = 'draft'",
        [id],
    )? > 0)
}

/// Whether a finding has a row, deleted or not.
pub fn exists(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    conn.query_row("SELECT 1 FROM findings WHERE id = ?1", [id], |_| Ok(()))
        .optional()
        .map(|found| found.is_some())
}

/// Forgets the pictures of findings done long ago and returns whose they were. The words stay.
pub fn forget_done_pictures(conn: &Connection, now: i64) -> rusqlite::Result<Vec<String>> {
    let mut statement = conn.prepare(
        "DELETE FROM finding_pictures WHERE finding_id IN
             (SELECT id FROM findings WHERE state = 'done' AND done_at < ?1)
         RETURNING finding_id",
    )?;
    statement
        .query_map([now - KEEP_DONE_PICTURES_MS], |row| row.get(0))?
        .collect()
}

/// "Ready to check" is announced once per round: true the first time.
pub fn announce(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "UPDATE findings SET told_round = round WHERE id = ?1 AND told_round < round",
        [id],
    )? > 0)
}

/// The findings of a Space that wait for the person.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpaceWaits {
    pub space_id: String,
    pub space: String,
    pub count: u32,
    /// The title of the one that waits longest.
    pub title: String,
    pub since: i64,
}

// In both, SQLite takes the other columns from the row that has the minimum.

/// The Spaces with findings that are ready to check, the one that waits longest first. Not archived ones.
pub fn ready(conn: &Connection) -> rusqlite::Result<Vec<SpaceWaits>> {
    space_waits(
        conn,
        "SELECT f.space_id, s.name, COUNT(*), f.title, MIN(COALESCE(f.marked_at, f.updated_at)) AS since
           FROM findings f JOIN spaces s ON s.id = f.space_id
          WHERE f.state = 'fixed' AND f.deleted_at IS NULL AND s.archived_at IS NULL
          GROUP BY f.space_id ORDER BY since, f.space_id",
    )
}

/// As `ready`, for the findings about which a developer waits for a reply: the same rule as `talk::waits`.
pub fn waiting(conn: &Connection) -> rusqlite::Result<Vec<SpaceWaits>> {
    space_waits(
        conn,
        "SELECT f.space_id, s.name, COUNT(*), f.title, MIN(m.at) AS since
           FROM findings f JOIN spaces s ON s.id = f.space_id
           JOIN finding_messages m ON m.finding_id = f.id AND m.position =
                (SELECT MAX(position) FROM finding_messages WHERE finding_id = f.id)
          WHERE f.state = 'open' AND m.sender = 'developer' AND m.round = f.round
            AND f.deleted_at IS NULL AND s.archived_at IS NULL
          GROUP BY f.space_id ORDER BY since, f.space_id",
    )
}

fn space_waits(conn: &Connection, sql: &str) -> rusqlite::Result<Vec<SpaceWaits>> {
    conn.prepare_cached(sql)?
        .query_map([], |row| {
            Ok(SpaceWaits {
                space_id: row.get(0)?,
                space: row.get(1)?,
                count: row.get(2)?,
                title: row.get(3)?,
                since: row.get(4)?,
            })
        })?
        .collect()
}
