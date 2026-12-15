//! State shared by commands and native code: where preferences live, what they currently say, and
//! which panels are active on this Mac.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

use tauri::{AppHandle, Manager};

use crate::domain::placement::EffectivePanels;
use crate::store::prefs::{self, Prefs};

pub struct AppState {
    prefs: Mutex<Prefs>,
    prefs_path: PathBuf,
    pub panels: EffectivePanels,
}

impl AppState {
    pub fn new(data_dir: &Path, panels_for: impl FnOnce(&Prefs) -> EffectivePanels) -> Self {
        let prefs_path = data_dir.join(prefs::FILE_NAME);
        let loaded = prefs::load(&prefs_path);
        let panels = panels_for(&loaded);
        Self {
            prefs: Mutex::new(loaded),
            prefs_path,
            panels,
        }
    }

    /// A poisoned lock only means another thread panicked while holding it; the data is still
    /// valid, so keep going instead of crashing the app.
    pub fn prefs(&self) -> MutexGuard<'_, Prefs> {
        self.prefs.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Writes the current preferences to disk. Failures are reported, never fatal.
    pub fn save(&self) -> std::io::Result<()> {
        let snapshot = self.prefs().clone();
        prefs::save(&self.prefs_path, &snapshot)
    }
}

/// Folder for app data. Debug builds honor `PEWIT_DATA_DIR`, so tests never touch real data.
pub fn data_dir(app: &AppHandle) -> Result<PathBuf, tauri::Error> {
    if cfg!(debug_assertions)
        && let Some(dir) = std::env::var_os("PEWIT_DATA_DIR")
    {
        return Ok(PathBuf::from(dir));
    }
    app.path().app_data_dir()
}
