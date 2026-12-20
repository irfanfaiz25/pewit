//! Reads the log files that Claude Code and Codex keep (Phase 17B, D-103). Read-only: nothing here writes, moves or
//! locks a log. It finds the files, hashes their paths (the database keeps the hash, never the path), and hands
//! out complete lines from a given offset, a bounded amount at a time.

use std::fs::File;
use std::io::{self, BufRead, Read};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::domain::usage::{MAX_LINE_BYTES, Provider};

/// How much of a file's start is hashed to tell a replaced file from a longer one.
pub const HEAD_BYTES: usize = 4096;
/// How much of a file is read before the counts are stored (so a long history is stored as it goes and the
/// database is free to others in between).
pub const CHUNK_BYTES: u64 = 8 * 1024 * 1024;
/// A log is at most this many folders below its root (`project/session/subagents/agent.jsonl` is 3).
const MAX_DEPTH: usize = 4;

/// Where the logs are.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogRoots {
    pub claude: PathBuf,
    pub codex: PathBuf,
    /// Log folders the person added (D-122), in the Claude Code layout.
    pub extra: Vec<ExtraRoot>,
}

/// A log folder the person added: Claude Code's `projects` folder of another config folder (an APX profile).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExtraRoot {
    /// The name the person gave it: what the Code tab shows.
    pub label: String,
    /// The folder that holds the project folders.
    pub projects: PathBuf,
}

impl ExtraRoot {
    /// `path` may be the config folder (it has a `projects` folder inside) or the `projects` folder itself.
    pub fn new(label: &str, path: &Path) -> Self {
        let inner = path.join("projects");
        Self {
            label: label.to_string(),
            projects: if inner.is_dir() {
                inner
            } else {
                path.to_path_buf()
            },
        }
    }
}

impl LogRoots {
    pub fn from_home(home: &Path) -> Self {
        Self {
            claude: home.join(".claude").join("projects"),
            codex: home.join(".codex").join("sessions"),
            extra: Vec::new(),
        }
    }

    /// The same roots plus the folders the person added.
    pub fn with_extra(mut self, extra: Vec<ExtraRoot>) -> Self {
        self.extra = extra;
        self
    }

    /// The name of the added folder a path is in; empty for the usual places.
    pub fn source_of(&self, path: &Path) -> String {
        self.extra
            .iter()
            .find(|root| path.starts_with(&root.projects))
            .map(|root| root.label.clone())
            .unwrap_or_default()
    }

    /// The roots of the person who runs the app, if their home folder is known.
    pub fn from_env() -> Option<Self> {
        std::env::var_os("HOME")
            .filter(|home| !home.is_empty())
            .map(|home| Self::from_home(Path::new(&home)))
    }

    /// Which provider's log a path is, if it is inside a root and looks like one.
    pub fn classify(&self, path: &Path) -> Option<Provider> {
        if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
            return None;
        }
        if path.starts_with(&self.claude) {
            Some(Provider::Claude)
        } else if path.starts_with(&self.codex) {
            Some(Provider::Codex)
        } else if self
            .extra
            .iter()
            .any(|root| path.starts_with(&root.projects))
        {
            Some(Provider::Claude)
        } else {
            None
        }
    }
}

/// The Claude config folders APX Terminal keeps for its AI profiles (`.../ai-profiles/<id>/claude`), those that
/// hold a `projects` folder, in name order. Looks only at folder names; reads no log.
pub fn apx_profiles(home: &Path) -> Vec<PathBuf> {
    let base = home
        .join("Library")
        .join("Application Support")
        .join("APX Terminal")
        .join("ai-profiles");
    let Ok(entries) = std::fs::read_dir(base) else {
        return Vec::new();
    };
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path().join("claude"))
        .filter(|config| config.join("projects").is_dir())
        .collect();
    found.sort();
    found
}

/// One log file found.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LogFile {
    pub path: PathBuf,
    pub provider: Provider,
    /// A hash of the path: how the database knows the file.
    pub key: String,
    /// The name of the added folder it was found in; empty for the usual places.
    pub source: String,
}

impl LogFile {
    pub fn new(path: PathBuf, provider: Provider) -> Self {
        let key = path_key(&path);
        Self {
            path,
            provider,
            key,
            source: String::new(),
        }
    }

    pub fn with_source(mut self, source: String) -> Self {
        self.source = source;
        self
    }
}

