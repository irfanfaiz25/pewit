//! Extra log folders for the usage reader (Phase 17G, D-122): rules for the list the person keeps in Settings.
//!
//! Pure: whether a folder exists is asked through a closure, so the rules are tested without a disk.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::domain::error::{AppError, Field, Reason};

/// The most folders that can be added (a typing mistake or a loop is not a use case).
pub const MAX_SOURCES: usize = 8;
/// The longest name, in characters: it has to fit on a row of the Code tab.
pub const LABEL_MAX: usize = 24;
/// A path longer than this is not a path.
const PATH_MAX: usize = 1024;

/// A log folder the person added: the folder, and the name the Code tab shows for sessions found in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UsageSource {
    pub label: String,
    pub path: String,
}

/// Checks and tidies the list the person sent. Names are trimmed, 1 to 24 characters, not `Claude` or `Codex` (those
/// are the usual places) and different from each other; a folder must be an absolute path that exists and appears once.
pub fn clean(
    sources: Vec<UsageSource>,
    is_dir: impl Fn(&str) -> bool,
) -> Result<Vec<UsageSource>, AppError> {
    if sources.len() > MAX_SOURCES {
        return Err(AppError::invalid(Field::Folder, Reason::TooMany));
    }
    let mut clean: Vec<UsageSource> = Vec::with_capacity(sources.len());
    for source in sources {
        let label = source.label.trim().to_string();
        if label.is_empty() {
            return Err(AppError::invalid(Field::Name, Reason::Empty));
        }
        let lower = label.to_lowercase();
        if label.chars().count() > LABEL_MAX
            || label.chars().any(char::is_control)
            || lower == "claude"
            || lower == "codex"
            || clean.iter().any(|kept| kept.label.to_lowercase() == lower)
        {
            return Err(AppError::invalid(Field::Name, Reason::Invalid));
        }
        let path = source.path.trim().trim_end_matches('/').to_string();
        if path.is_empty()
            || path.len() > PATH_MAX
            || !path.starts_with('/')
            || path.contains('\0')
            || !is_dir(&path)
        {
            return Err(AppError::invalid(Field::Folder, Reason::Invalid));
        }
        if clean.iter().any(|kept| kept.path == path) {
            return Err(AppError::invalid(Field::Folder, Reason::Invalid));
        }
        clean.push(UsageSource { label, path });
    }
    Ok(clean)
}

/// The config folder a source stands for: the person may have picked the folder itself or its `projects` folder.
pub fn config_dir(path: &str) -> &str {
    let path = path.trim_end_matches('/');
    path.strip_suffix("/projects").unwrap_or(path)
}

/// A short key of a config folder, the same one `pewit-mcp statusline` puts in the name of the limits file it writes
/// when Claude Code runs with `CLAUDE_CONFIG_DIR` set (D-123). FNV-1a, 64 bit; a hash, so no path is kept in a file name.
pub fn config_key(config_dir: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in config_dir.trim_end_matches('/').as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// A name for a folder found by "Add APX profiles": `APX`, then `APX 2`, `APX 3`, skipping names in use.
pub fn next_label(base: &str, taken: &[String]) -> String {
    let used = |name: &str| taken.iter().any(|t| t.eq_ignore_ascii_case(name));
    if !used(base) {
        return base.to_string();
    }
    (2..)
        .map(|n| format!("{base} {n}"))
        .find(|name| !used(name))
        .unwrap_or_else(|| base.to_string())
}

/// The name for a found APX profile: the one APX shows when there is one that `clean` accepts (made unique the same
/// way), else `APX`, `APX 2`, … (D-124).
pub fn label_for(apx_name: Option<&String>, taken: &[String]) -> String {
    let fits = |name: &str| {
        let lower = name.to_lowercase();
        // Room for " 99" so the unique form still fits.
        name.chars().count() + 3 <= LABEL_MAX && lower != "claude" && lower != "codex"
    };
    match apx_name.map(|name| name.trim()) {
        Some(name) if !name.is_empty() && fits(name) => next_label(name, taken),
        _ => next_label("APX", taken),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_found_profile_takes_apx_name_unless_it_cannot_be_used() {
        let taken = vec!["IT 2".to_string()];
        assert_eq!(label_for(Some(&"AIF (pro)".into()), &taken), "AIF (pro)");
        assert_eq!(label_for(Some(&"IT 2".into()), &taken), "IT 2 2");
        assert_eq!(label_for(Some(&"Claude".into()), &[]), "APX");
        assert_eq!(label_for(Some(&"  ".into()), &[]), "APX");
        assert_eq!(label_for(Some(&"x".repeat(LABEL_MAX)), &[]), "APX");
        assert_eq!(label_for(None, &["APX".into()]), "APX 2");
    }

    fn source(label: &str, path: &str) -> UsageSource {
        UsageSource {
            label: label.into(),
            path: path.into(),
        }
    }

    fn any_dir(_: &str) -> bool {
        true
    }

    #[test]
    fn a_good_list_is_kept_with_names_trimmed() {
        let list = clean(
            vec![source("  APX  ", "/a/b/"), source("Work", "/c")],
            any_dir,
        )
        .unwrap();
        assert_eq!(list, [source("APX", "/a/b"), source("Work", "/c")]);
    }

    #[test]
    fn names_must_be_short_plain_and_different() {
        for bad in [
            "",
            "   ",
            "Claude",
            "codex",
            &"x".repeat(LABEL_MAX + 1),
            "a\nb",
        ] {
            assert!(clean(vec![source(bad, "/a")], any_dir).is_err(), "{bad:?}");
        }
        assert!(
            clean(vec![source("APX", "/a"), source("apx", "/b")], any_dir).is_err(),
            "the same name twice, in any case"
        );
        assert!(clean(vec![source(&"x".repeat(LABEL_MAX), "/a")], any_dir).is_ok());
    }

    #[test]
    fn folders_must_be_absolute_existing_and_once() {
        for bad in ["", "relative/dir", "~/logs", "/a\0b"] {
            assert!(clean(vec![source("A", bad)], any_dir).is_err(), "{bad:?}");
        }
        assert!(clean(vec![source("A", "/missing")], |_| false).is_err());
        assert!(
            clean(vec![source("A", "/a"), source("B", "/a/")], any_dir).is_err(),
            "the same folder twice"
        );
    }

    #[test]
    fn the_list_has_a_limit() {
        let many: Vec<_> = (0..=MAX_SOURCES)
            .map(|n| source(&format!("S{n}"), &format!("/s{n}")))
            .collect();
        assert_eq!(
            clean(many, any_dir),
            Err(AppError::invalid(Field::Folder, Reason::TooMany))
        );
    }

    #[test]
    fn the_key_matches_the_helpers_and_ignores_projects_and_a_trailing_slash() {
        // Pinned to the same value as in the helper's tests.
        assert_eq!(config_key("/p/a"), "a3eba29c60f25c9a");
        assert_eq!(config_key("/p/a/"), "a3eba29c60f25c9a");
        assert_eq!(config_dir("/p/a/projects/"), "/p/a");
        assert_eq!(config_dir("/p/a"), "/p/a");
    }

    #[test]
    fn a_found_profile_gets_the_next_free_name() {
        assert_eq!(next_label("APX", &[]), "APX");
        assert_eq!(next_label("APX", &["APX".into()]), "APX 2");
        assert_eq!(next_label("APX", &["apx".into(), "APX 2".into()]), "APX 3");
    }
}
