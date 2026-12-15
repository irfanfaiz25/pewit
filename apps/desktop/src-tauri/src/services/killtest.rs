//! Force quit: Pewit is killed while it writes, and the next start must lose nothing it had
//! already said was saved.
//!
//! The test starts this same test binary as a child that keeps saving one big doc (so most of its
//! time is spent inside file writes) and adding todos, printing a line each time something was
//! *saved* (the call returned). The parent kills the child with SIGKILL, which gives no chance to
//! clean up (like a power cut or a force quit), at a different moment each round. Then it opens
//! the data the way Pewit does at start and checks it: the database is whole, every saved todo is
//! there, and the doc is a complete version: the last one saved, or the one that was being saved.

use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use super::{Services, UuidV7};
use crate::domain::clock::SystemClock;
use crate::domain::model::{NewDoc, NewSpace, NewTodo, TodoQuery, TodoView};
use crate::store::{db, docfiles::DocFiles};

const DIR_VAR: &str = "PEWIT_KILLTEST_DIR";
const CHILD: &str = "services::killtest::child_writer";
/// Acknowledged saves to wait for before the kill.
const ENOUGH_SAVES: u32 = 10;
/// Kill moments after that, spread over a few save cycles so that some land inside a write.
const KILL_AFTER_MS: [u64; 16] = [0, 1, 2, 3, 5, 6, 8, 9, 11, 13, 14, 17, 19, 23, 29, 37];

/// The text of version `n`: big (a write is many disk blocks), and complete only with its last line.
fn text(version: u32) -> String {
    let filler = format!("this is version {version} of the doc\n").repeat(6_000);
    format!("# Doc\n\n{filler}END {version}\n")
}

/// The version a text claims to be, if it is a complete one.
fn complete_version(content: &str) -> Option<u32> {
    let last = content.trim_end().rsplit('\n').next()?;
    let version: u32 = last.strip_prefix("END ")?.parse().ok()?;
    (content == text(version)).then_some(version)
}

fn open(dir: &Path) -> Services {
    let conn = db::open(dir, 1).unwrap();
    Services::new(
        conn,
        Arc::new(SystemClock),
        Arc::new(UuidV7),
        DocFiles::new(dir.join("Docs")),
    )
}

/// The child: writes until it is killed. Not a test of its own (it never ends), so it only runs
/// when the parent starts it.
#[test]
#[ignore = "started by force_quit_loses_nothing_that_was_saved"]
fn child_writer() {
    let Some(dir) = std::env::var_os(DIR_VAR) else {
        return;
    };
    let services = open(Path::new(&dir));
    let say = |line: String| {
        let mut out = std::io::stdout().lock();
        writeln!(out, "ACK {line}").unwrap();
        out.flush().unwrap();
    };
    let space = services
        .spaces_create(NewSpace {
            name: "Work".into(),
            color: None,
        })
        .unwrap()
        .id;
    let doc = services
        .docs_create(NewDoc {
            space_id: space.clone(),
            title: "Doc".into(),
            content: Some(text(0)),
        })
        .unwrap();
    say("doc 0".into());
    for version in 1..100_000 {
        let opened = services.docs_read(&doc.id).unwrap();
        services
            .docs_save(&doc.id, &text(version), &opened.doc.content_hash)
            .unwrap();
        say(format!("doc {version}"));
        if version % 3 == 0 {
            services
                .todos_create(NewTodo {
                    space_id: space.clone(),
                    title: format!("todo {version}"),
                    notes: None,
                    due_date: None,
                    due_time: None,
                })
                .unwrap();
            say(format!("todo {version}"));
        }
    }
}

/// One round: start the writer, let it save a while, kill it, start up on what it left, check.
fn round(kill_after: Duration) {
    let dir = std::env::temp_dir().join(format!(
        "pewit-killtest-{}-{}",
        std::process::id(),
        kill_after.as_millis()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();

    let mut child = Command::new(std::env::current_exe().unwrap())
        .args([
            "--ignored",
            "--exact",
            CHILD,
            "--nocapture",
            "--test-threads=1",
        ])
        .env(DIR_VAR, &dir)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();

    let mut saved_version: i64 = -1;
    let mut saved_todos: Vec<String> = Vec::new();
    let started = Instant::now();
    let mut seen = 0;
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        let Some(said) = line.strip_prefix("ACK ") else {
            continue;
        };
        match said.split(' ').collect::<Vec<_>>().as_slice() {
            ["doc", version] => saved_version = version.parse().unwrap(),
            ["todo", n] => saved_todos.push(format!("todo {n}")),
            _ => {}
        }
        seen += 1;
        if seen >= ENOUGH_SAVES {
            break;
        }
        assert!(
            started.elapsed() < Duration::from_secs(60),
            "the writer is too slow to test"
        );
    }
    std::thread::sleep(kill_after);
    child.kill().unwrap(); // SIGKILL: nothing is flushed or cleaned up
    child.wait().unwrap();
    assert!(saved_version >= 1, "the writer did not get going");

    // The next start.
    let services = open(&dir);
    let conn = rusqlite::Connection::open(dir.join(db::DB_FILE)).unwrap();
    let verdict: String = conn
        .query_row("PRAGMA integrity_check", [], |row| row.get(0))
        .unwrap();
    assert_eq!(verdict, "ok", "the database is whole");

    let todos = services
        .todos_list(&TodoQuery {
            space_id: None,
            view: TodoView::All,
            include_done: true,
        })
        .unwrap();
    for title in &saved_todos {
        assert!(
            todos.iter().any(|todo| &todo.title == title),
            "saved {title} is gone"
        );
    }

    let listed = services.docs_list(None).unwrap();
    assert_eq!(listed.len(), 1, "the doc is still there, once");
    let read = services.docs_read(&listed[0].id).unwrap();
    let version = complete_version(&read.content).unwrap_or_else(|| {
        panic!(
            "the doc is a torn file ({} bytes) after a kill {kill_after:?} later",
            read.content.len()
        )
    });
    // The last saved version, or the one that was being saved when the kill came (or a few more:
    // the writer goes on while the parent reads its last line).
    assert!(
        i64::from(version) >= saved_version,
        "the doc went back from version {saved_version} to {version}"
    );
    // The file never mixes with a leftover: only the one doc file is in the folder.
    let files: Vec<String> = std::fs::read_dir(dir.join("Docs").join("Work"))
        .unwrap()
        .flatten()
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.ends_with(".md"))
        .collect();
    assert_eq!(files.len(), 1, "{files:?}");
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn force_quit_loses_nothing_that_was_saved() {
    for millis in KILL_AFTER_MS {
        round(Duration::from_millis(millis));
    }
}
