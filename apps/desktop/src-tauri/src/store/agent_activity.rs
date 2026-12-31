//! What agents may change and what they changed (Phase 14D, D-096): the write tools turned on per agent, and the
//! activity log that Settings shows with Undo.

use rusqlite::{Connection, OptionalExtension, params};

/// One change an agent made, as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActivityRow {
    pub id: String,
    pub agent_id: String,
    /// The agent's name now (joined from `agents`), for the log.
    pub agent_name: String,
    pub tool: String,
    /// `todo`, `note`, `reminder`, `doc`, `share` or `finding`.
    pub item_kind: String,
    pub item_id: String,
    /// A short line saying what was changed (a title), shown in the log.
    pub summary: String,
    /// The answer the agent got, as JSON text, for a retry with the same key.
    pub result: String,
    pub idempotency_key: String,
    pub created_at: i64,
    pub undone_at: Option<i64>,
    /// A reply to a developer that left, so Undo cannot take it back. Read only.
    pub sent: bool,
}

/// The write tools turned on for an agent, by name, sorted.
pub fn tools_of(conn: &Connection, agent_id: &str) -> rusqlite::Result<Vec<String>> {
    let mut statement =
        conn.prepare("SELECT tool FROM agent_tools WHERE agent_id = ?1 ORDER BY tool")?;
    let rows = statement.query_map([agent_id], |row| row.get(0))?;
    rows.collect()
}

/// Replaces the write tools turned on for an agent.
pub fn set_tools(conn: &Connection, agent_id: &str, tools: &[&str]) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM agent_tools WHERE agent_id = ?1", [agent_id])?;
    // Only a repeat is skipped; an unknown tool still fails the table's CHECK.
    let mut statement = conn.prepare(
        "INSERT INTO agent_tools (agent_id, tool) VALUES (?1, ?2) ON CONFLICT DO NOTHING",
    )?;
    for tool in tools {
        statement.execute(params![agent_id, tool])?;
    }
    Ok(())
}

pub fn has_tool(conn: &Connection, agent_id: &str, tool: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM agent_tools WHERE agent_id = ?1 AND tool = ?2)",
        params![agent_id, tool],
        |row| row.get(0),
    )
}

const SELECT: &str = "SELECT a.id, a.agent_id, g.name, a.tool, a.item_kind, a.item_id, a.summary, a.result, \
     a.idempotency_key, a.created_at, a.undone_at, \
     a.tool = 'finding_reply' AND NOT EXISTS (SELECT 1 FROM finding_messages m WHERE m.finding_id = a.item_id \
       AND m.id = json_extract(a.result, '$.message_id') AND m.unsent = 1) FROM agent_activity a JOIN agents g ON g.id = a.agent_id";

fn row(found: &rusqlite::Row<'_>) -> rusqlite::Result<ActivityRow> {
    Ok(ActivityRow {
        id: found.get(0)?,
        agent_id: found.get(1)?,
        agent_name: found.get(2)?,
        tool: found.get(3)?,
        item_kind: found.get(4)?,
        item_id: found.get(5)?,
        summary: found.get(6)?,
        result: found.get(7)?,
        idempotency_key: found.get(8)?,
        created_at: found.get(9)?,
        undone_at: found.get(10)?,
        sent: found.get(11)?,
    })
}

/// Adds an entry. `agent_name` is not stored (it is read from the agent).
pub fn insert(conn: &Connection, entry: &ActivityRow) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO agent_activity (id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key, \
         created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            entry.id,
            entry.agent_id,
            entry.tool,
            entry.item_kind,
            entry.item_id,
            entry.summary,
            entry.result,
            entry.idempotency_key,
            entry.created_at,
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<ActivityRow>> {
    conn.query_row(&format!("{SELECT} WHERE a.id = ?1"), [id], row)
        .optional()
}

/// The entry an agent made with this idempotency key, if any.
pub fn by_key(
    conn: &Connection,
    agent_id: &str,
    key: &str,
) -> rusqlite::Result<Option<ActivityRow>> {
    conn.query_row(
        &format!("{SELECT} WHERE a.agent_id = ?1 AND a.idempotency_key = ?2"),
        params![agent_id, key],
        row,
    )
    .optional()
}

/// The entry an agent made with this tool for this item (the newest, if several).
pub fn by_item(
    conn: &Connection,
    agent_id: &str,
    tool: &str,
    item_id: &str,
) -> rusqlite::Result<Option<ActivityRow>> {
    conn.query_row(
        &format!(
            "{SELECT} WHERE a.agent_id = ?1 AND a.tool = ?2 AND a.item_id = ?3 ORDER BY a.created_at DESC LIMIT 1"
        ),
        params![agent_id, tool, item_id],
        row,
    )
    .optional()
}

/// The newest entries of every agent, at most `limit`.
pub fn list(conn: &Connection, limit: usize) -> rusqlite::Result<Vec<ActivityRow>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} ORDER BY a.created_at DESC, a.id DESC LIMIT ?1"
    ))?;
    let rows = statement.query_map([i64::try_from(limit).unwrap_or(i64::MAX)], row)?;
    rows.collect()
}

