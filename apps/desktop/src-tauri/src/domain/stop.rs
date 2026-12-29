//! What is known about a run of Pewit that did not end by itself (21A, KI-062). Pure: the files are read by
//! `native/last_run.rs`.
//!
//! A mark says that Pewit runs. Found at the next start, the run before ended some other way: a crash, being killed, or a
//! Mac that lost power. For a crash macOS writes a report, and Pewit makes a short text of it that can be sent to whoever
//! mends it. Nothing in that text names the person, their folders or their Mac.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

/// How many calls of each stack are told. The ones that matter are at the top.
const MAX_CALLS: usize = 30;
/// A line longer than this is cut: a reason can hold a whole text.
const MAX_LINE: usize = 300;

/// There while Pewit runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mark {
    pub pid: u32,
    pub version: String,
    pub started_at: i64,
}

/// A run that did not end by itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stop {
    pub run: Mark,
    /// When it was noticed, at the start after it.
    pub noticed_at: i64,
}

/// What Settings shows about the last one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct LastStop {
    /// When it ended, or, without a report, when that was noticed.
    #[ts(type = "number")]
    pub at: i64,
    pub version: String,
    /// The text to copy. None: macOS wrote no report, so it was probably closed by force.
    pub report: Option<String>,
}

/// A report of macOS (`.ips`): one line of JSON about the file, then JSON about the crash.
#[derive(Debug, Clone, PartialEq)]
pub struct Report {
    body: Value,
}

impl Report {
    /// Reads one, when it is about this run of Pewit.
    pub fn of(text: &str, run: &Mark, bundle: &str) -> Option<Self> {
        let (head, body) = text.split_once('\n')?;
        let head: Value = serde_json::from_str(head).ok()?;
        let body: Value = serde_json::from_str(body).ok()?;
        let ours = head["bundleID"] == bundle && body["pid"].as_u64() == Some(u64::from(run.pid));
        ours.then_some(Self { body })
    }

    fn text(&self, path: &str) -> Option<&str> {
        self.body.pointer(path)?.as_str().filter(|s| !s.is_empty())
    }

    /// One call: the library, and the name of the function or how far into the library it is.
    fn call(&self, frame: &Value) -> Option<String> {
        let image =
            self.body["usedImages"].get(usize::try_from(frame["imageIndex"].as_u64()?).ok()?)?;
        let name = image["name"].as_str().unwrap_or("?");
        Some(match frame["symbol"].as_str() {
            Some(symbol) => format!(
                "{name}  {symbol} + {}",
                frame["symbolLocation"].as_u64().unwrap_or(0)
            ),
            None => format!("{name}  0x{:x}", frame["imageOffset"].as_u64()?),
        })
    }

    fn calls(&self, frames: &Value) -> Vec<String> {
        let frames = frames.as_array().map(Vec::as_slice).unwrap_or_default();
        frames
            .iter()
            .take(MAX_CALLS)
            .filter_map(|frame| self.call(frame))
            .collect()
    }

    /// The id of the build, to find the names of our own calls. It is the same on every Mac.
    fn build(&self, version: &str) -> Option<&str> {
        let images = self.body["usedImages"].as_array()?;
        let ours = images.iter().find(|image| image["name"] == "pewit")?;
        ours["uuid"].as_str().filter(|_| !version.is_empty())
    }
}

/// What our own report says: a Rust panic, or an exception of macOS with its reason.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Own {
    pub at: i64,
    pub message: String,
    pub place: String,
}

