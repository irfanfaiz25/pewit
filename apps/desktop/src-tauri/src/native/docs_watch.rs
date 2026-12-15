//! Watches the docs folder and keeps the doc index in step with edits made by other programs.
//!
//! Events are collected until the folder has been quiet for a moment (editors write in several
//! steps), then the places that changed are reconciled in one go (`Services::docs_sync`) and the
//! windows are told which docs changed. The index is the only thing that is ever updated; no file
//! is touched. Nothing starts until a Space has a docs folder, so the first access to the
//! Documents folder happens when the user makes their first doc, not at launch.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Manager};

use crate::commands::{DataServices, changed};
use crate::domain::docpath::{SyncTarget, sync_target};
use crate::domain::error::Entity;

/// How long the folder must be quiet before the changes are looked at.
const QUIET: Duration = Duration::from_millis(300);
/// More distinct files than this in one burst (a `git checkout`, a sync client) are handled by
/// scanning their folders instead of one by one.
const MANY_FILES: usize = 50;

/// The docs folder and, once it exists, the watcher on it. Managed by Tauri.
pub struct DocsWatch {
    root: PathBuf,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

/// The places an event is about. Only changes count (not reads), and only paths below `root` that
/// Pewit indexes.
fn targets_of(root: &Path, event: &Event) -> Vec<SyncTarget> {
    if !matches!(
        event.kind,
        EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_) | EventKind::Any
    ) {
        return Vec::new();
    }
    event
        .paths
        .iter()
        .filter_map(|path| {
            let relative = path.strip_prefix(root).ok()?;
            let parts: Option<Vec<&str>> = relative
                .components()
                .map(|c| c.as_os_str().to_str())
                .collect();
            sync_target(&parts?)
        })
        .collect()
}

/// Starts watching `root`; every burst of changes arrives as one list of places on `tx`.
fn watch(root: &Path, tx: Sender<Vec<SyncTarget>>) -> notify::Result<RecommendedWatcher> {
    // The system reports real paths (`/private/var/...`), so compare against the real root.
    let real_root = root.canonicalize().unwrap_or_else(|_| root.to_path_buf());
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
        if let Ok(event) = result {
            let targets = targets_of(&real_root, &event);
            if !targets.is_empty() {
                let _ = tx.send(targets);
            }
        }
    })?;
    watcher.watch(root, RecursiveMode::Recursive)?;
    Ok(watcher)
}

/// Waits for changes, lets them settle, and hands each settled batch to `handle`. Ends when the
/// watcher (and so the sender) is gone.
fn settle(
    rx: &Receiver<Vec<SyncTarget>>,
    quiet: Duration,
    mut handle: impl FnMut(Vec<SyncTarget>),
) {
    while let Ok(first) = rx.recv() {
        let mut batch = first;
        loop {
            match rx.recv_timeout(quiet) {
                Ok(more) => batch.extend(more),
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => {
                    handle(batch);
                    return;
                }
            }
        }
        handle(batch);
    }
}

/// A big burst becomes a scan of the folders it touched.
fn condense(batch: Vec<SyncTarget>) -> Vec<SyncTarget> {
    let mut distinct: Vec<SyncTarget> = Vec::new();
    for target in batch {
        if !distinct.contains(&target) {
            distinct.push(target);
        }
    }
    if distinct.len() <= MANY_FILES {
        return distinct;
    }
    let mut folders: Vec<SyncTarget> = Vec::new();
    for target in distinct {
        let folder = match target {
            SyncTarget::File { folder, .. } | SyncTarget::Folder { folder } => folder,
        };
        let target = SyncTarget::Folder { folder };
        if !folders.contains(&target) {
            folders.push(target);
        }
    }
    folders
}

fn reconcile(app: &AppHandle, targets: &[SyncTarget]) {
    let services = std::sync::Arc::clone(&app.state::<DataServices>().0);
    match services.docs_sync(targets) {
        Ok(ids) if !ids.is_empty() => changed(app, Entity::Doc, ids),
        Ok(_) => {}
        Err(error) => eprintln!("could not update the docs from the files: {error}"),
    }
}

/// Registers the watcher state, catches up with what changed while Pewit was closed, and starts
/// watching, all off the main thread. Does nothing when no Space has a docs folder yet.
pub fn start(app: &AppHandle, root: PathBuf) {
    app.manage(DocsWatch {
        root,
        watcher: Mutex::new(None),
    });
    let app = app.clone();
    thread::spawn(move || {
        let services = std::sync::Arc::clone(&app.state::<DataServices>().0);
        if !services.docs_in_use().unwrap_or(false) {
            return;
        }
        match services.docs_sync_all() {
            Ok(ids) if !ids.is_empty() => changed(&app, Entity::Doc, ids),
            Ok(_) => {}
            Err(error) => eprintln!("could not catch up with the docs folder: {error}"),
        }
        // Docs that are not in the search index yet (made before it existed).
        if let Err(error) = services.docs_reindex_missing() {
            eprintln!("could not index the docs for search: {error}");
        }
        ensure(&app);
    });
}

