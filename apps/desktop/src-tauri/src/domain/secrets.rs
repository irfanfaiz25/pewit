//! Secret text in a note (D-200): the text holds a reference, `{{secret:<id>}}`, and never the value.
//!
//! A reference counts only when its id is one of the note's own. The same words typed by hand stay text.

use serde_json::Value;

/// What a person sees where a secret does not come along.
pub const DOTS: &str = "••••••";
/// What an agent reads in its place.
pub const FOR_AGENTS: &str = "[secret]";

pub const MAX_CHARS: usize = 10_000;
pub const MAX_PER_NOTE: usize = 200;

const OPEN: &str = "{{secret:";
const CLOSE: &str = "}}";
const MAX_ID: usize = 64;

/// A secret that was opened. Without `Debug`, so its value cannot end up in a log.
#[derive(Clone, PartialEq, Eq)]
pub struct SecretRow {
    pub id: String,
    pub note_id: String,
    pub value: String,
    pub created_at: i64,
}

/// A key of a Secure Enclave, as far as it leaves the chip (D-210).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lock {
    pub id: String,
    pub blob: Vec<u8>,
    /// macOS asks for Touch ID or the password before the chip uses it.
    pub asks: bool,
}

/// A sealed value: its own key, sealed for a lock, and the value sealed with that key.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sealed {
    pub lock_id: String,
    pub key: Vec<u8>,
    pub value: Vec<u8>,
}

#[derive(Clone, PartialEq, Eq)]
pub enum Kept {
    /// From before values were sealed; sealed soon after start.
    Plain(String),
    Sealed(Sealed),
}

/// A secret as the database has it.
#[derive(Clone, PartialEq, Eq)]
pub struct StoredSecret {
    pub id: String,
    pub note_id: String,
    pub kept: Kept,
    pub created_at: i64,
}

/// The ids of a note's secrets, from the one text the database gives for them.
pub fn ids_from(joined: Option<String>) -> Vec<String> {
    joined
        .map(|ids| ids.split(',').map(str::to_owned).collect())
        .unwrap_or_default()
}

pub fn reference(id: &str) -> String {
    format!("{OPEN}{id}{CLOSE}")
}

/// An id fit to stand in a reference: one word, so a search table keeps it as one.
pub fn id_from(raw: &str) -> String {
    raw.chars().filter(char::is_ascii_alphanumeric).collect()
}

fn is_id(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= MAX_ID
        && text.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

/// Calls `found` with each piece of plain text and each reference, in order.
fn walk<'a>(text: &'a str, mut found: impl FnMut(Result<&'a str, &'a str>)) {
    let mut rest = text;
    while let Some(start) = rest.find(OPEN) {
        let after = &rest[start + OPEN.len()..];
        match after
            .find(CLOSE)
            .map(|end| &after[..end])
            .filter(|id| is_id(id))
        {
            Some(id) => {
                found(Err(&rest[..start]));
                found(Ok(id));
                rest = &after[id.len() + CLOSE.len()..];
            }
            None => {
                found(Err(&rest[..start + OPEN.len()]));
                rest = after;
            }
        }
    }
    found(Err(rest));
}

/// The secrets of `known` the text refers to, in order, a repeated one as often as it is there.
pub fn referred(text: &str, known: &[String]) -> Vec<String> {
    let mut ids = Vec::new();
    walk(text, |piece| {
        if let Ok(id) = piece
            && known.iter().any(|one| one == id)
        {
            ids.push(id.to_owned());
        }
    });
    ids
}

/// The text with `stand_in` for each secret of `known`.
pub fn mask(text: &str, known: &[String], stand_in: &str) -> String {
    if known.is_empty() {
        return text.to_owned();
    }
    let mut out = String::with_capacity(text.len());
    walk(text, |piece| match piece {
        Err(plain) => out.push_str(plain),
        Ok(id) if known.iter().any(|one| one == id) => out.push_str(stand_in),
        Ok(id) => out.push_str(&reference(id)),
    });
    out
}

