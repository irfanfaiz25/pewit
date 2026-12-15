//! The `.md` files of the docs: the only place that touches them.
//!
//! Rules kept here, so no caller can forget them:
//! - every path is `<root>/<folder>/<file>` with plain names (no separators, no `..`), and a folder
//!   or file that is a symbolic link is refused, so nothing can point outside the docs folder;
//! - a file is replaced atomically (write a temp file next to it, flush it, rename it over the
//!   target, flush the folder), so a crash leaves the old text or the new text, never half of one;
//! - a new file or a move never overwrites an existing file.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use sha2::{Digest, Sha256};

use crate::domain::docpath::is_plain_component;

const TRASH: &str = ".trash";

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// SHA-256 of some bytes, as lowercase hex.
pub fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn refused(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::PermissionDenied, message)
}

/// The docs folder. Nothing is created until the first doc is written.
#[derive(Debug, Clone)]
pub struct DocFiles {
    root: PathBuf,
}

impl DocFiles {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    #[cfg(test)]
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Whether the docs folder is there. When it is not (never created, a drive that is not
    /// mounted, moved away) nothing may be concluded about its files.
    pub fn root_available(&self) -> bool {
        fs::metadata(&self.root).is_ok_and(|meta| meta.is_dir())
    }

    /// The folder of a Space, checked. It need not exist yet.
    fn folder_path(&self, folder: &str) -> io::Result<PathBuf> {
        if !is_plain_component(folder) || folder == TRASH {
            return Err(refused("not a folder name"));
        }
        Ok(self.root.join(folder))
    }

    /// The path of a file, checked.
    pub fn path(&self, folder: &str, file: &str) -> io::Result<PathBuf> {
        if !is_plain_component(file) {
            return Err(refused("not a file name"));
        }
        Ok(self.folder_path(folder)?.join(file))
    }

    fn trash_path(&self, id: &str) -> io::Result<PathBuf> {
        if !is_plain_component(id) {
            return Err(refused("not an id"));
        }
        Ok(self.root.join(TRASH).join(format!("{id}.md")))
    }

    /// Makes the docs folder and the Space folder, and refuses a symbolic link in their place.
    pub fn ensure_folder(&self, folder: &str) -> io::Result<()> {
        let path = self.folder_path(folder)?;
        fs::create_dir_all(&path)?;
        no_symlink(&self.root)?;
        no_symlink(&path)
    }

    pub fn exists(&self, folder: &str, file: &str) -> bool {
        self.path(folder, file)
            .is_ok_and(|path| fs::symlink_metadata(path).is_ok())
    }

    /// The bytes of a file. A symbolic link is refused.
    pub fn read(&self, folder: &str, file: &str) -> io::Result<Vec<u8>> {
        let path = self.path(folder, file)?;
        no_symlink(&path)?;
        fs::read(path)
    }

    /// The size of a file in bytes. A symbolic link is refused.
    pub fn len(&self, folder: &str, file: &str) -> io::Result<u64> {
        let path = self.path(folder, file)?;
        no_symlink(&path)?;
        Ok(fs::metadata(path)?.len())
    }

    /// The markdown files directly inside a Space folder: no hidden files, no symbolic links, no
    /// sub-folders. A folder that does not exist has none.
    pub fn list_markdown(&self, folder: &str) -> io::Result<Vec<String>> {
        let path = self.folder_path(folder)?;
        let entries = match fs::read_dir(&path) {
            Ok(entries) => entries,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        };
        let mut names = Vec::new();
        for entry in entries {
            let entry = entry?;
            let kind = entry.file_type()?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if kind.is_file()
                && !name.starts_with('.')
                && name.to_lowercase().ends_with(".md")
                && is_plain_component(&name)
            {
                names.push(name);
            }
        }
        names.sort();
        Ok(names)
    }

    /// Replaces the file (or creates it) atomically.
    pub fn write_atomic(&self, folder: &str, file: &str, bytes: &[u8]) -> io::Result<()> {
        let target = self.path(folder, file)?;
        self.ensure_folder(folder)?;
        if fs::symlink_metadata(&target).is_ok() {
            no_symlink(&target)?;
        }
        let temp = write_temp(&target, bytes)?;
        let renamed = fs::rename(&temp, &target);
        if renamed.is_err() {
            let _ = fs::remove_file(&temp);
        }
        renamed?;
        sync_dir(target.parent())
    }

    /// Creates a new file. Fails with `AlreadyExists` instead of replacing one.
    pub fn create_new(&self, folder: &str, file: &str, bytes: &[u8]) -> io::Result<()> {
        let target = self.path(folder, file)?;
        self.ensure_folder(folder)?;
        let temp = write_temp(&target, bytes)?;
        // A hard link fails when the target exists, so this never overwrites; the temp name goes
        // away either way.
        let linked = fs::hard_link(&temp, &target);
        let _ = fs::remove_file(&temp);
        linked?;
        sync_dir(target.parent())
    }

    /// Moves a file to another name or folder. Fails with `AlreadyExists` instead of replacing one.
    pub fn move_file(&self, from: (&str, &str), to: (&str, &str)) -> io::Result<()> {
        let source = self.path(from.0, from.1)?;
        no_symlink(&source)?;
        let target = self.path(to.0, to.1)?;
        self.ensure_folder(to.0)?;
        if fs::symlink_metadata(&target).is_ok() {
            return Err(io::Error::from(io::ErrorKind::AlreadyExists));
        }
        fs::rename(&source, &target)?;
        sync_dir(target.parent())?;
        sync_dir(source.parent())
    }

    /// Deletes a file that was just created and could not be indexed. Best effort.
    pub fn remove(&self, folder: &str, file: &str) {
        if let Ok(path) = self.path(folder, file) {
            let _ = fs::remove_file(path);
        }
    }

    /// Takes a file out of its folder, into the trash folder, under the id of its doc.
    pub fn trash(&self, folder: &str, file: &str, id: &str) -> io::Result<()> {
        let source = self.path(folder, file)?;
        no_symlink(&source)?;
        let target = self.trash_path(id)?;
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::rename(&source, &target)?;
        sync_dir(target.parent())?;
        sync_dir(source.parent())
    }

    /// Puts a trashed file back. Fails with `AlreadyExists` when the name was taken meanwhile.
    pub fn untrash(&self, id: &str, folder: &str, file: &str) -> io::Result<()> {
        let source = self.trash_path(id)?;
        let target = self.path(folder, file)?;
        self.ensure_folder(folder)?;
        if fs::symlink_metadata(&target).is_ok() {
            return Err(io::Error::from(io::ErrorKind::AlreadyExists));
        }
        fs::rename(&source, &target)?;
        sync_dir(target.parent())
    }

    /// Whether a doc's file is waiting in the trash folder.
    pub fn is_trashed(&self, id: &str) -> bool {
        self.trash_path(id)
            .is_ok_and(|path| fs::symlink_metadata(path).is_ok())
    }

    /// Deletes a trashed file for good. A file that is already gone is fine.
    pub fn purge(&self, id: &str) -> io::Result<()> {
        match fs::remove_file(self.trash_path(id)?) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }
}

fn no_symlink(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) if meta.file_type().is_symlink() => Err(refused("a symbolic link")),
        Ok(_) => Ok(()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error),
    }
}

