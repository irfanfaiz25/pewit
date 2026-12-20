//! Reading APX Terminal's `config.json` for Claude limits and profile names (D-124). Read-only, local, never written.
//! The file is about 2 MB, so the result is kept until the file's size or time changes.

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

use crate::domain::usage::apx::{self, ApxClaude};
use crate::domain::usage::sources::LABEL_MAX;

/// The largest file read: APX's grows with its history, and a runaway file must not stall the panel.
const MAX_BYTES: u64 = 64 * 1024 * 1024;

/// APX Terminal's settings file on this Mac.
pub fn config_file(home: &Path) -> PathBuf {
    home.join("Library")
        .join("Application Support")
        .join("APX Terminal")
        .join("config.json")
}

type Stamp = (PathBuf, u64, Option<SystemTime>);

static CACHE: Mutex<Option<(Stamp, ApxClaude)>> = Mutex::new(None);

/// What APX knows, or nothing when the file is missing, too large or unreadable.
pub fn read_claude(path: &Path) -> ApxClaude {
    let Ok(meta) = std::fs::metadata(path) else {
        return ApxClaude::default();
    };
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return ApxClaude::default();
    }
    let stamp: Stamp = (path.to_path_buf(), meta.len(), meta.modified().ok());
    if let Ok(cache) = CACHE.lock()
        && let Some((kept, found)) = cache.as_ref()
        && *kept == stamp
    {
        return found.clone();
    }
    let found = std::fs::read_to_string(path)
        .map(|text| apx::parse(&text, LABEL_MAX))
        .unwrap_or_default();
    if let Ok(mut cache) = CACHE.lock() {
        *cache = Some((stamp, found.clone()));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_file_gives_nothing_and_a_real_one_is_read_again_when_it_changes() {
        let dir = std::env::temp_dir().join(format!(
            "pewit-apx-{}-{}",
            std::process::id(),
            uuid::Uuid::now_v7()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("config.json");
        assert_eq!(read_claude(&file), ApxClaude::default());
        std::fs::write(
            &file,
            r#"{"aiProfiles":[{"id":"p-1","kind":"account","name":"One"}]}"#,
        )
        .unwrap();
        assert_eq!(read_claude(&file).names["p-1"], "One");
        std::fs::write(
            &file,
            r#"{"aiProfiles":[{"id":"p-1","kind":"account","name":"Renamed"}]}"#,
        )
        .unwrap();
        assert_eq!(read_claude(&file).names["p-1"], "Renamed");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_file_sits_in_apx_terminal_support_folder() {
        assert_eq!(
            config_file(Path::new("/Users/me")),
            Path::new("/Users/me/Library/Application Support/APX Terminal/config.json")
        );
    }
}
