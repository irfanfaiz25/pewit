//! The files of an export folder, and the id checks an import needs. Rules (what may be imported)
//! are in `domain::archive` and `services`; this only reads and writes.
//!
//! An export folder is only ever created new (never written into an existing folder), and the
//! `pewit-export.json` is written last, so a folder that has one is complete. A folder that failed
//! half way is removed again.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use rusqlite::{Connection, OptionalExtension};

use crate::domain::archive::{ArchiveError, DOCS_DIR, FILE_NAME, MAX_JSON_BYTES};
use crate::domain::validation::MAX_DOC_BYTES;

/// A doc to put in an export: its folder, its file name and its text.
pub struct DocFile {
    pub folder: String,
    pub file: String,
    pub bytes: Vec<u8>,
}

/// Makes `Pewit export <label>` (then `<label> 2`, ...) inside `parent`, which must exist.
fn make_folder(parent: &Path, label: &str) -> io::Result<PathBuf> {
    for attempt in 1..=100 {
        let name = if attempt == 1 {
            format!("Pewit export {label}")
        } else {
            format!("Pewit export {label} {attempt}")
        };
        let path = parent.join(name);
        match fs::create_dir(&path) {
            Ok(()) => return Ok(path),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(error),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::AlreadyExists,
        "no free export folder name",
    ))
}

fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// Writes the export. Returns the folder it made.
pub fn write_export(
    parent: &Path,
    label: &str,
    json: &[u8],
    docs: &[DocFile],
) -> io::Result<PathBuf> {
    let root = make_folder(parent, label)?;
    let written = (|| {
        for doc in docs {
            let folder = root.join(DOCS_DIR).join(&doc.folder);
            fs::create_dir_all(&folder)?;
            write_new(&folder.join(&doc.file), &doc.bytes)?;
        }
        // Last: a folder with this file is a whole export.
        write_new(&root.join(FILE_NAME), json)
    })();
    match written {
        Ok(()) => Ok(root),
        Err(error) => {
            let _ = fs::remove_dir_all(&root);
            Err(error)
        }
    }
}

/// The JSON text of the export in `source`.
pub fn read_export(source: &Path) -> Result<String, ArchiveError> {
    let path = source.join(FILE_NAME);
    let meta = fs::symlink_metadata(&path).map_err(|error| {
        if error.kind() == io::ErrorKind::NotFound {
            ArchiveError::NotAnExport
        } else {
            ArchiveError::Io
        }
    })?;
    if !meta.is_file() {
        return Err(ArchiveError::NotAnExport);
    }
    if meta.len() > MAX_JSON_BYTES {
        return Err(ArchiveError::Unreadable);
    }
    let mut text = String::new();
    File::open(&path)
        .and_then(|mut file| file.read_to_string(&mut text))
        .map_err(|_| ArchiveError::Unreadable)?;
    Ok(text)
}

/// The text of a doc of the export, `None` when its file is not there (or is not a plain file,
/// is too big, or is not text). A symbolic link is never followed.
pub fn read_doc(source: &Path, folder: &str, file: &str) -> Option<String> {
    let path = source.join(DOCS_DIR).join(folder).join(file);
    for ancestor in [
        source.join(DOCS_DIR),
        source.join(DOCS_DIR).join(folder),
        path.clone(),
    ] {
        match fs::symlink_metadata(&ancestor) {
            Ok(meta) if !meta.file_type().is_symlink() => {}
            _ => return None,
        }
    }
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > u64::try_from(MAX_DOC_BYTES).unwrap_or(u64::MAX) {
        return None;
    }
    fs::read_to_string(path).ok()
}

/// Where a record lives, for the id checks of an import.
#[derive(Debug, Clone, Copy)]
pub enum Table {
    Spaces,
    Todos,
    Notes,
    Reminders,
    Docs,
    Steps,
    Series,
}

impl Table {
    fn name(self) -> &'static str {
        match self {
            Self::Spaces => "spaces",
            Self::Todos => "todos",
            Self::Notes => "notes",
            Self::Reminders => "reminders",
            Self::Docs => "docs",
            Self::Steps => "todo_steps",
            Self::Series => "todo_series",
        }
    }
}

/// Whether a row with this id exists, whatever its state (deleted rows count: the id is taken).
pub fn id_taken(conn: &Connection, table: Table, id: &str) -> rusqlite::Result<bool> {
    conn.query_row(
        &format!("SELECT 1 FROM {} WHERE id = ?1", table.name()),
        [id],
        |_| Ok(()),
    )
    .optional()
    .map(|found| found.is_some())
}
