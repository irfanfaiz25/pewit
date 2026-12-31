//! Daily backups and restore, on the native side: a thread that takes the snapshot (and purges
//! items deleted more than 30 days ago), and the commands of the Settings screen.
//!
//! The snapshot is taken shortly after launch and then re-checked every hour, so a Mac that stays
//! on for weeks still gets one per day. A restore is staged and applied at the next start (see
//! `store::backup`), so the app is restarted for it.

use std::path::PathBuf;
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::domain::backups::BackupInfo;
use crate::services::Services;
use crate::store::backup::{self, BackupError};

/// How long after launch the first snapshot is taken: the app starts first.
const FIRST_DELAY: Duration = Duration::from_secs(20);
/// How often the thread looks whether today has a snapshot.
const CHECK_EVERY: Duration = Duration::from_secs(60 * 60);
/// The restart waits this long, so the answer reaches the screen first.
const RESTART_DELAY: Duration = Duration::from_millis(400);

/// The folder of the database and its backups. Managed by Tauri.
pub struct DataDir(pub PathBuf);

/// Starts the thread that takes the daily snapshot and purges old deleted items.
pub fn start(services: Arc<Services>, data_dir: PathBuf) {
    let spawned = thread::Builder::new()
        .name("pewit-backup".into())
        .spawn(move || {
            thread::sleep(FIRST_DELAY);
            loop {
                // Before today's snapshot, so that one has them sealed. Again each time, because the enclave does nothing
                // while the screen is locked.
                if let Err(error) = services.secrets_seal_plain() {
                    eprintln!("could not seal the secrets of before: {error}");
                }
                if let Err(error) = services.backup_daily(&data_dir, false) {
                    eprintln!("could not take the daily backup: {error:?}");
                }
                // Startup purges too, but a Mac that stays on for weeks must not keep deleted
                // items past their 30 days; the check is one cheap query when nothing is due.
                if let Err(error) = services.purge_deleted() {
                    eprintln!("could not purge old deleted items: {error}");
                }
                thread::sleep(CHECK_EVERY);
            }
        });
    if let Err(error) = spawned {
        eprintln!("could not start the backup thread: {error}");
    }
}

#[tauri::command]
pub fn backups_list(dir: State<'_, DataDir>) -> Vec<BackupInfo> {
    backup::list(&dir.0)
}

/// "Back up now": replaces today's snapshot with the current data.
#[tauri::command]
pub async fn backups_create(
    services: State<'_, crate::commands::DataServices>,
    dir: State<'_, DataDir>,
) -> Result<(), BackupError> {
    let services = Arc::clone(&services.0);
    let data_dir = dir.0.clone();
    tauri::async_runtime::spawn_blocking(move || services.backup_daily(&data_dir, true))
        .await
        .map_err(|_| BackupError::Io)??;
    Ok(())
}

/// "Delete old backups", after some text was made secret (D-200): a new one first, then the others go.
#[tauri::command]
pub async fn backups_replace(
    services: State<'_, crate::commands::DataServices>,
    dir: State<'_, DataDir>,
) -> Result<(), BackupError> {
    let services = Arc::clone(&services.0);
    let data_dir = dir.0.clone();
    tauri::async_runtime::spawn_blocking(move || services.backups_replace(&data_dir))
        .await
        .map_err(|_| BackupError::Io)?
}

/// Stages a restore and restarts Pewit to apply it.
#[tauri::command]
pub fn backups_restore(
    app: AppHandle,
    dir: State<'_, DataDir>,
    id: String,
) -> Result<(), BackupError> {
    backup::stage_restore(&dir.0, &id)?;
    thread::spawn(move || {
        thread::sleep(RESTART_DELAY);
        super::last_run::leave();
        app.restart();
    });
    Ok(())
}
