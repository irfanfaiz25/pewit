//! The two small files of "Exact limits from Claude Code" (D-120): Claude Code's `settings.json` (one entry added or
//! removed, as text) and the limits file that `pewit-mcp statusline` writes. The rules about the text are in
//! `domain::usage::claude_link`; this only reads and writes files, safely.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use crate::domain::usage::claude_link::{self, LinkState, Refusal};
use crate::domain::usage::limits::{self, ClaudeLimits};
use crate::domain::usage::sources;

/// Where everything is.
#[derive(Debug, Clone)]
pub struct LinkPaths {
    /// Claude Code's `settings.json`.
    pub settings: PathBuf,
    /// The `pewit-mcp` helper inside the app.
    pub helper: PathBuf,
    /// The limits file the helper writes.
    pub out: PathBuf,
}

impl LinkPaths {
    pub fn command(&self) -> String {
        claude_link::command_for(&self.helper.to_string_lossy(), &self.out.to_string_lossy())
    }
}

/// Claude Code's config folder: `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
pub fn config_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    std::env::var_os("HOME")
        .filter(|home| !home.is_empty())
        .map(|home| PathBuf::from(home).join(".claude"))
}

fn read_settings(path: &Path) -> io::Result<String> {
    match fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        Err(error) => Err(error),
    }
}

/// Writes through a temporary file next to it, keeping the file's permissions, after saving a copy of what was there
/// as `settings.json.pewit-backup`.
fn write_settings(path: &Path, text: &str) -> io::Result<()> {
    let existing = fs::metadata(path).ok();
    if existing.is_some() {
        fs::copy(path, backup_path(path))?;
    } else if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let temp = path.with_extension(format!("pewit-tmp{}", std::process::id()));
    fs::write(&temp, text)?;
    if let Some(meta) = existing {
        fs::set_permissions(
            &temp,
            fs::Permissions::from_mode(meta.permissions().mode() & 0o777),
        )?;
    }
    fs::rename(&temp, path).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })
}

pub fn backup_path(settings: &Path) -> PathBuf {
    let mut name = settings
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".pewit-backup");
    settings.with_file_name(name)
}

/// Where the link stands now.
pub fn state(paths: &LinkPaths) -> io::Result<LinkState> {
    if !paths.helper.is_file() {
        return Ok(LinkState::Unavailable);
    }
    Ok(claude_link::inspect(
        &read_settings(&paths.settings)?,
        &paths.command(),
    ))
}

/// Turns the link on or off and says where it stands afterwards. A refusal changes nothing and shows in the state.
pub fn set(paths: &LinkPaths, enabled: bool) -> io::Result<LinkState> {
    let current = state(paths)?;
    if current == LinkState::Unavailable {
        return Ok(current);
    }
    let text = read_settings(&paths.settings)?;
    let outcome = if enabled {
        claude_link::add(&text, &paths.command())
    } else {
        claude_link::remove(&text)
    };
    match outcome {
        Ok(new) => {
            if new != text {
                write_settings(&paths.settings, &new)?;
            }
            state(paths)
        }
        Err(Refusal::Other) => Ok(LinkState::Other),
        Err(Refusal::Unreadable) => Ok(LinkState::Unreadable),
        // Ours but reformatted: Pewit will not guess. It reads as linked, so the person is told to remove it by hand.
        Err(Refusal::Edited) => Ok(current),
    }
}

/// Agent usage was turned off: takes the link away and deletes every limits file, the ones of added folders too.
///
/// Only a link that is this app's own is removed. One that points elsewhere is another copy of Pewit's (the installed
/// one, seen from a development build), and one the person edited is theirs to remove.
pub fn forget(paths: &LinkPaths) -> io::Result<()> {
    let unlinked = match state(paths) {
        Ok(LinkState::On) => set(paths, false).map(|_| ()),
        Ok(_) => Ok(()),
        Err(error) => Err(error),
    };
    // Whatever became of the link, the numbers go.
    forget_limits(&paths.out)?;
    unlinked
}

/// Deletes `claude-limits.json` and every `claude-limits.<key>.json` beside it; nothing else in the folder.
pub fn forget_limits(base: &Path) -> io::Result<()> {
    let Some(dir) = base.parent() else {
        return Ok(());
    };
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("claude-limits.") && name.ends_with(".json") {
            fs::remove_file(entry.path())?;
        }
    }
    Ok(())
}

