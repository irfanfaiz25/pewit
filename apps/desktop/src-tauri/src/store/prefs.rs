//! User preferences stored as one small JSON file in the app data folder.
//!
//! The file is versioned, written atomically (temp file, flush, rename) so a crash can never leave
//! half a file, and a file that cannot be read is moved aside as `.bak` instead of being lost.

use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Write};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::domain::placement::{PanelMode, Placement};

pub const FILE_NAME: &str = "preferences.json";
const CURRENT_VERSION: u32 = 1;

fn default_true() -> bool {
    true
}

/// Remembered state of the sticky panel.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StickyPrefs {
    /// Stays above other windows.
    #[serde(default = "default_true")]
    pub pinned: bool,
    /// Last frame per display (see `placement::display_key`).
    #[serde(default)]
    pub placements: BTreeMap<String, Placement>,
}

impl Default for StickyPrefs {
    fn default() -> Self {
        Self {
            pinned: true,
            placements: BTreeMap::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Prefs {
    pub version: u32,
    #[serde(default)]
    pub mode: PanelMode,
    #[serde(default)]
    pub sticky: StickyPrefs,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            version: CURRENT_VERSION,
            mode: PanelMode::default(),
            sticky: StickyPrefs::default(),
        }
    }
}

/// Reads the preferences. A missing file gives the defaults; a broken or newer file is moved to
/// `<name>.bak` (so nothing is lost) and the defaults are used.
pub fn load(path: &Path) -> Prefs {
    let Ok(text) = fs::read_to_string(path) else {
        return Prefs::default();
    };
    match serde_json::from_str::<Prefs>(&text) {
        Ok(prefs) if prefs.version == CURRENT_VERSION => prefs,
        _ => {
            let _ = fs::rename(path, path.with_extension("json.bak"));
            Prefs::default()
        }
    }
}

/// Writes the preferences atomically.
pub fn save(path: &Path, prefs: &Prefs) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension("json.tmp");
    let json = serde_json::to_vec_pretty(prefs).map_err(io::Error::other)?;
    {
        let mut file = fs::File::create(&temp)?;
        file.write_all(&json)?;
        file.sync_all()?;
    }
    fs::rename(&temp, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-prefs-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_missing_file_gives_the_defaults() {
        let dir = temp_dir("missing");
        let prefs = load(&dir.join(FILE_NAME));
        assert_eq!(prefs, Prefs::default());
        assert!(prefs.sticky.pinned);
        assert_eq!(prefs.mode, PanelMode::Auto);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn saved_preferences_load_back_unchanged() {
        let dir = temp_dir("roundtrip");
        let path = dir.join(FILE_NAME);
        let mut prefs = Prefs {
            mode: PanelMode::Both,
            ..Prefs::default()
        };
        prefs.sticky.pinned = false;
        prefs.sticky.placements.insert(
            "Built-in@1800x1169".to_owned(),
            Placement {
                x: 10.0,
                y: 20.0,
                width: 360.0,
                height: 480.0,
            },
        );
        save(&path, &prefs).unwrap();
        assert_eq!(load(&path), prefs);
        assert!(
            !path.with_extension("json.tmp").exists(),
            "temp file is renamed away"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn saving_creates_the_folder() {
        let dir = temp_dir("mkdir");
        let path = dir.join("nested/deeper").join(FILE_NAME);
        save(&path, &Prefs::default()).unwrap();
        assert!(path.is_file());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_broken_file_is_kept_as_a_backup_and_defaults_are_used() {
        let dir = temp_dir("broken");
        let path = dir.join(FILE_NAME);
        fs::write(&path, "{ this is not json").unwrap();
        assert_eq!(load(&path), Prefs::default());
        assert!(!path.exists());
        assert_eq!(
            fs::read_to_string(path.with_extension("json.bak")).unwrap(),
            "{ this is not json"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_file_from_a_newer_version_is_not_overwritten() {
        let dir = temp_dir("newer");
        let path = dir.join(FILE_NAME);
        fs::write(&path, r#"{"version": 99, "mode": "both"}"#).unwrap();
        assert_eq!(load(&path), Prefs::default());
        assert!(path.with_extension("json.bak").is_file());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let dir = temp_dir("partial");
        let path = dir.join(FILE_NAME);
        fs::write(&path, r#"{"version": 1}"#).unwrap();
        let prefs = load(&path);
        assert_eq!(prefs.mode, PanelMode::Auto);
        assert!(prefs.sticky.pinned);
        fs::remove_dir_all(dir).unwrap();
    }
}
