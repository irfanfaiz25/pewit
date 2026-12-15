//! Names of Space folders and doc files. Pure: no file system access.
//!
//! The user sees these names in Finder, so they stay readable. They are also untrusted (a title
//! can contain `../`), so every name that reaches the disk is a single plain path component.

/// Longest file name stem and folder name, in characters.
pub const MAX_NAME_CHARS: usize = 60;

const FALLBACK_STEM: &str = "untitled";
const FALLBACK_FOLDER: &str = "Space";

/// `Meeting notes: Q4 / plan` becomes `meeting-notes-q4-plan`. Letters and digits of any script
/// are kept; everything else becomes one hyphen. Never empty, never starts with a dot.
pub fn file_stem(title: &str) -> String {
    let mut stem = String::new();
    let mut pending_hyphen = false;
    for c in title.chars() {
        if c.is_alphanumeric() {
            if pending_hyphen && !stem.is_empty() {
                stem.push('-');
            }
            pending_hyphen = false;
            stem.extend(c.to_lowercase());
        } else {
            pending_hyphen = true;
        }
    }
    let stem: String = stem.chars().take(MAX_NAME_CHARS).collect();
    let stem = stem.trim_end_matches('-').to_owned();
    if stem.is_empty() {
        FALLBACK_STEM.to_owned()
    } else {
        stem
    }
}

/// The folder of a Space: its name as typed, without characters a folder cannot hold. `Work / Q4`
/// becomes `Work - Q4`.
pub fn folder_name(space_name: &str) -> String {
    let cleaned: String = space_name
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let joined = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let trimmed: String = joined
        .chars()
        .take(MAX_NAME_CHARS)
        .collect::<String>()
        .trim_matches(|c: char| c == '.' || c.is_whitespace())
        .to_owned();
    if trimmed.is_empty() {
        FALLBACK_FOLDER.to_owned()
    } else {
        trimmed
    }
}

/// `base`, or `base-2`, `base-3`, ... with `separator` before the number, whichever `is_taken`
/// does not refuse. `is_taken` compares without regard to case, because the Mac file system does.
pub fn unique(base: &str, separator: &str, is_taken: impl Fn(&str) -> bool) -> String {
    if !is_taken(base) {
        return base.to_owned();
    }
    // Bounded, so a `is_taken` that always says yes cannot hang the app.
    (2..10_000)
        .map(|n| format!("{base}{separator}{n}"))
        .find(|candidate| !is_taken(candidate))
        .unwrap_or_else(|| format!("{base}{separator}{}", uuid::Uuid::now_v7().simple()))
}

/// Whether `file` (like `plan.md` or `plan-2.md`) is the file name for `stem` (`plan`), possibly
/// with the number that `unique` added.
pub fn is_file_for_stem(file: &str, stem: &str) -> bool {
    let Some(name) = file.strip_suffix(".md") else {
        return false;
    };
    let (name, stem) = (name.to_lowercase(), stem.to_lowercase());
    match name.strip_prefix(&stem) {
        Some("") => true,
        Some(rest) => rest
            .strip_prefix('-')
            .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())),
        None => false,
    }
}

/// What a change somewhere under the docs folder means for the index.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum SyncTarget {
    /// A markdown file inside a Space folder.
    File { folder: String, file: String },
    /// A whole Space folder (it appeared, disappeared or changed in a way that names no file).
    Folder { folder: String },
}

/// Reads a path below the docs folder, given as its components. Anything Pewit does not index is
/// `None`: hidden files and folders (our temp files, the trash, `.DS_Store`), files that are not
/// markdown, and anything deeper than `<folder>/<file>`.
pub fn sync_target(components: &[&str]) -> Option<SyncTarget> {
    if components.iter().any(|part| part.starts_with('.')) {
        return None;
    }
    match components {
        [folder] => Some(SyncTarget::Folder {
            folder: (*folder).to_owned(),
        }),
        [folder, file] if file.to_lowercase().ends_with(".md") => Some(SyncTarget::File {
            folder: (*folder).to_owned(),
            file: (*file).to_owned(),
        }),
        _ => None,
    }
}

/// A readable title for a markdown file that Pewit did not create: its first `# heading`, else its
/// file name without `.md`.
pub fn title_from_file(file_name: &str, text: &str, max_chars: usize) -> String {
    let heading = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .and_then(|line| line.strip_prefix("# "))
        .map(|rest| rest.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|rest| !rest.is_empty());
    let title = heading.unwrap_or_else(|| {
        file_name
            .strip_suffix(".md")
            .or_else(|| file_name.strip_suffix(".MD"))
            .unwrap_or(file_name)
            .to_owned()
    });
    title.chars().take(max_chars).collect()
}

