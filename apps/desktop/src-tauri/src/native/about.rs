//! Facts for the About box, and restarting Pewit.

use serde::Serialize;
use tauri::{AppHandle, State};

use super::backup::DataDir;
use super::docs_folder::ActiveDocsRoot;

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

/// Starts Pewit again (after a setting that applies at the next start).
#[tauri::command]
pub fn app_restart(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(300));
        app.restart();
    });
}
