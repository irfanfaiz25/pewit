//! SQL for what a link of findings shows and for the pictures the service holds for it (D-157, D-162). No rules here (those
//! are in `services/share_findings.rs`).

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, Row, params};

use super::finding_messages as messages;
use super::shares::{ShareRow, mark_mode};
use crate::domain::findings::talk::Sender;
use crate::domain::share_findings::SharedFinding;

/// One entry of the list a link shows, or will show as soon as it is sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Published {
    pub finding_id: String,
    pub item: SharedFinding,
    /// What its pictures were made from, in their order.
    pub pictures: Vec<PublishedPicture>,
}

impl Published {
    /// The name its picture `id` has at the service, when the list shows it.
    pub fn file_of(&self, id: &str) -> Option<&str> {
        self.pictures
            .iter()
            .find(|picture| picture.id == id)
            .and_then(|picture| picture.file.as_deref())
    }

    /// This entry without the pictures whose file `goes`, and without the recordings that lose a piece.
    pub fn without(mut self, goes: impl Fn(&str) -> bool) -> Self {
        let kept = self
            .item
            .pictures()
            .filter(|picture| !goes(&picture.file))
            .cloned()
            .map(|mut picture| {
                picture.video = picture
                    .video
                    .filter(|video| !video.parts.iter().any(|part| goes(part)));
                picture
            })
            .collect();
        self.item = self.item.with_pictures(kept);
        for picture in &mut self.pictures {
            picture.file = picture.file.take().filter(|file| !goes(file));
        }
        self
    }
}

/// Where a picture of the list comes from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublishedPicture {
    /// The picture of the finding (`PictureRow::id`).
    pub id: String,
    /// The drawn copy it was made with.
    pub source: String,
    /// What it hides (`marks::covers_text`).
    pub covers: String,
    /// Its name at the service; none when the copy could not be read, and the list does not have it.
    pub file: Option<String>,
}

/// A picture, or a piece of a recording, that the service may hold.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileRow {
    pub file_id: String,
    pub finding_id: String,
    /// The file here it was made from, or a piece of one (`recording::part_source`).
    pub source: String,
    /// When it was last known to have arrived.
    pub sent_at: Option<i64>,
}

fn published_row(row: &Row<'_>) -> rusqlite::Result<Published> {
    let item: String = row.get(1)?;
    Ok(Published {
        finding_id: row.get(0)?,
        item: serde_json::from_str(&item).map_err(|error| {
            rusqlite::Error::FromSqlConversionFailure(
                1,
                rusqlite::types::Type::Text,
                Box::new(error),
            )
        })?,
        pictures: Vec::new(),
    })
}

/// The pictures of what a link shows, by finding.
fn published_pictures(
    conn: &Connection,
    share_id: &str,
) -> rusqlite::Result<HashMap<String, Vec<PublishedPicture>>> {
    let mut statement = conn.prepare_cached(
        "SELECT finding_id, picture_id, source, covers, file_id FROM share_pictures
          WHERE share_id = ?1 ORDER BY finding_id, position",
    )?;
    let mut found: HashMap<String, Vec<PublishedPicture>> = HashMap::new();
    for row in statement.query_map([share_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            PublishedPicture {
                id: row.get(1)?,
                source: row.get(2)?,
                covers: row.get(3)?,
                file: row.get(4)?,
            },
        ))
    })? {
        let (finding, picture) = row?;
        found.entry(finding).or_default().push(picture);
    }
    Ok(found)
}

/// The list of a link, the oldest finding first: a new one goes to the end, so the numbers on the page stay.
pub fn published(conn: &Connection, share_id: &str) -> rusqlite::Result<Vec<Published>> {
    let mut pictures = published_pictures(conn, share_id)?;
    let mut statement =
        conn.prepare("SELECT finding_id, item FROM share_findings WHERE share_id = ?1")?;
    let mut list: Vec<Published> = statement
        .query_map([share_id], published_row)?
        .collect::<rusqlite::Result<_>>()?;
    for one in &mut list {
        one.pictures = pictures.remove(&one.finding_id).unwrap_or_default();
    }
    list.sort_by(|a, b| (a.item.found_at, &a.finding_id).cmp(&(b.item.found_at, &b.finding_id)));
    Ok(list)
}

/// What a live link shows of one finding.
pub struct Showing {
    pub share_id: String,
    /// The link waits for the person (`ShareRow::is_held`).
    pub held: bool,
    pub shown: Published,
}

