//! Backups of the database as files: the daily snapshot, the list of what can be restored, and
//! the restore itself.
//!
//! A snapshot is written next to its final name and renamed into place only after it has been
//! checked, so a half-written or damaged file never counts as a backup. A restore never swaps a
//! database that is open: it is *staged* (checked and copied to `restore-pending.sqlite3`) and
//! applied the next time Pewit starts, before the database is opened. The database it replaces is
//! kept in `backups/restore/`.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::domain::civil::Date;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;

use super::db::{self, BACKUP_DIR, DB_FILE};
use crate::domain::backups::{
    BackupInfo, BackupKind, DAILY_DIR, KEEP_DAILY, KEEP_RESTORE, RESTORE_DIR, daily_due,
    daily_name, daily_to_prune, id_of, is_backup_name, parse_id, restore_name,
};

/// A restore waiting for the next start.
pub const PENDING: &str = "restore-pending.sqlite3";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BackupError {
    /// There is no such backup (or the id is not one Pewit makes).
    NotFound,
    /// The file is damaged, or written by a newer version of Pewit.
    Unusable,
    /// The disk refused (full, not allowed).
    Io,
}

impl From<io::Error> for BackupError {
    fn from(error: io::Error) -> Self {
        eprintln!("backup file error: {error}");
        Self::Io
    }
}

impl From<rusqlite::Error> for BackupError {
    fn from(error: rusqlite::Error) -> Self {
        eprintln!("backup database error: {error}");
        Self::Io
    }
}

fn dir_of(data_dir: &Path, kind: BackupKind) -> PathBuf {
    let root = data_dir.join(BACKUP_DIR);
    match kind {
        BackupKind::Daily => root.join(DAILY_DIR),
        BackupKind::BeforeRestore => root.join(RESTORE_DIR),
        BackupKind::BeforeUpdate => root,
    }
}

fn names_in(dir: &Path, kind: BackupKind) -> Vec<String> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter_map(|entry| entry.file_name().into_string().ok())
        .filter(|name| is_backup_name(kind, name))
        .collect()
}

/// Opens a database file read-only and checks that it is whole and not from the future. Returns
/// the schema version it has.
pub fn verify(path: &Path) -> Result<u32, BackupError> {
    let conn = Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|_| BackupError::Unusable)?;
    let verdict: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .map_err(|_| BackupError::Unusable)?;
    if verdict != "ok" {
        return Err(BackupError::Unusable);
    }
    let version: Option<u32> = conn
        .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
            row.get(0)
        })
        .map_err(|_| BackupError::Unusable)?;
    match version {
        Some(version) if version <= db::supported_version() => Ok(version),
        _ => Err(BackupError::Unusable),
    }
}

/// A consistent copy of the open database at `target` (which must not exist yet).
fn snapshot(conn: &Connection, target: &Path) -> Result<(), BackupError> {
    let _ = fs::remove_file(target);
    conn.execute("VACUUM INTO ?1", [target.to_string_lossy().as_ref()])?;
    Ok(())
}

