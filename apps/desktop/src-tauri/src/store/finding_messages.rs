//! SQL for what was written about a finding (D-179). No rules here (those are in `domain/findings/talk.rs` and
//! `services/finding_talk.rs`).

use std::collections::HashMap;

use rusqlite::{Connection, Row, params};

use crate::domain::findings::talk::{MAX_MESSAGES, Message, MessageKind, Sender};

const COLUMNS: &str = "m.finding_id, m.id, m.sender, m.kind, m.name, m.text, m.round, m.at";

fn from_row(row: &Row<'_>) -> rusqlite::Result<(String, Message)> {
    let unknown = |index: usize| {
        rusqlite::Error::FromSqlConversionFailure(
            index,
            rusqlite::types::Type::Text,
            "unknown message".into(),
        )
    };
    Ok((
        row.get(0)?,
        Message {
            id: row.get(1)?,
            from: Sender::parse(&row.get::<_, String>(2)?).ok_or_else(|| unknown(2))?,
            kind: MessageKind::parse(&row.get::<_, String>(3)?).ok_or_else(|| unknown(3))?,
            by: row.get(4)?,
            text: row.get(5)?,
            round: row.get(6)?,
            at: row.get(7)?,
        },
    ))
}

/// The messages of one finding, in the order they arrived.
pub fn of(conn: &Connection, finding_id: &str) -> rusqlite::Result<Vec<Message>> {
    let mut statement = conn.prepare_cached(&format!(
        "SELECT {COLUMNS} FROM finding_messages m WHERE m.finding_id = ?1 ORDER BY m.position"
    ))?;
    statement
        .query_map([finding_id], |row| Ok(from_row(row)?.1))?
        .collect()
}

/// The messages of all live findings of a Space, or of all Spaces, by finding.
pub fn by_finding(
    conn: &Connection,
    space_id: Option<&str>,
) -> rusqlite::Result<HashMap<String, Vec<Message>>> {
    let mut statement = conn.prepare(&format!(
        "SELECT {COLUMNS} FROM finding_messages m JOIN findings f ON f.id = m.finding_id
          WHERE f.deleted_at IS NULL AND (?1 IS NULL OR f.space_id = ?1)
          ORDER BY m.finding_id, m.position"
    ))?;
    let mut found: HashMap<String, Vec<Message>> = HashMap::new();
    for row in statement.query_map([space_id], from_row)? {
        let (finding_id, message) = row?;
        found.entry(finding_id).or_default().push(message);
    }
    Ok(found)
}

/// Adds a message after the others. When there are too many the oldest of developers go first, so nobody with a link can push out
/// what the person wrote. False when it is there already.
pub fn add(conn: &Connection, finding_id: &str, message: &Message) -> rusqlite::Result<bool> {
    let added = conn.execute(
        "INSERT INTO finding_messages (finding_id, id, position, sender, kind, name, text, round, at)
         VALUES (?1, ?2, (SELECT coalesce(max(position), 0) + 1 FROM finding_messages WHERE finding_id = ?1),
                 ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT (finding_id, id) DO NOTHING",
        params![
            finding_id,
            message.id,
            message.from.as_str(),
            message.kind.as_str(),
            message.by,
            message.text,
            message.round,
            message.at
        ],
    )? > 0;
    if added {
        conn.execute(
            "DELETE FROM finding_messages WHERE finding_id = ?1 AND position IN
                 (SELECT position FROM finding_messages WHERE finding_id = ?1 AND id <> ?3
                   ORDER BY sender = 'tester', position
                   LIMIT max(0, (SELECT count(*) FROM finding_messages WHERE finding_id = ?1) - ?2))",
            params![finding_id, MAX_MESSAGES, message.id],
        )?;
    }
    Ok(added)
}

/// An agent wrote this one, and it did not leave yet.
pub fn set_unsent(conn: &Connection, finding_id: &str, id: &str) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE finding_messages SET unsent = 1 WHERE finding_id = ?1 AND id = ?2",
        params![finding_id, id],
    )?;
    Ok(())
}

/// Replies that are in a list from now on, by what readers see of them: no id of a reply leaves Pewit, so none is there.
pub fn set_leaving(
    conn: &Connection,
    finding_id: &str,
    (at, text): (i64, &str),
) -> rusqlite::Result<()> {
    conn.prepare_cached(
        "UPDATE finding_messages SET unsent = 0
          WHERE finding_id = ?1 AND unsent = 1 AND at = ?2 AND text = ?3",
    )?
    .execute(params![finding_id, at, text])?;
    Ok(())
}

/// Nobody knows any more what left: nothing can be taken back.
pub fn set_all_left(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE finding_messages SET unsent = 0 WHERE unsent = 1",
        [],
    )?;
    Ok(())
}

/// Takes back a reply that did not leave yet. False when it left, or is not there.
pub fn remove_unsent(conn: &Connection, finding_id: &str, id: &str) -> rusqlite::Result<bool> {
    let removed = conn.execute(
        "DELETE FROM finding_messages WHERE finding_id = ?1 AND id = ?2 AND unsent = 1",
        params![finding_id, id],
    )?;
    Ok(removed > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn many_texts_of_developers_never_push_out_what_the_person_wrote() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE finding_messages (finding_id, id, position, sender, kind, name, text, round, at,
                                            PRIMARY KEY (finding_id, id))",
        )
        .unwrap();
        let say = |from: Sender, id: &str| {
            let kind = match from {
                Sender::Developer => MessageKind::Question,
                Sender::Tester => MessageKind::Reply,
            };
            let message = Message {
                id: id.into(),
                from,
                kind,
                by: String::new(),
                text: "x".into(),
                round: 1,
                at: 0,
            };
            assert!(add(&conn, "f", &message).unwrap());
        };
        say(Sender::Developer, "first");
        say(Sender::Tester, "reply");
        for index in 0..60 {
            say(Sender::Developer, &index.to_string());
        }
        let kept: Vec<String> = of(&conn, "f")
            .unwrap()
            .into_iter()
            .map(|one| one.id)
            .collect();
        assert_eq!(kept.len(), MAX_MESSAGES as usize);
        assert_eq!(
            (
                kept.first().unwrap().as_str(),
                kept.last().unwrap().as_str()
            ),
            ("reply", "59")
        );
    }
}
