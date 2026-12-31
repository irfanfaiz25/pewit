//! SQL for reminders. No rules here (those are in `domain` and `services`); only rows.
//!
//! A reminder about a todo, note or doc is only *visible* while its target is: a deleted target
//! (or a todo that is done) silences its reminder, and bringing the target back brings it back.

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::model::{ReminderTarget, RepeatKind, TargetKind};

/// A reminder as stored, before the service works out when it is due.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stored {
    pub id: String,
    pub target: Option<ReminderTarget>,
    /// The title the reminder owns; empty when it is linked.
    pub own_title: String,
    /// What to show: the own title, or the title of the target.
    pub title: String,
    pub space_id: Option<String>,
    pub date: String,
    pub time: String,
    pub repeat: RepeatKind,
    pub repeat_days: u8,
    pub snoozed_until: Option<i64>,
    pub notified_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
}

/// The reminder, with the title and Space of its target.
macro_rules! select {
    () => {
        "SELECT r.id, r.target_kind, r.target_id, r.title,
        COALESCE(t.title, n.title, d.title, r.title),
        COALESCE(t.space_id, n.space_id, d.space_id),
        r.fire_date, r.fire_time, r.repeat, r.repeat_days,
        r.snoozed_until, r.notified_at, r.created_at, r.updated_at
    FROM reminders r
    LEFT JOIN todos t ON r.target_kind = 'todo' AND t.id = r.target_id
        AND t.deleted_at IS NULL AND t.done_at IS NULL
    LEFT JOIN notes n ON r.target_kind = 'note' AND n.id = r.target_id AND n.deleted_at IS NULL
    LEFT JOIN docs d ON r.target_kind = 'doc' AND d.id = r.target_id AND d.deleted_at IS NULL"
    };
}

/// Only the rows whose target is visible.
const SELECT: &str = concat!(
    select!(),
    " WHERE (r.target_kind IS NULL OR t.id IS NOT NULL OR n.id IS NOT NULL OR d.id IS NOT NULL)"
);

fn from_row(row: &Row<'_>) -> rusqlite::Result<Stored> {
    let kind: Option<String> = row.get(1)?;
    let target_id: Option<String> = row.get(2)?;
    let target = match (kind.as_deref().and_then(TargetKind::parse), target_id) {
        (Some(kind), Some(id)) => Some(ReminderTarget { kind, id }),
        _ => None,
    };
    let repeat: String = row.get(8)?;
    Ok(Stored {
        id: row.get(0)?,
        target,
        own_title: row.get(3)?,
        title: row.get(4)?,
        space_id: row.get(5)?,
        date: row.get(6)?,
        time: row.get(7)?,
        repeat: RepeatKind::parse(&repeat).unwrap_or(RepeatKind::None),
        repeat_days: row.get(9)?,
        snoozed_until: row.get(10)?,
        notified_at: row.get(11)?,
        created_at: row.get(12)?,
        updated_at: row.get(13)?,
    })
}

pub fn insert(conn: &Connection, reminder: &Stored) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO reminders (id, target_kind, target_id, title, fire_date, fire_time, repeat,
                                repeat_days, snoozed_until, notified_at, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        params![
            reminder.id,
            reminder.target.as_ref().map(|target| target.kind.as_str()),
            reminder.target.as_ref().map(|target| target.id.as_str()),
            reminder.own_title,
            reminder.date,
            reminder.time,
            reminder.repeat.as_str(),
            reminder.repeat_days,
            reminder.snoozed_until,
            reminder.notified_at,
            reminder.created_at,
            reminder.updated_at,
        ],
    )?;
    Ok(())
}

/// An open reminder (not done, not deleted) whose target, if any, is visible.
pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<Stored>> {
    conn.query_row(
        &format!("{SELECT} AND r.id = ?1 AND r.deleted_at IS NULL AND r.done_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// A reminder that was deleted and can still be restored.
pub fn get_deleted(conn: &Connection, id: &str) -> rusqlite::Result<Option<Stored>> {
    conn.query_row(
        &format!("{SELECT} AND r.id = ?1 AND r.deleted_at IS NOT NULL AND r.done_at IS NULL"),
        [id],
        from_row,
    )
    .optional()
}

/// A reminder that is not deleted, and whether it is done, also while its target is not visible: for Undo, which may put
/// back a reminder that stays silent until its target is back.
pub fn get_with_done(conn: &Connection, id: &str) -> rusqlite::Result<Option<(Stored, bool)>> {
    let Some(stored) = conn
        .query_row(
            concat!(select!(), " WHERE r.id = ?1 AND r.deleted_at IS NULL"),
            [id],
            from_row,
        )
        .optional()?
    else {
        return Ok(None);
    };
    let done = conn.query_row(
        "SELECT done_at IS NOT NULL FROM reminders WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    Ok(Some((stored, done)))
}

/// Every open reminder. Reminders are few, so the service sorts them by their due instant.
pub fn list_open(conn: &Connection) -> rusqlite::Result<Vec<Stored>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} AND r.deleted_at IS NULL AND r.done_at IS NULL ORDER BY r.created_at, r.id"
    ))?;
    statement.query_map([], from_row)?.collect()
}

/// Whether a todo (not done), note or doc exists and is not deleted.
pub fn target_exists(conn: &Connection, target: &ReminderTarget) -> rusqlite::Result<bool> {
    let sql = match target.kind {
        TargetKind::Todo => {
            "SELECT 1 FROM todos WHERE id = ?1 AND deleted_at IS NULL AND done_at IS NULL"
        }
        TargetKind::Note => "SELECT 1 FROM notes WHERE id = ?1 AND deleted_at IS NULL",
        TargetKind::Doc => "SELECT 1 FROM docs WHERE id = ?1 AND deleted_at IS NULL",
    };
    conn.query_row(sql, [&target.id], |_| Ok(()))
        .optional()
        .map(|found| found.is_some())
}

/// The id of the open reminder about this target, if there is one other than `except`.
pub fn open_for_target(
    conn: &Connection,
    target: &ReminderTarget,
    except: Option<&str>,
) -> rusqlite::Result<Option<String>> {
    conn.query_row(
        "SELECT id FROM reminders
         WHERE target_kind = ?1 AND target_id = ?2 AND done_at IS NULL AND deleted_at IS NULL
           AND (?3 IS NULL OR id <> ?3)",
        params![target.kind.as_str(), target.id, except],
        |row| row.get(0),
    )
    .optional()
}

/// Saves what the user can change and the state that goes with it.
pub fn update(conn: &Connection, reminder: &Stored) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE reminders SET title = ?2, fire_date = ?3, fire_time = ?4, repeat = ?5,
                repeat_days = ?6, snoozed_until = ?7, notified_at = ?8, updated_at = ?9
         WHERE id = ?1",
        params![
            reminder.id,
            reminder.own_title,
            reminder.date,
            reminder.time,
            reminder.repeat.as_str(),
            reminder.repeat_days,
            reminder.snoozed_until,
            reminder.notified_at,
            reminder.updated_at,
        ],
    )?;
    Ok(())
}

pub fn set_done(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE reminders SET done_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms],
    )?;
    Ok(())
}

/// Opens a done reminder again.
pub fn set_open(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE reminders SET done_at = NULL, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms],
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
        "UPDATE reminders SET deleted_at = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, deleted_at, now_ms],
    )?;
    Ok(())
}
