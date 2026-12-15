//! Small key-value settings; the value is JSON text. (The sticky panel and panel mode still live in
//! `preferences.json` until the settings window arrives, see docs/KNOWN_ISSUES.md KI-035.)

#![cfg_attr(
    not(test),
    expect(
        dead_code,
        reason = "the settings window (Phase 7) is the first user; remove this when it lands"
    )
)]

use rusqlite::{Connection, OptionalExtension, params};

pub fn get(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |row| {
        row.get(0)
    })
    .optional()
}

pub fn set(conn: &Connection, key: &str, value: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn remove(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM settings WHERE key = ?1", [key])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::db;

    #[test]
    fn settings_can_be_read_replaced_and_removed() {
        let conn = db::open_in_memory().unwrap();
        assert_eq!(get(&conn, "k").unwrap(), None);
        set(&conn, "k", "1").unwrap();
        set(&conn, "k", "{\"a\":2}").unwrap();
        assert_eq!(get(&conn, "k").unwrap().as_deref(), Some("{\"a\":2}"));
        remove(&conn, "k").unwrap();
        assert_eq!(get(&conn, "k").unwrap(), None);
    }
}
