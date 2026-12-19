//! Which tabs the island's dock shows, and in what order (D-116). Pure: it keeps the stored
//! preference small and well formed; the page knows the tabs themselves (`features/island/modules.ts`)
//! and fills in anything missing, so a new tab appears for everyone without a migration.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// The tab that is always shown: the front door of the island (D-100).
pub const HOME: &str = "home";
/// Most ids kept in either list. The island has a handful of tabs; this only bounds bad input.
pub const MAX_IDS: usize = 16;
/// Longest id kept.
pub const MAX_ID_LEN: usize = 32;

/// The person's choice for the dock. Empty lists are the default: every tab, in the built-in order.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct IslandModules {
    /// Tab ids in the order the person wants; tabs not listed follow in the built-in order.
    pub order: Vec<String>,
    /// Tab ids the person hid. Home can never be hidden.
    pub hidden: Vec<String>,
}

/// An id that can be kept: lowercase letters, digits, `_` and `-`, within the length limit.
fn valid(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_LEN
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-')
}

/// Valid ids only, each once, in the order given, at most `MAX_IDS`.
fn cleaned(ids: Vec<String>, keep: impl Fn(&str) -> bool) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for id in ids {
        let id = id.trim().to_owned();
        if valid(&id) && keep(&id) && !out.contains(&id) && out.len() < MAX_IDS {
            out.push(id);
        }
    }
    out
}

impl IslandModules {
    /// The same choice with bad entries dropped: ids that cannot be ids, repeats, too many, and
    /// Home among the hidden.
    pub fn sanitized(self) -> Self {
        Self {
            order: cleaned(self.order, |_| true),
            hidden: cleaned(self.hidden, |id| id != HOME),
        }
    }

    /// Reads a stored value: JSON of this shape, or the default for anything else (missing, broken).
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str::<Self>(text).ok())
            .map_or_else(Self::default, Self::sanitized)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|id| (*id).to_owned()).collect()
    }

    #[test]
    fn nothing_stored_is_the_default_dock() {
        assert_eq!(IslandModules::parse(None), IslandModules::default());
        assert_eq!(
            IslandModules::parse(Some("not json")),
            IslandModules::default()
        );
        assert_eq!(IslandModules::parse(Some("{}")), IslandModules::default());
    }

    #[test]
    fn a_stored_choice_is_read_back() {
        let stored = r#"{"order":["notes","todos"],"hidden":["docs"]}"#;
        let read = IslandModules::parse(Some(stored));
        assert_eq!(read.order, ids(&["notes", "todos"]));
        assert_eq!(read.hidden, ids(&["docs"]));
    }

    #[test]
    fn home_cannot_be_hidden() {
        let kept = IslandModules {
            order: vec![],
            hidden: ids(&["home", "docs"]),
        }
        .sanitized();
        assert_eq!(kept.hidden, ids(&["docs"]));
    }

    #[test]
    fn bad_ids_and_repeats_are_dropped() {
        let kept = IslandModules {
            order: ids(&["todos", "todos", "", "Has Space", "notes", &"x".repeat(33)]),
            hidden: ids(&[" docs ", "docs"]),
        }
        .sanitized();
        assert_eq!(kept.order, ids(&["todos", "notes"]));
        assert_eq!(kept.hidden, ids(&["docs"]));
    }

    #[test]
    fn the_lists_are_bounded() {
        let many: Vec<String> = (0..40).map(|n| format!("m{n}")).collect();
        let kept = IslandModules {
            order: many.clone(),
            hidden: many,
        }
        .sanitized();
        assert_eq!(kept.order.len(), MAX_IDS);
        assert_eq!(kept.hidden.len(), MAX_IDS);
    }
}