/// A name that is exactly one normal path component: safe to join under a folder.
pub fn is_plain_component(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0'])
        && name.chars().count() <= 255
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_becomes_a_readable_file_stem() {
        assert_eq!(
            file_stem("Meeting notes: Q4 / plan"),
            "meeting-notes-q4-plan"
        );
        assert_eq!(file_stem("  Rapat   Mingguan  "), "rapat-mingguan");
        assert_eq!(file_stem("Café menu"), "café-menu");
        assert_eq!(file_stem("日本語 ノート"), "日本語-ノート");
    }

    #[test]
    fn hostile_titles_stay_inside_one_component() {
        for title in [
            "../../etc/passwd",
            "..",
            ".",
            "/",
            "a/../b",
            ".hidden",
            "\\x\\y",
            "\0",
        ] {
            let stem = file_stem(title);
            assert!(is_plain_component(&stem), "{title:?} gave {stem:?}");
            assert!(!stem.starts_with('.'));
            assert!(!stem.contains('/'));
        }
        assert_eq!(file_stem("../../etc/passwd"), "etc-passwd");
    }

    #[test]
    fn an_empty_or_symbol_only_title_gets_the_fallback() {
        assert_eq!(file_stem(""), "untitled");
        assert_eq!(file_stem("   "), "untitled");
        assert_eq!(file_stem("***"), "untitled");
    }

    #[test]
    fn a_long_title_is_cut_without_a_trailing_hyphen() {
        let stem = file_stem(&format!("{} {}", "a".repeat(59), "b".repeat(10)));
        assert_eq!(stem.chars().count(), 59);
        assert!(!stem.ends_with('-'));
    }

    #[test]
    fn a_folder_keeps_the_name_but_loses_unsafe_characters() {
        assert_eq!(folder_name("Work"), "Work");
        assert_eq!(folder_name("Work / Q4"), "Work - Q4");
        assert_eq!(folder_name("  Lunasin  Office "), "Lunasin Office");
        assert_eq!(folder_name(".."), "Space");
        assert_eq!(folder_name("..hidden"), "hidden");
        assert_eq!(folder_name(""), "Space");
        assert!(is_plain_component(&folder_name("a/b\\c:d")));
    }

    #[test]
    fn a_taken_name_gets_a_number() {
        let taken = ["notes", "notes-2"];
        let is_taken = |name: &str| taken.contains(&name);
        assert_eq!(unique("plan", "-", is_taken), "plan");
        assert_eq!(unique("notes", "-", is_taken), "notes-3");
        assert_eq!(unique("Work", " ", |name| name == "Work"), "Work 2");
    }

    #[test]
    fn a_numbered_file_still_belongs_to_its_stem() {
        assert!(is_file_for_stem("plan.md", "plan"));
        assert!(is_file_for_stem("Plan-2.md", "plan"));
        assert!(!is_file_for_stem("plan-b.md", "plan"));
        assert!(!is_file_for_stem("planning.md", "plan"));
        assert!(!is_file_for_stem("plan-.md", "plan"));
        assert!(!is_file_for_stem("plan.txt", "plan"));
    }

    #[test]
    fn paths_under_the_docs_folder_are_classified() {
        let file = |folder: &str, file: &str| {
            Some(SyncTarget::File {
                folder: folder.into(),
                file: file.into(),
            })
        };
        assert_eq!(sync_target(&["Work", "plan.md"]), file("Work", "plan.md"));
        assert_eq!(sync_target(&["Work", "PLAN.MD"]), file("Work", "PLAN.MD"));
        assert_eq!(
            sync_target(&["Work"]),
            Some(SyncTarget::Folder {
                folder: "Work".into()
            })
        );
    }

    #[test]
    fn what_pewit_does_not_index_is_ignored() {
        for parts in [
            vec![],
            vec![".trash", "id.md"],
            vec![".trash"],
            vec!["Work", ".plan.md.1-2.tmp"],
            vec!["Work", ".DS_Store"],
            vec![".hidden"],
            vec!["Work", "notes.txt"],
            vec!["Work", "image.png"],
            vec!["Work", "sub", "deep.md"],
            vec!["Work", "sub"],
        ] {
            let parts: Vec<&str> = parts;
            // A bare sub-folder name under a Space folder has no file: only deeper paths and
            // non-markdown files are ignored here, and "Work/sub" is one of those.
            assert_eq!(sync_target(&parts), None, "{parts:?}");
        }
    }

    #[test]
    fn a_title_comes_from_the_first_heading_or_the_file_name() {
        assert_eq!(
            title_from_file("x.md", "# Weekly  plan\n\ntext", 200),
            "Weekly plan"
        );
        assert_eq!(
            title_from_file("x.md", "\n\n# After blank lines\n", 200),
            "After blank lines"
        );
        assert_eq!(
            title_from_file("weekly-plan.md", "no heading\n# later", 200),
            "weekly-plan"
        );
        assert_eq!(title_from_file("Notes.MD", "", 200), "Notes");
        assert_eq!(title_from_file("a.md", "#\n", 200), "a");
        assert_eq!(title_from_file("a.md", "## second level\n", 200), "a");
        assert_eq!(
            title_from_file("a.md", &format!("# {}", "x".repeat(300)), 200)
                .chars()
                .count(),
            200
        );
    }

    #[test]
    fn plain_components_exclude_paths() {
        assert!(is_plain_component("a.md"));
        assert!(!is_plain_component(""));
        assert!(!is_plain_component(".."));
        assert!(!is_plain_component("a/b"));
        assert!(!is_plain_component("a\\b"));
        assert!(!is_plain_component(&"x".repeat(256)));
    }
}