/// The text to copy, from the report of macOS, our own, or both. None without either.
pub fn report_text(
    run: &Mark,
    report: Option<&Report>,
    own: Option<&Own>,
    home: &str,
) -> Option<String> {
    if report.is_none() && own.is_none() {
        return None;
    }
    let mut lines = vec!["Pewit stopped unexpectedly".to_owned(), String::new()];
    let mut say = |name: &str, value: Option<&str>| {
        if let Some(value) = value.filter(|value| !value.is_empty()) {
            lines.push(format!("{name:<9} {value}"));
        }
    };
    say("Pewit", Some(&run.version));
    if let Some(report) = report {
        say("Build", report.build(&run.version));
        say(
            "macOS",
            report
                .text("/osVersion/train")
                .map(|os| os.trim_start_matches("macOS ")),
        );
        say("Mac", report.text("/modelCode"));
        say("When", report.text("/captureTime"));
        let kind = [
            report.text("/exception/type"),
            report.text("/exception/signal"),
            report.text("/termination/indicator"),
        ];
        say(
            "Kind",
            Some(&kind.into_iter().flatten().collect::<Vec<_>>().join(", ")),
        );
    }
    if let Some(own) = own {
        say("Reason", Some(&own.message));
        say("Place", Some(&own.place));
    }
    if let Some(Report { body }) = report {
        let thread = body["faultingThread"]
            .as_u64()
            .and_then(|at| body["threads"].get(usize::try_from(at).ok()?));
        let stacks = [
            ("Calls", thread.map(|thread| &thread["frames"])),
            ("Calls of the exception", body.get("lastExceptionBacktrace")),
        ];
        for (name, frames) in stacks {
            let calls = report
                .zip(frames)
                .map(|(report, frames)| report.calls(frames))
                .unwrap_or_default();
            if !calls.is_empty() {
                lines.push(format!("\n{name}"));
                lines.extend(calls);
            }
        }
    }
    let text: Vec<String> = lines
        .iter()
        .map(|line| cut(&without_folders(line, home)))
        .collect();
    Some(text.join("\n"))
}

fn cut(line: &str) -> String {
    if line.chars().count() <= MAX_LINE {
        return line.to_owned();
    }
    line.chars().take(MAX_LINE).chain(['…']).collect()
}

/// Without the name in a path: the home folder, and any other below `/Users`, become `~`.
fn without_folders(line: &str, home: &str) -> String {
    let mut rest = if home.len() > 1 {
        line.replace(home, "~")
    } else {
        line.to_owned()
    };
    let mut clean = String::new();
    while let Some(at) = rest.find("/Users/") {
        clean.push_str(&rest[..at]);
        clean.push('~');
        let after = &rest[at + "/Users/".len()..];
        let end = after.find(['/', '"', '\'', '\n']).unwrap_or(after.len());
        rest = after[end..].to_owned();
    }
    clean + &rest
}

#[cfg(test)]
mod tests {
    use super::*;

    const BUNDLE: &str = "app.pewit.desktop";

    fn run() -> Mark {
        Mark {
            pid: 64166,
            version: "1.0.0-beta.19".into(),
            started_at: 1_000,
        }
    }

    /// As macOS wrote it for KI-062, cut short, with made-up ids.
    fn ips(pid: u32) -> String {
        let body = serde_json::json!({
            "pid": pid,
            "procPath": "/Applications/Pewit.app/Contents/MacOS/pewit",
            "captureTime": "2026-12-28 10:52:30.3729 +0700",
            "modelCode": "MacBookPro17,1",
            "crashReporterKey": "SECRET-ID-OF-THE-MAC",
            "userID": 501,
            "osVersion": { "train": "macOS 26.5.2", "build": "25F84" },
            "exception": { "type": "EXC_CRASH", "signal": "SIGABRT" },
            "termination": { "indicator": "Abort trap: 6" },
            "faultingThread": 0,
            "threads": [{ "frames": [
                { "imageIndex": 0, "imageOffset": 38376, "symbol": "__pthread_kill", "symbolLocation": 8 },
                { "imageIndex": 1, "imageOffset": 5_052_296 },
                { "imageIndex": 99, "imageOffset": 1 },
            ] }],
            "lastExceptionBacktrace": [
                { "imageIndex": 0, "imageOffset": 1, "symbol": "-[_NSTouchBarFinderObservation invalidate]", "symbolLocation": 264 },
            ],
            "usedImages": [
                { "name": "AppKit", "path": "/System/Library/Frameworks/AppKit" },
                { "name": "pewit", "path": "/Users/rani/Applications/Pewit.app", "uuid": "11112222-3333" },
            ],
        });
        format!(
            "{}\n{}",
            serde_json::json!({ "bundleID": BUNDLE, "incident_id": "SECRET-INCIDENT" }),
            body
        )
    }

