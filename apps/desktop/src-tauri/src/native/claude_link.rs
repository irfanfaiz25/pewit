//! Where the pieces of "Exact limits from Claude Code" are (D-120), and keeping the link right when Pewit moves.

use std::path::PathBuf;
use std::thread;

use tauri::{AppHandle, Manager};

use super::backup::DataDir;
use crate::domain::usage::claude_link::{ClaudeLinkView, LinkState, line_for};
use crate::store::claude_link::{self, LinkPaths};

/// The limits file, inside the data folder.
pub fn limits_file(data_dir: &std::path::Path) -> PathBuf {
    data_dir.join("usage").join("claude-limits.json")
}

/// The paths for this Mac, or `None` when the home folder or the app's own place is unknown.
pub fn paths(app: &AppHandle) -> Option<LinkPaths> {
    let data = app.try_state::<DataDir>()?;
    let exe = std::env::current_exe().ok()?;
    Some(LinkPaths {
        settings: claude_link::config_dir()?.join("settings.json"),
        helper: exe.parent()?.join("pewit-mcp"),
        out: limits_file(&data.0),
    })
}

fn tilde(path: &std::path::Path) -> String {
    let text = path.to_string_lossy().into_owned();
    match std::env::var("HOME") {
        Ok(home) if !home.is_empty() && text.starts_with(&home) => text.replacen(&home, "~", 1),
        _ => text,
    }
}

/// What Settings shows.
pub fn view(paths: &LinkPaths) -> std::io::Result<ClaudeLinkView> {
    let state = claude_link::state(paths)?;
    Ok(ClaudeLinkView {
        state,
        line: if state == LinkState::Unavailable {
            String::new()
        } else {
            line_for(&paths.command())
        },
        settings_path: tilde(&paths.settings),
        backup_path: tilde(&claude_link::backup_path(&paths.settings)),
    })
}

/// At launch: a link that points to where Pewit used to be is pointed here (the person moved or updated the app).
/// Nothing else is ever changed without the person asking. A debug build leaves it alone: the link belongs to the
/// installed app (D-080).
pub fn repair(app: &AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    let app = app.clone();
    thread::spawn(move || {
        let Some(paths) = paths(&app) else {
            return;
        };
        if claude_link::state(&paths).ok() == Some(LinkState::Stale)
            && let Err(error) = claude_link::set(&paths, true)
        {
            eprintln!(
                "could not update the Claude Code status line: {}",
                error.kind()
            );
        }
    });
}
