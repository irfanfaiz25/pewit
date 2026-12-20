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

#[cfg(test)]
mod tests {
    use super::*;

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
    fn a_found_profile_gets_the_next_free_name() {
        assert_eq!(next_label("APX", &[]), "APX");
        assert_eq!(next_label("APX", &["APX".into()]), "APX 2");
        assert_eq!(next_label("APX", &["apx".into(), "APX 2".into()]), "APX 3");
    }
}