/// The limits file of an added log folder (D-123): `claude-limits.<key>.json` beside the usual one.
pub fn limits_file_for(base: &Path, source_path: &str) -> PathBuf {
    let key = sources::config_key(sources::config_dir(source_path));
    base.with_file_name(format!("claude-limits.{key}.json"))
}

/// The limits Claude Code last reported, if the file is there, readable and still current at `now`.
pub fn read_limits(path: &Path, now: i64) -> Option<ClaudeLimits> {
    let text = fs::read_to_string(path).ok()?;
    limits::live(limits::parse(&text)?, now)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);
    impl Temp {
        fn new(tag: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "pewit-link-{tag}-{}-{}",
                std::process::id(),
                uuid::Uuid::now_v7()
            ));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn paths(&self, with_helper: bool) -> LinkPaths {
            let helper = self.0.join("pewit-mcp");
            if with_helper {
                fs::write(&helper, "x").unwrap();
            }
            LinkPaths {
                settings: self.0.join("claude").join("settings.json"),
                helper,
                out: self
                    .0
                    .join("data dir")
                    .join("usage")
                    .join("claude-limits.json"),
            }
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const MINE: &str = "{\n  \"model\": \"sonnet\"\n}\n";

    fn put(paths: &LinkPaths, text: &str) {
        fs::create_dir_all(paths.settings.parent().unwrap()).unwrap();
        fs::write(&paths.settings, text).unwrap();
    }

    #[test]
    fn turning_on_edits_the_file_with_a_backup_and_turning_off_restores_it_byte_for_byte() {
        let temp = Temp::new("roundtrip");
        let paths = temp.paths(true);
        put(&paths, MINE);
        fs::set_permissions(&paths.settings, fs::Permissions::from_mode(0o640)).unwrap();
        assert_eq!(state(&paths).unwrap(), LinkState::Off);
        assert_eq!(set(&paths, true).unwrap(), LinkState::On);
        assert_eq!(
            fs::read_to_string(backup_path(&paths.settings)).unwrap(),
            MINE
        );
        let mode = fs::metadata(&paths.settings).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o640, "permissions are kept");
        assert_eq!(set(&paths, false).unwrap(), LinkState::Off);
        assert_eq!(fs::read_to_string(&paths.settings).unwrap(), MINE);
    }

    #[test]
    fn turning_usage_off_takes_the_link_and_every_limits_file_away() {
        let temp = Temp::new("forget");
        let paths = temp.paths(true);
        let before = "{\n  \"model\": \"sonnet\"\n}\n";
        put(&paths, before);
        set(&paths, true).unwrap();
        let dir = paths.out.parent().unwrap();
        fs::create_dir_all(dir).unwrap();
        fs::write(&paths.out, "{}").unwrap();
        fs::write(limits_file_for(&paths.out, "/x/.claude-two/projects"), "{}").unwrap();
        fs::write(dir.join("keep.json"), "{}").unwrap();
        forget(&paths).unwrap();
        assert_eq!(fs::read_to_string(&paths.settings).unwrap(), before);
        let left: Vec<_> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(left, ["keep.json"]);
        // Nothing there any more, or never was: no error.
        forget(&paths).unwrap();
        forget(&Temp::new("forget-none").paths(false)).unwrap();
    }

    #[test]
    fn the_numbers_go_even_when_the_settings_cannot_be_read() {
        let temp = Temp::new("forget-unreadable");
        let paths = temp.paths(true);
        // A folder where the file should be: reading it fails.
        fs::create_dir_all(&paths.settings).unwrap();
        fs::create_dir_all(paths.out.parent().unwrap()).unwrap();
        fs::write(&paths.out, "{}").unwrap();
        assert!(forget(&paths).is_err());
        assert!(!paths.out.exists());
    }

    #[test]
    fn turning_usage_off_leaves_the_link_of_another_copy_of_pewit() {
        let temp = Temp::new("forget-other");
        let installed = temp.paths(true);
        put(&installed, "{}\n");
        set(&installed, true).unwrap();
        let linked = fs::read_to_string(&installed.settings).unwrap();
        let helper = temp.0.join("dev").join("pewit-mcp");
        fs::create_dir_all(helper.parent().unwrap()).unwrap();
        fs::write(&helper, "x").unwrap();
        let dev = LinkPaths {
            helper,
            out: temp.0.join("dev").join("usage").join("claude-limits.json"),
            ..installed.clone()
        };
        assert_eq!(state(&dev).unwrap(), LinkState::Stale);
        forget(&dev).unwrap();
        assert_eq!(fs::read_to_string(&installed.settings).unwrap(), linked);
    }

    #[test]
    fn a_missing_settings_file_is_made_and_a_folder_with_no_leftovers() {
        let temp = Temp::new("missing");
        let paths = temp.paths(true);
        assert_eq!(set(&paths, true).unwrap(), LinkState::On);
        assert_eq!(set(&paths, false).unwrap(), LinkState::Off);
        let names: Vec<_> = fs::read_dir(paths.settings.parent().unwrap())
            .unwrap()
            .flatten()
            .collect();
        assert!(
            names
                .iter()
                .all(|e| !e.file_name().to_string_lossy().contains("tmp"))
        );
    }

    #[test]
    fn someone_elses_status_line_is_left_alone_both_ways() {
        let temp = Temp::new("other");
        let paths = temp.paths(true);
        let own = "{ \"statusLine\": { \"type\": \"command\", \"command\": \"mine.sh\" } }";
        put(&paths, own);
        assert_eq!(set(&paths, true).unwrap(), LinkState::Other);
        assert_eq!(set(&paths, false).unwrap(), LinkState::Other);
        assert_eq!(fs::read_to_string(&paths.settings).unwrap(), own);
        assert!(!backup_path(&paths.settings).exists());
    }

    #[test]
    fn an_unreadable_file_is_not_written_and_a_missing_helper_means_unavailable() {
        let temp = Temp::new("bad");
        let paths = temp.paths(true);
        put(&paths, "{ broken");
        assert_eq!(set(&paths, true).unwrap(), LinkState::Unreadable);
        assert_eq!(fs::read_to_string(&paths.settings).unwrap(), "{ broken");
        let none = Temp::new("nohelper");
        let paths = none.paths(false);
        assert_eq!(state(&paths).unwrap(), LinkState::Unavailable);
        assert_eq!(set(&paths, true).unwrap(), LinkState::Unavailable);
        assert!(!paths.settings.exists());
    }

    #[test]
    fn a_moved_app_is_put_right_by_turning_it_on_again() {
        let temp = Temp::new("moved");
        let mut paths = temp.paths(true);
        assert_eq!(set(&paths, true).unwrap(), LinkState::On);
        let moved = temp.0.join("elsewhere");
        fs::create_dir_all(&moved).unwrap();
        fs::write(moved.join("pewit-mcp"), "x").unwrap();
        paths.helper = moved.join("pewit-mcp");
        assert_eq!(state(&paths).unwrap(), LinkState::Stale);
        assert_eq!(set(&paths, true).unwrap(), LinkState::On);
    }

    #[test]
    fn an_added_folder_has_its_own_limits_file_beside_the_usual_one() {
        let base = Path::new("/d/usage/claude-limits.json");
        let file = limits_file_for(base, "/p/a/projects");
        assert_eq!(file, limits_file_for(base, "/p/a"));
        assert_eq!(
            file,
            Path::new("/d/usage/claude-limits.a3eba29c60f25c9a.json")
        );
    }

    #[test]
    fn the_limits_file_is_read_while_current_and_ignored_otherwise() {
        let temp = Temp::new("limits");
        let file = temp.0.join("limits.json");
        assert!(read_limits(&file, 0).is_none());
        fs::write(
            &file,
            r#"{"v":1,"updatedAt":5,"fiveHour":{"usedPercent":10,"resetsAt":2000}}"#,
        )
        .unwrap();
        assert!(read_limits(&file, 1_000_000).is_some());
        assert!(read_limits(&file, 3_000_000).is_none(), "the window reset");
        fs::write(&file, "garbage").unwrap();
        assert!(read_limits(&file, 0).is_none());
    }
}
