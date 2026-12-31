//! Export everything and import it back, from Settings: the folder dialogs and the commands.
//!
//! The folder is chosen here, in the native dialog, and kept here; the page never sends a path.
//! An import is two steps: a preview (nothing changes, the folder is remembered) and then the
//! import of that same folder.

use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::{Mutex, PoisonError};

use objc2::MainThreadMarker;
use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
use objc2_foundation::NSString;
use tauri::{AppHandle, Manager, State};

use crate::commands::{DataServices, changed};
use crate::domain::archive::{ArchiveError, ExportResult, ImportSummary};
use crate::domain::error::Entity;
use crate::scheduler::Scheduler;

/// The export folder of a preview, waiting for the user to confirm. Managed by Tauri.
#[derive(Default)]
pub struct PendingImport(Mutex<Option<PathBuf>>);

impl PendingImport {
    fn set(&self, path: Option<PathBuf>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = path;
    }

    fn take(&self) -> Option<PathBuf> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

/// What the dialog says, in the language of the Mac.
fn words(export: bool) -> (&'static str, &'static str) {
    let indonesian = super::locale::preferred_language().starts_with("id");
    match (export, indonesian) {
        (true, false) => ("Choose where to save the export", "Export here"),
        (true, true) => ("Pilih tempat menyimpan ekspor", "Ekspor di sini"),
        (false, false) => ("Choose the Pewit export folder", "Import"),
        (false, true) => ("Pilih folder ekspor Pewit", "Impor"),
    }
}

/// Shows the folder dialog. Main thread only.
fn ask_folder(message: &str, button: &str, create: bool, hidden: bool) -> Option<PathBuf> {
    let mtm = MainThreadMarker::new()?;
    let panel = NSOpenPanel::openPanel(mtm);
    panel.setCanChooseDirectories(true);
    panel.setCanChooseFiles(false);
    panel.setAllowsMultipleSelection(false);
    // Exporting may make a new folder to put the export in.
    panel.setCanCreateDirectories(create);
    // A folder of logs may sit in a hidden folder (`~/.claude`): the usage reader asks to show those.
    panel.setShowsHiddenFiles(hidden);
    panel.setMessage(Some(&NSString::from_str(message)));
    panel.setPrompt(Some(&NSString::from_str(button)));
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    let path = panel.URL()?.path()?;
    Some(PathBuf::from(path.to_string()))
}

/// Asks for a folder on the main thread (AppKit needs it) without blocking the async runtime.
pub(super) async fn choose_folder(
    app: &AppHandle,
    export: bool,
) -> Result<Option<PathBuf>, ArchiveError> {
    let (message, button) = words(export);
    choose_folder_with(app, message.to_string(), button.to_string(), export, false).await
}

/// The same dialog with the caller's words (the usage reader's "Add a log folder").
pub(crate) async fn choose_folder_with(
    app: &AppHandle,
    message: String,
    button: String,
    create: bool,
    hidden: bool,
) -> Result<Option<PathBuf>, ArchiveError> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(ask_folder(&message, &button, create, hidden));
    })
    .map_err(|_| ArchiveError::Io)?;
    tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|_| ArchiveError::Io)?
        .map_err(|_| ArchiveError::Io)
}

/// Writes everything to a new folder inside the one the user picks, with secret text only when there is a password to seal
/// it with. `None` when cancelled, there or where macOS asks who is there.
#[tauri::command]
pub async fn archive_export(
    app: AppHandle,
    services: State<'_, DataServices>,
    password: Option<String>,
) -> Result<Option<ExportResult>, ArchiveError> {
    let Some(parent) = choose_folder(&app, true).await? else {
        return Ok(None);
    };
    let services = std::sync::Arc::clone(&services.0);
    let made = tauri::async_runtime::spawn_blocking(move || {
        services.export_all(&parent, password.as_deref())
    })
    .await
    .map_err(|_| ArchiveError::Io)?;
    match made {
        Err(ArchiveError::Cancelled) => Ok(None),
        other => other.map(Some),
    }
}

/// Asks for an export folder and says what importing it would do, without changing anything.
/// `None` when cancelled.
#[tauri::command]
pub async fn archive_import_preview(
    app: AppHandle,
    services: State<'_, DataServices>,
    pending: State<'_, PendingImport>,
) -> Result<Option<ImportSummary>, ArchiveError> {
    pending.set(None);
    let Some(folder) = choose_folder(&app, false).await? else {
        return Ok(None);
    };
    let services = std::sync::Arc::clone(&services.0);
    let source = folder.clone();
    let summary =
        tauri::async_runtime::spawn_blocking(move || services.import_from(&source, false, None))
            .await
            .map_err(|_| ArchiveError::Io)??;
    pending.set(Some(folder));
    Ok(Some(summary))
}

/// Imports the folder of the last preview. After a failure, such as a wrong password, it can be tried again.
#[tauri::command]
pub async fn archive_import_apply(
    app: AppHandle,
    services: State<'_, DataServices>,
    pending: State<'_, PendingImport>,
    password: Option<String>,
) -> Result<ImportSummary, ArchiveError> {
    let folder = pending.take().ok_or(ArchiveError::NothingToImport)?;
    let services = std::sync::Arc::clone(&services.0);
    let source = folder.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || {
        services.import_from(&source, true, password.as_deref())
    })
    .await
    .map_err(|_| ArchiveError::Io)?
    .inspect_err(|_| pending.set(Some(folder)))?;
    // Everything may have changed: tell every window, start watching the docs folder (an import
    // can make it) and let the scheduler look at the reminders again.
    for entity in [
        Entity::Space,
        Entity::Todo,
        Entity::Note,
        Entity::Doc,
        Entity::Reminder,
        Entity::Finding,
    ] {
        changed(&app, entity, Vec::new());
    }
    crate::commands::draw_missing_pictures(&app);
    super::docs_watch::ensure(&app);
    app.state::<Scheduler>().poke();
    Ok(summary)
}

/// Forgets the preview.
#[tauri::command]
pub fn archive_import_cancel(pending: State<'_, PendingImport>) {
    pending.set(None);
}
