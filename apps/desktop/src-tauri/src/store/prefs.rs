//! User preferences: the panel mode and the sticky panel. They are stored as one versioned JSON
//! value in the `settings` table (key `preferences`).
//!
//! Before Phase 3 they lived in `preferences.json`. `load` still reads that file once, so an
//! existing install keeps its settings; a file that cannot be read is moved aside as `.bak`
//! instead of being lost.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::domain::placement::{PanelMode, Placement};

/// The `settings` key the preferences are stored under.
pub const KEY: &str = "preferences";
/// The file of earlier versions.
pub const FILE_NAME: &str = "preferences.json";
const CURRENT_VERSION: u32 = 1;

fn default_true() -> bool {
    true
}

/// The default global shortcut: Control+Option+Space.
pub const DEFAULT_SHORTCUT: &str = "Control+Alt+Space";

fn default_shortcut() -> String {
    DEFAULT_SHORTCUT.to_owned()
}

/// The default global shortcut for reading text and QR codes from the screen: Control+Option+C.
pub const DEFAULT_CAPTURE_SHORTCUT: &str = "Control+Alt+C";

fn default_capture_shortcut() -> String {
    DEFAULT_CAPTURE_SHORTCUT.to_owned()
}

/// The default global shortcut for a new note in its own window (D-153): Control+Option+N.
pub const DEFAULT_NEW_NOTE_SHORTCUT: &str = "Control+Alt+N";

fn default_new_note_shortcut() -> String {
    DEFAULT_NEW_NOTE_SHORTCUT.to_owned()
}

/// The default global shortcut for a new finding (D-155): Control+Option+F.
pub const DEFAULT_FINDING_SHORTCUT: &str = "Control+Alt+F";

fn default_finding_shortcut() -> String {
    DEFAULT_FINDING_SHORTCUT.to_owned()
}

/// The look of every window: follow the Mac, or force Paper (light) or Ink (dark).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Paper,
    Ink,
}

/// The language of the app: the Mac's, or English or Indonesian.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LanguagePref {
    #[default]
    Auto,
    En,
    Id,
}

/// When the editor shows Markdown marks (`**`, `_`, `#`): only on the part the cursor is in, or never
/// (formatting is then changed with the toolbar and the keys only). D-099.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MarkdownMarks {
    #[default]
    Editing,
    Never,
}

/// Remembered state of the sticky panel.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StickyPrefs {
    /// Stays above other windows.
    #[serde(default = "default_true")]
    pub pinned: bool,
    /// Whether the panel was showing when Pewit last ran (KI-034). A panel you hid stays hidden.
    #[serde(default = "default_true")]
    pub visible: bool,
    /// Last frame per display (see `placement::display_key`).
    #[serde(default)]
    pub placements: BTreeMap<String, Placement>,
}

impl Default for StickyPrefs {
    fn default() -> Self {
        Self {
            pinned: true,
            visible: true,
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
    /// The global shortcut that opens and closes the panel, for example `Control+Alt+Space`.
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    /// The global shortcut that reads text or a QR code from a region of the screen.
    #[serde(default = "default_capture_shortcut")]
    pub capture_shortcut: String,
    /// The global shortcut that opens a new note in its own window; empty when turned off (D-153).
    #[serde(default = "default_new_note_shortcut")]
    pub new_note_shortcut: String,
    /// The global shortcut that takes a picture for a new finding; empty when turned off (D-155).
    #[serde(default = "default_finding_shortcut")]
    pub finding_shortcut: String,
    /// Copy what a capture read to the clipboard right away (KI-028: it can be turned off).
    #[serde(default = "default_true")]
    pub capture_auto_copy: bool,
    #[serde(default)]
    pub theme: Theme,
    #[serde(default)]
    pub language: LanguagePref,
    #[serde(default)]
    pub markdown_marks: MarkdownMarks,
    /// Where the docs live when the user moved them; `None` is the default folder. It is read
    /// before anything else starts, and a change applies at the next start (D-040).
    #[serde(default)]
    pub docs_folder: Option<String>,
    /// The first-run setup was finished or skipped. A fresh install starts with `false`; stored
    /// preferences that do not say are from before there was a setup, so it is done for them.
    #[serde(default = "default_true")]
    pub onboarded: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            version: CURRENT_VERSION,
            mode: PanelMode::default(),
            sticky: StickyPrefs::default(),
            shortcut: default_shortcut(),
            capture_shortcut: default_capture_shortcut(),
            new_note_shortcut: default_new_note_shortcut(),
            finding_shortcut: default_finding_shortcut(),
            capture_auto_copy: true,
            theme: Theme::default(),
            language: LanguagePref::default(),
            markdown_marks: MarkdownMarks::default(),
            docs_folder: None,
            onboarded: false,
        }
    }
}

/// The docs folder the user chose, read straight from the database (the docs are needed before the
/// rest of the app is up).
pub fn stored_docs_folder(conn: &rusqlite::Connection) -> Option<String> {
    let text = crate::store::settings::get(conn, KEY).ok()??;
    parse(&text)?
        .docs_folder
        .filter(|folder| !folder.trim().is_empty())
}

/// Reads stored JSON. `None` when it is broken or from a newer version, so nothing is guessed.
pub fn parse(text: &str) -> Option<Prefs> {
    serde_json::from_str::<Prefs>(text)
        .ok()
        .filter(|prefs| prefs.version == CURRENT_VERSION)
}

/// The JSON to store.
pub fn to_json(prefs: &Prefs) -> String {
    // Plain data with string keys cannot fail to serialize; the fallback keeps this panic-free.
    serde_json::to_string(prefs).unwrap_or_else(|_| "{}".to_owned())
}

