//! Names and rules of the database backups, with no file system in it.
//!
//! Three kinds live in their own folders under `backups/`, each pruned on its own:
//! - `daily/`: one snapshot per local day, the newest 7 are kept;
//! - the folder itself: the copy taken before a migration (see `store::db`), the newest 5;
//! - `restore/`: the database that a restore replaced, the newest 3.

use chrono::NaiveDate;
use serde::Serialize;
use ts_rs::TS;

pub const DAILY_DIR: &str = "daily";
pub const RESTORE_DIR: &str = "restore";
pub const KEEP_DAILY: usize = 7;
pub const KEEP_RESTORE: usize = 3;

const DAILY_PREFIX: &str = "pewit-daily-";
const RESTORE_PREFIX: &str = "pewit-before-restore-";
const SUFFIX: &str = ".sqlite3";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum BackupKind {
    /// The automatic snapshot of a day.
    Daily,
    /// Taken before the database was updated to a new version of Pewit.
    BeforeUpdate,
    /// The database that a restore replaced.
    BeforeRestore,
}

/// A backup that can be restored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BackupInfo {
    /// What to pass to restore: the kind's folder and the file name, never a path.
    pub id: String,
    pub kind: BackupKind,
    /// When the file was written, in UTC milliseconds.
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub size_bytes: u64,
}

pub fn daily_name(date: NaiveDate) -> String {
    format!("{DAILY_PREFIX}{}{SUFFIX}", date.format("%Y-%m-%d"))
}

pub fn restore_name(now_ms: i64) -> String {
    format!("{RESTORE_PREFIX}{now_ms}{SUFFIX}")
}

/// The day of a daily backup's name.
fn daily_date(name: &str) -> Option<NaiveDate> {
    let day = name.strip_prefix(DAILY_PREFIX)?.strip_suffix(SUFFIX)?;
    NaiveDate::parse_from_str(day, "%Y-%m-%d").ok()
}

/// Whether a file name is one that Pewit makes for this kind.
pub fn is_backup_name(kind: BackupKind, name: &str) -> bool {
    match kind {
        BackupKind::Daily => daily_date(name).is_some(),
        BackupKind::BeforeRestore => name
            .strip_prefix(RESTORE_PREFIX)
            .and_then(|rest| rest.strip_suffix(SUFFIX))
            .is_some_and(|ms| !ms.is_empty() && ms.bytes().all(|b| b.is_ascii_digit())),
        BackupKind::BeforeUpdate => name
            .strip_prefix("pewit-before-v")
            .and_then(|rest| rest.strip_suffix(SUFFIX))
            .is_some_and(|rest| {
                !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit() || b == b'-')
            }),
    }
}

/// The id used by the UI for a backup: its folder and name.
pub fn id_of(kind: BackupKind, name: &str) -> String {
    match kind {
        BackupKind::Daily => format!("{DAILY_DIR}/{name}"),
        BackupKind::BeforeRestore => format!("{RESTORE_DIR}/{name}"),
        BackupKind::BeforeUpdate => name.to_owned(),
    }
}

/// Reads an id back into the kind and the file name, or `None` for anything else (a path with
/// `..`, another folder, a name Pewit never makes).
pub fn parse_id(id: &str) -> Option<(BackupKind, &str)> {
    let (kind, name) = match id.split_once('/') {
        Some((DAILY_DIR, name)) => (BackupKind::Daily, name),
        Some((RESTORE_DIR, name)) => (BackupKind::BeforeRestore, name),
        Some(_) => return None,
        None => (BackupKind::BeforeUpdate, id),
    };
    is_backup_name(kind, name).then_some((kind, name))
}

/// True when no snapshot exists for `today` yet.
pub fn daily_due(names: &[String], today: NaiveDate) -> bool {
    !names.iter().any(|name| daily_date(name) == Some(today))
}

