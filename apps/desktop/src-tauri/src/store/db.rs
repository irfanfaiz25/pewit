//! The SQLite database: opening it, versioned migrations, backups and clean-up.
//!
//! Rules (see docs/ENGINEERING.md, section 11): migrations are append-only and transactional; a
//! shipped migration is protected by a checksum; before pending migrations run on an existing
//! database a backup is taken; a database written by a newer app is never touched.

use std::fmt;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, TransactionBehavior, params};
use sha2::{Digest, Sha256};

pub const DB_FILE: &str = "pewit.sqlite3";
pub const BACKUP_DIR: &str = "backups";
/// How many pre-migration backups are kept.
const KEEP_BACKUPS: usize = 5;
/// Soft-deleted items are kept this long (so "undo" works) before they are removed for good.
pub const PURGE_AFTER_MS: i64 = 30 * 24 * 60 * 60 * 1000;

pub struct Migration {
    pub version: u32,
    pub name: &'static str,
    pub sql: &'static str,
}

/// Every migration, in order. Append only: never edit or remove an entry that has shipped.
pub const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        name: "init",
        sql: include_str!("migrations/0001_init.sql"),
    },
    Migration {
        version: 2,
        name: "docs",
        sql: include_str!("migrations/0002_docs.sql"),
    },
    Migration {
        version: 3,
        name: "docs_search",
        sql: include_str!("migrations/0003_docs_search.sql"),
    },
    Migration {
        version: 4,
        name: "reminders",
        sql: include_str!("migrations/0004_reminders.sql"),
    },
    Migration {
        version: 5,
        name: "checkins",
        sql: include_str!("migrations/0005_checkins.sql"),
    },
    Migration {
        version: 6,
        name: "beta6",
        sql: include_str!("migrations/0006_beta6.sql"),
    },
    Migration {
        version: 7,
        name: "shares",
        sql: include_str!("migrations/0007_shares.sql"),
    },
    Migration {
        version: 8,
        name: "share_fingerprint",
        sql: include_str!("migrations/0008_share_fingerprint.sql"),
    },
    Migration {
        version: 9,
        name: "share_sync",
        sql: include_str!("migrations/0009_share_sync.sql"),
    },
    Migration {
        version: 10,
        name: "share_docs",
        sql: include_str!("migrations/0010_share_docs.sql"),
    },
    Migration {
        version: 11,
        name: "share_lists",
        sql: include_str!("migrations/0011_share_lists.sql"),
    },
    Migration {
        version: 12,
        name: "agents",
        sql: include_str!("migrations/0012_agents.sql"),
    },
    Migration {
        version: 13,
        name: "agent_writes",
        sql: include_str!("migrations/0013_agent_writes.sql"),
    },
    Migration {
        version: 14,
        name: "agent_docs_shares",
        sql: include_str!("migrations/0014_agent_docs_shares.sql"),
    },
    Migration {
        version: 15,
        name: "usage",
        sql: include_str!("migrations/0015_usage.sql"),
    },
    Migration {
        version: 16,
        name: "usage_source",
        sql: include_str!("migrations/0016_usage_source.sql"),
    },
    Migration {
        version: 17,
        name: "agent_edit_tools",
        sql: include_str!("migrations/0017_agent_edit_tools.sql"),
    },
    Migration {
        version: 18,
        name: "findings",
        sql: include_str!("migrations/0018_findings.sql"),
    },
    Migration {
        version: 19,
        name: "finding_page",
        sql: include_str!("migrations/0019_finding_page.sql"),
    },
    Migration {
        version: 20,
        name: "share_findings",
        sql: include_str!("migrations/0020_share_findings.sql"),
    },
    Migration {
        version: 21,
        name: "finding_answers",
        sql: include_str!("migrations/0021_finding_answers.sql"),
    },
    Migration {
        version: 22,
        name: "prayer",
        sql: include_str!("migrations/0022_prayer.sql"),
    },
    Migration {
        version: 23,
        name: "finding_urgent",
        sql: include_str!("migrations/0023_finding_urgent.sql"),
    },
    Migration {
        version: 24,
        name: "finding_messages",
        sql: include_str!("migrations/0024_finding_messages.sql"),
    },
    Migration {
        version: 25,
        name: "finding_pictures",
        sql: include_str!("migrations/0025_finding_pictures.sql"),
    },
    Migration {
        version: 26,
        name: "private_notes",
        sql: include_str!("migrations/0026_private_notes.sql"),
    },
    Migration {
        version: 27,
        name: "note_secrets",
        sql: include_str!("migrations/0027_note_secrets.sql"),
    },
    Migration {
        version: 28,
        name: "sealed_secrets",
        sql: include_str!("migrations/0028_sealed_secrets.sql"),
    },
    Migration {
        version: 29,
        name: "agent_daily_tools",
        sql: include_str!("migrations/0029_agent_daily_tools.sql"),
    },
    Migration {
        version: 30,
        name: "agent_replies",
        sql: include_str!("migrations/0030_agent_replies.sql"),
    },
    Migration {
        version: 31,
        name: "fresh_pictures",
        sql: include_str!("migrations/0031_fresh_pictures.sql"),
    },
    Migration {
        version: 32,
        name: "recordings",
        sql: include_str!("migrations/0032_recordings.sql"),
    },
];

/// The newest schema version this app knows.
pub fn supported_version() -> u32 {
    MIGRATIONS.last().map_or(0, |migration| migration.version)
}

