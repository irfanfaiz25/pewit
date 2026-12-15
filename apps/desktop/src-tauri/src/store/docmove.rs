//! Copying the docs folder to a new place, and looking at what that would do first.
//!
//! Nothing is overwritten: a file that exists at the new place stops the move. The copy is
//! verified (size and hash) file by file, and a failure removes what it made. The old folder is
//! never touched.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use crate::domain::docmove::{MovePlan, MoveProblem, NAMED_CONFLICTS, relation};
use crate::store::docfiles::hash;

/// One thing in the docs folder, as a path relative to it.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    path: PathBuf,
    size: u64,
    folder: bool,
}

/// Every folder and regular file below `root`, parents first. Links are left out: a link inside
/// the docs folder could point anywhere, and Pewit never follows one.
fn scan(root: &Path) -> io::Result<Vec<Entry>> {
    let mut found = Vec::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(relative) = stack.pop() {
        for item in fs::read_dir(root.join(&relative))? {
            let item = item?;
            let kind = item.file_type()?;
            let path = relative.join(item.file_name());
            if kind.is_dir() {
                found.push(Entry {
                    path: path.clone(),
                    size: 0,
                    folder: true,
                });
                stack.push(path);
            } else if kind.is_file() {
                found.push(Entry {
                    path,
                    size: item.metadata()?.len(),
                    folder: false,
                });
            }
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(found)
}

fn writable(folder: &Path) -> bool {
    let probe = folder.join(format!(".pewit-write-test-{}", std::process::id()));
    let ok = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
        .is_ok();
    let _ = fs::remove_file(probe);
    ok
}

/// What moving the docs from `current` to `target` would do. `target` is a folder the user chose;
/// `current` need not exist (no doc was ever made).
pub fn plan(current: &Path, target: &Path) -> io::Result<MovePlan> {
    let text = target.to_string_lossy().into_owned();
    let empty = |problem| MovePlan {
        target: text.clone(),
        folders: 0,
        files: 0,
        bytes: 0,
        conflicts: Vec::new(),
        conflict_count: 0,
        problem: Some(problem),
    };
    let is_real_folder = fs::symlink_metadata(target).is_ok_and(|meta| meta.is_dir());
    if !is_real_folder {
        return Ok(empty(MoveProblem::NotAFolder));
    }
    let real_target = target.canonicalize()?;
    if let Ok(real_current) = current.canonicalize()
        && let Some(problem) = relation(&real_current, &real_target)
    {
        return Ok(empty(problem));
    }
    if !writable(&real_target) {
        return Ok(empty(MoveProblem::NotWritable));
    }

    let entries = if current.is_dir() {
        scan(current)?
    } else {
        Vec::new()
    };
    let mut plan = MovePlan {
        target: text,
        folders: 0,
        files: 0,
        bytes: 0,
        conflicts: Vec::new(),
        conflict_count: 0,
        problem: None,
    };
    for entry in &entries {
        if entry.folder {
            plan.folders += 1;
            continue;
        }
        plan.files += 1;
        plan.bytes += entry.size;
        if fs::symlink_metadata(real_target.join(&entry.path)).is_ok() {
            plan.conflict_count += 1;
            if plan.conflicts.len() < NAMED_CONFLICTS {
                plan.conflicts
                    .push(entry.path.to_string_lossy().into_owned());
            }
        }
    }
    Ok(plan)
}

fn copy_verified(from: &Path, to: &Path) -> io::Result<()> {
    let mut bytes = Vec::new();
    File::open(from)?.read_to_end(&mut bytes)?;
    let mut out = OpenOptions::new().write(true).create_new(true).open(to)?;
    out.write_all(&bytes)?;
    out.sync_all()?;
    let mut again = Vec::new();
    File::open(to)?.read_to_end(&mut again)?;
    if hash(&bytes) != hash(&again) {
        return Err(io::Error::other("the copy does not match the original"));
    }
    Ok(())
}

/// Copies everything. Fails, and removes what it made, if anything is in the way or goes wrong.
pub fn copy(current: &Path, target: &Path) -> io::Result<()> {
    let entries = if current.is_dir() {
        scan(current)?
    } else {
        Vec::new()
    };
    let real_target = target.canonicalize()?;
    let mut made_files: Vec<PathBuf> = Vec::new();
    let mut made_folders: Vec<PathBuf> = Vec::new();
    let result = (|| {
        for entry in &entries {
            let destination = real_target.join(&entry.path);
            if entry.folder {
                if !destination.exists() {
                    fs::create_dir(&destination)?;
                    made_folders.push(destination);
                }
            } else {
                copy_verified(&current.join(&entry.path), &destination)?;
                made_files.push(destination);
            }
        }
        Ok(())
    })();
    if result.is_err() {
        for file in &made_files {
            let _ = fs::remove_file(file);
        }
        // Children first.
        for folder in made_folders.iter().rev() {
            let _ = fs::remove_dir(folder);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "pewit-docmove-{name}-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_nanos())
        ));
        fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    /// A docs folder with two Spaces and a trashed doc.
    fn docs(root: &Path) {
        fs::create_dir_all(root.join("Work")).unwrap();
        fs::create_dir_all(root.join("Home")).unwrap();
        fs::create_dir_all(root.join(".trash")).unwrap();
        fs::write(root.join("Work/plan.md"), "# Plan\r\n").unwrap();
        fs::write(root.join("Work/notes.md"), "notes").unwrap();
        fs::write(root.join("Home/list.md"), "list").unwrap();
        fs::write(root.join(".trash/id-1.md"), "gone").unwrap();
    }

    #[test]
    fn a_plan_counts_what_would_be_copied_and_copies_nothing() {
        let (from, to) = (temp("plan-a"), temp("plan-b"));
        docs(&from);
        let plan = plan(&from, &to).unwrap();
        assert_eq!((plan.folders, plan.files), (3, 4));
        assert_eq!(plan.bytes, 8 + 5 + 4 + 4);
        assert!(plan.ready());
        assert_eq!(fs::read_dir(&to).unwrap().count(), 0);
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn copying_makes_an_exact_copy_and_leaves_the_old_folder_alone() {
        let (from, to) = (temp("copy-a"), temp("copy-b"));
        docs(&from);
        copy(&from, &to).unwrap();
        for file in [
            "Work/plan.md",
            "Work/notes.md",
            "Home/list.md",
            ".trash/id-1.md",
        ] {
            assert_eq!(
                fs::read(from.join(file)).unwrap(),
                fs::read(to.join(file)).unwrap(),
                "{file}"
            );
        }
        assert_eq!(fs::read(to.join("Work/plan.md")).unwrap(), b"# Plan\r\n");
        assert!(from.join("Work/plan.md").exists());
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn a_file_in_the_way_blocks_the_move_and_is_never_overwritten() {
        let (from, to) = (temp("clash-a"), temp("clash-b"));
        docs(&from);
        fs::create_dir_all(to.join("Work")).unwrap();
        fs::write(to.join("Work/plan.md"), "THEIRS").unwrap();
        fs::write(to.join("unrelated.txt"), "ok").unwrap();
        let plan = plan(&from, &to).unwrap();
        assert_eq!(plan.conflict_count, 1);
        assert_eq!(plan.conflicts, ["Work/plan.md"]);
        assert!(!plan.ready());
        // Even if asked to copy anyway, the file stays and the copy undoes itself.
        assert!(copy(&from, &to).is_err());
        assert_eq!(
            fs::read_to_string(to.join("Work/plan.md")).unwrap(),
            "THEIRS"
        );
        assert!(
            !to.join("Home").exists(),
            "what the failed copy made is removed again"
        );
        assert!(!to.join("Work/notes.md").exists());
        assert!(to.join("unrelated.txt").exists());
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn many_conflicts_are_counted_but_only_a_few_are_named() {
        let (from, to) = (temp("many-a"), temp("many-b"));
        fs::create_dir_all(from.join("S")).unwrap();
        fs::create_dir_all(to.join("S")).unwrap();
        for n in 0..9 {
            fs::write(from.join(format!("S/{n}.md")), "x").unwrap();
            fs::write(to.join(format!("S/{n}.md")), "y").unwrap();
        }
        let plan = plan(&from, &to).unwrap();
        assert_eq!(plan.conflict_count, 9);
        assert_eq!(plan.conflicts.len(), NAMED_CONFLICTS);
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn folders_inside_each_other_and_the_same_folder_are_refused() {
        let from = temp("rel-a");
        docs(&from);
        fs::create_dir_all(from.join("Work/sub")).unwrap();
        assert_eq!(
            plan(&from, &from).unwrap().problem,
            Some(MoveProblem::SameFolder)
        );
        assert_eq!(
            plan(&from, &from.join("Work/sub")).unwrap().problem,
            Some(MoveProblem::InsideCurrent)
        );
        let parent = from.parent().unwrap().to_path_buf();
        assert_eq!(
            plan(&from, &parent).unwrap().problem,
            Some(MoveProblem::ContainsCurrent)
        );
        // A link to the current folder does not get past the check.
        let link = temp("rel-link").join("link");
        std::os::unix::fs::symlink(&from, &link).unwrap();
        assert_eq!(
            plan(&from, &link).unwrap().problem,
            Some(MoveProblem::NotAFolder)
        );
        fs::remove_dir_all(from).unwrap();
    }

    #[test]
    fn something_that_is_not_a_folder_is_refused() {
        let from = temp("nf-a");
        let file = from.join("a-file.txt");
        fs::write(&file, "x").unwrap();
        assert_eq!(
            plan(&from, &file).unwrap().problem,
            Some(MoveProblem::NotAFolder)
        );
        assert_eq!(
            plan(&from, &from.join("missing")).unwrap().problem,
            Some(MoveProblem::NotAFolder)
        );
        fs::remove_dir_all(from).unwrap();
    }

    #[test]
    fn a_folder_that_cannot_be_written_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let (from, to) = (temp("ro-a"), temp("ro-b"));
        docs(&from);
        fs::set_permissions(&to, fs::Permissions::from_mode(0o555)).unwrap();
        let problem = plan(&from, &to).unwrap().problem;
        fs::set_permissions(&to, fs::Permissions::from_mode(0o755)).unwrap();
        // Running as root (some CI) can write anywhere; only check where the refusal can happen.
        if problem.is_some() {
            assert_eq!(problem, Some(MoveProblem::NotWritable));
        }
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn with_no_docs_yet_there_is_nothing_to_copy_and_the_move_is_ready() {
        let (from, to) = (temp("none-a"), temp("none-b"));
        let missing = from.join("never-made");
        let plan = plan(&missing, &to).unwrap();
        assert_eq!((plan.files, plan.folders), (0, 0));
        assert!(plan.ready());
        copy(&missing, &to).unwrap();
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
    }

    #[test]
    fn links_inside_the_docs_folder_are_not_followed_or_copied() {
        let (from, to) = (temp("lnk-a"), temp("lnk-b"));
        docs(&from);
        let secret = temp("lnk-secret");
        fs::write(secret.join("secret.md"), "secret").unwrap();
        std::os::unix::fs::symlink(secret.join("secret.md"), from.join("Work/link.md")).unwrap();
        std::os::unix::fs::symlink(&secret, from.join("Linked")).unwrap();
        copy(&from, &to).unwrap();
        assert!(!to.join("Work/link.md").exists());
        assert!(!to.join("Linked").exists());
        assert!(to.join("Work/plan.md").exists());
        fs::remove_dir_all(from).unwrap();
        fs::remove_dir_all(to).unwrap();
        fs::remove_dir_all(secret).unwrap();
    }
}
