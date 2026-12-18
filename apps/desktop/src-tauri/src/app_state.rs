//! State shared by commands and native code: the preferences (kept in the database), what they
//! currently say, and which panels are active on this Mac.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use tauri::{AppHandle, Manager};

use crate::domain::error::AppError;
use crate::domain::placement::EffectivePanels;
use crate::services::Services;
use crate::store::prefs::{self, Prefs};

pub struct AppState {
    prefs: Mutex<Prefs>,
    services: Arc<Services>,
    pub panels: EffectivePanels,
}

/// The stored preferences; on the first run after an update, the ones of the old JSON file (which
/// are then copied into the database). A broken value is reported and replaced by the defaults.
fn load_prefs(services: &Services, data_dir: &Path) -> Prefs {
    match services.settings_get(prefs::KEY) {
        Ok(Some(text)) => prefs::parse(&text).unwrap_or_else(|| {
            eprintln!("the stored preferences cannot be read; using the defaults");
            Prefs::default()
        }),
        Ok(None) => {
            let legacy = data_dir.join(prefs::FILE_NAME);
            match prefs::load_legacy(&legacy) {
                Some(imported) => {
                    // Retire the file only once the copy is safely stored.
                    if services
                        .settings_set(prefs::KEY, &prefs::to_json(&imported))
                        .is_ok()
                    {
                        prefs::retire_legacy(&legacy);
                    }
                    imported
                }
                None => Prefs::default(),
            }
        }
        Err(error) => {
            eprintln!("could not read the preferences: {error}");
            Prefs::default()
        }
    }
}

impl AppState {
    pub fn new(
        services: Arc<Services>,
        data_dir: &Path,
        panels_for: impl FnOnce(&Prefs) -> EffectivePanels,
    ) -> Self {
        let loaded = load_prefs(&services, data_dir);
        let panels = panels_for(&loaded);
        Self {
            prefs: Mutex::new(loaded),
            services,
            panels,
        }
    }

    /// A poisoned lock only means another thread panicked while holding it; the data is still
    /// valid, so keep going instead of crashing the app.
    pub fn prefs(&self) -> MutexGuard<'_, Prefs> {
        self.prefs.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Stores the current preferences. Failures are reported, never fatal.
    pub fn save(&self) -> Result<(), AppError> {
        let snapshot = self.prefs().clone();
        self.services
            .settings_set(prefs::KEY, &prefs::to_json(&snapshot))
    }
}

/// Folder for app data. Debug builds never use the real one (D-080): they use `PEWIT_DATA_DIR` when it is set
/// (tests, a try-out folder) and otherwise a folder beside the real one, so running `pnpm dev` cannot move the
/// installed app's database to a newer schema.
pub fn data_dir(app: &AppHandle) -> Result<PathBuf, tauri::Error> {
    let real = app.path().app_data_dir()?;
    Ok(data_dir_for(
        real,
        cfg!(debug_assertions),
        std::env::var_os("PEWIT_DATA_DIR"),
    ))
}

/// The choice behind [`data_dir`], with its inputs given so it can be tested.
fn data_dir_for(real: PathBuf, debug: bool, chosen: Option<std::ffi::OsString>) -> PathBuf {
    if !debug {
        return real;
    }
    if let Some(dir) = chosen {
        return PathBuf::from(dir);
    }
    let mut name = real
        .file_name()
        .map_or_else(|| std::ffi::OsString::from("pewit"), ToOwned::to_owned);
    name.push(".dev");
    real.with_file_name(name)
}

/// Where the markdown docs live, in plain view of the user: `~/Documents/Pewit`. Debug builds keep them inside
/// their own data folder (D-080), so a development build never reads or writes the real documents. The folder is
/// only created when the first doc is, so macOS asks for access to Documents at that moment.
pub fn docs_root(data_dir: &Path, chosen: Option<&str>) -> PathBuf {
    docs_root_for(
        data_dir,
        chosen,
        cfg!(debug_assertions),
        std::env::var_os("HOME"),
    )
}