/// The daily snapshots to delete so that the newest `keep` remain (by the day in the name, not by
/// the file time, which a copy or a restore of the folder can change).
pub fn daily_to_prune(names: &[String], keep: usize) -> Vec<String> {
    let mut days: Vec<(NaiveDate, &String)> = names
        .iter()
        .filter_map(|name| Some((daily_date(name)?, name)))
        .collect();
    days.sort_by_key(|day| std::cmp::Reverse(day.0));
    days.into_iter()
        .skip(keep)
        .map(|(_, name)| name.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(m: u32, d: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(2026, m, d).unwrap()
    }

    #[test]
    fn names_are_made_and_recognised_per_kind() {
        let daily = daily_name(day(12, 16));
        assert_eq!(daily, "pewit-daily-2026-12-16.sqlite3");
        assert!(is_backup_name(BackupKind::Daily, &daily));
        assert!(is_backup_name(
            BackupKind::BeforeRestore,
            &restore_name(1_765_000_000_000)
        ));
        assert!(is_backup_name(
            BackupKind::BeforeUpdate,
            "pewit-before-v4-1765000000000.sqlite3"
        ));
        for wrong in [
            "",
            "pewit-daily-2026-13-40.sqlite3",
            "pewit-daily-.sqlite3",
            "x.sqlite3",
            "pewit-daily-2026-12-16.sqlite3-wal",
        ] {
            assert!(!is_backup_name(BackupKind::Daily, wrong), "{wrong}");
        }
        assert!(!is_backup_name(
            BackupKind::BeforeRestore,
            "pewit-before-restore-abc.sqlite3"
        ));
        assert!(!is_backup_name(
            BackupKind::BeforeUpdate,
            "pewit-before-v-.sqlite3x"
        ));
    }

    #[test]
    fn an_id_is_read_back_and_nothing_else_is_accepted() {
        let daily = id_of(BackupKind::Daily, &daily_name(day(1, 2)));
        assert_eq!(
            parse_id(&daily),
            Some((BackupKind::Daily, "pewit-daily-2026-01-02.sqlite3"))
        );
        let restore = id_of(BackupKind::BeforeRestore, &restore_name(5));
        assert_eq!(
            parse_id(&restore).map(|(kind, _)| kind),
            Some(BackupKind::BeforeRestore)
        );
        assert_eq!(
            parse_id("pewit-before-v3-10.sqlite3").map(|(kind, _)| kind),
            Some(BackupKind::BeforeUpdate)
        );
        for hostile in [
            "../pewit.sqlite3",
            "daily/../pewit.sqlite3",
            "daily/../../pewit.sqlite3",
            "/etc/passwd",
            "daily/pewit-daily-2026-01-02.sqlite3/..",
            "restore/pewit-daily-2026-01-02.sqlite3",
            "daily/sub/pewit-daily-2026-01-02.sqlite3",
            "other/pewit-daily-2026-01-02.sqlite3",
            "pewit.sqlite3",
            "",
        ] {
            assert_eq!(parse_id(hostile), None, "{hostile}");
        }
    }

    #[test]
    fn a_snapshot_is_due_until_there_is_one_for_today() {
        let names = vec![
            daily_name(day(12, 14)),
            daily_name(day(12, 15)),
            "notes.txt".into(),
        ];
        assert!(daily_due(&names, day(12, 16)));
        assert!(!daily_due(&names, day(12, 15)));
        assert!(daily_due(&[], day(12, 16)));
    }

    #[test]
    fn the_oldest_snapshots_go_first_by_the_day_in_the_name() {
        let names: Vec<String> = (1..=10).rev().map(|d| daily_name(day(12, d))).collect();
        let mut gone = daily_to_prune(&names, KEEP_DAILY);
        gone.sort();
        assert_eq!(
            gone,
            [
                daily_name(day(12, 1)),
                daily_name(day(12, 2)),
                daily_name(day(12, 3))
            ]
        );
        assert!(daily_to_prune(&names[..7], KEEP_DAILY).is_empty());
        // Files that are not snapshots are never pruned.
        assert!(daily_to_prune(&["readme.txt".to_owned()], 0).is_empty());
    }
}
