//! The IPC commands: thin handlers that run a use case from `services` off the main thread and tell
//! every window what changed. No rules and no SQL here.
//!
//! Naming: `<area>_<verb>`. Errors are `AppError` (a stable code, never free text).

mod agents;
mod calendar;
mod checkins;
mod docs;
mod findings;
mod notes;
mod now;
mod prayer;
mod reminders;
mod search;
mod series;
mod shares;
mod spaces;
mod steps;
mod timer;
mod todos;
mod usage;

use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager};

use crate::domain::error::{AppError, Entity};
use crate::domain::model::ItemsChanged;
use crate::native::testing;
use crate::services::Services;

/// The use cases, shared by all commands. Managed by Tauri.
pub struct DataServices(pub Arc<Services>);

/// Event sent to all windows after any change.
const ITEMS_CHANGED: &str = "items:changed";

/// Runs `work` on a worker thread (SQLite must not block the main thread).
pub(crate) async fn run<T, F>(app: &AppHandle, work: F) -> Result<T, AppError>
where
    T: Send + 'static,
    F: FnOnce(&Services) -> Result<T, AppError> + Send + 'static,
{
    let services = Arc::clone(&app.state::<DataServices>().0);
    tauri::async_runtime::spawn_blocking(move || work(&services))
        .await
        .map_err(AppError::storage)?
}

/// Tells every window that these items changed, so lists can reload.
pub(crate) fn changed(app: &AppHandle, entity: Entity, ids: Vec<String>) {
    // Shared findings are looked after when one changes (D-162).
    let findings = matches!(entity, Entity::Finding | Entity::Project | Entity::Space);
    // Any shared item may update itself (13C, 13E); a Space rename changes a list's title.
    let sync = findings || matches!(entity, Entity::Note | Entity::Doc | Entity::Todo);
    let _ = app.emit(ITEMS_CHANGED, ItemsChanged { entity, ids });
    if sync {
        shares::sync_soon(app);
    }
    if findings {
        shares::findings_soon(app);
        testing::tray_soon(app);
    }
}

pub use agents::*;
pub use calendar::*;
pub use checkins::*;
pub use docs::*;
pub use findings::*;
pub use notes::*;
pub use now::*;
pub use prayer::*;
pub use reminders::*;
pub use search::*;
pub use series::*;
pub use shares::*;
pub use spaces::*;
pub use steps::*;
pub use timer::*;
pub use todos::*;
pub use usage::*;