/// Every entry about a note.
pub fn of_note(conn: &Connection, note_id: &str) -> rusqlite::Result<Vec<ActivityRow>> {
    let mut statement = conn.prepare(&format!(
        "{SELECT} WHERE a.item_kind = 'note' AND a.item_id = ?1"
    ))?;
    let rows = statement.query_map([note_id], row)?;
    rows.collect()
}

/// Puts other words in the summary and the answer of an entry: a secret was in them.
pub fn rewrite(conn: &Connection, entry: &ActivityRow) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE agent_activity SET summary = ?2, result = ?3 WHERE id = ?1",
        params![entry.id, entry.summary, entry.result],
    )?;
    Ok(())
}

/// How many changes the agent made from `since_ms` on.
pub fn count_since(conn: &Connection, agent_id: &str, since_ms: i64) -> rusqlite::Result<i64> {
    conn.query_row(
        "SELECT COUNT(*) FROM agent_activity WHERE agent_id = ?1 AND created_at >= ?2",
        params![agent_id, since_ms],
        |row| row.get(0),
    )
}

/// How often the agent used one tool after `since_ms`, and when that was the first time.
pub fn uses_since(
    conn: &Connection,
    agent_id: &str,
    tool: &str,
    since_ms: i64,
) -> rusqlite::Result<(u32, Option<i64>)> {
    conn.query_row(
        "SELECT COUNT(*), MIN(created_at) FROM agent_activity WHERE agent_id = ?1 AND tool = ?2 AND created_at > ?3",
        params![agent_id, tool, since_ms],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
}

/// Marks an entry undone (once: a second time keeps the first). Returns the rows changed.
pub fn set_undone(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE agent_activity SET undone_at = ?2 WHERE id = ?1 AND undone_at IS NULL",
        params![id, now_ms],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::{agents, db};

    fn entry(id: &str, key: &str, at: i64) -> ActivityRow {
        ActivityRow {
            id: id.into(),
            agent_id: "a1".into(),
            agent_name: String::new(),
            tool: "todo_add".into(),
            item_kind: "todo".into(),
            item_id: "t1".into(),
            summary: "Call the vendor".into(),
            result: "{}".into(),
            idempotency_key: key.into(),
            created_at: at,
            undone_at: None,
            sent: false,
        }
    }

    #[test]
    fn tools_are_off_until_turned_on_and_only_known_ones_are_kept() {
        let conn = db::open_in_memory().unwrap();
        agents::insert(&conn, "a1", "APX", "h1", 10).unwrap();
        assert!(!has_tool(&conn, "a1", "todo_add").unwrap());
        set_tools(&conn, "a1", &["note_add", "todo_add", "todo_add"]).unwrap();
        assert_eq!(tools_of(&conn, "a1").unwrap(), vec!["note_add", "todo_add"]);
        assert!(has_tool(&conn, "a1", "todo_add").unwrap());
        assert!(set_tools(&conn, "a1", &["delete_everything"]).is_err());
        set_tools(&conn, "a1", &[]).unwrap();
        assert!(tools_of(&conn, "a1").unwrap().is_empty());
    }

    #[test]
    fn the_log_is_newest_first_found_by_key_and_undone_once() {
        let conn = db::open_in_memory().unwrap();
        agents::insert(&conn, "a1", "APX", "h1", 10).unwrap();
        insert(&conn, &entry("e1", "k1", 100)).unwrap();
        insert(&conn, &entry("e2", "k2", 200)).unwrap();
        // One key, one change.
        assert!(insert(&conn, &entry("e3", "k1", 300)).is_err());

        let listed = list(&conn, 10).unwrap();
        assert_eq!(listed[0].id, "e2");
        assert_eq!(listed[1].agent_name, "APX");
        assert_eq!(list(&conn, 1).unwrap().len(), 1);
        assert_eq!(by_key(&conn, "a1", "k2").unwrap().unwrap().id, "e2");
        assert_eq!(by_key(&conn, "a1", "nope").unwrap(), None);
        assert_eq!(count_since(&conn, "a1", 150).unwrap(), 1);

        assert_eq!(set_undone(&conn, "e1", 500).unwrap(), 1);
        assert_eq!(set_undone(&conn, "e1", 600).unwrap(), 0);
        assert_eq!(get(&conn, "e1").unwrap().unwrap().undone_at, Some(500));
    }

    #[test]
    fn removing_an_agent_removes_its_tools_and_log() {
        let conn = db::open_in_memory().unwrap();
        agents::insert(&conn, "a1", "APX", "h1", 10).unwrap();
        set_tools(&conn, "a1", &["todo_add"]).unwrap();
        insert(&conn, &entry("e1", "k1", 100)).unwrap();
        conn.execute("DELETE FROM agents WHERE id = 'a1'", [])
            .unwrap();
        assert!(list(&conn, 10).unwrap().is_empty());
        assert!(tools_of(&conn, "a1").unwrap().is_empty());
    }
}
