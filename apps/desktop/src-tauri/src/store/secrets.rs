//! SQL for the values of secret text (D-200) and the keys they are sealed with (D-210).

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::domain::secrets::{Kept, Lock, Sealed, StoredSecret};

const COLUMNS: &str = "s.id, s.note_id, s.value, s.lock_id, s.sealed_key, s.sealed, s.created_at";

fn stored(row: &Row<'_>) -> rusqlite::Result<StoredSecret> {
    let kept = match row.get::<_, Option<String>>(2)? {
        Some(plain) => Kept::Plain(plain),
        None => Kept::Sealed(Sealed {
            lock_id: row.get(3)?,
            key: row.get(4)?,
            value: row.get(5)?,
        }),
    };
    Ok(StoredSecret {
        id: row.get(0)?,
        note_id: row.get(1)?,
        kept,
        created_at: row.get(6)?,
    })
}

/// Stores a sealed value. There is no way to store a plain one.
pub fn insert(
    conn: &Connection,
    (note_id, id): (&str, &str),
    sealed: &Sealed,
    created_at: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO note_secrets (id, note_id, lock_id, sealed_key, sealed, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![
            id,
            note_id,
            sealed.lock_id,
            sealed.key,
            sealed.value,
            created_at
        ],
    )?;
    Ok(())
}

pub fn get(conn: &Connection, note_id: &str, id: &str) -> rusqlite::Result<Option<StoredSecret>> {
    conn.query_row(
        &format!("SELECT {COLUMNS} FROM note_secrets s WHERE s.id = ?1 AND s.note_id = ?2"),
        [id, note_id],
        stored,
    )
    .optional()
}

/// Every one there is, also of notes in the Trash.
pub fn all(conn: &Connection) -> rusqlite::Result<Vec<StoredSecret>> {
    conn.prepare(&format!(
        "SELECT {COLUMNS} FROM note_secrets s ORDER BY s.created_at, s.id"
    ))?
    .query_map([], stored)?
    .collect()
}

pub fn taken(conn: &Connection, id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM note_secrets WHERE id = ?1)",
        [id],
        |row| row.get(0),
    )
}

/// The secrets that live notes refer to, for an export that was asked to have them.
pub fn in_use(conn: &Connection) -> rusqlite::Result<Vec<StoredSecret>> {
    conn.prepare(&format!(
        "SELECT {COLUMNS} FROM note_secrets s JOIN notes n ON n.id = s.note_id
         WHERE n.deleted_at IS NULL AND instr(n.body, '{{{{secret:' || s.id || '}}}}') > 0
         ORDER BY s.created_at, s.id"
    ))?
    .query_map([], stored)?
    .collect()
}

/// Puts the sealed form in place of what was read as `before`. Nothing happens when that changed or went meanwhile.
pub fn replace(
    conn: &Connection,
    before: &StoredSecret,
    sealed: &Sealed,
) -> rusqlite::Result<bool> {
    let (plain, key) = match &before.kept {
        Kept::Plain(plain) => (Some(plain), None),
        Kept::Sealed(sealed) => (None, Some(&sealed.key)),
    };
    let changed = conn.execute(
        "UPDATE note_secrets SET value = NULL, lock_id = ?3, sealed_key = ?4, sealed = ?5
         WHERE id = ?1 AND note_id = ?2 AND value IS ?6 AND sealed_key IS ?7",
        params![
            before.id,
            before.note_id,
            sealed.lock_id,
            sealed.key,
            sealed.value,
            plain,
            key
        ],
    )?;
    Ok(changed == 1)
}

/// Every key of an enclave, the one new values are sealed for first.
pub fn locks(conn: &Connection) -> rusqlite::Result<Vec<Lock>> {
    conn.prepare("SELECT id, blob, asks FROM secret_locks ORDER BY created_at DESC, rowid DESC")?
        .query_map([], |row| {
            Ok(Lock {
                id: row.get(0)?,
                blob: row.get(1)?,
                asks: row.get(2)?,
            })
        })?
        .collect()
}

pub fn insert_lock(conn: &Connection, lock: &Lock, created_at: i64) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO secret_locks (id, blob, asks, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![lock.id, lock.blob, lock.asks, created_at],
    )?;
    Ok(())
}

/// Forgets the keys no value is sealed for any more, except `current`.
pub fn drop_unused_locks(conn: &Connection, current: &str) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM secret_locks WHERE id <> ?1
         AND id NOT IN (SELECT lock_id FROM note_secrets WHERE lock_id IS NOT NULL)",
        [current],
    )
}

/// Removes the values no text refers to any more, once neither they nor their note changed since `before`: until then an
/// Undo may bring the reference back.
pub fn sweep(conn: &Connection, before: i64) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM note_secrets WHERE created_at < ?1 AND id IN (
             SELECT s.id FROM note_secrets s JOIN notes n ON n.id = s.note_id
             WHERE n.updated_at < ?1 AND instr(n.body, '{{secret:' || s.id || '}}') = 0)",
        [before],
    )
}

/// Whether the person was told already that this note looks like it holds a password; from now on they were.
pub fn ask_once(conn: &Connection, note_id: &str) -> rusqlite::Result<bool> {
    let first = conn.execute(
        "UPDATE notes SET secret_asked = 1 WHERE id = ?1 AND secret_asked = 0 AND deleted_at IS NULL",
        [note_id],
    )?;
    Ok(first > 0)
}
