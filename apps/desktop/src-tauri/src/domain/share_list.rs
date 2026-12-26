//! A link that shows a list of todos as a checklist (Phase 13E, D-091). Pure: what goes inside the encrypted
//! payload of a list, its fingerprint and its limits. Choosing the todos and sending them is
//! `services/share_list.rs`; the page that shows them is `services/share/viewer/list.ts`.
//!
//! The payload carries each todo's title, due date and time, whether it is done and whether it is starred, never
//! its notes, steps or reminders: a list is shared to be ticked off, and notes are often private. The page groups the
//! items by due date in the reader's own calendar and language, so the payload holds dates, not words.

use serde::Serialize;
use sha2::{Digest, Sha256};
use ts_rs::TS;

use super::model::Todo;
use super::share::{ShareKind, fingerprint};
use super::share_crypto::{MAX_PLAINTEXT, ShareCryptoError};

/// The most todos one list link shows. The page stays quick and a list stays something a person can read; far
/// under what fits in 1 MiB, so the size check rarely decides.
pub const MAX_ITEMS: usize = 500;

/// The payload version of a list (version 1 is one doc or note, version 2 a bundle of docs).
const LIST_VERSION: u8 = 3;

/// One todo as the page sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ListItem {
    /// A stable name for the item on the page (the reader's ticks are kept under it), made from the todo's id
    /// but not revealing it.
    pub key: String,
    pub title: String,
    /// `YYYY-MM-DD`, when it has a due date.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub due: Option<String>,
    /// `HH:MM`, only together with a due date.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    /// Done in Pewit when the link was made or last updated.
    pub done: bool,
    /// Marked important; the page puts these first in their group.
    pub starred: bool,
}

/// The name a todo has on the page: the first 16 hex digits of a SHA-256 of its id. The same todo keeps the same
/// key across updates, so a reader's ticks survive an update; the id itself never leaves Pewit.
pub fn item_key(todo_id: &str) -> String {
    public_key("pewit.share.list:", todo_id)
}

/// A name for something in a link, made from its id without showing it. `scope` keeps the kinds of things apart.
pub fn public_key(scope: &str, id: &str) -> String {
    let mut hash = Sha256::new();
    hash.update(scope.as_bytes());
    hash.update(id.as_bytes());
    hash.finalize()[..8]
        .iter()
        .fold(String::with_capacity(16), |mut hex, byte| {
            use std::fmt::Write;
            let _ = write!(hex, "{byte:02x}");
            hex
        })
}

/// A todo as it goes into a list payload.
pub fn list_item(todo: &Todo) -> ListItem {
    ListItem {
        key: item_key(&todo.id),
        title: todo.title.clone(),
        due: todo.due_date.clone(),
        time: todo.due_date.as_ref().and(todo.due_time.clone()),
        done: todo.done_at.is_some(),
        starred: todo.starred,
    }
}

#[derive(Serialize)]
struct ListPayload<'a> {
    v: u8,
    kind: &'a str,
    title: &'a str,
    #[serde(rename = "sharedAt")]
    shared_at: i64,
    items: &'a [ListItem],
}

/// The fingerprint of what a list link shows, to tell later whether the todos changed since ("changed since
/// shared"). Every field the page shows counts, and so does the order.
pub fn list_fingerprint(title: &str, items: &[ListItem]) -> String {
    // A list of plain structs always encodes; an empty text would only make the mark say "changed".
    let text = serde_json::to_string(items).unwrap_or_default();
    fingerprint(title, &text, &[])
}

/// Why a list cannot become a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListError {
    /// No todos: an empty list is refused.
    Empty,
    /// More than `MAX_ITEMS` todos.
    TooMany,
    /// Over the 1 MiB limit once encoded, or it could not be encoded.
    Crypto(ShareCryptoError),
}

/// The payload of a list as JSON bytes.
pub fn list_payload(title: &str, items: &[ListItem], now_ms: i64) -> Result<Vec<u8>, ListError> {
    if items.is_empty() {
        return Err(ListError::Empty);
    }
    if items.len() > MAX_ITEMS {
        return Err(ListError::TooMany);
    }
    let bytes = serde_json::to_vec(&ListPayload {
        v: LIST_VERSION,
        kind: ShareKind::Todos.as_str(),
        title,
        shared_at: now_ms,
        items,
    })
    .map_err(|_| ListError::Crypto(ShareCryptoError::BadEncoding))?;
    if bytes.len() > MAX_PLAINTEXT {
        return Err(ListError::Crypto(ShareCryptoError::TooLarge));
    }
    Ok(bytes)
}

/// A todo the dialog offers for a list: an open todo of the Space, in the person's own order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ListCandidate {
    pub todo_id: String,
    pub title: String,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub starred: bool,
}

