//! Small, exact edits an agent may make to a note or a doc (D-136). Pure: no I/O.
//!
//! An edit never rewrites a text. It is one of two things, each found by text and not by position, so it cannot land
//! in the wrong place after the person has typed something else:
//!
//! - **Replace** one exact snippet (`old_text`) by another (`new_text`). The snippet must be in the text exactly once.
//!   `new_text` may not be empty: an agent replaces words, it does not delete them.
//! - **Insert after** a line: `text` becomes new line(s) right after the line that holds the end of `anchor`, which must
//!   be in the text exactly once. This is how a new bullet is added to a list, or a first line under a heading.
//!
//! An applied edit remembers what it did (`Applied`), so that Undo can reverse exactly that, but only while the text is
//! as the edit left it (the caller checks a hash for that).

use serde::{Deserialize, Serialize};

/// What an agent asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Edit<'a> {
    Replace { old: &'a str, new: &'a str },
    InsertAfter { anchor: &'a str, text: &'a str },
}

/// Why an edit was refused. Each says what the agent should do.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    /// The snippet or anchor to find is empty.
    NothingToFind,
    /// What to put in is empty (a replacement may not delete text; an insert needs text).
    NothingToPut,
    /// The replacement is the same as what is there.
    NoChange,
    /// The snippet or anchor is not in the text (changed since the agent read it, or mistyped).
    NotFound,
    /// The snippet or anchor is in the text more than once: the agent should quote more of it.
    Ambiguous,
}

impl Refused {
    /// The message for the agent.
    pub const fn message(self) -> &'static str {
        match self {
            Self::NothingToFind => "The text to find must not be empty.",
            Self::NothingToPut => {
                "The new text must not be empty. An edit replaces or adds text; it does not delete."
            }
            Self::NoChange => "The new text is the same as the old text.",
            Self::NotFound => {
                "That text is not in the item (it may have changed). Read it again and quote it exactly."
            }
            Self::Ambiguous => {
                "That text is in the item more than once. Quote more of it, so it matches exactly one place."
            }
        }
    }
}

/// What an applied edit did: enough to take it back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Applied {
    /// Where the change starts, in bytes of the text after the edit.
    pub offset: usize,
    /// What was taken out (a replaced snippet; empty for an insert).
    pub removed: String,
    /// What was put in.
    pub inserted: String,
}

/// The text after an edit, and what it did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edited {
    pub content: String,
    pub applied: Applied,
}

/// The one place `needle` is in `haystack`: its start, or why not. Overlapping matches count as more than one.
fn only_one(haystack: &str, needle: &str) -> Result<usize, Refused> {
    if needle.is_empty() {
        return Err(Refused::NothingToFind);
    }
    let first = haystack.find(needle).ok_or(Refused::NotFound)?;
    // A second match may start inside the first one ("aa" in "aaa"), so look from the next character.
    let next = first + haystack[first..].chars().next().map_or(1, char::len_utf8);
    if haystack[next..].contains(needle) {
        return Err(Refused::Ambiguous);
    }
    Ok(first)
}

/// Applies `edit` to `content`.
pub fn apply(content: &str, edit: &Edit<'_>) -> Result<Edited, Refused> {
    match *edit {
        Edit::Replace { old, new } => {
            let start = only_one(content, old)?;
            if new.trim().is_empty() {
                return Err(Refused::NothingToPut);
            }
            if new == old {
                return Err(Refused::NoChange);
            }
            let mut text = String::with_capacity(content.len() - old.len() + new.len());
            text.push_str(&content[..start]);
            text.push_str(new);
            text.push_str(&content[start + old.len()..]);
            Ok(Edited {
                content: text,
                applied: Applied {
                    offset: start,
                    removed: old.to_owned(),
                    inserted: new.to_owned(),
                },
            })
        }
        Edit::InsertAfter { anchor, text } => {
            let start = only_one(content, anchor)?;
            if text.trim().is_empty() {
                return Err(Refused::NothingToPut);
            }
            let anchor_end = start + anchor.len();
            // The end of the line the anchor ends in, after its line break; at the end of the text when it has none.
            let (at, ends_text) = match content[anchor_end..].find('\n') {
                Some(line_break) => (anchor_end + line_break + 1, false),
                None => (content.len(), true),
            };
            let body = text.trim_end_matches('\n');
            let inserted = if ends_text {
                // The last line has no line break after it: add one before the new lines, and none after.
                format!("\n{body}")
            } else {
                format!("{body}\n")
            };
            let mut next = String::with_capacity(content.len() + inserted.len());
            next.push_str(&content[..at]);
            next.push_str(&inserted);
            next.push_str(&content[at..]);
            Ok(Edited {
                content: next,
                applied: Applied {
                    offset: at,
                    removed: String::new(),
                    inserted,
                },
            })
        }
    }
}