/// A hash of a path, as hex.
pub fn path_key(path: &Path) -> String {
    use std::os::unix::ffi::OsStrExt;
    hex(&Sha256::digest(path.as_os_str().as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Every log under the roots, in path order. A folder that cannot be read is skipped; links are not followed.
pub fn discover(roots: &LogRoots) -> Vec<LogFile> {
    let mut found = Vec::new();
    walk(&roots.claude, Provider::Claude, 0, &mut found);
    walk(&roots.codex, Provider::Codex, 0, &mut found);
    for extra in &roots.extra {
        let before = found.len();
        walk(&extra.projects, Provider::Claude, 0, &mut found);
        for file in &mut found[before..] {
            file.source.clone_from(&extra.label);
        }
    }
    found.sort_by(|a, b| a.path.cmp(&b.path));
    found
}

fn walk(dir: &Path, provider: Provider, depth: usize, found: &mut Vec<LogFile>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            if depth < MAX_DEPTH {
                walk(&path, provider, depth + 1, found);
            }
        } else if kind.is_file() && path.extension().and_then(|e| e.to_str()) == Some("jsonl") {
            found.push(LogFile::new(path, provider));
        }
    }
}

/// A hash of the first `len` bytes of a file, or `None` when the file has fewer.
pub fn head_hash(path: &Path, len: usize) -> io::Result<Option<String>> {
    let mut buffer = vec![0u8; len];
    let mut file = File::open(path)?;
    let mut filled = 0;
    while filled < len {
        let n = file.read(&mut buffer[filled..])?;
        if n == 0 {
            return Ok(None);
        }
        filled += n;
    }
    Ok(Some(hex(&Sha256::digest(&buffer))))
}

enum LineEnd {
    /// Nothing left.
    Eof,
    /// A whole line, newline included: this many bytes.
    Complete(usize),
    /// A line over the limit, skipped to its newline: this many bytes.
    Skipped(usize),
    /// The file ends inside a line (it is still being written): leave it for the next pass.
    Partial,
}

/// Reads one line into `buf` (cleared first), never holding more than `max` bytes of it.
fn read_line_bounded<R: BufRead>(
    reader: &mut R,
    buf: &mut Vec<u8>,
    max: usize,
) -> io::Result<LineEnd> {
    buf.clear();
    let mut total = 0usize;
    let mut too_long = false;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if total == 0 {
                LineEnd::Eof
            } else {
                LineEnd::Partial
            });
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let take = newline.map_or(available.len(), |at| at + 1);
        if !too_long {
            if buf.len() + take > max {
                too_long = true;
                buf.clear();
            } else {
                buf.extend_from_slice(&available[..take]);
            }
        }
        total += take;
        reader.consume(take);
        if newline.is_some() {
            return Ok(if too_long {
                LineEnd::Skipped(total)
            } else {
                LineEnd::Complete(total)
            });
        }
    }
}