/// The live links that show a finding, and what they show of it.
pub fn of_finding(
    conn: &Connection,
    finding_id: &str,
    now_ms: i64,
) -> rusqlite::Result<Vec<Showing>> {
    let mut statement = conn.prepare(
        "SELECT f.finding_id, f.item, s.id, s.pending = 1 AND s.sync_issue IN ('refused', 'too_large')
           FROM share_findings f JOIN shares s ON s.id = f.share_id
          WHERE f.finding_id = ?1 AND s.state = 'active' AND s.expires_at > ?2 ORDER BY s.id",
    )?;
    let mut links: Vec<Showing> = statement
        .query_map(params![finding_id, now_ms], |row| {
            Ok(Showing {
                share_id: row.get(2)?,
                held: row.get::<_, Option<bool>>(3)?.unwrap_or(false),
                shown: published_row(row)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    for link in &mut links {
        link.shown.pictures = published_pictures(conn, &link.share_id)?
            .remove(finding_id)
            .unwrap_or_default();
    }
    Ok(links)
}

/// Replaces the list of a link. It counts as not sent until `set_list_sent`.
pub fn set_published(
    conn: &Connection,
    share_id: &str,
    title: &str,
    list: &[Published],
) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM share_findings WHERE share_id = ?1", [share_id])?;
    conn.execute("DELETE FROM share_pictures WHERE share_id = ?1", [share_id])?;
    for one in list {
        // From here on it may be on its way, so an agent's reply in it cannot be taken back (D-212).
        for message in &one.item.talk {
            if message.from == Sender::Tester {
                messages::set_leaving(conn, &one.finding_id, (message.at, &message.text))?;
            }
        }
        let item = serde_json::to_string(&one.item)
            .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
        conn.execute(
            "INSERT INTO share_findings (share_id, finding_id, item) VALUES (?1, ?2, ?3)",
            params![share_id, one.finding_id, item],
        )?;
        for (index, picture) in one.pictures.iter().enumerate() {
            conn.execute(
                "INSERT INTO share_pictures (share_id, finding_id, position, picture_id, source, covers, file_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    share_id,
                    one.finding_id,
                    index as i64 + 1,
                    picture.id,
                    picture.source,
                    picture.covers,
                    picture.file
                ],
            )?;
        }
    }
    // The answers are read again too: some may be to findings that left.
    conn.execute(
        "UPDATE shares SET title = ?2, pending = 1, answers_tag = NULL WHERE id = ?1",
        params![share_id, title],
    )?;
    Ok(())
}

/// The service has the list as it is here. A link that was being prepared is live from now on. False when the link was
/// taken back meanwhile.
pub fn set_list_sent(
    conn: &Connection,
    share_id: &str,
    now_ms: i64,
    expires_at: Option<i64>,
) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET state = 'active', pending = 0, sync_issue = NULL, updated_at = ?2,
                expires_at = coalesce(?3, expires_at)
          WHERE id = ?1 AND state IN ('preparing', 'active')",
        params![share_id, now_ms, expires_at],
    )?;
    Ok(changed > 0)
}

/// The database was put back to an older one. The service may have newer lists since, and has deleted pictures that these name,
/// so no link of findings is touched until the person updates it. Then every picture is sent anew: until that is done the
/// list names none, so none is missing and none without a cover that was put on after the backup is shown. What an agent
/// replied may have left after the backup, so none of it can be taken back.
pub fn hold_after_restore(conn: &Connection) -> rusqlite::Result<usize> {
    const HELD: &str =
        "SELECT id FROM shares WHERE item_kind IN ('findings', 'project') AND state = 'active'";
    messages::set_all_left(conn)?;
    conn.execute(
        &format!(
            "UPDATE share_findings SET item = json_remove(item, '$.picture', '$.more') WHERE share_id IN ({HELD})"
        ),
        [],
    )?;
    conn.execute(
        &format!("DELETE FROM share_pictures WHERE share_id IN ({HELD})"),
        [],
    )?;
    conn.execute(
        &format!("UPDATE share_files SET sent_at = NULL WHERE share_id IN ({HELD})"),
        [],
    )?;
    conn.execute(
        &format!(
            "UPDATE shares SET pending = 1, sync_issue = 'refused', answers_tag = NULL WHERE id IN ({HELD})"
        ),
        [],
    )
}

/// Whether readers may answer. The service is told with the list, so that has to be sent again.
pub fn set_answers(conn: &Connection, share_id: &str, on: bool) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET mark_mode = ?2, pending = 1 WHERE id = ?1 AND state = 'active'",
        params![share_id, mark_mode(on)],
    )?;
    Ok(changed > 0)
}

/// Whether readers may write. Only the list says so.
pub fn set_writing(conn: &Connection, share_id: &str, on: bool) -> rusqlite::Result<bool> {
    let changed = conn.execute(
        "UPDATE shares SET writing = ?2, pending = 1 WHERE id = ?1 AND state = 'active'",
        params![share_id, on],
    )?;
    Ok(changed > 0)
}