/// What the dialog offers when a Space's todos are shared as a list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ListOffer {
    /// The title the page will show (the Space's name).
    pub title: String,
    /// The most todos one list holds.
    pub max_items: u32,
    pub todos: Vec<ListCandidate>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn todo(id: &str, title: &str) -> Todo {
        Todo {
            id: id.into(),
            space_id: "s".into(),
            title: title.into(),
            notes: "private".into(),
            done_at: None,
            due_date: None,
            due_time: None,
            up_next: false,
            blocked: false,
            starred: false,
            series_id: None,
            position: 1,
            created_at: 1,
            updated_at: 1,
        }
    }

    fn item(key: &str, title: &str) -> ListItem {
        ListItem {
            key: key.into(),
            title: title.into(),
            due: None,
            time: None,
            done: false,
            starred: false,
        }
    }

    #[test]
    fn a_key_is_stable_short_and_does_not_show_the_id() {
        let key = item_key("0193f3c2-7b1e-7000-8000-000000000001");
        assert_eq!(key.len(), 16);
        assert!(key.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(key, item_key("0193f3c2-7b1e-7000-8000-000000000001"));
        assert_ne!(key, item_key("0193f3c2-7b1e-7000-8000-000000000002"));
        assert!(!key.contains("0193"));
    }

    #[test]
    fn an_item_carries_what_the_page_shows_and_never_the_notes() {
        let mut open = todo("t1", "Buy milk");
        open.due_date = Some("2027-01-04".into());
        open.due_time = Some("09:30".into());
        open.starred = true;
        let made = list_item(&open);
        assert_eq!(
            (
                made.due.as_deref(),
                made.time.as_deref(),
                made.done,
                made.starred
            ),
            (Some("2027-01-04"), Some("09:30"), false, true)
        );
        let text = String::from_utf8(list_payload("Office", &[made], 5).unwrap()).unwrap();
        assert!(!text.contains("private"), "notes stay in Pewit");
        assert!(!text.contains("\"t1\""), "the todo id stays in Pewit");

        let mut done = todo("t2", "Call");
        done.done_at = Some(9);
        done.due_time = Some("10:00".into()); // a time without a date is not sent
        let made = list_item(&done);
        assert!(made.done);
        assert_eq!(made.time, None);
    }

    #[test]
    fn the_payload_is_version_3_of_kind_todos_without_empty_fields() {
        let text =
            String::from_utf8(list_payload("Office", &[item("k", "A")], 7).unwrap()).unwrap();
        assert_eq!(
            text,
            r#"{"v":3,"kind":"todos","title":"Office","sharedAt":7,"items":[{"key":"k","title":"A","done":false,"starred":false}]}"#
        );
    }

    #[test]
    fn an_empty_list_or_one_over_the_limits_is_refused() {
        assert_eq!(list_payload("x", &[], 0), Err(ListError::Empty));
        let many: Vec<ListItem> = (0..=MAX_ITEMS).map(|i| item(&i.to_string(), "a")).collect();
        assert_eq!(list_payload("x", &many, 0), Err(ListError::TooMany));
        assert!(list_payload("x", &many[..MAX_ITEMS], 0).is_ok());
        // Long titles near the size limit: under it is fine, over it is refused.
        let long = "a".repeat(MAX_PLAINTEXT / MAX_ITEMS - 100);
        let fits: Vec<ListItem> = (0..MAX_ITEMS)
            .map(|i| item(&i.to_string(), &long))
            .collect();
        assert!(list_payload("x", &fits, 0).is_ok());
        let longer = "a".repeat(MAX_PLAINTEXT / MAX_ITEMS + 10);
        let over: Vec<ListItem> = (0..MAX_ITEMS)
            .map(|i| item(&i.to_string(), &longer))
            .collect();
        assert_eq!(
            list_payload("x", &over, 0),
            Err(ListError::Crypto(ShareCryptoError::TooLarge))
        );
    }

    #[test]
    fn the_fingerprint_follows_every_shown_field_and_the_order() {
        let a = item("a", "A");
        let b = item("b", "B");
        let base = list_fingerprint("L", &[a.clone(), b.clone()]);
        assert_eq!(base, list_fingerprint("L", &[a.clone(), b.clone()]));
        assert_ne!(base, list_fingerprint("L", &[b.clone(), a.clone()]));
        assert_ne!(base, list_fingerprint("M", &[a.clone(), b.clone()]));
        let done = ListItem {
            done: true,
            ..b.clone()
        };
        assert_ne!(base, list_fingerprint("L", &[a.clone(), done]));
        let due = ListItem {
            due: Some("2027-01-01".into()),
            ..b
        };
        assert_ne!(base, list_fingerprint("L", &[a, due]));
    }

    /// The list vector (`services/share/vectors/v3.json`), made by the Node side, must be the same bytes as the
    /// Rust payload, or the page would read something else.
    #[test]
    fn a_list_payload_is_the_exact_text_the_viewer_is_tested_with() {
        let vector: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../services/share/vectors/v3.json"
        ))
        .unwrap();
        let items = [
            ListItem {
                key: "a1b2c3d4e5f60718".into(),
                title: "Send the report".into(),
                due: Some("2027-01-04".into()),
                time: Some("09:30".into()),
                done: false,
                starred: true,
            },
            ListItem {
                key: "0f1e2d3c4b5a6978".into(),
                title: "Beli kopi ☕".into(),
                due: None,
                time: None,
                done: true,
                starred: false,
            },
        ];
        let made = list_payload("Office", &items, 1_797_500_000_000).unwrap();
        assert_eq!(
            String::from_utf8(made).unwrap(),
            vector["plaintext"].as_str().unwrap()
        );
    }
}
