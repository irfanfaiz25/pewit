//! Keeps the usage counts in step with the agent logs (Phase 17B, D-103, D-117).
//!
//! Nothing runs until the person turns the reader on (it is off by default, and no macOS permission is asked at
//! launch). When it is on: one full pass in the background, then a watcher on the two log folders; changed files
//! are read again from where they stopped, in bursts at most a few seconds apart. Turning it off stops all of it.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter, Manager};

use crate::commands::DataServices;
use crate::store::usage_logs::{ExtraRoot, LogRoots};

/// How long the logs must be quiet before the changes are read.
const QUIET: Duration = Duration::from_millis(500);
/// A log written without a pause is still read this often.
const LONGEST_WAIT: Duration = Duration::from_secs(3);
/// Sent to every window after a pass that counted something.
const USAGE_CHANGED: &str = "usage:changed";

struct Running {
    stop: Arc<AtomicBool>,
    _watcher: Option<RecommendedWatcher>,
}

/// The reader's running state. Managed by Tauri.
pub struct UsageWatch {
    roots: Option<LogRoots>,
    running: Mutex<Option<Running>>,
}

/// Collects the changed paths into bursts: a burst ends when the logs were quiet for `quiet`, or after `longest`.
fn bursts(
    rx: &Receiver<Vec<PathBuf>>,
    quiet: Duration,
    longest: Duration,
    mut handle: impl FnMut(Vec<PathBuf>),
) {
    while let Ok(first) = rx.recv() {
        let started = Instant::now();
        let mut batch = first;
        let mut ended = false;
        loop {
            let left = longest.saturating_sub(started.elapsed());
            if left.is_zero() {
                break;
            }
            match rx.recv_timeout(quiet.min(left)) {
                Ok(more) => batch.extend(more),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => {
                    ended = true;
                    break;
                }
            }
        }
        batch.sort();
        batch.dedup();
        handle(batch);
        if ended {
            return;
        }
    }
}

fn is_change(event: &Event) -> bool {
    matches!(
        event.kind,
        EventKind::Create(_) | EventKind::Modify(_) | EventKind::Any
    )
}

/// Registers the state and, when the reader is on, starts it. Does nothing else at launch.
pub fn start(app: &AppHandle) {
    super::claude_link::repair(app);
    app.manage(UsageWatch {
        roots: LogRoots::from_env(),
        running: Mutex::new(None),
    });
    let app = app.clone();
    thread::spawn(move || {
        let services = Arc::clone(&app.state::<DataServices>().0);
        if services.usage_enabled_get().unwrap_or(false) {
            enable(&app);
        }
    });
}

/// Starts reading (a full pass in the background, then the watcher). Does nothing when it already runs.
pub fn enable(app: &AppHandle) {
    let Some(state) = app.try_state::<UsageWatch>() else {
        return;
    };
    let Some(usual) = state.roots.clone() else {
        return;
    };
    // The folders the person added (D-122) are read when the reader starts, so changing the list restarts it.
    let extra: Vec<ExtraRoot> = app
        .state::<DataServices>()
        .0
        .usage_sources_get()
        .unwrap_or_default()
        .iter()
        .map(|source| ExtraRoot::new(&source.label, Path::new(&source.path)))
        .collect();
    let roots = usual.with_extra(extra);
    let mut running = state.running.lock().unwrap_or_else(PoisonError::into_inner);
    if running.is_some() {
        return;
    }
    let stop = Arc::new(AtomicBool::new(false));
    // The watcher goes first, so a line written during the first pass is not missed.
    let (tx, rx) = mpsc::channel::<Vec<PathBuf>>();
    let filter = roots.clone();
    let watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
        if let Ok(event) = result
            && is_change(&event)
        {
            let paths: Vec<PathBuf> = event
                .paths
                .into_iter()
                .filter(|path| filter.classify(path).is_some())
                .collect();
            if !paths.is_empty() {
                let _ = tx.send(paths);
            }
        }
    })
    .map(|mut watcher| {
        let added = roots.extra.iter().map(|root| &root.projects);
        for root in [&roots.claude, &roots.codex].into_iter().chain(added) {
            if root.is_dir()
                && let Err(error) = watcher.watch(root, RecursiveMode::Recursive)
            {
                eprintln!("could not watch an agent log folder: {error}");
            }
        }
        watcher
    })
    .map_err(|error| eprintln!("could not watch the agent logs: {error}"))
    .ok();
    *running = Some(Running {
        stop: Arc::clone(&stop),
        _watcher: watcher,
    });
    drop(running);

    let pass_app = app.clone();
    let pass_stop = Arc::clone(&stop);
    let pass_roots = roots.clone();
    thread::spawn(move || {
        let services = Arc::clone(&pass_app.state::<DataServices>().0);
        let report = services.usage_ingest_all(&pass_roots, &pass_stop);
        if report.read > 0 {
            let _ = pass_app.emit(USAGE_CHANGED, ());
        }
        bursts(&rx, QUIET, LONGEST_WAIT, |paths| {
            if pass_stop.load(Ordering::Relaxed) {
                return;
            }
            let report = services.usage_ingest_paths(&pass_roots, &paths, &pass_stop);
            if report.read > 0 {
                let _ = pass_app.emit(USAGE_CHANGED, ());
            }
        });
    });
}

/// Stops reading. The watcher is dropped, so its thread ends; a pass in progress stops between chunks.
pub fn disable(app: &AppHandle) {
    let Some(state) = app.try_state::<UsageWatch>() else {
        return;
    };
    let mut running = state.running.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(current) = running.take() {
        current.stop.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_burst_ends_when_the_logs_go_quiet_and_joins_what_came_before() {
        let (tx, rx) = mpsc::channel();
        tx.send(vec![PathBuf::from("/a")]).unwrap();
        tx.send(vec![PathBuf::from("/b"), PathBuf::from("/a")])
            .unwrap();
        drop(tx);
        let mut seen = Vec::new();
        bursts(
            &rx,
            Duration::from_millis(20),
            Duration::from_secs(1),
            |b| {
                seen.push(b);
            },
        );
        assert_eq!(seen, [vec![PathBuf::from("/a"), PathBuf::from("/b")]]);
    }

    #[test]
    fn a_log_written_without_a_pause_is_still_read_within_the_longest_wait() {
        let (tx, rx) = mpsc::channel();
        let read = Arc::new(AtomicBool::new(false));
        let stop = Arc::clone(&read);
        // Writes until the first read (or gives up): a read that waits for a pause would never come.
        let sender = thread::spawn(move || {
            let started = Instant::now();
            while started.elapsed() < Duration::from_secs(30) {
                if stop.load(Ordering::SeqCst) {
                    return true;
                }
                let _ = tx.send(vec![PathBuf::from("/busy")]);
                thread::sleep(Duration::from_millis(10));
            }
            false
        });
        bursts(
            &rx,
            Duration::from_secs(5),
            Duration::from_millis(100),
            |_| read.store(true, Ordering::SeqCst),
        );
        assert!(sender.join().unwrap(), "no read while the log was written");
    }
}