#[derive(Debug)]
pub enum DbError {
    Sqlite(rusqlite::Error),
    Io(io::Error),
    /// A migration that was applied earlier no longer matches the one in this app.
    ChecksumMismatch {
        version: u32,
    },
    /// The database was written by a newer version of Pewit.
    FromTheFuture {
        found: u32,
        supported: u32,
    },
}

impl fmt::Display for DbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Sqlite(error) => write!(f, "database error: {error}"),
            Self::Io(error) => write!(f, "file error: {error}"),
            Self::ChecksumMismatch { version } => {
                write!(f, "migration {version} was changed after it was applied")
            }
            Self::FromTheFuture { found, supported } => write!(
                f,
                "the database is from a newer version (schema {found}, this app supports {supported})"
            ),
        }
    }
}

impl std::error::Error for DbError {}

impl From<rusqlite::Error> for DbError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Sqlite(error)
    }
}

impl From<io::Error> for DbError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}

fn checksum(sql: &str) -> String {
    // Line endings must not change the checksum (a checkout on another OS).
    let normalized = sql.replace("\r\n", "\n");
    let digest = Sha256::digest(normalized.as_bytes());
    digest.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    // WAL for crash safety and concurrent readers; NORMAL is safe with WAL.
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "trusted_schema", "OFF")?;
    // What is taken out of a row is overwritten in the file, not only marked as free (D-200).
    conn.pragma_update(None, "secure_delete", "ON")?;
    Ok(())
}

/// Opens (and creates if needed) the database file, then brings it up to date.
pub fn open(data_dir: &Path, now_ms: i64) -> Result<Connection, DbError> {
    fs::create_dir_all(data_dir)?;
    let conn = Connection::open(data_dir.join(DB_FILE))?;
    configure(&conn)?;
    migrate(&conn, MIGRATIONS, now_ms, Some(&data_dir.join(BACKUP_DIR)))?;
    Ok(conn)
}

/// A fresh in-memory database with every migration applied (tests).
#[cfg(test)]
pub fn open_in_memory() -> Result<Connection, DbError> {
    let conn = Connection::open_in_memory()?;
    configure(&conn)?;
    migrate(&conn, MIGRATIONS, 0, None)?;
    Ok(conn)
}

/// Applies the migrations that are not applied yet, each in its own transaction.
///
/// `backup_dir` is where a copy of an existing database is stored before pending migrations run.
pub fn migrate(
    conn: &Connection,
    migrations: &[Migration],
    now_ms: i64,
    backup_dir: Option<&Path>,
) -> Result<(), DbError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version    INTEGER PRIMARY KEY NOT NULL,
            name       TEXT NOT NULL,
            checksum   TEXT NOT NULL,
            applied_at INTEGER NOT NULL
        ) STRICT;",
    )?;

    let supported = migrations.iter().map(|m| m.version).max().unwrap_or(0);
    let applied: Vec<(u32, String)> = {
        let mut statement =
            conn.prepare("SELECT version, checksum FROM schema_migrations ORDER BY version")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<Result<_, _>>()?
    };

    let newest_applied = applied.last().map_or(0, |(version, _)| *version);
    if newest_applied > supported {
        return Err(DbError::FromTheFuture {
            found: newest_applied,
            supported,
        });
    }
    for (version, stored) in &applied {
        let known = migrations.iter().find(|m| m.version == *version);
        if known.is_none_or(|m| checksum(m.sql) != *stored) {
            return Err(DbError::ChecksumMismatch { version: *version });
        }
    }

    let pending: Vec<&Migration> = migrations
        .iter()
        .filter(|m| m.version > newest_applied)
        .collect();
    if pending.is_empty() {
        return Ok(());
    }

    // An existing database is copied first, so a bad migration can never cost data.
    if newest_applied > 0
        && let Some(dir) = backup_dir
    {
        backup_to(conn, dir, &format!("before-v{supported}"), now_ms)?;
    }

    for migration in pending {
        let transaction =
            rusqlite::Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
        transaction.execute_batch(migration.sql)?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?1, ?2, ?3, ?4)",
            params![migration.version, migration.name, checksum(migration.sql), now_ms],
        )?;
        transaction.commit()?;
    }
    Ok(())
}

/// Copies the database into `dir` (a consistent snapshot, also while the app is running) and
/// keeps only the newest few backups.
pub fn backup_to(
    conn: &Connection,
    dir: &Path,
    label: &str,
    now_ms: i64,
) -> Result<PathBuf, DbError> {
    fs::create_dir_all(dir)?;
    let target = dir.join(format!("pewit-{label}-{now_ms}.sqlite3"));
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy().as_ref()])?;
    prune_backups(dir, KEEP_BACKUPS)?;
    Ok(target)
}

/// Removes the oldest `pewit-*.sqlite3` files so at most `keep` remain.
pub fn prune_backups(dir: &Path, keep: usize) -> io::Result<()> {
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|entry| {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            name.starts_with("pewit-") && name.ends_with(".sqlite3")
        })
        .filter_map(|entry| Some((entry.metadata().ok()?.modified().ok()?, entry.path())))
        .collect();
    files.sort();
    let excess = files.len().saturating_sub(keep);
    for (_, path) in files.into_iter().take(excess) {
        let _ = fs::remove_file(path);
    }
    Ok(())
}

