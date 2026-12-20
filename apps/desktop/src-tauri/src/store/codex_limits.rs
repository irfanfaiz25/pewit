//! Finding Codex's latest plan limits on disk (17H, D-126): the end of the newest log under `~/.codex/sessions`
//! (`YYYY/MM/DD/rollout-*.jsonl`). Read-only and bounded: at most a few day folders are listed and only the last
//! 256 KB of one file is read. The result is kept until that file's size or time changes.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use crate::domain::usage::codex_limits;
use crate::domain::usage::limits::ClaudeLimits;

/// How much of the end of the file is read: a token count is written after every answer.
const TAIL_BYTES: u64 = 256 * 1024;
/// How many day folders, newest first, are looked into for a log.
const DAYS_LOOKED_AT: usize = 3;

type Stamp = (PathBuf, u64, Option<SystemTime>);
static CACHE: Mutex<Option<(Stamp, Option<ClaudeLimits>)>> = Mutex::new(None);

/// The entries of `dir` that are folders with all-digit names, newest (largest) first.
fn dated(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .filter(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        })
        .collect();
    found.sort();
    found.reverse();
    found
}

/// The newest `.jsonl` log in the newest day folders, by modification time.
pub fn newest_log(root: &Path) -> Option<PathBuf> {
    let mut days = Vec::new();
    'outer: for year in dated(root) {
        for month in dated(&year) {
            for day in dated(&month) {
                days.push(day);
                if days.len() == DAYS_LOOKED_AT {
                    break 'outer;
                }
            }
        }
    }
    days.iter()
        .filter_map(|day| std::fs::read_dir(day).ok())
        .flat_map(|entries| entries.flatten())
        .filter(|e| e.path().extension().is_some_and(|x| x == "jsonl"))
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .max()
        .map(|(_, path)| path)
}

fn tail(path: &Path, length: u64) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let start = length.saturating_sub(TAIL_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut bytes = Vec::new();
    file.take(TAIL_BYTES).read_to_end(&mut bytes).ok()?;
    // The first line may be cut in half; dropping it costs nothing (only the last good line counts).
    let text = String::from_utf8_lossy(&bytes).into_owned();
    Some(if start > 0 {
        text.split_once('\n')
            .map(|(_, rest)| rest.to_string())
            .unwrap_or_default()
    } else {
        text
    })
}

/// What the newest Codex log last said about the plan's limits, if anything.
pub fn read(root: &Path) -> Option<ClaudeLimits> {
    let path = newest_log(root)?;
    let meta = std::fs::metadata(&path).ok()?;
    let stamp: Stamp = (path.clone(), meta.len(), meta.modified().ok());
    if let Ok(cache) = CACHE.lock()
        && let Some((kept, found)) = cache.as_ref()
        && *kept == stamp
    {
        return *found;
    }
    let found = tail(&path, meta.len()).and_then(|text| codex_limits::last_in(&text));
    if let Ok(mut cache) = CACHE.lock() {
        *cache = Some((stamp, found));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_newest_log_is_found_and_its_last_windows_read() {
        let root = std::env::temp_dir().join(format!(
            "pewit-codex-limits-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        assert!(read(&root).is_none(), "no folder, nothing");
        let old = root.join("2026/12/19");
        let new = root.join("2026/12/20");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::create_dir_all(&new).unwrap();
        std::fs::create_dir_all(root.join("notes")).unwrap();
        let line = |percent: f64| {
            format!(
                r#"{{"timestamp":"2026-12-20T10:00:00.000Z","type":"event_msg","payload":{{"type":"token_count","rate_limits":{{"primary":{{"used_percent":{percent},"window_minutes":300,"resets_at":1797771600}},"secondary":null}}}}}}"#
            )
        };
        std::fs::write(old.join("rollout-a.jsonl"), line(1.0)).unwrap();
        std::fs::write(
            new.join("rollout-b.jsonl"),
            format!("{}\n{}\n", line(5.0), line(9.0)),
        )
        .unwrap();
        assert_eq!(newest_log(&root), Some(new.join("rollout-b.jsonl")));
        assert_eq!(read(&root).unwrap().five_hour.unwrap().used_percent, 9.0);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn only_the_end_of_a_long_log_is_read_and_a_cut_first_line_is_dropped() {
        let dir = std::env::temp_dir().join(format!(
            "pewit-codex-tail-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("log.jsonl");
        let filler = "x".repeat(300 * 1024);
        std::fs::write(&file, format!("{filler}\nlast\n")).unwrap();
        let length = std::fs::metadata(&file).unwrap().len();
        let text = tail(&file, length).unwrap();
        assert_eq!(text, "last\n");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