/// Takes an applied edit back from the text it produced. `None` when the text is not as the edit left it there, so
/// nothing is touched on a guess.
pub fn undo(content: &str, applied: &Applied) -> Option<String> {
    let end = applied.offset.checked_add(applied.inserted.len())?;
    if !content.is_char_boundary(applied.offset)
        || !content.is_char_boundary(end)
        || content.get(applied.offset..end)? != applied.inserted
    {
        return None;
    }
    let mut text =
        String::with_capacity(content.len() - applied.inserted.len() + applied.removed.len());
    text.push_str(&content[..applied.offset]);
    text.push_str(&applied.removed);
    text.push_str(&content[end..]);
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn replace<'a>(old: &'a str, new: &'a str) -> Edit<'a> {
        Edit::Replace { old, new }
    }

    fn after<'a>(anchor: &'a str, text: &'a str) -> Edit<'a> {
        Edit::InsertAfter { anchor, text }
    }

    #[test]
    fn one_exact_snippet_is_replaced_and_everything_else_stays() {
        let text = "# Plan\n\n- ship beta\n- write docs\n";
        let edited = apply(text, &replace("ship beta", "ship beta 14")).unwrap();
        assert_eq!(edited.content, "# Plan\n\n- ship beta 14\n- write docs\n");
        assert_eq!(edited.applied.removed, "ship beta");
        assert_eq!(edited.applied.inserted, "ship beta 14");
        assert_eq!(
            undo(&edited.content, &edited.applied).as_deref(),
            Some(text)
        );
    }

    #[test]
    fn a_snippet_must_be_found_exactly_once() {
        let text = "a b a";
        assert_eq!(
            apply(text, &replace("c", "d")).unwrap_err(),
            Refused::NotFound
        );
        assert_eq!(
            apply(text, &replace("a", "d")).unwrap_err(),
            Refused::Ambiguous
        );
        // A match that overlaps another is still more than one place.
        assert_eq!(
            apply("aaa", &replace("aa", "b")).unwrap_err(),
            Refused::Ambiguous
        );
        assert_eq!(
            apply(text, &replace("", "d")).unwrap_err(),
            Refused::NothingToFind
        );
        // Spaces and case count: it is the exact text.
        assert_eq!(
            apply("Done", &replace("done", "x")).unwrap_err(),
            Refused::NotFound
        );
    }

    #[test]
    fn a_replacement_cannot_delete_or_change_nothing() {
        assert_eq!(
            apply("keep this", &replace("this", "")).unwrap_err(),
            Refused::NothingToPut
        );
        assert_eq!(
            apply("keep this", &replace("this", " \n")).unwrap_err(),
            Refused::NothingToPut
        );
        assert_eq!(
            apply("keep this", &replace("this", "this")).unwrap_err(),
            Refused::NoChange
        );
    }

    #[test]
    fn a_new_line_goes_after_the_line_of_the_anchor() {
        let text = "## Integrations\n\n- MOB-007 login\n- MOB-008 push\n\n## Later\n";
        let edited = apply(text, &after("- MOB-008", "- MOB-009 payments")).unwrap();
        assert_eq!(
            edited.content,
            "## Integrations\n\n- MOB-007 login\n- MOB-008 push\n- MOB-009 payments\n\n## Later\n"
        );
        assert_eq!(edited.applied.removed, "");
        assert_eq!(
            undo(&edited.content, &edited.applied).as_deref(),
            Some(text)
        );
        // After a heading: the first line under it.
        let first = apply(text, &after("## Integrations", "Intro line")).unwrap();
        assert!(
            first
                .content
                .starts_with("## Integrations\nIntro line\n\n- MOB-007")
        );
    }

    #[test]
    fn inserting_after_the_last_line_adds_the_missing_line_break_first() {
        let bare = "- one\n- two";
        let edited = apply(bare, &after("- two", "- three")).unwrap();
        assert_eq!(edited.content, "- one\n- two\n- three");
        assert_eq!(
            undo(&edited.content, &edited.applied).as_deref(),
            Some(bare)
        );
        let ended = "- one\n- two\n";
        let edited = apply(ended, &after("- two", "- three\n\n")).unwrap();
        // Extra line breaks at the end of what is inserted are not kept; the text keeps one.
        assert_eq!(edited.content, "- one\n- two\n- three\n");
    }

    #[test]
    fn an_anchor_is_found_exactly_once_and_text_is_needed() {
        let text = "- a\n- a\n";
        assert_eq!(
            apply(text, &after("- a", "x")).unwrap_err(),
            Refused::Ambiguous
        );
        assert_eq!(
            apply(text, &after("nope", "x")).unwrap_err(),
            Refused::NotFound
        );
        assert_eq!(
            apply("- a\n", &after("- a", "  ")).unwrap_err(),
            Refused::NothingToPut
        );
    }

    #[test]
    fn undo_works_on_text_with_multibyte_characters_and_refuses_a_changed_text() {
        let text = "café ☕ ok\nnext\n";
        let edited = apply(text, &replace("☕", "🍵 tea")).unwrap();
        assert_eq!(edited.content, "café 🍵 tea ok\nnext\n");
        assert_eq!(
            undo(&edited.content, &edited.applied).as_deref(),
            Some(text)
        );
        // The person changed that part since: nothing is guessed.
        let changed = edited.content.replace("tea", "chai");
        assert_eq!(undo(&changed, &edited.applied), None);
        // A text that is shorter than the edit's end, or that cuts a character in two, is refused, not a panic.
        assert_eq!(undo("", &edited.applied), None);
        let cut = Applied {
            offset: 5,
            removed: String::new(),
            inserted: "x".into(),
        };
        assert_eq!(undo("café", &cut), None);
    }
}
