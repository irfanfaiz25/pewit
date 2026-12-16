//! SQL for check-in templates and check-ins, and the todo queries a check-in is built from. No
//! rules here (they are in `domain/checkin.rs` and `services/checkins.rs`).

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::checkin::{Draft, Format, Section};

/// A template as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TemplateRow {
    pub id: String,
    pub name: String,
    pub days: u8,
    pub time: String,
    pub space_ids: Vec<String>,
    pub sections: Vec<Section>,
    pub format: Format,
    pub enabled: bool,
    pub last_fired_for: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

const TEMPLATE_COLUMNS: &str = "id, name, days, time, space_ids, sections, format, enabled, last_fired_for, created_at, updated_at";

fn template_from_row(row: &Row<'_>) -> rusqlite::Result<TemplateRow> {
    let space_ids: String = row.get(4)?;
    let sections: String = row.get(5)?;
    let format: String = row.get(6)?;
    Ok(TemplateRow {
        id: row.get(0)?,
        name: row.get(1)?,
        days: row.get(2)?,
        time: row.get(3)?,
        space_ids: serde_json::from_str(&space_ids).unwrap_or_default(),
        sections: serde_json::from_str::<Vec<String>>(&sections)
            .unwrap_or_default()
            .iter()
            .filter_map(|text| Section::parse(text))
            .collect(),
        format: Format::parse(&format).unwrap_or(Format::Markdown),
        enabled: row.get(7)?,
        last_fired_for: row.get(8)?,
        created_at: row.get(9)?,
        updated_at: row.get(10)?,
    })
}

fn json_list<T: serde::Serialize>(items: &[T]) -> String {
    serde_json::to_string(items).unwrap_or_else(|_| "[]".to_owned())
}

pub fn insert_template(conn: &Connection, template: &TemplateRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO checkin_templates (id, name, days, time, space_ids, sections, format, enabled, last_fired_for, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
        params![
            template.id,
            template.name,
            template.days,
            template.time,
            json_list(&template.space_ids),
            json_list(
                &template
                    .sections
                    .iter()
                    .map(|section| section.as_str())
                    .collect::<Vec<_>>()
            ),
            template.format.as_str(),
            template.enabled,
            template.last_fired_for,
            template.created_at,
            template.updated_at,
        ],
    )?;
    Ok(())
}

pub fn update_template(conn: &Connection, template: &TemplateRow) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkin_templates SET name = ?2, days = ?3, time = ?4, space_ids = ?5, sections = ?6,
                format = ?7, enabled = ?8, last_fired_for = ?9, updated_at = ?10
         WHERE id = ?1",
        params![
            template.id,
            template.name,
            template.days,
            template.time,
            json_list(&template.space_ids),
            json_list(
                &template
                    .sections
                    .iter()
                    .map(|section| section.as_str())
                    .collect::<Vec<_>>()
            ),
            template.format.as_str(),
            template.enabled,
            template.last_fired_for,
            template.updated_at,
        ],
    )?;
    Ok(())
}

pub fn get_template(conn: &Connection, id: &str) -> rusqlite::Result<Option<TemplateRow>> {
    conn.query_row(
        &format!(
            "SELECT {TEMPLATE_COLUMNS} FROM checkin_templates WHERE id = ?1 AND deleted_at IS NULL"
        ),
        [id],
        template_from_row,
    )
    .optional()
}

pub fn list_templates(conn: &Connection) -> rusqlite::Result<Vec<TemplateRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {TEMPLATE_COLUMNS} FROM checkin_templates WHERE deleted_at IS NULL ORDER BY created_at, id"
    ))?;
    statement.query_map([], template_from_row)?.collect()
}

pub fn delete_template(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkin_templates SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms],
    )?;
    // Its pending drafts go with it; the saved ones stay as history.
    conn.execute(
        "UPDATE checkins SET deleted_at = ?2 WHERE template_id = ?1 AND status = 'pending'",
        params![id, now_ms],
    )?;
    Ok(())
}

/// A check-in as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckinRow {
    pub id: String,
    pub template_id: String,
    pub saved: bool,
    pub period_start: i64,
    pub period_end: i64,
    pub late: bool,
    pub draft: Draft,
    pub body: String,
    pub created_at: i64,
    pub saved_at: Option<i64>,
}

const CHECKIN_COLUMNS: &str =
    "id, template_id, status, period_start, period_end, late, sections, body, created_at, saved_at";

fn checkin_from_row(row: &Row<'_>) -> rusqlite::Result<CheckinRow> {
    let status: String = row.get(2)?;
    let sections: String = row.get(6)?;
    Ok(CheckinRow {
        id: row.get(0)?,
        template_id: row.get(1)?,
        saved: status == "saved",
        period_start: row.get(3)?,
        period_end: row.get(4)?,
        late: row.get(5)?,
        draft: serde_json::from_str(&sections).unwrap_or_default(),
        body: row.get(7)?,
        created_at: row.get(8)?,
        saved_at: row.get(9)?,
    })
}