/// Writes the bytes to a new hidden temp file beside `target` and flushes it to disk.
fn write_temp(target: &Path, bytes: &[u8]) -> io::Result<PathBuf> {
    let name = target
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let temp = target.with_file_name(format!(".{name}.{}-{counter}.tmp", std::process::id()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()
    })();
    if let Err(error) = result {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    Ok(temp)
}

/// Writes a file the user chose the place of (an export): through a temp file next to it, so the
/// old file is never left half written. The save dialog has already asked about replacing it.
pub fn replace_file(target: &Path, bytes: &[u8]) -> io::Result<()> {
    if fs::symlink_metadata(target).is_ok_and(|meta| meta.is_dir()) {
        return Err(io::Error::new(io::ErrorKind::IsADirectory, "a folder"));
    }
    let temp = write_temp(target, bytes)?;
    if let Err(error) = fs::rename(&temp, target) {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }
    sync_dir(target.parent())
}

/// Flushes a folder, so a rename in it survives a power cut.
fn sync_dir(dir: Option<&Path>) -> io::Result<()> {
    match dir {
        Some(dir) => File::open(dir)?.sync_all(),
        None => Ok(()),
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;

    /// A docs folder in the temp directory that is removed when dropped.
    pub struct TempDocs {
        pub files: DocFiles,
    }

    impl TempDocs {
        pub fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "pewit-docs-{}-{}",
                std::process::id(),
                TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            Self {
                files: DocFiles::new(root),
            }
        }
    }

    impl Drop for TempDocs {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(self.files.root());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testing::TempDocs;
    use super::*;

    fn names(dir: &Path) -> Vec<String> {
        let mut found: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        found.sort();
        found
    }

    #[test]
    fn the_hash_is_sha256_in_hex() {
        assert_eq!(
            hash(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn nothing_exists_until_the_first_write() {
        let docs = TempDocs::new();
        assert!(!docs.files.root().exists());
        docs.files.write_atomic("Work", "a.md", b"hi").unwrap();
        assert_eq!(docs.files.read("Work", "a.md").unwrap(), b"hi");
    }

    #[test]
    fn a_write_replaces_the_text_and_leaves_no_temp_file() {
        let docs = TempDocs::new();
        docs.files.write_atomic("Work", "a.md", b"one").unwrap();
        docs.files.write_atomic("Work", "a.md", b"two").unwrap();
        assert_eq!(docs.files.read("Work", "a.md").unwrap(), b"two");
        assert_eq!(names(&docs.files.root().join("Work")), ["a.md"]);
    }

    #[test]
    fn a_new_file_never_replaces_an_existing_one() {
        let docs = TempDocs::new();
        docs.files.create_new("Work", "a.md", b"mine").unwrap();
        let error = docs.files.create_new("Work", "a.md", b"other").unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(docs.files.read("Work", "a.md").unwrap(), b"mine");
        assert_eq!(names(&docs.files.root().join("Work")), ["a.md"]);
    }

    #[test]
    fn a_move_never_replaces_an_existing_file() {
        let docs = TempDocs::new();
        docs.files.create_new("Work", "a.md", b"a").unwrap();
        docs.files.create_new("Work", "b.md", b"b").unwrap();
        let error = docs
            .files
            .move_file(("Work", "a.md"), ("Work", "b.md"))
            .unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        docs.files
            .move_file(("Work", "a.md"), ("Home", "c.md"))
            .unwrap();
        assert_eq!(docs.files.read("Home", "c.md").unwrap(), b"a");
        assert!(!docs.files.exists("Work", "a.md"));
    }

    #[test]
    fn unsafe_names_are_refused() {
        let docs = TempDocs::new();
        for (folder, file) in [
            ("..", "a.md"),
            ("Work", "../a.md"),
            ("a/b", "x.md"),
            ("", "x.md"),
            (".trash", "x.md"),
        ] {
            let error = docs.files.write_atomic(folder, file, b"x").unwrap_err();
            assert_eq!(
                error.kind(),
                io::ErrorKind::PermissionDenied,
                "{folder:?} {file:?}"
            );
        }
        assert!(!docs.files.root().exists(), "nothing was created");
    }

    #[test]
    fn a_symbolic_link_is_not_followed() {
        let docs = TempDocs::new();
        docs.files.write_atomic("Work", "a.md", b"real").unwrap();
        let outside = docs.files.root().join("outside.txt");
        fs::write(&outside, b"secret").unwrap();
        std::os::unix::fs::symlink(&outside, docs.files.root().join("Work").join("link.md"))
            .unwrap();
        assert_eq!(
            docs.files.read("Work", "link.md").unwrap_err().kind(),
            io::ErrorKind::PermissionDenied
        );
        assert_eq!(
            docs.files
                .write_atomic("Work", "link.md", b"x")
                .unwrap_err()
                .kind(),
            io::ErrorKind::PermissionDenied
        );
        assert_eq!(fs::read(&outside).unwrap(), b"secret");

        std::os::unix::fs::symlink(
            docs.files.root().join("Work"),
            docs.files.root().join("Linked"),
        )
        .unwrap();
        assert!(docs.files.write_atomic("Linked", "x.md", b"x").is_err());
    }

    #[test]
    fn an_export_replaces_the_file_whole_and_leaves_nothing_behind() {
        let docs = TempDocs::new();
        fs::create_dir_all(docs.files.root()).unwrap();
        let target = docs.files.root().join("copy.md");
        replace_file(&target, b"one").unwrap();
        replace_file(&target, b"two").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two");
        assert_eq!(names(docs.files.root()), ["copy.md"]);
        assert!(
            replace_file(docs.files.root(), b"x").is_err(),
            "not onto a folder"
        );
        assert!(replace_file(&docs.files.root().join("missing").join("x.md"), b"x").is_err());
    }

    #[test]
    fn only_plain_markdown_files_are_listed() {
        let docs = TempDocs::new();
        assert!(
            docs.files.list_markdown("Work").unwrap().is_empty(),
            "no folder, no files"
        );
        docs.files.create_new("Work", "b.md", b"b").unwrap();
        docs.files.create_new("Work", "A.MD", b"a").unwrap();
        docs.files.create_new("Work", "notes.txt", b"t").unwrap();
        docs.files.create_new("Work", ".hidden.md", b"h").unwrap();
        fs::create_dir(docs.files.root().join("Work").join("sub.md")).unwrap();
        let outside = docs.files.root().join("outside.md");
        fs::write(&outside, b"x").unwrap();
        std::os::unix::fs::symlink(&outside, docs.files.root().join("Work").join("link.md"))
            .unwrap();
        assert_eq!(docs.files.list_markdown("Work").unwrap(), ["A.MD", "b.md"]);
        assert!(docs.files.list_markdown("..").is_err());
        assert_eq!(docs.files.len("Work", "b.md").unwrap(), 1);
        assert!(docs.files.len("Work", "link.md").is_err());
    }

    #[test]
    fn trash_and_untrash_round_trip_and_purge_removes() {
        let docs = TempDocs::new();
        docs.files.create_new("Work", "a.md", b"text").unwrap();
        docs.files.trash("Work", "a.md", "id-1").unwrap();
        assert!(!docs.files.exists("Work", "a.md"));

        docs.files.untrash("id-1", "Work", "a.md").unwrap();
        assert_eq!(docs.files.read("Work", "a.md").unwrap(), b"text");

        docs.files.trash("Work", "a.md", "id-1").unwrap();
        docs.files.create_new("Work", "a.md", b"new").unwrap();
        assert_eq!(
            docs.files
                .untrash("id-1", "Work", "a.md")
                .unwrap_err()
                .kind(),
            io::ErrorKind::AlreadyExists,
            "a name that was taken meanwhile is not overwritten"
        );
        docs.files.purge("id-1").unwrap();
        docs.files.purge("id-1").unwrap();
        assert!(names(&docs.files.root().join(TRASH)).is_empty());
    }
}
