//! The docs folder setting: where the docs are, and moving them somewhere else.
//!
//! Moving is copy, verify, switch: the docs are copied (never over an existing file), checked, and
//! the new folder is saved; Pewit uses it from the next start, because the open docs index and
//! watcher belong to the folder they started with. The old folder is left as it is. As with the
//! import, the folder is chosen in the native dialog and kept here; the page never sends a path.

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use serde::Serialize;
use tauri::{AppHandle, State};

use super::archive::choose_folder;
use super::backup::DataDir;
use crate::app_state::{self, AppState};
use crate::domain::docmove::MovePlan;
use crate::store::docmove;

/// The docs folder this run started with. Managed by Tauri.
pub struct ActiveDocsRoot(pub PathBuf);

/// The folder of a preview, waiting for the yes. Managed by Tauri.
#[derive(Default)]
pub struct PendingMove(Mutex<Option<PathBuf>>);

impl PendingMove {
    fn set(&self, path: Option<PathBuf>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = path;
    }

    fn take(&self) -> Option<PathBuf> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DocsFolderError {
    /// There is no preview to go ahead with.
    NothingToMove,
    /// The plan has a problem or a conflict (the folder changed since the preview).
    Blocked,
    /// The copy failed; what it made was removed.
    CopyFailed,
    SaveFailed,
    /// The folder dialog could not be shown, or a folder could not be read.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocsFolderState {
    /// The folder in use right now.
    pub path: String,
    /// It is the default folder (`Documents/Pewit`).
    pub is_default: bool,
    /// The folder is there. When it is not (a drive that is not connected, moved away) the docs
    /// cannot be read, and nothing is changed until it is back.
    pub available: bool,
    /// The saved choice is another folder than the one in use: it applies at the next start.
    pub restart_needed: bool,
    /// The saved choice, when it differs.
    pub next_path: Option<String>,
}

fn state_of(app_state: &AppState, active: &ActiveDocsRoot, data_dir: &DataDir) -> DocsFolderState {
    let chosen = app_state.prefs().docs_folder.clone();
    let configured = app_state::docs_root(&data_dir.0, chosen.as_deref());
    let default = app_state::docs_root(&data_dir.0, None);
    DocsFolderState {
        path: active.0.to_string_lossy().into_owned(),
        is_default: active.0 == default,
        available: active.0.is_dir()
            || !active.0.exists() && active.0.parent().is_some_and(|p| p.is_dir()),
        restart_needed: configured != active.0,
        next_path: (configured != active.0).then(|| configured.to_string_lossy().into_owned()),
    }
}

#[tauri::command]
pub fn docs_folder_state(
    state: State<'_, AppState>,
    active: State<'_, ActiveDocsRoot>,
    dir: State<'_, DataDir>,
) -> DocsFolderState {
    state_of(&state, &active, &dir)
}

/// Asks for a folder and says what moving the docs there would do. `None` when cancelled.
#[tauri::command]
pub async fn docs_folder_preview(
    app: AppHandle,
    active: State<'_, ActiveDocsRoot>,
    pending: State<'_, PendingMove>,
) -> Result<Option<MovePlan>, DocsFolderError> {
    pending.set(None);
    let Some(target) = choose_folder(&app, true)
        .await
        .map_err(|_| DocsFolderError::Failed)?
    else {
        return Ok(None);
    };
    let current = active.0.clone();
    let chosen = target.clone();
    let plan = tauri::async_runtime::spawn_blocking(move || docmove::plan(&current, &chosen))
        .await
        .map_err(|_| DocsFolderError::Failed)?
        .map_err(|error| {
            eprintln!("could not look at the folder: {error}");
            DocsFolderError::Failed
        })?;
    if plan.ready() {
        pending.set(Some(target));
    }
    Ok(Some(plan))
}

/// Copies the docs to the folder of the last preview and saves it as the new docs folder.
#[tauri::command]
pub async fn docs_folder_apply(
    state: State<'_, AppState>,
    active: State<'_, ActiveDocsRoot>,
    pending: State<'_, PendingMove>,
    dir: State<'_, DataDir>,
) -> Result<DocsFolderState, DocsFolderError> {
    let target = pending.take().ok_or(DocsFolderError::NothingToMove)?;
    let current = active.0.clone();
    let chosen = target.clone();
    // Looked at again: the folder may have changed since the preview.
    tauri::async_runtime::spawn_blocking(move || {
        let plan = docmove::plan(&current, &chosen).map_err(|_| DocsFolderError::Failed)?;
        if !plan.ready() {
            return Err(DocsFolderError::Blocked);
        }
        docmove::copy(&current, &chosen).map_err(|error| {
            eprintln!("could not copy the docs: {error}");
            DocsFolderError::CopyFailed
        })
    })
    .await
    .map_err(|_| DocsFolderError::Failed)??;
    set_choice(&state, Some(target.to_string_lossy().into_owned()))?;
    Ok(state_of(&state, &active, &dir))
}

/// Goes back to the default folder at the next start. Nothing is copied.
#[tauri::command]
pub fn docs_folder_reset(
    state: State<'_, AppState>,
    active: State<'_, ActiveDocsRoot>,
    dir: State<'_, DataDir>,
) -> Result<DocsFolderState, DocsFolderError> {
    set_choice(&state, None)?;
    Ok(state_of(&state, &active, &dir))
}

#[tauri::command]
pub fn docs_folder_cancel(pending: State<'_, PendingMove>) {
    pending.set(None);
}

fn set_choice(state: &AppState, folder: Option<String>) -> Result<(), DocsFolderError> {
    let previous = std::mem::replace(&mut state.prefs().docs_folder, folder);
    if state.save().is_err() {
        state.prefs().docs_folder = previous;
        return Err(DocsFolderError::SaveFailed);
    }
    Ok(())
}