/// Removes items that were deleted before `now_ms - PURGE_AFTER_MS`. Returns how many rows went.
pub fn purge_deleted(conn: &Connection, now_ms: i64) -> rusqlite::Result<usize> {
    let cutoff = now_ms - PURGE_AFTER_MS;
    let todos = conn.execute(
        "DELETE FROM todos WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [cutoff],
    )?;
    let notes = conn.execute(
        "DELETE FROM notes WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [cutoff],
    )?;
    let reminders = conn.execute(
        "DELETE FROM reminders WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [cutoff],
    )?;
    // Its picture's row goes with a finding; the files are removed by `findings_purge`.
    let findings = conn.execute(
        "DELETE FROM findings WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [cutoff],
    )?;
    // Steps go with their todo (ON DELETE CASCADE); a series deleted long ago goes too.
    let series = conn.execute(
        "DELETE FROM todo_series WHERE deleted_at IS NOT NULL AND deleted_at < ?1",
        [cutoff],
    )?;
    // A reminder whose todo or note is gone for good can never be shown again.
    let orphans = conn.execute(
        "DELETE FROM reminders WHERE
            (target_kind = 'todo' AND NOT EXISTS (SELECT 1 FROM todos WHERE id = target_id))
         OR (target_kind = 'note' AND NOT EXISTS (SELECT 1 FROM notes WHERE id = target_id))
         OR (target_kind = 'doc'  AND NOT EXISTS (SELECT 1 FROM docs  WHERE id = target_id))",
        [],
    )?;
    Ok(todos + notes + findings + reminders + series + orphans)
}

