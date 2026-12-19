//! The agents that may read Pewit through the local MCP server (D-094): their names, the hash of their token and
//! the Spaces they may see. The token itself is never stored.

use rusqlite::{Connection, OptionalExtension, params};

/// One agent as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentRow {
    pub id: String,
    pub name: String,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
    pub revoked_at: Option<i64>,
    /// The Spaces it may see, by id, sorted.
    pub spaces: Vec<String>,
    /// The write tools turned on for it, by name, sorted (14D).
    pub tools: Vec<String>,
}

fn spaces_of(conn: &Connection, agent_id: &str) -> rusqlite::Result<Vec<String>> {
    let mut statement =
        conn.prepare("SELECT space_id FROM agent_spaces WHERE agent_id = ?1 ORDER BY space_id")?;
    let rows = statement.query_map([agent_id], |row| row.get(0))?;
    rows.collect()
}

fn row(
    conn: &Connection,
    found: (String, String, i64, Option<i64>, Option<i64>),
) -> rusqlite::Result<AgentRow> {
    let (id, name, created_at, last_used_at, revoked_at) = found;
    let spaces = spaces_of(conn, &id)?;
    let tools = super::agent_activity::tools_of(conn, &id)?;
    Ok(AgentRow {
        id,
        name,
        created_at,
        last_used_at,
        revoked_at,
        spaces,
        tools,
    })
}

const COLUMNS: &str = "id, name, created_at, last_used_at, revoked_at";

type Raw = (String, String, i64, Option<i64>, Option<i64>);

fn raw(found: &rusqlite::Row<'_>) -> rusqlite::Result<Raw> {
    Ok((
        found.get(0)?,
        found.get(1)?,
        found.get(2)?,
        found.get(3)?,
        found.get(4)?,
    ))
}

/// Every agent, revoked ones too, the oldest first.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<AgentRow>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM agents ORDER BY created_at, id"
    ))?;
    let found: Vec<Raw> = statement
        .query_map([], raw)?
        .collect::<rusqlite::Result<_>>()?;
    found.into_iter().map(|item| row(conn, item)).collect()
}

pub fn get(conn: &Connection, id: &str) -> rusqlite::Result<Option<AgentRow>> {
    let found = conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM agents WHERE id = ?1"),
            [id],
            raw,
        )
        .optional()?;
    found.map(|item| row(conn, item)).transpose()
}

/// The agent whose token has this hash, revoked or not.
pub fn by_token_hash(conn: &Connection, hash: &str) -> rusqlite::Result<Option<AgentRow>> {
    let found = conn
        .query_row(
            &format!("SELECT {COLUMNS} FROM agents WHERE token_hash = ?1"),
            [hash],
            raw,
        )
        .optional()?;
    found.map(|item| row(conn, item)).transpose()
}

pub fn insert(
    conn: &Connection,
    id: &str,
    name: &str,
    token_hash: &str,
    now_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO agents (id, name, token_hash, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, name, token_hash, now_ms],
    )?;
    Ok(())
}

/// Replaces the agent's Spaces.
pub fn set_spaces(conn: &Connection, id: &str, spaces: &[String]) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM agent_spaces WHERE agent_id = ?1", [id])?;
    let mut statement =
        conn.prepare("INSERT OR IGNORE INTO agent_spaces (agent_id, space_id) VALUES (?1, ?2)")?;
    for space in spaces {
        statement.execute(params![id, space])?;
    }
    Ok(())
}

/// Marks the agent revoked (once: a second revoke keeps the first time). Returns the rows changed.
pub fn revoke(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE agents SET revoked_at = ?2 WHERE id = ?1 AND revoked_at IS NULL",
        params![id, now_ms],
    )
}

/// Removes a revoked agent for good (its Spaces go with it).
pub fn delete_revoked(conn: &Connection, id: &str) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM agents WHERE id = ?1 AND revoked_at IS NOT NULL",
        [id],
    )
}

pub fn touch(conn: &Connection, id: &str, now_ms: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE agents SET last_used_at = ?2 WHERE id = ?1",
        params![id, now_ms],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::db;

    fn space(conn: &Connection, id: &str) {
        conn.execute(
            "INSERT INTO spaces (id, name, color, position, created_at, updated_at) VALUES (?1, ?1, 'sage', 1, 0, 0)",
            [id],
        )
        .unwrap();
    }

    #[test]
    fn an_agent_is_kept_with_its_spaces_and_found_by_the_hash_of_its_token() {
        let conn = db::open_in_memory().unwrap();
        space(&conn, "s1");
        space(&conn, "s2");
        insert(&conn, "a1", "APX", "h1", 10).unwrap();
        set_spaces(&conn, "a1", &["s2".into(), "s1".into(), "s1".into()]).unwrap();

        let found = by_token_hash(&conn, "h1").unwrap().unwrap();
        assert_eq!(found.name, "APX");
        assert_eq!(found.spaces, vec!["s1".to_string(), "s2".to_string()]);
        assert_eq!(by_token_hash(&conn, "nope").unwrap(), None);

        touch(&conn, "a1", 20).unwrap();
        assert_eq!(get(&conn, "a1").unwrap().unwrap().last_used_at, Some(20));
    }

    #[test]
    fn a_revoked_agent_keeps_its_first_revoke_time_and_only_then_can_be_deleted() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, "a1", "APX", "h1", 10).unwrap();
        assert_eq!(delete_revoked(&conn, "a1").unwrap(), 0);
        assert_eq!(revoke(&conn, "a1", 30).unwrap(), 1);
        assert_eq!(revoke(&conn, "a1", 40).unwrap(), 0);
        assert_eq!(get(&conn, "a1").unwrap().unwrap().revoked_at, Some(30));
        assert_eq!(delete_revoked(&conn, "a1").unwrap(), 1);
        assert_eq!(list(&conn).unwrap(), vec![]);
    }

    #[test]
    fn deleting_a_space_takes_it_out_of_every_scope() {
        let conn = db::open_in_memory().unwrap();
        space(&conn, "s1");
        insert(&conn, "a1", "APX", "h1", 10).unwrap();
        set_spaces(&conn, "a1", &["s1".into()]).unwrap();
        conn.execute("DELETE FROM spaces WHERE id = 's1'", [])
            .unwrap();
        assert!(get(&conn, "a1").unwrap().unwrap().spaces.is_empty());
    }

    #[test]
    fn two_agents_cannot_share_a_token_hash() {
        let conn = db::open_in_memory().unwrap();
        insert(&conn, "a1", "APX", "h1", 10).unwrap();
        assert!(insert(&conn, "a2", "Other", "h1", 10).is_err());
    }
}