/// The live links that show findings, the one that waited longest first.
pub fn live(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<ShareRow>> {
    super::shares::list_where(
        conn,
        "item_kind IN ('findings', 'project') AND state = 'active' AND expires_at > ?1 ORDER BY updated_at, id",
        [now_ms],
    )
}

pub fn files(conn: &Connection, share_id: &str) -> rusqlite::Result<Vec<FileRow>> {
    let mut statement = conn.prepare(
        "SELECT file_id, finding_id, source, sent_at FROM share_files WHERE share_id = ?1 ORDER BY file_id",
    )?;
    statement
        .query_map([share_id], |row| {
            Ok(FileRow {
                file_id: row.get(0)?,
                finding_id: row.get(1)?,
                source: row.get(2)?,
                sent_at: row.get(3)?,
            })
        })?
        .collect()
}

/// A picture is about to be sent: from now on the service may hold it.
pub fn will_send(conn: &Connection, share_id: &str, file: &FileRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO share_files (share_id, file_id, finding_id, source, sent_at) VALUES (?1, ?2, ?3, ?4, NULL)
         ON CONFLICT (share_id, file_id) DO UPDATE SET source = excluded.source, sent_at = NULL",
        params![share_id, file.file_id, file.finding_id, file.source],
    )?;
    Ok(())
}

pub fn set_file_sent(
    conn: &Connection,
    share_id: &str,
    file_id: &str,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE share_files SET sent_at = ?3 WHERE share_id = ?1 AND file_id = ?2",
        params![share_id, file_id, now_ms],
    )?;
    Ok(())
}

pub fn forget_file(conn: &Connection, share_id: &str, file_id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM share_files WHERE share_id = ?1 AND file_id = ?2",
        [share_id, file_id],
    )?;
    Ok(())
}

/// The link of an item that is live or being prepared, if there is one.
pub fn current(conn: &Connection, kind: &str, item_id: &str) -> rusqlite::Result<Option<ShareRow>> {
    Ok(super::shares::list_where(
        conn,
        "item_kind = ?1 AND item_id = ?2 AND state IN ('preparing', 'active')",
        [kind, item_id],
    )?
    .pop())
}

/// Whether a Space is not archived. False when there is none.
pub fn space_is_live(conn: &Connection, space_id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT archived_at IS NULL FROM spaces WHERE id = ?1",
        [space_id],
        |row| row.get(0),
    )
    .optional()
    .map(|live| live.unwrap_or(false))
}

/// The version of the last answer taken over, by finding.
pub fn seen_answers(
    conn: &Connection,
    share_id: &str,
) -> rusqlite::Result<HashMap<String, String>> {
    let mut statement =
        conn.prepare("SELECT finding_id, rev FROM share_answers WHERE share_id = ?1")?;
    statement
        .query_map([share_id], |row| Ok((row.get(0)?, row.get(1)?)))?
        .collect()
}

/// An answer was taken over. The list has to say so, also when the state it made is changed back before it was sent.
pub fn set_answer_seen(
    conn: &Connection,
    share_id: &str,
    finding_id: &str,
    rev: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO share_answers (share_id, finding_id, rev) VALUES (?1, ?2, ?3)
         ON CONFLICT (share_id, finding_id) DO UPDATE SET rev = excluded.rev",
        [share_id, finding_id, rev],
    )?;
    conn.execute("UPDATE shares SET pending = 1 WHERE id = ?1", [share_id])?;
    Ok(())
}

/// A link whose answers are worth asking for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asking {
    pub share_id: String,
    pub last_checked_at: Option<i64>,
}

/// The live links that take answers, show something that is not done, and whose Space is not archived. One the service
/// refused is not among them.
pub fn asking(conn: &Connection, now_ms: i64) -> rusqlite::Result<Vec<Asking>> {
    let mut statement = conn.prepare(
        "SELECT s.id, s.last_checked_at FROM shares s
          WHERE s.item_kind IN ('findings', 'project') AND s.state = 'active' AND s.expires_at > ?1
            AND s.mark_mode = 'fix' AND s.sync_issue IS NOT 'refused'
            AND EXISTS (SELECT 1 FROM share_findings f
                         WHERE f.share_id = s.id AND json_extract(f.item, '$.state') <> 'done')
            AND EXISTS (SELECT 1 FROM spaces p
                         WHERE p.archived_at IS NULL
                           AND p.id = CASE s.item_kind WHEN 'findings' THEN s.item_id
                                      ELSE (SELECT space_id FROM projects WHERE id = s.item_id) END)
          ORDER BY s.last_checked_at, s.id",
    )?;
    statement
        .query_map([now_ms], |row| {
            Ok(Asking {
                share_id: row.get(0)?,
                last_checked_at: row.get(1)?,
            })
        })?
        .collect()
}

/// The answers are asked for now, whether or not that works.
pub fn set_checked(conn: &Connection, share_id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE shares SET last_checked_at = ?2 WHERE id = ?1",
        params![share_id, now_ms],
    )?;
    Ok(())
}

pub fn answers_tag(conn: &Connection, share_id: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT answers_tag FROM shares WHERE id = ?1",
        [share_id],
        |row| row.get(0),
    )
    .optional()
    .map(Option::flatten)
}

pub fn set_answers_tag(
    conn: &Connection,
    share_id: &str,
    tag: Option<&str>,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE shares SET answers_tag = ?2 WHERE id = ?1",
        params![share_id, tag],
    )?;
    Ok(())
}
