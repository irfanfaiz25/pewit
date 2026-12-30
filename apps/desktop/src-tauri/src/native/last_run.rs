//! Notices that the run before did not end by itself, and finds what macOS wrote about it (21A). The rules and the text are
//! in `domain/stop.rs`. Nothing is sent anywhere: the person sees the text and copies it, or not.
//!
//! The panic hook (`crashlog.rs`) knows only about Rust. A crash inside macOS, such as KI-062, never comes by there, so a
//! small file says that Pewit runs, and goes when it quits.

#![allow(unsafe_code)] // The handler for exceptions of macOS.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use objc2::msg_send;
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2_foundation::NSString;

use super::crashlog;
use crate::domain::stop::{LastStop, Mark, Own, Report, Stop, report_text};

/// The process and the bundle, as macOS names them in a report.
const PROCESS: &str = "pewit-";
const BUNDLE: &str = "app.pewit.desktop";
const MARK: &str = "running.json";
const STOP: &str = "last-stop.json";
/// A report is about 100 KB; anything much larger is not read.
const MAX_REPORT: u64 = 4 * 1024 * 1024;
/// Older than this it is no news any more.
const SHOWN_FOR_MS: i64 = 30 * 24 * 60 * 60 * 1000;
/// A clock that was set a little between two looks must not hide a report.
const SLACK: Duration = Duration::from_secs(60);

/// The data folder of this run, for the handler and for leaving.
static HERE: OnceLock<PathBuf> = OnceLock::new();
static NOTICED: AtomicBool = AtomicBool::new(false);

fn now_ms() -> i64 {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    now.map_or(0, |at| i64::try_from(at.as_millis()).unwrap_or(0))
}

fn read<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

fn write<T: serde::Serialize>(path: &Path, value: &T) {
    let done = serde_json::to_string(value)
        .map_err(std::io::Error::other)
        .and_then(|text| fs::write(path, text));
    if let Err(error) = done {
        eprintln!("could not write {}: {error}", path.display());
    }
}

/// Starts this run: remembers a run before it that did not end by itself, and marks this one. Only for the Pewit that has the
/// lock of the folder.
pub fn begin(data_dir: &Path) {
    let mark = data_dir.join(MARK);
    if mark.exists() {
        // A mark that cannot be read says as much: it is only cut short when Pewit is.
        let run = read(&mark).unwrap_or(Mark {
            pid: 0,
            version: String::new(),
            started_at: 0,
        });
        let stop = Stop {
            run,
            noticed_at: now_ms(),
        };
        write(&data_dir.join(STOP), &stop);
        NOTICED.store(true, Ordering::Relaxed);
    }
    let run = Mark {
        pid: std::process::id(),
        version: env!("CARGO_PKG_VERSION").to_owned(),
        started_at: now_ms(),
    };
    write(&mark, &run);
    let _ = HERE.set(data_dir.to_path_buf());
}

/// Whether this run began by noticing that the one before stopped.
pub fn noticed() -> bool {
    NOTICED.load(Ordering::Relaxed)
}

/// This run ends by itself: Pewit quits, or starts anew.
pub fn leave() {
    if let Some(data_dir) = HERE.get() {
        let _ = fs::remove_file(data_dir.join(MARK));
    }
}

/// Where macOS puts the reports of this person's apps.
fn reports_of_macos(home: &str) -> PathBuf {
    Path::new(home).join("Library/Logs/DiagnosticReports")
}

/// The report about a run, newest first, so the few of Pewit are read and no others.
fn find_report(folder: &Path, run: &Mark) -> Option<Report> {
    let since = UNIX_EPOCH + Duration::from_millis(u64::try_from(run.started_at).unwrap_or(0));
    let since = since.checked_sub(SLACK).unwrap_or(UNIX_EPOCH);
    let mut found: Vec<(SystemTime, PathBuf)> = fs::read_dir(folder)
        .ok()?
        .filter_map(Result::ok)
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            name.starts_with(PROCESS) && name.ends_with(".ips")
        })
        .filter_map(|entry| {
            let info = entry.metadata().ok()?;
            let at = info.modified().ok()?;
            (info.is_file() && info.len() <= MAX_REPORT && at >= since).then(|| (at, entry.path()))
        })
        .collect();
    found.sort_by_key(|(at, _)| std::cmp::Reverse(*at));
    found
        .into_iter()
        .take(20)
        .find_map(|(_, path)| Report::of(&fs::read_to_string(path).ok()?, run, BUNDLE))
}

/// What there is to show about the last run that did not end by itself. Read when it is asked for: macOS may write its report
/// some seconds after Pewit was started again.
pub fn last_stop(data_dir: &Path) -> Option<LastStop> {
    let home = std::env::var("HOME").unwrap_or_default();
    last_stop_in(data_dir, &reports_of_macos(&home), &home)
        .filter(|stop| now_ms() - stop.at < SHOWN_FOR_MS)
}