/// Gives each whole line to `on_line` (without its line ending) until about `budget` bytes have been used, and
/// returns how many bytes were used: the offset to continue from. A line that is not finished yet is left alone;
/// a line over `MAX_LINE_BYTES` is skipped and counted as used.
pub fn read_lines<R: BufRead>(
    reader: &mut R,
    budget: u64,
    mut on_line: impl FnMut(&[u8]),
) -> io::Result<u64> {
    let mut buf = Vec::new();
    let mut used = 0u64;
    while used < budget {
        match read_line_bounded(reader, &mut buf, MAX_LINE_BYTES)? {
            LineEnd::Eof | LineEnd::Partial => break,
            LineEnd::Skipped(bytes) => used += bytes as u64,
            LineEnd::Complete(bytes) => {
                used += bytes as u64;
                let mut line: &[u8] = &buf;
                if line.last() == Some(&b'\n') {
                    line = &line[..line.len() - 1];
                }
                if line.last() == Some(&b'\r') {
                    line = &line[..line.len() - 1];
                }
                on_line(line);
            }
        }
    }
    Ok(used)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn lines_of(input: &[u8], budget: u64) -> (Vec<String>, u64) {
        let mut seen = Vec::new();
        let used = read_lines(&mut Cursor::new(input.to_vec()), budget, |line| {
            seen.push(String::from_utf8_lossy(line).into_owned());
        })
        .unwrap();
        (seen, used)
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-logs-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn an_added_folder_may_be_the_config_folder_or_its_projects_folder() {
        let dir = temp_dir("extra");
        std::fs::create_dir_all(dir.join("cfg").join("projects")).unwrap();
        std::fs::create_dir_all(dir.join("plain")).unwrap();
        assert_eq!(
            ExtraRoot::new("A", &dir.join("cfg")).projects,
            dir.join("cfg").join("projects")
        );
        assert_eq!(
            ExtraRoot::new("B", &dir.join("plain")).projects,
            dir.join("plain")
        );
        let roots = LogRoots::from_home(Path::new("/h"))
            .with_extra(vec![ExtraRoot::new("A", &dir.join("cfg"))]);
        let inside = dir.join("cfg").join("projects").join("p").join("s.jsonl");
        assert_eq!(roots.classify(&inside), Some(Provider::Claude));
        assert_eq!(roots.source_of(&inside), "A");
        assert_eq!(
            roots.source_of(Path::new("/h/.claude/projects/p/s.jsonl")),
            ""
        );
        assert_eq!(roots.classify(&dir.join("elsewhere").join("s.jsonl")), None);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn apx_profiles_are_the_config_folders_that_have_projects() {
        let home = temp_dir("apx");
        let base = home
            .join("Library")
            .join("Application Support")
            .join("APX Terminal")
            .join("ai-profiles");
        std::fs::create_dir_all(base.join("p-b").join("claude").join("projects")).unwrap();
        std::fs::create_dir_all(base.join("p-a").join("claude").join("projects")).unwrap();
        std::fs::create_dir_all(base.join("p-empty").join("claude")).unwrap();
        let found = apx_profiles(&home);
        assert_eq!(
            found,
            [
                base.join("p-a").join("claude"),
                base.join("p-b").join("claude")
            ]
        );
        assert!(apx_profiles(&home.join("nowhere")).is_empty());
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn whole_lines_are_given_and_their_bytes_counted() {
        let (lines, used) = lines_of(b"one\ntwo\r\nthree\n", u64::MAX);
        assert_eq!(lines, ["one", "two", "three"]);
        assert_eq!(used, 15);
    }

    #[test]
    fn a_line_still_being_written_is_left_for_the_next_pass() {
        let (lines, used) = lines_of(b"one\ntw", u64::MAX);
        assert_eq!(lines, ["one"]);
        assert_eq!(used, 4, "the offset stops before the unfinished line");
    }

    #[test]
    fn a_pass_stops_after_its_budget_at_a_line_boundary() {
        let (lines, used) = lines_of(b"aaaa\nbbbb\ncccc\n", 6);
        assert_eq!(lines, ["aaaa", "bbbb"]);
        assert_eq!(used, 10);
    }

    #[test]
    fn a_line_over_the_limit_is_skipped_without_being_kept() {
        let mut input = vec![b'x'; MAX_LINE_BYTES + 10];
        input.push(b'\n');
        input.extend_from_slice(b"after\n");
        let (lines, used) = lines_of(&input, u64::MAX);
        assert_eq!(lines, ["after"]);
        assert_eq!(used as usize, input.len());
    }

    #[test]
    fn empty_input_and_blank_lines_are_fine() {
        assert_eq!(lines_of(b"", u64::MAX), (vec![], 0));
        assert_eq!(
            lines_of(b"\n\n", u64::MAX),
            (vec![String::new(), String::new()], 2)
        );
    }

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("pewit-usage-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn logs_are_found_below_both_roots_and_nothing_else() {
        let home = scratch("discover");
        let claude = home.join(".claude/projects/-Users-x-demo");
        std::fs::create_dir_all(claude.join("s1/subagents")).unwrap();
        std::fs::write(claude.join("s1.jsonl"), "{}\n").unwrap();
        std::fs::write(claude.join("s1/subagents/agent-a.jsonl"), "{}\n").unwrap();
        std::fs::write(claude.join("notes.txt"), "x").unwrap();
        let codex = home.join(".codex/sessions/2026/01/01");
        std::fs::create_dir_all(&codex).unwrap();
        std::fs::write(codex.join("rollout-1.jsonl"), "{}\n").unwrap();
        let roots = LogRoots::from_home(&home);
        let found = discover(&roots);
        assert_eq!(found.len(), 3);
        assert_eq!(
            found
                .iter()
                .filter(|f| f.provider == Provider::Codex)
                .count(),
            1
        );
        assert!(found.iter().all(|f| f.key.len() == 64));
        assert_eq!(
            roots.classify(&claude.join("s1.jsonl")),
            Some(Provider::Claude)
        );
        assert_eq!(roots.classify(&claude.join("notes.txt")), None);
        assert_eq!(roots.classify(Path::new("/tmp/other.jsonl")), None);
        let _ = std::fs::remove_dir_all(&home);
    }

    #[test]
    fn missing_roots_give_no_files() {
        let roots = LogRoots::from_home(Path::new("/definitely/not/a/home"));
        assert!(discover(&roots).is_empty());
    }

    #[test]
    fn a_files_head_changes_when_its_start_does_and_not_when_it_grows() {
        let dir = scratch("head");
        let file = dir.join("a.jsonl");
        std::fs::write(&file, vec![b'a'; 100]).unwrap();
        let first = head_hash(&file, 50).unwrap();
        assert!(first.is_some());
        let mut grown = vec![b'a'; 100];
        grown.extend_from_slice(b"more\n");
        std::fs::write(&file, &grown).unwrap();
        assert_eq!(head_hash(&file, 50).unwrap(), first);
        std::fs::write(&file, vec![b'b'; 100]).unwrap();
        assert_ne!(head_hash(&file, 50).unwrap(), first);
        assert_eq!(head_hash(&file, 500).unwrap(), None, "shorter than asked");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_path_is_known_by_its_hash_alone() {
        let a = path_key(Path::new("/x/y.jsonl"));
        assert_eq!(a, path_key(Path::new("/x/y.jsonl")));
        assert_ne!(a, path_key(Path::new("/x/z.jsonl")));
        assert!(!a.contains('x'));
    }
}