fn docs_root_for(
    data_dir: &Path,
    chosen: Option<&str>,
    debug: bool,
    home: Option<std::ffi::OsString>,
) -> PathBuf {
    if let Some(folder) = chosen {
        return PathBuf::from(folder);
    }
    if debug {
        return data_dir.join("Docs");
    }
    match home {
        Some(home) => PathBuf::from(home).join("Documents").join("Pewit"),
        None => data_dir.join("Docs"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::placement::PanelMode;
    use crate::services::testing::fixture;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-state-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_release_build_uses_the_real_folder_whatever_the_environment_says() {
        let real = PathBuf::from("/data/app.pewit.desktop");
        assert_eq!(data_dir_for(real.clone(), false, None), real);
        assert_eq!(
            data_dir_for(real.clone(), false, Some("/tmp/other".into())),
            real
        );
    }

    #[test]
    fn a_debug_build_uses_its_own_folder_beside_the_real_one() {
        let real = PathBuf::from("/data/app.pewit.desktop");
        let dev = data_dir_for(real.clone(), true, None);
        assert_eq!(dev, PathBuf::from("/data/app.pewit.desktop.dev"));
        assert_ne!(dev, real);
        assert!(
            !dev.starts_with(&real),
            "beside the real folder, never inside it"
        );
    }

    #[test]
    fn a_debug_build_obeys_the_chosen_folder() {
        let real = PathBuf::from("/data/app.pewit.desktop");
        assert_eq!(
            data_dir_for(real, true, Some("/tmp/pewit-try".into())),
            PathBuf::from("/tmp/pewit-try")
        );
    }

    #[test]
    fn docs_stay_inside_the_data_folder_of_a_debug_build_and_in_documents_otherwise() {
        let data = Path::new("/data/dev");
        let home = Some("/Users/me".into());
        assert_eq!(
            docs_root_for(data, None, true, home.clone()),
            PathBuf::from("/data/dev/Docs")
        );
        assert_eq!(
            docs_root_for(data, None, false, home.clone()),
            PathBuf::from("/Users/me/Documents/Pewit")
        );
        assert_eq!(
            docs_root_for(data, None, false, None),
            PathBuf::from("/data/dev/Docs")
        );
        // A folder chosen in Settings wins in both.
        assert_eq!(
            docs_root_for(data, Some("/Volumes/x"), true, home),
            PathBuf::from("/Volumes/x")
        );
    }

    #[test]
    fn a_fresh_install_gets_the_defaults() {
        let (services, _) = fixture();
        let dir = dir("fresh");
        assert_eq!(load_prefs(&services, &dir), Prefs::default());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn saved_preferences_are_loaded_next_time() {
        let (services, _) = fixture();
        let dir = dir("saved");
        let services = Arc::new(services);
        let stored = Prefs {
            mode: PanelMode::Both,
            ..Prefs::default()
        };
        services
            .settings_set(prefs::KEY, &prefs::to_json(&stored))
            .unwrap();
        assert_eq!(load_prefs(&services, &dir), stored);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_old_json_file_is_imported_once() {
        let (services, _) = fixture();
        let dir = dir("legacy");
        let legacy = dir.join(prefs::FILE_NAME);
        std::fs::write(&legacy, r#"{"version": 1, "mode": "sticky"}"#).unwrap();

        assert_eq!(load_prefs(&services, &dir).mode, PanelMode::Sticky);
        assert!(!legacy.exists(), "the file is retired after the import");
        // The next start reads the database, not the file.
        assert_eq!(load_prefs(&services, &dir).mode, PanelMode::Sticky);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_broken_stored_value_falls_back_to_the_defaults() {
        let (services, _) = fixture();
        let dir = dir("broken");
        services.settings_set(prefs::KEY, "{ nope").unwrap();
        assert_eq!(load_prefs(&services, &dir), Prefs::default());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
