//! Facts for the About box, and restarting Pewit.

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use super::backup::DataDir;
use super::docs_folder::ActiveDocsRoot;
use crate::domain::stop::LastStop;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub name: &'static str,
    pub version: &'static str,
    /// A development build says so, because it keeps its data elsewhere and starts differently.
    pub development: bool,
    /// Where the database and its backups are.
    pub data_dir: String,
    pub docs_dir: String,
    /// Where crash reports are written, and how many there are. They stay on this Mac.
    pub logs_dir: String,
    pub crash_reports: usize,
}

#[tauri::command]
pub fn app_about(dir: State<'_, DataDir>, docs: State<'_, ActiveDocsRoot>) -> About {
    About {
        name: "Pewit",
        version: env!("CARGO_PKG_VERSION"),
        development: cfg!(debug_assertions),
        data_dir: dir.0.to_string_lossy().into_owned(),
        docs_dir: docs.0.to_string_lossy().into_owned(),
        logs_dir: dir
            .0
            .join(super::crashlog::LOG_DIR)
            .to_string_lossy()
            .into_owned(),
        crash_reports: super::crashlog::count(&dir.0),
    }
}

/// The last run that did not end by itself, with the text to copy. Reads files, so off the main thread.
#[tauri::command]
pub async fn app_last_stop(app: AppHandle) -> Option<LastStop> {
    let dir = app.state::<DataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || super::last_run::last_stop(&dir))
        .await
        .ok()
        .flatten()
}

/// Starts Pewit again (after a setting that applies at the next start).
#[tauri::command]
pub fn app_restart(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        super::last_run::leave();
        app.restart();
    });
}
