//! Turning "Exact limits from Claude Code" on and off means one entry in Claude Code's `settings.json` (D-120): its
//! `statusLine`, pointing at `pewit-mcp statusline`. This edits the file's TEXT, so everything else in it (order,
//! spacing, the person's own keys) is left exactly as it was. Pure: the file's content in, the new content out.
//!
//! Rules: an entry that is not ours is never touched; text that is not a JSON object is never written; whatever is
//! produced is parsed again before it is returned.

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

/// Where the person's `statusLine` stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum LinkState {
    /// No `statusLine`: Pewit is not linked.
    Off,
    /// Ours, and it points where it should.
    On,
    /// Ours, but it points somewhere else (Pewit was moved): it is put right at the next start.
    Stale,
    /// The person has a status line of their own. Pewit does not touch it.
    Other,
    /// The file is not a JSON object Pewit can safely edit.
    Unreadable,
    /// Pewit's helper is not where it should be (a build without it), so nothing can be linked.
    Unavailable,
}

/// What Settings shows about the link: where it stands, and the exact line that turning it on adds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ClaudeLinkView {
    pub state: LinkState,
    /// The entry Pewit would add to the file (empty when unavailable).
    pub line: String,
    /// The file it goes in, as the person knows it (`~/.claude/settings.json`).
    pub settings_path: String,
    /// The copy of the file Pewit saves before changing it.
    pub backup_path: String,
}

/// Why an edit was not made.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    Other,
    Unreadable,
    /// The entry is ours but no longer written the way Pewit wrote it, so Pewit will not guess: say so.
    Edited,
}

/// The command Claude Code runs: the helper, `statusline`, and where to write.
pub fn command_for(helper: &str, out: &str) -> String {
    format!("\"{helper}\" statusline --out \"{out}\"")
}

fn is_ours(command: &str) -> bool {
    command.contains("pewit-mcp") && command.contains(" statusline --out ")
}

fn entry(command: &str) -> String {
    let quoted = serde_json::to_string(command).unwrap_or_default();
    format!("{{ \"type\": \"command\", \"command\": {quoted} }}")
}

/// The line as it is written in the file (for the confirmation the person sees).
pub fn line_for(command: &str) -> String {
    format!("\"statusLine\": {}", entry(command))
}

