//! A local record of crashes: when Pewit panics, a report is written to `logs/` in the data
//! folder, and nothing else happens: no upload, no network, no analytics (SECURITY.md, promise 2).
//!
//! The report has the time, the version, the thread, the message, the place in the code and a
//! backtrace. A panic message can name a value (never a todo's text on purpose, but a
//! failing `expect` could), so reports stay on the Mac and the user decides whether to share one.
//! The release build aborts on a panic (`panic = "abort"`); the hook runs first, so the report
//! exists even then. The newest `KEEP` reports are kept.

use std::backtrace::Backtrace;
use std::fs;
use std::io::{self, Write};
use std::panic::{self, PanicHookInfo};
use std::path::{Path, PathBuf};

/// The folder of the reports, inside the data folder.
pub const LOG_DIR: &str = "logs";
/// How many reports are kept.
const KEEP: usize = 10;
const PREFIX: &str = "crash-";
const SUFFIX: &str = ".log";

/// The text of a report. Pure, so what is in it can be tested.
pub fn format_report(
    version: &str,
    now_ms: i64,
    thread: &str,
    message: &str,
    location: &str,
    backtrace: &str,
) -> String {
    format!(
        "Pewit crash report\n\
         This file stays on your Mac. Pewit never sends it anywhere.\n\
         \n\
         version:  {version}\n\
         time:     {now_ms} (milliseconds since 1970, UTC)\n\
         thread:   {thread}\n\
         where:    {location}\n\
         message:  {message}\n\
         \n\
         backtrace:\n{backtrace}\n"
    )
}

fn message_of(info: &PanicHookInfo<'_>) -> String {
    let payload = info.payload();
    payload
        .downcast_ref::<&str>()
        .map(|text| (*text).to_owned())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "(no message)".to_owned())
}

/// The reports in `dir`, oldest first.
fn reports(dir: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with(PREFIX) && name.ends_with(SUFFIX))
        })
        .collect();
    // The name carries the time, so the names sort by age.
    found.sort();
    found
}

/// The newest report written at or after `since`, as its time and its text.
pub fn newest(data_dir: &Path, since: i64) -> Option<(i64, String)> {
    let path = reports(&data_dir.join(LOG_DIR)).pop()?;
    let name = path.file_name()?.to_str()?.strip_prefix(PREFIX)?;
    let at: i64 = name.get(..16)?.parse().ok()?;
    (at >= since).then(|| fs::read_to_string(&path).ok().map(|text| (at, text)))?
}

/// The line of a report that starts with `name`, without it.
pub fn line_of(report: &str, name: &str) -> String {
    let line = report.lines().find_map(|line| line.strip_prefix(name));
    line.unwrap_or_default().trim().to_owned()
}

/// How many reports there are (for the About box).
pub fn count(data_dir: &Path) -> usize {
    reports(&data_dir.join(LOG_DIR)).len()
}

/// Writes a report and removes the oldest ones beyond `KEEP`. A failure to write is returned so
/// the hook can say so on stderr; it never causes another panic.
pub fn write_report(data_dir: &Path, now_ms: i64, text: &str) -> io::Result<PathBuf> {
    let dir = data_dir.join(LOG_DIR);
    fs::create_dir_all(&dir)?;
    // Zero-padded so that names sort by time; the counter keeps two crashes in a millisecond apart.
    let mut path = dir.join(format!("{PREFIX}{now_ms:016}{SUFFIX}"));
    let mut extra = 1;
    while path.exists() {
        path = dir.join(format!("{PREFIX}{now_ms:016}-{extra}{SUFFIX}"));
        extra += 1;
    }
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)?;
    file.write_all(text.as_bytes())?;
    file.sync_all()?;
    let all = reports(&dir);
    for old in all.iter().take(all.len().saturating_sub(KEEP)) {
        let _ = fs::remove_file(old);
    }
    Ok(path)
}

/// Makes a panic leave a report. The default hook still runs after it, so the message also goes
/// to the terminal in development.
pub fn install(data_dir: PathBuf) {
    let previous = panic::take_hook();
    panic::set_hook(Box::new(move |info| {
        let thread = std::thread::current();
        let location = info.location().map_or_else(
            || "(unknown)".to_owned(),
            |at| format!("{}:{}", at.file(), at.line()),
        );
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |elapsed| i64::try_from(elapsed.as_millis()).unwrap_or(0));
        let text = format_report(
            env!("CARGO_PKG_VERSION"),
            now_ms,
            thread.name().unwrap_or("(unnamed)"),
            &message_of(info),
            &location,
            &Backtrace::force_capture().to_string(),
        );
        if let Err(error) = write_report(&data_dir, now_ms, &text) {
            eprintln!("could not write the crash report: {error}");
        }
        previous(info);
    }));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-crash-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_report_says_what_where_and_that_it_stays_on_the_mac() {
        let text = format_report(
            "0.1.0",
            1_765_000_000_000,
            "main",
            "boom",
            "src/x.rs:10",
            "  0: a\n  1: b",
        );
        for expected in [
            "0.1.0",
            "1765000000000",
            "main",
            "boom",
            "src/x.rs:10",
            "0: a",
            "stays on your Mac",
        ] {
            assert!(text.contains(expected), "{expected}");
        }
    }

    #[test]
    fn reports_are_written_counted_and_only_the_newest_are_kept() {
        let dir = temp();
        assert_eq!(count(&dir), 0);
        for n in 1..=14 {
            write_report(&dir, n, &format!("report {n}")).unwrap();
        }
        assert_eq!(count(&dir), KEEP);
        let names: Vec<String> = reports(&dir.join(LOG_DIR))
            .iter()
            .map(|p| fs::read_to_string(p).unwrap())
            .collect();
        assert_eq!(names.first().map(String::as_str), Some("report 5"));
        assert_eq!(names.last().map(String::as_str), Some("report 14"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn two_crashes_in_the_same_millisecond_are_both_kept() {
        let dir = temp();
        write_report(&dir, 7, "first").unwrap();
        write_report(&dir, 7, "second").unwrap();
        assert_eq!(count(&dir), 2);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn other_files_in_the_folder_are_not_counted_or_deleted() {
        let dir = temp();
        fs::create_dir_all(dir.join(LOG_DIR)).unwrap();
        fs::write(dir.join(LOG_DIR).join("notes.txt"), "mine").unwrap();
        for n in 1..=12 {
            write_report(&dir, n, "x").unwrap();
        }
        assert!(dir.join(LOG_DIR).join("notes.txt").exists());
        assert_eq!(count(&dir), KEEP);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_real_panic_leaves_a_report_with_its_message_and_place() {
        let dir = temp();
        install(dir.clone());
        let outcome = std::thread::Builder::new()
            .name("crash-test".into())
            .spawn(|| {
                let numbers: Vec<i32> = Vec::new();
                #[allow(clippy::panic)]
                if numbers.is_empty() {
                    panic!("deliberate test panic");
                }
            })
            .unwrap()
            .join();
        // Put the usual hook back for the other tests.
        drop(panic::take_hook());
        assert!(outcome.is_err());
        let all = reports(&dir.join(LOG_DIR));
        assert!(!all.is_empty(), "the hook wrote a report");
        let text = fs::read_to_string(&all[0]).unwrap();
        assert!(text.contains("deliberate test panic"));
        assert!(text.contains("crash-test"));
        assert!(text.contains("crashlog.rs"));
        fs::remove_dir_all(dir).unwrap();
    }
}
