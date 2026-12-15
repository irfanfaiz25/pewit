//! Moving the docs folder: what a plan says, and the checks on the two folders that need no disk.

use std::path::Path;

use serde::Serialize;
use ts_rs::TS;

/// How many conflicting files a plan names (the rest are only counted).
pub const NAMED_CONFLICTS: usize = 5;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MoveProblem {
    /// The chosen folder is the one the docs are in.
    SameFolder,
    /// The chosen folder is inside the current one (the copy would copy itself).
    InsideCurrent,
    /// The current folder is inside the chosen one.
    ContainsCurrent,
    /// It is not a folder (or it is a link to somewhere else).
    NotAFolder,
    /// Pewit may not write there.
    NotWritable,
}

/// What moving the docs to a folder would do. Nothing has been copied when this is made.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MovePlan {
    /// The chosen folder.
    pub target: String,
    /// Folders and files that would be copied.
    pub folders: u32,
    pub files: u32,
    #[ts(type = "number")]
    pub bytes: u64,
    /// Files that already exist at the new place (the first few). Nothing is ever overwritten, so
    /// any of these stops the move.
    pub conflicts: Vec<String>,
    pub conflict_count: u32,
    pub problem: Option<MoveProblem>,
}

impl MovePlan {
    /// Whether the move can go ahead.
    pub fn ready(&self) -> bool {
        self.problem.is_none() && self.conflict_count == 0
    }
}

/// How the two folders relate. Both must be given in their real form (symbolic links resolved),
/// so a link cannot hide that one is inside the other.
pub fn relation(current: &Path, target: &Path) -> Option<MoveProblem> {
    if current == target {
        Some(MoveProblem::SameFolder)
    } else if target.starts_with(current) {
        Some(MoveProblem::InsideCurrent)
    } else if current.starts_with(target) {
        Some(MoveProblem::ContainsCurrent)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_folders_are_apart_the_same_or_inside_each_other() {
        let at = |p: &str| Path::new(p).to_path_buf();
        assert_eq!(
            relation(&at("/a/Docs"), &at("/a/Docs")),
            Some(MoveProblem::SameFolder)
        );
        assert_eq!(
            relation(&at("/a/Docs"), &at("/a/Docs/new")),
            Some(MoveProblem::InsideCurrent)
        );
        assert_eq!(
            relation(&at("/a/Docs/x"), &at("/a/Docs")),
            Some(MoveProblem::ContainsCurrent)
        );
        assert_eq!(relation(&at("/a/Docs"), &at("/a/Notes")), None);
        // A folder whose name only starts the same is a different folder.
        assert_eq!(relation(&at("/a/Docs"), &at("/a/Docs2")), None);
    }

    #[test]
    fn a_plan_is_ready_only_without_a_problem_and_without_conflicts() {
        let plan = MovePlan {
            target: "/x".into(),
            folders: 1,
            files: 2,
            bytes: 10,
            conflicts: vec![],
            conflict_count: 0,
            problem: None,
        };
        assert!(plan.ready());
        assert!(
            !MovePlan {
                conflict_count: 1,
                conflicts: vec!["a.md".into()],
                ..plan.clone()
            }
            .ready()
        );
        assert!(
            !MovePlan {
                problem: Some(MoveProblem::NotWritable),
                ..plan
            }
            .ready()
        );
    }
}
