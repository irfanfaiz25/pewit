//! `pewit-mcp statusline --out <file>`: the command Claude Code runs as its status line when the person turned on
//! "Exact limits from Claude Code" in Pewit (D-120).
//!
//! Claude Code gives it a JSON object on stdin. Of all that, this keeps only the two rate limit windows (the percent
//! used and when each resets) and writes them atomically to `<file>`. It prints nothing, keeps no path, folder, model
//! or text, never touches the network, and always ends quietly: a status line must never break the person's session.

use std::fs;
use std::io::{self, Read, Write};
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

/// The longest input read. The real one is about 1.5 KB; this only stops a runaway writer.
const MAX_INPUT_BYTES: u64 = 1024 * 1024;

fn window(value: Option<&Value>) -> Value {
    let Some(value) = value else {
        return Value::Null;
    };
    let percent = value.get("used_percentage").and_then(Value::as_f64);
    let resets = value.get("resets_at").and_then(Value::as_f64);
    match (percent, resets) {
        (Some(percent), Some(resets))
            if percent.is_finite()
                && (0.0..=1000.0).contains(&percent)
                && resets.is_finite()
                && (0.0..=1e11).contains(&resets) =>
        {
            json!({ "usedPercent": percent, "resetsAt": resets as i64 })
        }
        _ => Value::Null,
    }
}

/// What to write for this input, or `None` when it has no limits (the file keeps its last good content).
pub fn extract(input: &[u8], now_ms: i64) -> Option<String> {
    let value: Value = serde_json::from_slice(input).ok()?;
    let limits = value.get("rate_limits")?;
    let five = window(limits.get("five_hour"));
    let seven = window(limits.get("seven_day"));
    if five.is_null() && seven.is_null() {
        return None;
    }
    Some(
        json!({ "v": 1, "updatedAt": now_ms, "fiveHour": five, "sevenDay": seven }).to_string()
            + "\n",
    )
}

/// Writes `text` to `path` through a temporary file in the same folder, so a reader never sees half of it.
pub fn write_atomic(path: &Path, text: &str) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)?;
    }
    let temp = path.with_extension(format!("tmp{}", std::process::id()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&temp)?;
    fs::set_permissions(&temp, fs::Permissions::from_mode(0o600))?;
    file.write_all(text.as_bytes())?;
    file.sync_all()?;
    fs::rename(&temp, path).inspect_err(|_| {
        let _ = fs::remove_file(&temp);
    })
}

/// Runs the command: `args` are what follows `statusline`. Returns nothing: every failure is swallowed.
pub fn run(args: &[String], mut input: impl Read) {
    let mut out = None;
    let mut rest = args.iter();
    while let Some(arg) = rest.next() {
        if arg == "--out" {
            out = rest.next();
        }
    }
    let Some(out) = out else {
        return;
    };
    let mut bytes = Vec::new();
    if input
        .by_ref()
        .take(MAX_INPUT_BYTES)
        .read_to_end(&mut bytes)
        .is_err()
    {
        return;
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or(0);
    if let Some(text) = extract(&bytes, now) {
        let _ = write_atomic(Path::new(out), &text);
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    const INPUT: &str = r#"{"session_id":"SECRET-SESSION","cwd":"/Users/x/secret-project","transcript_path":"/Users/x/.claude/t.jsonl",
        "model":{"id":"m","display_name":"M"},"rate_limits":{"five_hour":{"used_percentage":1,"resets_at":1797754800},
        "seven_day":{"used_percentage":31.5,"resets_at":1797976800}}}"#;

    #[test]
    fn keeps_only_the_two_windows_and_when_it_was_read() {
        let text = extract(INPUT.as_bytes(), 42).unwrap();
        let value: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(value["updatedAt"], 42);
        assert_eq!(value["fiveHour"]["usedPercent"], 1.0);
        assert_eq!(value["fiveHour"]["resetsAt"], 1_797_754_800_i64);
        assert_eq!(value["sevenDay"]["usedPercent"], 31.5);
        for secret in ["SECRET", "secret-project", "transcript", "/Users"] {
            assert!(!text.contains(secret), "{secret} must not be kept");
        }
    }

    #[test]
    fn a_missing_window_is_null_and_no_limits_at_all_writes_nothing() {
        let one = r#"{"rate_limits":{"five_hour":{"used_percentage":5,"resets_at":1797754800}}}"#;
        let value: Value = serde_json::from_str(&extract(one.as_bytes(), 1).unwrap()).unwrap();
        assert!(value["sevenDay"].is_null());
        assert!(extract(br#"{"rate_limits":{}}"#, 1).is_none());
        assert!(extract(br#"{"model":{}}"#, 1).is_none());
        assert!(extract(b"not json", 1).is_none());
        assert!(extract(b"", 1).is_none());
    }

    #[test]
    fn absurd_numbers_are_dropped() {
        let bad = r#"{"rate_limits":{"five_hour":{"used_percentage":-5,"resets_at":1},
            "seven_day":{"used_percentage":50,"resets_at":1e300}}}"#;
        assert!(extract(bad.as_bytes(), 1).is_none());
        let text =
            r#"{"rate_limits":{"five_hour":{"used_percentage":"high","resets_at":1797754800}}}"#;
        assert!(extract(text.as_bytes(), 1).is_none());
    }

    fn temp(tag: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("pewit-sl-{tag}-{}", std::process::id()))
    }

    #[test]
    fn writes_the_file_privately_and_leaves_it_alone_when_there_is_nothing_new() {
        let dir = temp("write");
        let file = dir.join("usage").join("claude-limits.json");
        let args = vec!["--out".to_owned(), file.to_string_lossy().into_owned()];
        run(&args, INPUT.as_bytes());
        let first = fs::read_to_string(&file).unwrap();
        assert!(first.contains("\"fiveHour\""));
        let mode = fs::metadata(&file).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        // Input without limits keeps the last good file.
        run(&args, br#"{"model":{}}"#.as_slice());
        assert_eq!(fs::read_to_string(&file).unwrap(), first);
        // No leftovers from the temporary file.
        let names: Vec<_> = fs::read_dir(file.parent().unwrap())
            .unwrap()
            .flatten()
            .collect();
        assert_eq!(names.len(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn without_an_out_argument_or_a_writable_place_it_does_nothing_and_does_not_fail() {
        run(&[], INPUT.as_bytes());
        run(&["--out".to_owned()], INPUT.as_bytes());
        run(
            &["--out".to_owned(), "/proc/none/x.json".to_owned()],
            INPUT.as_bytes(),
        );
    }
}