/// Reads the file of earlier versions. A missing file gives `None`; a broken or newer file is moved
/// to `<name>.bak` (so nothing is lost) and gives `None` too.
pub fn load_legacy(path: &Path) -> Option<Prefs> {
    let text = fs::read_to_string(path).ok()?;
    let parsed = parse(&text);
    if parsed.is_none() {
        let _ = fs::rename(path, path.with_extension("json.bak"));
    }
    parsed
}

/// Marks the legacy file as imported, so it is never read again.
pub fn retire_legacy(path: &Path) {
    let _ = fs::rename(path, path.with_extension("json.migrated"));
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
    fn defaults_are_a_pinned_sticky_panel_and_automatic_mode() {
        let prefs = Prefs::default();
        assert!(prefs.sticky.pinned);
        assert_eq!(prefs.mode, PanelMode::Auto);
    }

    #[test]
    fn a_capture_copies_automatically_with_its_own_shortcut_until_told_otherwise() {
        let prefs = Prefs {
            onboarded: true,
            ..Prefs::default()
        };
        assert!(prefs.capture_auto_copy);
        assert_eq!(prefs.capture_shortcut, "Control+Alt+C");
        assert_ne!(prefs.capture_shortcut, prefs.shortcut);
        // Preferences saved before Phase 5 have neither field.
        assert_eq!(
            parse(r#"{"version": 1, "shortcut": "Control+Alt+Space"}"#),
            Some(prefs)
        );
        let off = parse(r#"{"version": 1, "capture_auto_copy": false}"#).unwrap();
        assert!(!off.capture_auto_copy);
    }

    #[test]
    fn the_new_note_shortcut_has_a_default_and_can_stay_off() {
        assert_eq!(
            parse(r#"{"version": 1}"#).unwrap().new_note_shortcut,
            DEFAULT_NEW_NOTE_SHORTCUT
        );
        let off = parse(r#"{"version": 1, "new_note_shortcut": ""}"#).unwrap();
        assert_eq!(off.new_note_shortcut, "");
        assert_eq!(off.finding_shortcut, DEFAULT_FINDING_SHORTCUT);
        assert_eq!(parse(&to_json(&off)), Some(off));
    }

    #[test]
    fn the_look_and_the_docs_folder_default_to_the_mac_and_the_default_folder() {
        let prefs = parse(r#"{"version": 1}"#).unwrap();
        assert_eq!(prefs.theme, Theme::System);
        assert_eq!(prefs.language, LanguagePref::Auto);
        assert_eq!(prefs.markdown_marks, MarkdownMarks::Editing);
        assert_eq!(prefs.docs_folder, None);
        let set =
            parse(r#"{"version": 1, "theme": "ink", "language": "id", "docs_folder": "/x/Notes"}"#)
                .unwrap();
        assert_eq!((set.theme, set.language), (Theme::Ink, LanguagePref::Id));
        assert_eq!(set.docs_folder.as_deref(), Some("/x/Notes"));
        assert_eq!(parse(&to_json(&set)), Some(set));
        let never = parse(r#"{"version": 1, "markdown_marks": "never"}"#).unwrap();
        assert_eq!(never.markdown_marks, MarkdownMarks::Never);
    }

    #[test]
    fn the_docs_folder_is_read_from_the_database() {
        let conn = crate::store::db::open_in_memory().unwrap();
        assert_eq!(stored_docs_folder(&conn), None);
        let prefs = Prefs {
            docs_folder: Some("/x/Notes".into()),
            ..Prefs::default()
        };
        crate::store::settings::set(&conn, KEY, &to_json(&prefs)).unwrap();
        assert_eq!(stored_docs_folder(&conn).as_deref(), Some("/x/Notes"));
        let blank = Prefs {
            docs_folder: Some("  ".into()),
            ..Prefs::default()
        };
        crate::store::settings::set(&conn, KEY, &to_json(&blank)).unwrap();
        assert_eq!(stored_docs_folder(&conn), None);
    }

    #[test]
    fn stored_preferences_read_back_unchanged() {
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
        assert_eq!(parse(&to_json(&prefs)), Some(prefs));
    }

    #[test]
    fn broken_or_newer_json_is_refused() {
        assert_eq!(parse("{ this is not json"), None);
        assert_eq!(parse(r#"{"version": 99, "mode": "both"}"#), None);
    }

    #[test]
    fn missing_fields_fall_back_to_defaults() {
        let prefs = parse(r#"{"version": 1}"#).unwrap();
        // Preferences that were stored before the first-run setup existed count as done.
        assert_eq!(
            prefs,
            Prefs {
                onboarded: true,
                ..Prefs::default()
            }
        );
        assert!(
            !Prefs::default().onboarded,
            "a fresh install has the setup to do"
        );
    }

    #[test]
    fn a_legacy_file_is_read_and_can_be_retired() {
        let dir = temp_dir("legacy");
        let path = dir.join(FILE_NAME);
        fs::write(&path, r#"{"version": 1, "mode": "sticky"}"#).unwrap();
        assert_eq!(load_legacy(&path).unwrap().mode, PanelMode::Sticky);
        retire_legacy(&path);
        assert!(!path.exists());
        assert!(path.with_extension("json.migrated").is_file());
        assert_eq!(load_legacy(&path), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_broken_legacy_file_is_kept_as_a_backup() {
        let dir = temp_dir("broken");
        let path = dir.join(FILE_NAME);
        fs::write(&path, "{ this is not json").unwrap();
        assert_eq!(load_legacy(&path), None);
        assert!(!path.exists());
        assert_eq!(
            fs::read_to_string(path.with_extension("json.bak")).unwrap(),
            "{ this is not json"
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