fn object(text: &str) -> Option<serde_json::Map<String, Value>> {
    match serde_json::from_str::<Value>(text).ok()? {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

fn status_command(map: &serde_json::Map<String, Value>) -> Option<Option<String>> {
    let found = map.get("statusLine")?;
    Some(
        found
            .get("command")
            .and_then(Value::as_str)
            .map(str::to_owned),
    )
}

/// Where the file stands. An empty or missing file is `Off`.
pub fn inspect(text: &str, expected: &str) -> LinkState {
    if text.trim().is_empty() {
        return LinkState::Off;
    }
    let Some(map) = object(text) else {
        return LinkState::Unreadable;
    };
    match status_command(&map) {
        None => LinkState::Off,
        Some(Some(command)) if is_ours(&command) => {
            if command == expected {
                LinkState::On
            } else {
                LinkState::Stale
            }
        }
        Some(_) => LinkState::Other,
    }
}

/// The text with Pewit's `statusLine` added (or put right when it is stale).
pub fn add(text: &str, command: &str) -> Result<String, Refusal> {
    let base = match inspect(text, command) {
        LinkState::On => return Ok(text.to_owned()),
        LinkState::Other => return Err(Refusal::Other),
        LinkState::Unreadable | LinkState::Unavailable => return Err(Refusal::Unreadable),
        LinkState::Stale => remove(text)?,
        LinkState::Off => text.to_owned(),
    };
    let new = if base.trim().is_empty() || object(&base).is_some_and(|map| map.is_empty()) {
        format!("{{\n  {}\n}}\n", line_for(command))
    } else {
        let open = base.find('{').ok_or(Refusal::Unreadable)?;
        let mut out = String::with_capacity(base.len() + command.len() + 64);
        out.push_str(&base[..=open]);
        out.push_str(&format!("\n  {},", line_for(command)));
        out.push_str(&base[open + 1..]);
        out
    };
    if inspect(&new, command) == LinkState::On {
        Ok(new)
    } else {
        Err(Refusal::Unreadable)
    }
}

/// The text without Pewit's `statusLine`. Only an entry that is ours and still written as Pewit wrote it goes.
pub fn remove(text: &str) -> Result<String, Refusal> {
    let map = object(text).ok_or(Refusal::Unreadable)?;
    let command = match status_command(&map) {
        None => return Ok(text.to_owned()),
        Some(Some(command)) if is_ours(&command) => command,
        Some(_) => return Err(Refusal::Other),
    };
    let line = format!("\n  {}", line_for(&command));
    for needle in [format!("{line},"), line] {
        if let Some(at) = text.find(&needle) {
            let mut out = String::with_capacity(text.len());
            out.push_str(&text[..at]);
            out.push_str(&text[at + needle.len()..]);
            if object(&out).is_some_and(|map| !map.contains_key("statusLine")) {
                return Ok(out);
            }
        }
    }
    Err(Refusal::Edited)
}

#[cfg(test)]
mod tests {
    use super::*;

    const CMD: &str = "\"/Applications/Pewit.app/Contents/MacOS/pewit-mcp\" statusline --out \"/Users/x/Library/Application Support/app/usage/claude-limits.json\"";
    const THEIRS: &str = "{\n  \"permissions\": {\n    \"allow\": [\"a\"]\n  },\n  \"model\": \"sonnet\",\n  \"theme\": \"dark\"\n}\n";

    #[test]
    fn adding_keeps_everything_else_exactly_and_removing_gives_the_original_back() {
        let added = add(THEIRS, CMD).unwrap();
        assert_eq!(inspect(&added, CMD), LinkState::On);
        assert!(added.contains("\"model\": \"sonnet\""));
        assert!(added.starts_with("{\n  \"statusLine\": { \"type\": \"command\""));
        assert_eq!(remove(&added).unwrap(), THEIRS);
    }

    #[test]
    fn a_missing_or_empty_file_or_object_becomes_a_small_file_and_back() {
        for start in ["", "  \n", "{}", "{ }\n"] {
            let added = add(start, CMD).unwrap();
            assert_eq!(inspect(&added, CMD), LinkState::On, "{start:?}");
            let removed = remove(&added).unwrap();
            assert_eq!(inspect(&removed, CMD), LinkState::Off);
            assert!(object(&removed).unwrap().is_empty());
        }
    }

    #[test]
    fn the_command_survives_quotes_and_spaces_in_paths() {
        let odd =
            "\"/Applications/My \\\"Pewit\\\".app/pewit-mcp\" statusline --out \"/tmp/a b/c.json\"";
        let added = add(THEIRS, odd).unwrap();
        assert_eq!(inspect(&added, odd), LinkState::On);
        assert_eq!(remove(&added).unwrap(), THEIRS);
    }

    #[test]
    fn a_status_line_of_their_own_is_never_touched() {
        let own =
            "{\n  \"statusLine\": { \"type\": \"command\", \"command\": \"~/bin/mine.sh\" }\n}\n";
        assert_eq!(inspect(own, CMD), LinkState::Other);
        assert_eq!(add(own, CMD), Err(Refusal::Other));
        assert_eq!(remove(own), Err(Refusal::Other));
        let odd = "{\"statusLine\": 5}";
        assert_eq!(inspect(odd, CMD), LinkState::Other);
    }

    #[test]
    fn text_that_is_not_an_object_is_refused_and_never_written() {
        for bad in ["not json", "[1]", "{\"a\":", "// comment\n{}"] {
            assert_eq!(inspect(bad, CMD), LinkState::Unreadable, "{bad:?}");
            assert_eq!(add(bad, CMD), Err(Refusal::Unreadable));
        }
    }

    #[test]
    fn a_stale_entry_is_put_right() {
        let old = add(
            THEIRS,
            "\"/old/place/pewit-mcp\" statusline --out \"/old/out.json\"",
        )
        .unwrap();
        assert_eq!(inspect(&old, CMD), LinkState::Stale);
        let fixed = add(&old, CMD).unwrap();
        assert_eq!(inspect(&fixed, CMD), LinkState::On);
        assert_eq!(fixed.matches("statusLine").count(), 1);
        assert_eq!(remove(&fixed).unwrap(), THEIRS);
    }

    #[test]
    fn an_entry_that_was_reformatted_is_not_guessed_at() {
        let added = add(THEIRS, CMD).unwrap();
        let reformatted = added.replace("{ \"type\"", "{\n    \"type\"");
        assert_eq!(remove(&reformatted), Err(Refusal::Edited));
    }

    #[test]
    fn adding_twice_changes_nothing() {
        let once = add(THEIRS, CMD).unwrap();
        assert_eq!(add(&once, CMD).unwrap(), once);
    }
}