fn last_stop_in(data_dir: &Path, folder: &Path, home: &str) -> Option<LastStop> {
    let stop: Stop = read(&data_dir.join(STOP))?;
    let run = &stop.run;
    let own = crashlog::newest(data_dir, run.started_at)
        .filter(|(at, _)| run.started_at > 0 && *at <= stop.noticed_at)
        .map(|(at, text)| Own {
            at,
            message: crashlog::line_of(&text, "message:"),
            place: crashlog::line_of(&text, "where:"),
        });
    let report = find_report(folder, run);
    Some(LastStop {
        at: own.as_ref().map_or(stop.noticed_at, |own| own.at),
        version: run.version.clone(),
        report: report_text(run, report.as_ref(), own.as_ref(), home),
    })
}

type Handler = unsafe extern "C-unwind" fn(*mut AnyObject);

#[link(name = "Foundation", kind = "framework")]
unsafe extern "C" {
    fn NSSetUncaughtExceptionHandler(handler: Option<Handler>);
    fn NSGetUncaughtExceptionHandler() -> Option<Handler>;
}

static BEFORE: OnceLock<Option<Handler>> = OnceLock::new();

/// An exception of macOS that nothing caught, a moment before it ends Pewit. The report of macOS leaves its reason out.
unsafe extern "C-unwind" fn exception(thrown: *mut AnyObject) {
    // SAFETY: an NSException, whose name and reason are strings or nil.
    let words = unsafe {
        let name: Option<Retained<NSString>> = msg_send![thrown, name];
        let reason: Option<Retained<NSString>> = msg_send![thrown, reason];
        [name, reason].map(|text| text.map(|text| text.to_string()).unwrap_or_default())
    };
    if let Some(data_dir) = HERE.get() {
        let [name, reason] = words;
        let message = format!("{name}: {reason}").replace('\n', " ");
        let now = now_ms();
        let thread = std::thread::current()
            .name()
            .unwrap_or("(unnamed)")
            .to_owned();
        let version = env!("CARGO_PKG_VERSION");
        let text = crashlog::format_report(version, now, &thread, &message, "macOS", "(none)");
        let _ = crashlog::write_report(data_dir, now, &text);
    }
    if let Some(Some(before)) = BEFORE.get() {
        // SAFETY: the handler that was there, called as it would have been.
        unsafe { before(thrown) };
    }
}

/// Writes down why macOS ends Pewit, when it does.
pub fn watch_exceptions() {
    // SAFETY: plain functions of Foundation; the handler has the signature they want and lives as long as the program.
    unsafe {
        if BEFORE.set(NSGetUncaughtExceptionHandler()).is_ok() {
            NSSetUncaughtExceptionHandler(Some(exception));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-run-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn mark(dir: &Path, pid: u32, started_at: i64) {
        let run = Mark {
            pid,
            version: "1.0.0".into(),
            started_at,
        };
        write(&dir.join(MARK), &run);
    }

    fn ips(pid: u32) -> String {
        format!("{{\"bundleID\":\"{BUNDLE}\"}}\n{{\"pid\":{pid},\"modelCode\":\"Mac17,2\"}}")
    }

    #[test]
    fn a_run_that_left_its_mark_is_told_with_the_report_of_macos() {
        let (dir, folder) = (temp("left"), temp("left-reports"));
        mark(&dir, 42, now_ms() - 5_000);
        // `begin` keeps the folder for the whole program, so its first half is done here by hand.
        let stop = Stop {
            run: read(&dir.join(MARK)).unwrap(),
            noticed_at: now_ms(),
        };
        write(&dir.join(STOP), &stop);
        assert_eq!(
            last_stop_in(&dir, &folder, "/Users/x").unwrap().report,
            None
        );

        fs::write(folder.join("pewit-2026-12-28-1.ips"), ips(41)).unwrap();
        fs::write(folder.join("other-2026-12-28-1.ips"), ips(42)).unwrap();
        assert_eq!(
            last_stop_in(&dir, &folder, "/Users/x").unwrap().report,
            None
        );
        fs::write(folder.join("pewit-2026-12-28-2.ips"), ips(42)).unwrap();
        let told = last_stop_in(&dir, &folder, "/Users/x").unwrap();
        assert_eq!(told.version, "1.0.0");
        assert!(told.report.unwrap().contains("Mac17,2"));
        for folder in [dir, folder] {
            fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn our_own_report_counts_only_when_it_is_of_that_run() {
        let (dir, folder) = (temp("own"), temp("own-reports"));
        let write_own = |at, message| {
            let text = crashlog::format_report("1.0.0", at, "main", message, "a.rs:1", "");
            crashlog::write_report(&dir, at, &text).unwrap();
        };
        write_own(500, "an older one");
        let run = Mark {
            pid: 7,
            version: "1.0.0".into(),
            started_at: 1_000,
        };
        write(
            &dir.join(STOP),
            &Stop {
                run,
                noticed_at: 9_000,
            },
        );
        assert_eq!(last_stop_in(&dir, &folder, "").unwrap().report, None);
        write_own(4_000, "NSRangeException: why");
        let told = last_stop_in(&dir, &folder, "").unwrap();
        assert_eq!(told.at, 4_000);
        assert!(told.report.unwrap().contains("NSRangeException: why"));
        for folder in [dir, folder] {
            fs::remove_dir_all(folder).unwrap();
        }
    }

    #[test]
    fn nothing_is_told_when_every_run_ended_by_itself() {
        let dir = temp("fine");
        assert_eq!(last_stop_in(&dir, &dir, ""), None);
        fs::remove_dir_all(dir).unwrap();
    }
}