/// The same for a piece cut out of a text, where the first or the last reference may be cut too.
pub fn mask_snippet(text: &str, known: &[String], stand_in: &str) -> String {
    let mut out = mask(text, known, stand_in);
    for id in known {
        // Its beginning was cut off.
        if let Some(at) = out.find(&format!("{id}{CLOSE}")) {
            let end = at + id.len() + CLOSE.len();
            let start = out[..at].rfind(['…', ' ', '\n']).map_or(0, |space| {
                space + out[space..].chars().next().map_or(1, char::len_utf8)
            });
            out.replace_range(start..end, stand_in);
        }
        // Its end was.
        if let Some(at) = out.find(&format!("{OPEN}{id}")) {
            out.replace_range(at..at + OPEN.len() + id.len(), stand_in);
        }
    }
    if !known.is_empty()
        && let Some(at) = out.rfind("{{secret")
        && !out[at..].contains(CLOSE)
        && out[at..].trim_end_matches(['…', ':']).len() == "{{secret".len()
    {
        out.replace_range(at..at + "{{secret".len(), stand_in);
    }
    out
}

/// Puts `stand_in` for `value` in every text of a JSON value. Returns whether it was in there.
pub fn scrub(json: &mut Value, value: &str, stand_in: &str) -> bool {
    match json {
        Value::String(text) if text.contains(value) => {
            *text = text.replace(value, stand_in);
            true
        }
        // All of them, not only up to the first that had it.
        Value::Array(items) => {
            items
                .iter_mut()
                .map(|item| scrub(item, value, stand_in))
                .filter(|found| *found)
                .count()
                > 0
        }
        Value::Object(fields) => {
            fields
                .values_mut()
                .map(|item| scrub(item, value, stand_in))
                .filter(|found| *found)
                .count()
                > 0
        }
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn known() -> Vec<String> {
        vec!["a1".into(), "b2".into()]
    }

    #[test]
    fn only_the_notes_own_references_are_masked() {
        let cases = [
            ("no secret", "no secret"),
            ("pw {{secret:a1}}.", "pw ••••••."),
            ("{{secret:a1}}{{secret:b2}}", "••••••••••••"),
            ("{{secret:zz}} {{secret:a1}}", "{{secret:zz}} ••••••"),
            ("{{secret:{{secret:a1}}", "{{secret:••••••"),
            ("{{secret:a1", "{{secret:a1"),
            ("{{secret:a 1}} é", "{{secret:a 1}} é"),
        ];
        for (text, masked) in cases {
            assert_eq!(mask(text, &known(), DOTS), masked, "{text}");
            assert_eq!(mask(text, &[], DOTS), text);
        }
        assert_eq!(
            referred(
                "{{secret:b2}} {{secret:zz}} {{secret:a1}} {{secret:b2}}",
                &known()
            ),
            ["b2", "a1", "b2"]
        );
    }

    #[test]
    fn a_cut_reference_in_a_snippet_shows_nothing_of_itself() {
        let cases = [
            ("…a1}} is it", "…•••••• is it"),
            ("the {{secret:a1…", "the ••••••…"),
            ("the {{secret…", "the ••••••…"),
            ("the {{secret:…", "the ••••••:…"),
            ("x {{secret:a1}} y", "x •••••• y"),
        ];
        for (text, masked) in cases {
            assert_eq!(mask_snippet(text, &known(), DOTS), masked, "{text}");
        }
    }

    #[test]
    fn a_value_is_taken_out_of_every_text_of_a_log_entry() {
        let mut log =
            json!({"edit": {"removed": "was hunter2", "n": 1}, "list": ["hunter2", "hunter2!"]});
        assert!(scrub(&mut log, "hunter2", FOR_AGENTS));
        assert!(!log.to_string().contains("hunter2"));
        assert!(!scrub(&mut log, "hunter2", FOR_AGENTS));
    }
}