    #[test]
    fn a_report_of_macos_becomes_a_text_that_names_nobody() {
        let run = run();
        let report = Report::of(&ips(run.pid), &run, BUNDLE).unwrap();
        let own = Own {
            at: 5,
            message: "NSRangeException: Cannot remove an observer at /Users/rani/Documents/x"
                .into(),
            place: "/Users/runner/work/pewit/src/x.rs:10".into(),
        };
        let text = report_text(&run, Some(&report), Some(&own), "/Users/rani").unwrap();
        for expected in [
            "Pewit     1.0.0-beta.19",
            "Build     11112222-3333",
            "macOS     26.5.2",
            "Mac       MacBookPro17,1",
            "Kind      EXC_CRASH, SIGABRT, Abort trap: 6",
            "Reason    NSRangeException: Cannot remove an observer at ~/Documents/x",
            "Place     ~/work/pewit/src/x.rs:10",
            "AppKit  __pthread_kill + 8",
            "pewit  0x4d1788",
            "Calls of the exception\nAppKit  -[_NSTouchBarFinderObservation invalidate] + 264",
        ] {
            assert!(text.contains(expected), "{expected}\n---\n{text}");
        }
        for secret in ["SECRET", "rani", "runner", "501", "/Users"] {
            assert!(!text.contains(secret), "{secret}\n---\n{text}");
        }
    }

    #[test]
    #[ignore = "reads a real report: PEWIT_IPS=<file> cargo test real_report -- --ignored --nocapture"]
    fn real_report() {
        let text = std::fs::read_to_string(std::env::var("PEWIT_IPS").unwrap()).unwrap();
        let body: Value = serde_json::from_str(text.split_once('\n').unwrap().1).unwrap();
        let pid = u32::try_from(body["pid"].as_u64().unwrap()).unwrap();
        let run = Mark { pid, ..run() };
        let report = Report::of(&text, &run, BUNDLE).unwrap();
        println!("{}", report_text(&run, Some(&report), None, "").unwrap());
    }

    #[test]
    fn only_the_report_of_that_run_of_pewit_counts() {
        let run = run();
        assert!(Report::of(&ips(1), &run, BUNDLE).is_none(), "another run");
        assert!(Report::of(&ips(run.pid), &run, "com.example.other").is_none());
        for broken in ["", "{}", "{}\n", "not json\n{}", "[]\n[]"] {
            assert!(Report::of(broken, &run, BUNDLE).is_none(), "{broken}");
        }
    }

    #[test]
    fn a_report_with_other_parts_missing_still_says_what_it_can() {
        let run = run();
        let text = format!(
            "{{\"bundleID\":\"{BUNDLE}\"}}\n{{\"pid\":{},\"threads\":3,\"faultingThread\":7}}",
            run.pid
        );
        let report = Report::of(&text, &run, BUNDLE).unwrap();
        let said = report_text(&run, Some(&report), None, "/Users/rani").unwrap();
        assert!(said.contains("1.0.0-beta.19"));
        assert!(!said.contains("Calls"));
    }

    #[test]
    fn our_own_report_is_enough_and_none_is_none() {
        let own = Own {
            at: 1,
            message: "x".repeat(2_000),
            place: String::new(),
        };
        let text = report_text(&run(), None, Some(&own), "").unwrap();
        assert!(
            text.lines()
                .all(|line| line.chars().count() <= MAX_LINE + 1)
        );
        assert!(!text.contains("Place"));
        assert_eq!(report_text(&run(), None, None, "/Users/rani"), None);
    }
}