/// Starts the watcher if it is not running and the docs folder exists. Called at launch and after
/// the first doc is created.
pub fn ensure(app: &AppHandle) {
    let Some(state) = app.try_state::<DocsWatch>() else {
        return;
    };
    let mut running = state.watcher.lock().unwrap_or_else(PoisonError::into_inner);
    if running.is_some() || !state.root.is_dir() {
        return;
    }
    let (tx, rx) = mpsc::channel();
    match watch(&state.root, tx) {
        Ok(watcher) => {
            *running = Some(watcher);
            let app = app.clone();
            thread::spawn(move || {
                settle(&rx, QUIET, |batch| reconcile(&app, &condense(batch)));
            });
        }
        Err(error) => eprintln!("could not watch the docs folder: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::time::Instant;

    use notify::event::{AccessKind, CreateKind, ModifyKind, RemoveKind};

    use super::*;

    fn event(kind: EventKind, paths: &[&str]) -> Event {
        let mut event = Event::new(kind);
        for path in paths {
            event = event.add_path(PathBuf::from(path));
        }
        event
    }

    fn file(folder: &str, name: &str) -> SyncTarget {
        SyncTarget::File {
            folder: folder.into(),
            file: name.into(),
        }
    }

    #[test]
    fn changes_to_markdown_files_below_the_root_are_targets() {
        let root = Path::new("/docs");
        let modified = event(
            EventKind::Modify(ModifyKind::Any),
            &["/docs/Work/plan.md", "/docs/Work"],
        );
        assert_eq!(
            targets_of(root, &modified),
            [
                file("Work", "plan.md"),
                SyncTarget::Folder {
                    folder: "Work".into()
                }
            ]
        );
        assert_eq!(
            targets_of(
                root,
                &event(EventKind::Create(CreateKind::File), &["/docs/Home/a.md"])
            ),
            [file("Home", "a.md")]
        );
        assert_eq!(
            targets_of(
                root,
                &event(EventKind::Remove(RemoveKind::File), &["/docs/Home/a.md"])
            ),
            [file("Home", "a.md")]
        );
    }

    #[test]
    fn reads_other_places_and_noise_are_not_targets() {
        let root = Path::new("/docs");
        assert!(
            targets_of(
                root,
                &event(EventKind::Access(AccessKind::Any), &["/docs/Work/plan.md"])
            )
            .is_empty()
        );
        for path in [
            "/elsewhere/Work/plan.md",
            "/docs",
            "/docs/.trash/id.md",
            "/docs/Work/.plan.md.1-0.tmp",
            "/docs/Work/.DS_Store",
            "/docs/Work/notes.txt",
            "/docs/Work/sub/deep.md",
        ] {
            assert!(
                targets_of(root, &event(EventKind::Modify(ModifyKind::Any), &[path])).is_empty(),
                "{path}"
            );
        }
    }

    #[test]
    fn a_burst_is_one_batch_and_duplicates_are_dropped() {
        let (tx, rx) = mpsc::channel();
        let sender = thread::spawn(move || {
            for _ in 0..5 {
                tx.send(vec![file("Work", "a.md")]).unwrap();
                thread::sleep(Duration::from_millis(10));
            }
            tx.send(vec![file("Work", "b.md")]).unwrap();
            // Quiet for longer than the pause: the next one is a second batch.
            thread::sleep(Duration::from_millis(150));
            tx.send(vec![file("Home", "c.md")]).unwrap();
        });
        let mut batches: Vec<Vec<SyncTarget>> = Vec::new();
        settle(&rx, Duration::from_millis(80), |batch| {
            batches.push(condense(batch))
        });
        sender.join().unwrap();
        assert_eq!(batches.len(), 2);
        assert_eq!(batches[0], [file("Work", "a.md"), file("Work", "b.md")]);
        assert_eq!(batches[1], [file("Home", "c.md")]);
    }

    #[test]
    fn a_huge_burst_becomes_a_scan_of_its_folders() {
        let batch: Vec<SyncTarget> = (0..120)
            .map(|n| file(if n % 2 == 0 { "Work" } else { "Home" }, &format!("{n}.md")))
            .collect();
        assert_eq!(
            condense(batch),
            [
                SyncTarget::Folder {
                    folder: "Work".into()
                },
                SyncTarget::Folder {
                    folder: "Home".into()
                }
            ]
        );
        let small = vec![file("Work", "a.md"), file("Work", "a.md")];
        assert_eq!(condense(small), [file("Work", "a.md")]);
    }

    /// The real thing: a file written in a folder under a watched root arrives as a target.
    #[test]
    fn the_system_reports_a_file_written_in_the_watched_folder() {
        let root = std::env::temp_dir().join(format!("pewit-watch-{}", std::process::id()));
        fs::create_dir_all(root.join("Work")).unwrap();
        let (tx, rx) = mpsc::channel();
        let watcher = watch(&root, tx).unwrap();
        // The watcher needs a moment to be ready before the first write is seen.
        thread::sleep(Duration::from_millis(300));
        fs::write(root.join("Work").join("plan.md"), "# hi").unwrap();

        let deadline = Instant::now() + Duration::from_secs(10);
        let mut seen = false;
        while Instant::now() < deadline && !seen {
            if let Ok(batch) = rx.recv_timeout(Duration::from_millis(200)) {
                seen = batch.contains(&file("Work", "plan.md"));
            }
        }
        drop(watcher);
        let _ = fs::remove_dir_all(&root);
        assert!(seen, "no event for the new file");
    }
}