/// Takes today's snapshot when there is none yet (or always, with `force`, which replaces
/// today's) and removes the ones beyond the newest 7. Returns whether a snapshot was taken.
pub fn create_daily(
    conn: &Connection,
    data_dir: &Path,
    today: Date,
    force: bool,
) -> Result<bool, BackupError> {
    let dir = dir_of(data_dir, BackupKind::Daily);
    fs::create_dir_all(&dir)?;
    let names = names_in(&dir, BackupKind::Daily);
    if !force && !daily_due(&names, today) {
        return Ok(false);
    }
    let name = daily_name(today);
    let temp = dir.join(format!(".{name}.tmp"));
    let made = snapshot(conn, &temp).and_then(|()| verify(&temp).map(|_| ()));
    if let Err(error) = made {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    fs::rename(&temp, dir.join(&name))?;
    for old in daily_to_prune(&names_in(&dir, BackupKind::Daily), KEEP_DAILY) {
        let _ = fs::remove_file(dir.join(old));
    }
    Ok(true)
}

/// Takes a snapshot of now and, once it is there, removes every other backup: they still hold what the person just made
/// secret (D-200).
pub fn replace_all(conn: &Connection, data_dir: &Path, today: Date) -> Result<(), BackupError> {
    create_daily(conn, data_dir, today, true)?;
    let keep = id_of(BackupKind::Daily, &daily_name(today));
    for old in list(data_dir).into_iter().filter(|old| old.id != keep) {
        if let Some((kind, name)) = parse_id(&old.id) {
            fs::remove_file(dir_of(data_dir, kind).join(name))?;
        }
    }
    Ok(())
}

/// What can be restored, newest first.
pub fn list(data_dir: &Path) -> Vec<BackupInfo> {
    let mut all = Vec::new();
    for kind in [
        BackupKind::Daily,
        BackupKind::BeforeUpdate,
        BackupKind::BeforeRestore,
    ] {
        let dir = dir_of(data_dir, kind);
        for name in names_in(&dir, kind) {
            let Ok(meta) = fs::metadata(dir.join(&name)) else {
                continue;
            };
            let created_at = meta
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .and_then(|elapsed| i64::try_from(elapsed.as_millis()).ok())
                .unwrap_or(0);
            all.push(BackupInfo {
                id: id_of(kind, &name),
                kind,
                created_at,
                size_bytes: meta.len(),
            });
        }
    }
    all.sort_by(|a, b| {
        b.created_at
            .cmp(&a.created_at)
            .then_with(|| b.id.cmp(&a.id))
    });
    all
}

/// Checks a backup and copies it to where the next start picks it up. Nothing that is running is
/// touched.
pub fn stage_restore(data_dir: &Path, id: &str) -> Result<(), BackupError> {
    let (kind, name) = parse_id(id).ok_or(BackupError::NotFound)?;
    let source = dir_of(data_dir, kind).join(name);
    if !source.is_file() {
        return Err(BackupError::NotFound);
    }
    verify(&source)?;
    let temp = data_dir.join(format!("{PENDING}.tmp"));
    let _ = fs::remove_file(&temp);
    fs::copy(&source, &temp)?;
    if let Err(error) = verify(&temp) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    fs::rename(&temp, data_dir.join(PENDING))?;
    Ok(())
}

/// Whether a restore is waiting for the next start.
#[cfg(test)]
fn restore_pending(data_dir: &Path) -> bool {
    data_dir.join(PENDING).is_file()
}

/// Applies a staged restore. Call before the database is opened. The database it replaces is kept
/// in `backups/restore/`. Returns whether a restore was applied; a staged file that turns out to
/// be unusable is removed and the current database is left alone.
pub fn apply_pending(data_dir: &Path, now_ms: i64) -> Result<bool, BackupError> {
    let pending = data_dir.join(PENDING);
    if !pending.is_file() {
        return Ok(false);
    }
    if let Err(error) = verify(&pending) {
        let _ = fs::remove_file(&pending);
        return Err(error);
    }
    let current = data_dir.join(DB_FILE);
    if current.is_file() {
        let keep_dir = dir_of(data_dir, BackupKind::BeforeRestore);
        fs::create_dir_all(&keep_dir)?;
        let keep = keep_dir.join(restore_name(now_ms));
        // A copy through SQLite includes what is still in the write-ahead log. A database too
        // damaged to copy is moved aside as it is.
        let copied = Connection::open(&current)
            .map_err(BackupError::from)
            .and_then(|conn| snapshot(&conn, &keep));
        if copied.is_err() {
            let _ = fs::remove_file(&keep);
            fs::rename(&current, &keep)?;
        }
        for extra in ["-wal", "-shm"] {
            let _ = fs::remove_file(data_dir.join(format!("{DB_FILE}{extra}")));
        }
        let _ = fs::remove_file(&current);
        let kept = names_in(&keep_dir, BackupKind::BeforeRestore);
        prune_by_time(&keep_dir, &kept, KEEP_RESTORE);
    }
    fs::rename(&pending, &current)?;
    Ok(true)
}

/// Deletes the oldest of `names` (by file time) so that `keep` remain.
fn prune_by_time(dir: &Path, names: &[String], keep: usize) {
    let mut files: Vec<(std::time::SystemTime, &String)> = names
        .iter()
        .filter_map(|name| Some((fs::metadata(dir.join(name)).ok()?.modified().ok()?, name)))
        .collect();
    files.sort();
    let excess = files.len().saturating_sub(keep);
    for (_, name) in files.into_iter().take(excess) {
        let _ = fs::remove_file(dir.join(name));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-backup-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn day(m: u32, d: u32) -> Date {
        crate::domain::civil::date(2026, m, d).unwrap()
    }

    /// A real database file in `dir` with one Space named `name`.
    fn database(dir: &Path, name: &str) -> Connection {
        let conn = db::open(dir, 1).unwrap();
        conn.execute(
            "INSERT INTO spaces (id, name, color, position, created_at, updated_at) VALUES ('s1', ?1, 'sage', 1, 0, 0)",
            [name],
        )
        .unwrap();
        conn
    }

    fn space_name(dir: &Path) -> String {
        let conn = db::open(dir, 1).unwrap();
        conn.query_row("SELECT name FROM spaces WHERE id = 's1'", [], |row| {
            row.get(0)
        })
        .unwrap()
    }

    #[test]
    fn a_daily_snapshot_is_taken_once_a_day_and_is_a_whole_database() {
        let dir = temp_dir("daily");
        let conn = database(&dir, "Work");
        assert!(create_daily(&conn, &dir, day(12, 16), false).unwrap());
        assert!(
            !create_daily(&conn, &dir, day(12, 16), false).unwrap(),
            "once per day"
        );
        let path = dir.join("backups/daily").join(daily_name(day(12, 16)));
        assert!(verify(&path).is_ok());
        assert!(create_daily(&conn, &dir, day(12, 17), false).unwrap());
        // No temp file is left behind.
        let leftovers = fs::read_dir(dir.join("backups/daily"))
            .unwrap()
            .filter_map(Result::ok)
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .count();
        assert_eq!(leftovers, 0);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn back_up_now_replaces_todays_snapshot_with_the_current_data() {
        let dir = temp_dir("force");
        let conn = database(&dir, "Old");
        create_daily(&conn, &dir, day(12, 16), false).unwrap();
        conn.execute("UPDATE spaces SET name = 'New' WHERE id = 's1'", [])
            .unwrap();
        assert!(!create_daily(&conn, &dir, day(12, 16), false).unwrap());
        assert!(create_daily(&conn, &dir, day(12, 16), true).unwrap());
        let path = dir.join("backups/daily").join(daily_name(day(12, 16)));
        let copy = Connection::open(path).unwrap();
        let name: String = copy
            .query_row("SELECT name FROM spaces", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "New");
        assert_eq!(list(&dir).len(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_the_newest_seven_snapshots_stay() {
        let dir = temp_dir("prune");
        let conn = database(&dir, "Work");
        for d in 1..=10 {
            create_daily(&conn, &dir, day(12, d), false).unwrap();
        }
        let mut names = names_in(&dir.join("backups/daily"), BackupKind::Daily);
        names.sort();
        assert_eq!(names.len(), 7);
        assert_eq!(names[0], daily_name(day(12, 4)));
        assert_eq!(names[6], daily_name(day(12, 10)));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_list_has_every_kind_newest_first_and_ignores_other_files() {
        let dir = temp_dir("list");
        let conn = database(&dir, "Work");
        create_daily(&conn, &dir, day(12, 16), false).unwrap();
        fs::write(dir.join("backups/daily/notes.txt"), b"x").unwrap();
        fs::write(dir.join("backups/pewit-before-v4-100.sqlite3"), b"x").unwrap();
        let listed = list(&dir);
        let ids: Vec<&str> = listed.iter().map(|b| b.id.as_str()).collect();
        assert!(ids.contains(&"daily/pewit-daily-2026-12-16.sqlite3"));
        assert!(ids.contains(&"pewit-before-v4-100.sqlite3"));
        assert_eq!(listed.len(), 2);
        assert!(
            listed
                .windows(2)
                .all(|w| w[0].created_at >= w[1].created_at)
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_restore_is_staged_then_applied_at_the_next_start_and_keeps_what_it_replaced() {
        let dir = temp_dir("restore");
        let conn = database(&dir, "Before");
        create_daily(&conn, &dir, day(12, 16), false).unwrap();
        conn.execute("UPDATE spaces SET name = 'After' WHERE id = 's1'", [])
            .unwrap();
        drop(conn);

        stage_restore(&dir, "daily/pewit-daily-2026-12-16.sqlite3").unwrap();
        assert!(restore_pending(&dir));
        // Staging changes nothing that is running.
        assert_eq!(space_name(&dir), "After");

        assert!(apply_pending(&dir, 5).unwrap());
        assert!(!restore_pending(&dir));
        assert_eq!(space_name(&dir), "Before");
        // The database it replaced is kept.
        let kept = list(&dir)
            .into_iter()
            .find(|b| b.kind == BackupKind::BeforeRestore)
            .unwrap();
        let kept_path = dir
            .join("backups/restore")
            .join(kept.id.trim_start_matches("restore/"));
        assert!(verify(&kept_path).is_ok());
        let old = Connection::open(&kept_path).unwrap();
        let name: String = old
            .query_row("SELECT name FROM spaces", [], |r| r.get(0))
            .unwrap();
        assert_eq!(name, "After");
        assert!(!apply_pending(&dir, 6).unwrap(), "nothing left to apply");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn what_is_not_a_backup_is_refused() {
        let dir = temp_dir("refuse");
        let conn = database(&dir, "Work");
        create_daily(&conn, &dir, day(12, 16), false).unwrap();
        assert_eq!(
            stage_restore(&dir, "../pewit.sqlite3"),
            Err(BackupError::NotFound)
        );
        assert_eq!(
            stage_restore(&dir, "daily/pewit-daily-2026-01-01.sqlite3"),
            Err(BackupError::NotFound)
        );
        // A damaged file with a real name is refused, and nothing is staged.
        fs::write(
            dir.join("backups/daily").join(daily_name(day(12, 20))),
            b"not a database at all",
        )
        .unwrap();
        assert_eq!(
            stage_restore(&dir, "daily/pewit-daily-2026-12-20.sqlite3"),
            Err(BackupError::Unusable)
        );
        assert!(!restore_pending(&dir));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_database_from_a_newer_version_is_not_restored() {
        let dir = temp_dir("future");
        let conn = database(&dir, "Work");
        conn.execute(
            "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (99, 'x', 'x', 0)",
            [],
        )
        .unwrap();
        create_daily(&conn, &dir, day(12, 16), false).unwrap_err();
        // Written by hand: a snapshot of a newer database.
        let path = dir.join("backups/daily").join(daily_name(day(12, 16)));
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        snapshot(&conn, &path).unwrap();
        assert_eq!(
            stage_restore(&dir, "daily/pewit-daily-2026-12-16.sqlite3"),
            Err(BackupError::Unusable)
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_staged_file_that_went_bad_is_dropped_and_the_current_database_stays() {
        let dir = temp_dir("badpending");
        drop(database(&dir, "Keep"));
        fs::write(dir.join(PENDING), b"garbage").unwrap();
        assert_eq!(apply_pending(&dir, 1), Err(BackupError::Unusable));
        assert!(!restore_pending(&dir));
        assert_eq!(space_name(&dir), "Keep");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_restore_works_when_the_current_database_is_damaged() {
        let dir = temp_dir("damaged");
        let conn = database(&dir, "Good");
        create_daily(&conn, &dir, day(12, 16), false).unwrap();
        drop(conn);
        fs::write(dir.join(DB_FILE), b"this is not a database").unwrap();
        stage_restore(&dir, "daily/pewit-daily-2026-12-16.sqlite3").unwrap();
        assert!(apply_pending(&dir, 9).unwrap());
        assert_eq!(space_name(&dir), "Good");
        let kept = list(&dir)
            .into_iter()
            .find(|b| b.kind == BackupKind::BeforeRestore);
        assert!(
            kept.is_some(),
            "the damaged file is kept for the user to look at"
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
