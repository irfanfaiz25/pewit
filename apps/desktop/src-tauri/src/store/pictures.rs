//! The picture files of findings (D-156): the only place that touches them.
//!
//! One folder per finding in `findings/` in the data folder, for the owner only. A file is written under a temporary
//! name, flushed and renamed, and is never changed after that: a new drawing gets a new name. The database names the
//! files that count, so a crash leaves at most a file nobody names.

use std::fs::{self, DirBuilder, OpenOptions};
use std::io::{self, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::domain::docpath::is_plain_component;

/// Files without a row stay this long: a restored backup may still name them.
const KEEP_UNKNOWN: Duration = Duration::from_secs(30 * 24 * 60 * 60);

fn refused() -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, "not a plain name")
}

#[derive(Debug, Clone)]
pub struct PictureFiles {
    root: PathBuf,
}

impl PictureFiles {
    pub fn new(data_dir: &Path) -> Self {
        Self {
            root: data_dir.join("findings"),
        }
    }

    fn folder(&self, finding: &str) -> io::Result<PathBuf> {
        if is_plain_component(finding) && !finding.starts_with('.') {
            Ok(self.root.join(finding))
        } else {
            Err(refused())
        }
    }

    pub fn path(&self, finding: &str, file: &str) -> io::Result<PathBuf> {
        if !is_plain_component(file) {
            return Err(refused());
        }
        Ok(self.folder(finding)?.join(file))
    }

    pub fn write(&self, finding: &str, file: &str, bytes: &[u8]) -> io::Result<()> {
        let folder = self.folder(finding)?;
        let path = self.path(finding, file)?;
        DirBuilder::new()
            .mode(0o700)
            .recursive(true)
            .create(&folder)?;
        let temporary = folder.join(format!(".{file}.part"));
        let written = (|| {
            let mut target = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&temporary)?;
            target.write_all(bytes)?;
            target.sync_all()?;
            fs::rename(&temporary, &path)
        })();
        if written.is_err() {
            let _ = fs::remove_file(&temporary);
        }
        written
    }

    pub fn read(&self, finding: &str, file: &str) -> io::Result<Vec<u8>> {
        let path = self.path(finding, file)?;
        if !fs::symlink_metadata(&path)?.is_file() {
            return Err(refused());
        }
        fs::read(path)
    }

    /// Where a file is, when it can be read.
    pub fn readable(&self, finding: &str, file: &str) -> Option<PathBuf> {
        let path = self.path(finding, file).ok()?;
        let plain = fs::symlink_metadata(&path).ok()?.is_file();
        (plain && fs::File::open(&path).is_ok()).then_some(path)
    }

    /// Removes one file; one that is gone already is fine.
    pub fn remove(&self, finding: &str, file: &str) {
        if let Ok(path) = self.path(finding, file) {
            let _ = fs::remove_file(path);
        }
    }

    /// Removes everything of a finding.
    pub fn remove_all(&self, finding: &str) {
        if let Ok(folder) = self.folder(finding)
            && let Err(error) = fs::remove_dir_all(folder)
            && error.kind() != io::ErrorKind::NotFound
        {
            eprintln!("could not remove the pictures of a finding: {error}");
        }
    }

    /// The findings that have a folder nothing was added to for a long time.
    pub fn old_folders(&self) -> Vec<String> {
        let Ok(entries) = fs::read_dir(&self.root) else {
            return Vec::new();
        };
        entries
            .flatten()
            .filter(|entry| {
                entry
                    .metadata()
                    .ok()
                    .filter(fs::Metadata::is_dir)
                    .and_then(|meta| meta.modified().ok())
                    .and_then(|time| SystemTime::now().duration_since(time).ok())
                    .is_some_and(|age| age > KEEP_UNKNOWN)
            })
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect()
    }

    /// How much room all pictures take, in bytes.
    pub fn total_bytes(&self) -> u64 {
        let folders = fs::read_dir(&self.root).into_iter().flatten().flatten();
        folders
            .filter_map(|folder| fs::read_dir(folder.path()).ok())
            .flat_map(Iterator::flatten)
            .filter_map(|file| file.metadata().ok())
            .map(|meta| meta.len())
            .sum()
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;

    /// A folder of its own for one test, removed at the end.
    pub struct TempPictures {
        pub files: PictureFiles,
        dir: PathBuf,
    }

    impl TempPictures {
        pub fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("pewit-pictures-{}", uuid::Uuid::now_v7()));
            Self {
                files: PictureFiles::new(&dir),
                dir,
            }
        }

        /// The files of a finding, by name.
        pub fn names(&self, finding: &str) -> Vec<String> {
            let mut names: Vec<String> = fs::read_dir(self.dir.join("findings").join(finding))
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|entry| entry.file_name().into_string().ok())
                .collect();
            names.sort();
            names
        }

        /// Makes a finding's folder look `days` old.
        pub fn age(&self, finding: &str, days: u64) {
            let folder = self.dir.join("findings").join(finding);
            let then = SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60);
            fs::File::open(folder).unwrap().set_modified(then).unwrap();
        }
    }

    impl Drop for TempPictures {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::testing::TempPictures;
    use super::*;

    #[test]
    fn a_file_is_written_for_the_owner_only_and_read_back() {
        let temp = TempPictures::new();
        temp.files.write("f-1", "a.png", b"one").unwrap();
        assert_eq!(temp.files.read("f-1", "a.png").unwrap(), b"one");
        assert_eq!(temp.names("f-1"), ["a.png"], "no temporary file is left");
        let path = temp.files.path("f-1", "a.png").unwrap();
        let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&path), 0o600);
        assert_eq!(mode(path.parent().unwrap()), 0o700);
        assert_eq!(temp.files.total_bytes(), 3);
    }

    #[test]
    fn names_that_point_elsewhere_are_refused() {
        let temp = TempPictures::new();
        for (finding, file) in [
            ("..", "a"),
            ("a/b", "a"),
            ("", "a"),
            ("a", "../b"),
            (".x", "a"),
        ] {
            assert!(
                temp.files.write(finding, file, b"x").is_err(),
                "{finding} {file}"
            );
        }
        // Must not remove the parent.
        temp.files.write("f-1", "a.png", b"x").unwrap();
        temp.files.remove_all("..");
        temp.files.remove_all("");
        assert_eq!(temp.names("f-1"), ["a.png"]);
    }

    #[test]
    fn a_link_in_place_of_a_file_is_not_followed() {
        let temp = TempPictures::new();
        temp.files.write("f-1", "a.png", b"x").unwrap();
        let link = temp.files.path("f-1", "b.png").unwrap();
        std::os::unix::fs::symlink("/etc/hosts", link).unwrap();
        assert!(temp.files.read("f-1", "b.png").is_err());
    }

    #[test]
    fn only_folders_left_alone_for_a_month_are_old() {
        let temp = TempPictures::new();
        temp.files.write("new", "a.png", b"x").unwrap();
        temp.files.write("old", "a.png", b"x").unwrap();
        temp.age("old", 31);
        assert_eq!(temp.files.old_folders(), ["old"]);
    }
}