/// The newest applied schema version (0 for a database without migrations).
#[cfg(test)]
pub fn schema_version(conn: &Connection) -> rusqlite::Result<u32> {
    use rusqlite::OptionalExtension;
    conn.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
        row.get::<_, Option<u32>>(0)
    })
    .optional()
    .map(|value| value.flatten().unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-db-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn count(conn: &Connection, table: &str) -> i64 {
        conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |row| {
            row.get(0)
        })
        .unwrap()
    }

    fn insert_space(conn: &Connection) {
        conn.execute(
            "INSERT INTO spaces (id, name, color, position, created_at, updated_at) VALUES ('s1', 'Work', 'sage', 1024, 0, 0)",
            [],
        )
        .unwrap();
    }

    #[test]
    fn a_new_database_gets_every_migration() {
        let conn = open_in_memory().unwrap();
        assert_eq!(schema_version(&conn).unwrap(), 32);
        for table in [
            "spaces",
            "todos",
            "notes",
            "settings",
            "todos_fts",
            "notes_fts",
            "docs",
            "doc_folders",
            "docs_fts",
            "reminders",
            "todo_steps",
            "todo_series",
            "shares",
            "agents",
            "agent_spaces",
            "agent_tools",
            "agent_activity",
        ] {
            assert_eq!(count(&conn, table), 0, "{table} should exist and be empty");
        }
    }

    #[test]
    fn opening_a_file_uses_wal_and_foreign_keys() {
        let dir = temp_dir("pragmas");
        let conn = open(&dir, 1000).unwrap();
        let mode: String = conn
            .pragma_query_value(None, "journal_mode", |r| r.get(0))
            .unwrap();
        let foreign_keys: i64 = conn
            .pragma_query_value(None, "foreign_keys", |r| r.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        assert_eq!(foreign_keys, 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reopening_does_not_apply_or_back_up_anything_again() {
        let dir = temp_dir("reopen");
        drop(open(&dir, 1000).unwrap());
        let conn = open(&dir, 2000).unwrap();
        assert_eq!(count(&conn, "schema_migrations"), MIGRATIONS.len() as i64);
        assert!(!dir.join(BACKUP_DIR).exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn an_edited_migration_is_detected() {
        let conn = open_in_memory().unwrap();
        conn.execute("UPDATE schema_migrations SET checksum = 'tampered'", [])
            .unwrap();
        assert!(matches!(
            migrate(&conn, MIGRATIONS, 0, None),
            Err(DbError::ChecksumMismatch { version: 1 })
        ));
    }

    #[test]
    fn line_endings_do_not_change_the_checksum() {
        assert_eq!(checksum("a\nb\n"), checksum("a\r\nb\r\n"));
        assert_ne!(checksum("a\nb\n"), checksum("a\nc\n"));
    }

    #[test]
    fn a_database_from_a_newer_app_is_refused() {
        let conn = open_in_memory().unwrap();
        conn.execute(
            "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (99, 'x', 'x', 0)",
            [],
        )
        .unwrap();
        let supported = MIGRATIONS.last().map_or(0, |migration| migration.version);
        assert!(matches!(
            migrate(&conn, MIGRATIONS, 0, None),
            Err(DbError::FromTheFuture { found: 99, supported: s }) if s == supported
        ));
    }

    const FIRST: Migration = Migration {
        version: 1,
        name: "one",
        sql: "CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;",
    };
    const SECOND: Migration = Migration {
        version: 2,
        name: "two",
        sql: "CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;",
    };
    const BROKEN: Migration = Migration {
        version: 3,
        name: "three",
        sql: "CREATE TABLE c (id INTEGER PRIMARY KEY) STRICT; THIS IS NOT SQL;",
    };

    #[test]
    fn an_existing_database_is_backed_up_before_new_migrations() {
        let dir = temp_dir("backup");
        let backups = dir.join("backups");
        let conn = Connection::open(dir.join("x.sqlite3")).unwrap();
        migrate(&conn, &[FIRST], 10, Some(&backups)).unwrap();
        assert!(!backups.exists(), "a brand new database needs no backup");

        conn.execute("INSERT INTO a (id) VALUES (7)", []).unwrap();
        migrate(&conn, &[FIRST, SECOND], 20, Some(&backups)).unwrap();

        let backup = backups.join("pewit-before-v2-20.sqlite3");
        let copy = Connection::open(&backup).unwrap();
        assert_eq!(count(&copy, "a"), 1, "the backup has the data from before");
        assert_eq!(schema_version(&copy).unwrap(), 1, "and the old schema");
        assert_eq!(schema_version(&conn).unwrap(), 2);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_failing_migration_changes_nothing_and_the_backup_exists() {
        let dir = temp_dir("failing");
        let backups = dir.join("backups");
        let conn = Connection::open(dir.join("x.sqlite3")).unwrap();
        migrate(&conn, &[FIRST], 10, Some(&backups)).unwrap();

        let result = migrate(&conn, &[FIRST, SECOND, BROKEN], 30, Some(&backups));
        assert!(matches!(result, Err(DbError::Sqlite(_))));
        // The migration that worked before the broken one stays; the broken one left no trace.
        assert_eq!(schema_version(&conn).unwrap(), 2);
        let tables: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE name = 'c'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(tables, 0);
        assert!(backups.join("pewit-before-v3-30.sqlite3").exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_the_newest_backups_are_kept() {
        let dir = temp_dir("prune");
        for index in 0..8 {
            fs::write(dir.join(format!("pewit-x-{index}.sqlite3")), b"x").unwrap();
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
        fs::write(dir.join("notes.txt"), b"keep me").unwrap();
        prune_backups(&dir, 5).unwrap();
        let left = fs::read_dir(&dir).unwrap().count();
        assert_eq!(left, 6, "5 backups and the unrelated file");
        assert!(dir.join("notes.txt").exists());
        assert!(
            dir.join("pewit-x-7.sqlite3").exists(),
            "the newest one survives"
        );
        assert!(
            !dir.join("pewit-x-0.sqlite3").exists(),
            "the oldest one is gone"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn foreign_keys_and_checks_are_enforced() {
        let conn = open_in_memory().unwrap();
        let orphan = conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at) VALUES ('t', 'nope', 'x', 1, 0, 0)",
            [],
        );
        assert!(orphan.is_err(), "a todo needs an existing space");

        insert_space(&conn);
        let time_without_date = conn.execute(
            "INSERT INTO todos (id, space_id, title, due_time, position, created_at, updated_at) VALUES ('t', 's1', 'x', '09:00', 1, 0, 0)",
            [],
        );
        assert!(time_without_date.is_err(), "a due time needs a due date");

        let wrong_type = conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at) VALUES ('t', 's1', 'x', 'first', 0, 0)",
            [],
        );
        assert!(wrong_type.is_err(), "STRICT tables reject the wrong type");
    }

    #[test]
    fn a_space_with_items_cannot_be_deleted() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at) VALUES ('t', 's1', 'x', 1, 0, 0)",
            [],
        )
        .unwrap();
        assert!(
            conn.execute("DELETE FROM spaces WHERE id = 's1'", [])
                .is_err()
        );
    }

    fn search_titles(conn: &Connection, query: &str) -> Vec<String> {
        let mut statement = conn
            .prepare(
                "SELECT t.title FROM todos_fts JOIN todos t ON t.rowid = todos_fts.rowid
                 WHERE todos_fts MATCH ?1 AND t.deleted_at IS NULL ORDER BY t.position",
            )
            .unwrap();
        statement
            .query_map([query], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap()
    }

    #[test]
    fn the_search_index_follows_inserts_updates_and_deletes() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        conn.execute(
            "INSERT INTO todos (id, space_id, title, notes, position, created_at, updated_at) VALUES ('t', 's1', 'Review checkout form', 'for the intern', 1, 0, 0)",
            [],
        )
        .unwrap();
        assert_eq!(search_titles(&conn, "checkout"), ["Review checkout form"]);
        assert_eq!(search_titles(&conn, "intern"), ["Review checkout form"]);

        conn.execute(
            "UPDATE todos SET title = 'Pay electricity bill' WHERE id = 't'",
            [],
        )
        .unwrap();
        assert!(
            search_titles(&conn, "checkout").is_empty(),
            "the old text is gone"
        );
        assert_eq!(
            search_titles(&conn, "electricity"),
            ["Pay electricity bill"]
        );

        conn.execute("UPDATE todos SET deleted_at = 5 WHERE id = 't'", [])
            .unwrap();
        assert!(
            search_titles(&conn, "electricity").is_empty(),
            "soft-deleted items are hidden"
        );

        conn.execute("DELETE FROM todos WHERE id = 't'", [])
            .unwrap();
        let rows: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM todos_fts WHERE todos_fts MATCH 'electricity'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(rows, 0, "a hard delete also leaves the index");
    }

    #[test]
    fn the_search_ignores_accents() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at) VALUES ('t', 's1', 'Café meeting', 1, 0, 0)",
            [],
        )
        .unwrap();
        assert_eq!(search_titles(&conn, "cafe"), ["Café meeting"]);
    }

    #[test]
    fn purge_removes_only_items_deleted_long_ago() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        let now = PURGE_AFTER_MS * 2;
        for (id, deleted_at) in [
            ("old", Some(1)),
            ("recent", Some(now - 1000)),
            ("alive", None),
        ] {
            conn.execute(
                "INSERT INTO todos (id, space_id, title, position, created_at, updated_at, deleted_at) VALUES (?1, 's1', 'x', 1, 0, 0, ?2)",
                params![id, deleted_at],
            )
            .unwrap();
        }
        assert_eq!(purge_deleted(&conn, now).unwrap(), 1);
        let left: Vec<String> = conn
            .prepare("SELECT id FROM todos ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(left, ["alive", "recent"]);
    }

    #[test]
    fn a_beta5_database_moves_to_beta6_with_nothing_lost_and_the_right_defaults() {
        // A database as beta.5 left it: migrations 1 to 5, with a todo and a note in it.
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..5], 0, None).unwrap();
        insert_space(&conn);
        conn.execute(
            "INSERT INTO todos (id, space_id, title, notes, due_date, position, created_at, updated_at, up_next)
             VALUES ('t1', 's1', 'Send report', 'n', '2027-01-04', 1, 10, 20, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO notes (id, space_id, title, body, pinned, created_at, updated_at)
             VALUES ('n1', 's1', 'Codes', 'door 4821', 1, 10, 20)",
            [],
        )
        .unwrap();

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        assert_eq!(schema_version(&conn).unwrap(), 32);

        let todo: (String, String, i64, i64, Option<String>) = conn
            .query_row(
                "SELECT title, due_date, up_next, starred, series_id FROM todos WHERE id = 't1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            todo,
            ("Send report".into(), "2027-01-04".into(), 1, 0, None)
        );
        let note: (String, i64, String, i64, Option<String>) = conn
            .query_row(
                "SELECT body, pinned, color, popped, pop_frame FROM notes WHERE id = 'n1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(note, ("door 4821".into(), 1, "none".into(), 0, None));
        // The search index still finds the old rows.
        assert_eq!(search_titles(&conn, "report"), ["Send report"]);
    }

    #[test]
    fn a_beta9_database_moves_to_the_shares_table_with_nothing_lost() {
        // A database as beta.9 left it: migrations 1 to 6, with a todo, a note, a step and a series in it.
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..6], 0, None).unwrap();
        insert_space(&conn);
        conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at, starred)
             VALUES ('t1', 's1', 'Send report', 1, 10, 20, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO notes (id, space_id, title, body, color, popped, created_at, updated_at)
             VALUES ('n1', 's1', 'Codes', 'door 4821', 'sage', 1, 10, 20)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO todo_steps (id, todo_id, title, position, created_at, updated_at)
             VALUES ('st1', 't1', 'Draft', 1, 10, 20)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO todo_series (id, space_id, title, rule_kind, rule, created_at, updated_at)
             VALUES ('r1', 's1', 'Water', 'weekly', '{\"kind\":\"weekly\",\"days\":1}', 10, 20)",
            [],
        )
        .unwrap();

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        assert_eq!(schema_version(&conn).unwrap(), 32);

        let todo: (String, i64) = conn
            .query_row(
                "SELECT title, starred FROM todos WHERE id = 't1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(todo, ("Send report".into(), 1));
        let note: (String, String, i64) = conn
            .query_row(
                "SELECT body, color, popped FROM notes WHERE id = 'n1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();
        assert_eq!(note, ("door 4821".into(), "sage".into(), 1));
        assert_eq!(count(&conn, "todo_steps"), 1);
        assert_eq!(count(&conn, "todo_series"), 1);
        assert_eq!(count(&conn, "shares"), 0);
    }

    #[test]
    fn the_shares_table_refuses_what_it_does_not_know_and_a_second_live_link() {
        let conn = open_in_memory().unwrap();
        let insert = |id: &str, kind: &str, item: &str, state: &str| {
            conn.execute(
                "INSERT INTO shares (id, item_kind, item_id, key, delete_token, expires_at, created_at, updated_at, state)
                 VALUES (?1, ?2, ?3, 'k', 't', 100, 1, 1, ?4)",
                params![id, kind, item, state],
            )
        };
        assert!(
            insert("a", "todo", "x", "active").is_err(),
            "only docs, notes and todo lists"
        );
        assert!(insert("t", "todos", "space", "active").is_ok());
        assert!(
            insert("a", "doc", "x", "paused").is_err(),
            "only known states"
        );
        assert!(insert("a", "doc", "x", "active").is_ok());
        assert!(
            insert("b", "doc", "x", "active").is_err(),
            "one live link per item"
        );
        assert!(
            insert("c", "doc", "x", "removing").is_ok(),
            "a removing one may sit beside it"
        );
        assert!(
            insert("d", "note", "x", "active").is_ok(),
            "another kind may share the item id"
        );
    }

    /// What agents could do before 22G is what they can do after it, and the person is told once that they read more.
    #[test]
    fn agents_keep_what_they_had_and_get_no_new_tool_with_22g() {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn, &MIGRATIONS[..28], 0, None).unwrap();
        conn.execute_batch(
            "INSERT INTO agents (id, name, token_hash, created_at) VALUES ('a1', 'APX', 'h', 1), ('a2', 'Old', 'i', 2);
             UPDATE agents SET revoked_at = 3 WHERE id = 'a2';
             INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_update'), ('a1', 'doc_edit');
             INSERT INTO agent_activity (id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key,
                                         created_at)
             VALUES ('e1', 'a1', 'todo_update', 'todo', 't1', 'Call', '{\"x\":1}', 'k1', 5),
                    ('e2', 'a2', 'share_create', 'share', 's1', 'Plan', '{}', 'k1', 6);",
        )
        .unwrap();
        migrate(&conn, MIGRATIONS, 0, None).unwrap();
        let text = |sql: &str| -> String { conn.query_row(sql, [], |row| row.get(0)).unwrap() };
        assert_eq!(
            text(
                "SELECT group_concat(agent_id || tool, '|') FROM (SELECT * FROM agent_tools ORDER BY tool)"
            ),
            "a1doc_edit|a1todo_update"
        );
        assert_eq!(
            text(
                "SELECT group_concat(id || agent_id || tool || result || idempotency_key || created_at, '|') FROM agent_activity"
            ),
            "e1a1todo_update{\"x\":1}k15|e2a2share_create{}k16"
        );
        assert_eq!(
            text("SELECT value FROM settings WHERE key = 'agents.reads_more'"),
            "new"
        );
        for tool in crate::domain::agent::AgentTool::ALL {
            conn.execute(
                "INSERT OR REPLACE INTO agent_tools (agent_id, tool) VALUES ('a1', ?1)",
                [tool.as_str()],
            )
            .unwrap();
        }
        assert!(
            conn.execute(
                "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_delete')",
                []
            )
            .is_err()
        );
    }

    #[test]
    fn without_agents_there_is_no_news_about_them() {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn, MIGRATIONS, 0, None).unwrap();
        let news: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM settings WHERE key = 'agents.reads_more'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(news, 0);
    }

    #[test]
    fn agent_tools_and_activity_survive_the_rebuild_and_take_the_new_kinds() {
        // A database with migration 13 (14D): one agent with a tool on and one logged change.
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..13], 0, None).unwrap();
        conn.execute_batch(
            "INSERT INTO agents (id, name, token_hash, created_at) VALUES ('a1', 'APX', 'h', 1);
             INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_add');
             INSERT INTO agent_activity (id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key,
                                         created_at, undone_at)
             VALUES ('e1', 'a1', 'todo_add', 'todo', 't1', 'Call', '{}', 'k1', 5, 6);",
        )
        .unwrap();
        assert!(
            conn.execute(
                "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'doc_create')",
                []
            )
            .is_err()
        );

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        let kept: (String, i64) = conn
            .query_row(
                "SELECT summary, undone_at FROM agent_activity WHERE id = 'e1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(kept, ("Call".into(), 6));
        assert_eq!(count(&conn, "agent_tools"), 1);
        conn.execute_batch(
            "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'doc_create'), ('a1', 'share_create');
             INSERT INTO agent_activity (id, agent_id, tool, item_kind, item_id, summary, result, idempotency_key,
                                         created_at)
             VALUES ('e2', 'a1', 'share_create', 'share', 's1', 'Plan', '{}', 'k2', 7);",
        )
        .unwrap();
        // The key is still unique per agent, and removing the agent still clears both tables.
        assert!(
            conn.execute(
                "INSERT INTO agent_activity (id, agent_id, tool, item_kind, item_id, summary, result,
                                             idempotency_key, created_at)
                 VALUES ('e3', 'a1', 'doc_create', 'doc', 'd1', 'x', '{}', 'k2', 8)",
                []
            )
            .is_err()
        );
        conn.execute("DELETE FROM agents WHERE id = 'a1'", [])
            .unwrap();
        assert_eq!(count(&conn, "agent_tools"), 0);
        assert_eq!(count(&conn, "agent_activity"), 0);
    }

    #[test]
    fn what_an_agent_may_do_stays_as_it_was_and_the_edit_tools_can_be_turned_on() {
        // A beta.13 database: an agent with three tools on.
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..16], 0, None).unwrap();
        conn.execute_batch(
            "INSERT INTO agents (id, name, token_hash, created_at) VALUES ('a1', 'APX', 'h', 1);
             INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_add'), ('a1', 'doc_append'),
                                                             ('a1', 'share_create');",
        )
        .unwrap();
        assert!(
            conn.execute(
                "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'doc_edit')",
                []
            )
            .is_err()
        );

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        // Nothing is switched on by the update: the same three tools, and the edit tools are off.
        assert_eq!(count(&conn, "agent_tools"), 3);
        let on: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM agent_tools WHERE tool IN ('todo_update', 'note_append', 'note_edit', 'doc_edit')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(on, 0);
        conn.execute_batch(
            "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_update'), ('a1', 'note_append'),
                                                            ('a1', 'note_edit'), ('a1', 'doc_edit');",
        )
        .unwrap();
        assert!(
            conn.execute(
                "INSERT INTO agent_tools (agent_id, tool) VALUES ('a1', 'todo_delete')",
                []
            )
            .is_err()
        );
        conn.execute("DELETE FROM agents WHERE id = 'a1'", [])
            .unwrap();
        assert_eq!(count(&conn, "agent_tools"), 0);
    }

    #[test]
    fn a_beta10_database_keeps_its_links_and_their_docs_when_shares_is_rebuilt() {
        // A database as beta.10 left it: migrations 1 to 10, with a bundle link (one doc travelling with it).
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..10], 0, None).unwrap();
        conn.execute(
            "INSERT INTO shares (id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
                                 state, shared_hash, auto_sync, sync_issue)
             VALUES ('s1', 'doc', 'd1', 'Plan', 'k', 't', 100, 1, 2, 'active', 'h', 1, 'offline')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO share_docs (share_id, doc_id, position) VALUES ('s1', 'd2', 1)",
            [],
        )
        .unwrap();

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        assert_eq!(schema_version(&conn).unwrap(), 32);
        let kept: (String, String, i64, String, i64, String) = conn
            .query_row(
                "SELECT item_kind, title, updated_at, shared_hash, auto_sync, sync_issue FROM shares WHERE id = 's1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .unwrap();
        assert_eq!(
            kept,
            (
                "doc".into(),
                "Plan".into(),
                2,
                "h".into(),
                1,
                "offline".into()
            )
        );
        let doc: (String, i64) = conn
            .query_row(
                "SELECT doc_id, position FROM share_docs WHERE share_id = 's1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(doc, ("d2".into(), 1));
        // The rebuilt table still cascades to the docs and the todos of a link.
        conn.execute(
            "INSERT INTO share_todos (share_id, todo_id, position) VALUES ('s1', 't1', 1)",
            [],
        )
        .unwrap();
        conn.execute("DELETE FROM shares WHERE id = 's1'", [])
            .unwrap();
        assert_eq!(count(&conn, "share_docs"), 0);
        assert_eq!(count(&conn, "share_todos"), 0);
    }

    #[test]
    fn a_beta17_database_keeps_its_links_with_docs_and_with_todos() {
        // A database as beta.17 left it: a link with a doc travelling along, a list of two todos, one being taken back.
        let conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        migrate(&conn, &MIGRATIONS[..17], 0, None).unwrap();
        conn.execute_batch(
            "INSERT INTO shares (id, item_kind, item_id, title, key, delete_token, expires_at, created_at, updated_at,
                                 state, shared_hash, auto_sync, sync_issue)
             VALUES ('s1', 'doc', 'd1', 'Plan', 'k1', 't1', 100, 1, 2, 'active', 'h', 1, 'offline'),
                    ('s2', 'todos', 'w1', 'Work', 'k2', 't2', 200, 3, 4, 'active', NULL, 0, NULL),
                    ('s3', 'note', 'n1', 'Note', 'k3', 't3', 300, 5, 6, 'removing', NULL, 0, NULL);
             INSERT INTO share_docs (share_id, doc_id, position) VALUES ('s1', 'd2', 1);
             INSERT INTO share_todos (share_id, todo_id, position) VALUES ('s2', 'b', 1), ('s2', 'a', 2);",
        )
        .unwrap();
        let rows = |conn: &Connection, sql: &str| -> Vec<String> {
            conn.prepare(sql)
                .unwrap()
                .query_map([], |row| row.get(0))
                .unwrap()
                .collect::<rusqlite::Result<_>>()
                .unwrap()
        };
        let links = "SELECT concat_ws('|', id, item_kind, item_id, title, key, delete_token, expires_at, created_at,
                            updated_at, state, coalesce(shared_hash, '-'), auto_sync, coalesce(sync_issue, '-'))
                       FROM shares ORDER BY id";
        let before = rows(&conn, links);

        migrate(&conn, MIGRATIONS, 30, None).unwrap();
        assert_eq!(rows(&conn, links), before);
        assert_eq!(rows(&conn, "SELECT doc_id FROM share_docs"), ["d2"]);
        assert_eq!(
            rows(&conn, "SELECT todo_id FROM share_todos ORDER BY position"),
            ["b", "a"]
        );
        // Old links take no answers, end when they end, and owe nothing.
        assert_eq!(
            rows(
                &conn,
                "SELECT DISTINCT mark_mode || until_done || pending || writing FROM shares"
            ),
            ["off000"]
        );

        // One link per item, also while it is being prepared; and everything of a link goes with it.
        conn.execute_batch(
            "INSERT INTO shares (id, item_kind, item_id, key, delete_token, expires_at, created_at, updated_at, state)
             VALUES ('s4', 'project', 'p1', 'k4', 't4', 1, 1, 1, 'preparing');
             INSERT INTO share_findings (share_id, finding_id, item) VALUES ('s4', 'f1', '{}');
             INSERT INTO share_files (share_id, file_id, finding_id, source) VALUES ('s4', 'x', 'f1', 'a.png');",
        )
        .unwrap();
        assert!(
            conn.execute(
                "INSERT INTO shares (id, item_kind, item_id, key, delete_token, expires_at, created_at, updated_at)
                 VALUES ('s5', 'project', 'p1', 'k', 't', 1, 1, 1)",
                [],
            )
            .is_err()
        );
        conn.execute("DELETE FROM shares", []).unwrap();
        for table in ["share_docs", "share_todos", "share_findings", "share_files"] {
            assert_eq!(count(&conn, table), 0, "{table}");
        }
    }

    #[test]
    fn the_beta6_columns_refuse_values_they_do_not_know() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        let bad_color = conn.execute(
            "INSERT INTO notes (id, space_id, color, created_at, updated_at) VALUES ('n', 's1', 'purple', 0, 0)",
            [],
        );
        assert!(bad_color.is_err());
        let bad_star = conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at, starred) VALUES ('t', 's1', 'x', 1, 0, 0, 2)",
            [],
        );
        assert!(bad_star.is_err());
        let orphan_step = conn.execute(
            "INSERT INTO todo_steps (id, todo_id, title, position, created_at, updated_at) VALUES ('p', 'nowhere', 'x', 1, 0, 0)",
            [],
        );
        assert!(orphan_step.is_err(), "a step needs its todo");
        let bad_rule = conn.execute(
            "INSERT INTO todo_series (id, space_id, title, rule_kind, rule, created_at, updated_at) VALUES ('r', 's1', 'x', 'yearly', '{}', 0, 0)",
            [],
        );
        assert!(bad_rule.is_err());
    }

    #[test]
    fn purging_a_todo_takes_its_steps_and_an_old_series_goes_too() {
        let conn = open_in_memory().unwrap();
        insert_space(&conn);
        let now = PURGE_AFTER_MS * 2;
        conn.execute(
            "INSERT INTO todos (id, space_id, title, position, created_at, updated_at, deleted_at) VALUES ('t', 's1', 'x', 1, 0, 0, 1)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO todo_steps (id, todo_id, title, position, created_at, updated_at) VALUES ('p', 't', 'step', 1, 0, 0)",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO todo_series (id, space_id, title, rule_kind, rule, created_at, updated_at, deleted_at)
             VALUES ('old', 's1', 'x', 'weekly', '{\"kind\":\"weekly\",\"days\":1}', 0, 0, 1),
                    ('live', 's1', 'y', 'weekly', '{\"kind\":\"weekly\",\"days\":1}', 0, 0, NULL)",
            [],
        )
        .unwrap();
        assert_eq!(purge_deleted(&conn, now).unwrap(), 2);
        assert_eq!(count(&conn, "todo_steps"), 0);
        assert_eq!(count(&conn, "todo_series"), 1);
    }

    /// A secret from before 22F keeps its value until it is sealed, and still goes with its note.
    #[test]
    fn a_plain_secret_comes_along_to_the_table_of_sealed_ones() {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn, &MIGRATIONS[..27], 0, None).unwrap();
        insert_space(&conn);
        conn.execute_batch(
            "INSERT INTO notes (id, space_id, body, created_at, updated_at) VALUES ('n1', 's1', 'x', 1, 1);
             INSERT INTO note_secrets (id, note_id, value, created_at) VALUES ('a1', 'n1', 'hunter2', 7);",
        )
        .unwrap();
        migrate(&conn, MIGRATIONS, 0, None).unwrap();
        let row: String = conn
            .query_row(
                "SELECT concat_ws('|', id, note_id, value, coalesce(lock_id, '-'), created_at) FROM note_secrets",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(row, "a1|n1|hunter2|-|7");
        // Never both, never neither.
        assert!(
            conn.execute("UPDATE note_secrets SET value = NULL", [])
                .is_err()
        );
        conn.execute("DELETE FROM notes", []).unwrap();
        assert_eq!(count(&conn, "note_secrets"), 0);
    }

    /// The database of beta.20 with findings and a link, and every value of its pictures after the update (D-176).
    #[test]
    fn a_finding_keeps_its_picture_and_its_link_when_there_can_be_several() {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn, &MIGRATIONS[..22], 0, None).unwrap();
        insert_space(&conn);
        conn.execute_batch(
            r#"INSERT INTO findings (id, space_id, title, created_at, updated_at)
                 VALUES ('f1', 's1', 'One', 1, 1), ('f2', 's1', 'Without', 2, 2), ('f3', 's1', 'Done', 3, 3);
               INSERT INTO finding_pictures (finding_id, role, original, shared, thumb, width, height, marks, created_at)
                 VALUES ('f1', 'found', 'original.png', 'a.png', 'a-small.jpg', 600, 400, '{"v":1,"marks":[]}', 1);
               INSERT INTO shares (id, item_kind, item_id, key, delete_token, expires_at, created_at, updated_at, mark_mode)
                 VALUES ('l1', 'findings', 's1', 'k', 't', 9, 1, 1, 'fix');
               INSERT INTO share_findings (share_id, finding_id, item, source, covers) VALUES
                 ('l1', 'f1', '{"picture":{"file":"x1","width":600,"height":400}}', 'a.png', 'covers'),
                 ('l1', 'f2', '{}', NULL, ''),
                 ('l1', 'f3', '{}', 'gone.png', '');
               INSERT INTO share_files (share_id, file_id, finding_id, source, sent_at) VALUES ('l1', 'x1', 'f1', 'a.png', 5);"#,
        )
        .unwrap();
        migrate(&conn, MIGRATIONS, 0, None).unwrap();

        let rows = |sql: &str| -> Vec<String> {
            conn.prepare(sql)
                .unwrap()
                .query_map([], |row| row.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap()
        };
        assert_eq!(
            rows(
                "SELECT concat_ws('|', id, finding_id, position, original, shared, thumb, width, height, marks)
                   FROM finding_pictures"
            ),
            [r#"f1|f1|1|original.png|a.png|a-small.jpg|600|400|{"v":1,"marks":[]}"#]
        );
        assert_eq!(
            rows(
                "SELECT concat_ws('|', share_id, finding_id, position, picture_id, source, covers, coalesce(file_id, '-'))
                   FROM share_pictures ORDER BY finding_id"
            ),
            ["l1|f1|1|f1|a.png|covers|x1", "l1|f3|1|f3|gone.png||-"]
        );
        assert_eq!(count(&conn, "share_findings"), 3);
        assert_eq!(count(&conn, "share_files"), 1);
        // The pictures go with their finding, and with their link.
        conn.execute("DELETE FROM findings WHERE id = 'f1'", [])
            .unwrap();
        conn.execute("DELETE FROM shares", []).unwrap();
        assert_eq!(count(&conn, "finding_pictures"), 0);
        assert_eq!(count(&conn, "share_pictures"), 0);
    }
}