pub fn insert_checkin(conn: &Connection, checkin: &CheckinRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO checkins (id, template_id, status, period_start, period_end, late, sections, body, created_at, updated_at, saved_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10)",
        params![
            checkin.id,
            checkin.template_id,
            if checkin.saved { "saved" } else { "pending" },
            checkin.period_start,
            checkin.period_end,
            checkin.late,
            serde_json::to_string(&checkin.draft).unwrap_or_else(|_| "{}".to_owned()),
            checkin.body,
            checkin.created_at,
            checkin.saved_at,
        ],
    )?;
    Ok(())
}

pub fn get_checkin(conn: &Connection, id: &str) -> rusqlite::Result<Option<CheckinRow>> {
    conn.query_row(
        &format!("SELECT {CHECKIN_COLUMNS} FROM checkins WHERE id = ?1 AND deleted_at IS NULL"),
        [id],
        checkin_from_row,
    )
    .optional()
}

/// Drafts waiting for the user, newest first.
pub fn list_pending(conn: &Connection) -> rusqlite::Result<Vec<CheckinRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {CHECKIN_COLUMNS} FROM checkins WHERE status = 'pending' AND deleted_at IS NULL
         ORDER BY created_at DESC, id"
    ))?;
    statement.query_map([], checkin_from_row)?.collect()
}

/// Saved check-ins, newest first.
pub fn list_saved(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<CheckinRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {CHECKIN_COLUMNS} FROM checkins WHERE status = 'saved' AND deleted_at IS NULL
         ORDER BY saved_at DESC, id LIMIT ?1"
    ))?;
    statement.query_map([limit], checkin_from_row)?.collect()
}

/// The end of the last saved check-in of a template.
pub fn last_saved_end(conn: &Connection, template_id: &str) -> rusqlite::Result<Option<i64>> {
    conn.query_row(
        "SELECT MAX(period_end) FROM checkins
         WHERE template_id = ?1 AND status = 'saved' AND deleted_at IS NULL",
        [template_id],
        |row| row.get(0),
    )
}

pub fn update_draft(
    conn: &Connection,
    id: &str,
    draft: &Draft,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkins SET sections = ?2, updated_at = ?3 WHERE id = ?1",
        params![
            id,
            serde_json::to_string(draft).unwrap_or_else(|_| "{}".to_owned()),
            now_ms
        ],
    )?;
    Ok(())
}

pub fn mark_saved(conn: &Connection, id: &str, body: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkins SET status = 'saved', body = ?2, saved_at = ?3, updated_at = ?3 WHERE id = ?1",
        params![id, body, now_ms],
    )?;
    Ok(())
}

pub fn soft_delete_checkin(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkins SET deleted_at = ?2, updated_at = ?2 WHERE id = ?1",
        params![id, now_ms],
    )?;
    Ok(())
}

/// Removes the pending drafts of a template (a new one replaces them).
pub fn drop_pending(conn: &Connection, template_id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE checkins SET deleted_at = ?2 WHERE template_id = ?1 AND status = 'pending' AND deleted_at IS NULL",
        params![template_id, now_ms],
    )?;
    Ok(())
}

/// A todo's title and the name of its Space.
pub type TitledTodo = (String, String);

fn in_spaces(space_ids: &[String]) -> String {
    json_list(space_ids)
}

/// Todos completed in `[start, end)`, oldest first, of the given Spaces (all when empty).
pub fn done_between(
    conn: &Connection,
    space_ids: &[String],
    start: i64,
    end: i64,
) -> rusqlite::Result<Vec<TitledTodo>> {
    let mut statement = conn.prepare(
        "SELECT t.title, s.name FROM todos t JOIN spaces s ON s.id = t.space_id
         WHERE t.deleted_at IS NULL AND t.done_at >= ?1 AND t.done_at < ?2
           AND (?3 = '[]' OR t.space_id IN (SELECT value FROM json_each(?3)))
         ORDER BY t.done_at, t.position",
    )?;
    statement
        .query_map(params![start, end, in_spaces(space_ids)], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect()
}

/// Open, not blocked todos that are up next, due today or overdue.
pub fn plan_for(
    conn: &Connection,
    space_ids: &[String],
    today: &str,
) -> rusqlite::Result<Vec<TitledTodo>> {
    let mut statement = conn.prepare(
        "SELECT t.title, s.name FROM todos t JOIN spaces s ON s.id = t.space_id
         WHERE t.deleted_at IS NULL AND t.done_at IS NULL AND t.blocked = 0
           AND (t.up_next = 1 OR (t.due_date IS NOT NULL AND t.due_date <= ?1))
           AND (?2 = '[]' OR t.space_id IN (SELECT value FROM json_each(?2)))
         ORDER BY t.up_next DESC, t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.position",
    )?;
    statement
        .query_map(params![today, in_spaces(space_ids)], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect()
}

/// Open todos marked blocked.
pub fn blocked_for(conn: &Connection, space_ids: &[String]) -> rusqlite::Result<Vec<TitledTodo>> {
    let mut statement = conn.prepare(
        "SELECT t.title, s.name FROM todos t JOIN spaces s ON s.id = t.space_id
         WHERE t.deleted_at IS NULL AND t.done_at IS NULL AND t.blocked = 1
           AND (?1 = '[]' OR t.space_id IN (SELECT value FROM json_each(?1)))
         ORDER BY t.position",
    )?;
    statement
        .query_map(params![in_spaces(space_ids)], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?
        .collect()
}
