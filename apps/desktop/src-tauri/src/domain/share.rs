//! The rules of sharing a doc or note as a link (D-078). Pure: no network, no database, no clock of its own.
//!
//! A share is a doc or note encrypted with a random key and stored on the share service; the link carries the
//! service's id and, after the `#`, the key. This module knows the expiry choices, the link format (build and
//! parse), what goes inside the encrypted payload, and what state a share is in. The encryption itself is
//! `share_crypto`; the talking to the service is `services/share.rs`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::share_crypto::{self, MAX_PLAINTEXT, ShareCryptoError};

/// Where links point. A debug build (`pnpm dev`) uses the dev service, so working on Pewit never touches the real
/// one; a release build uses the real one.
pub const PRODUCTION_HOST: &str = "https://share.pewit.my.id";
pub const DEV_HOST: &str = "https://share-dev.pewit.my.id";

pub fn default_host() -> &'static str {
    if cfg!(debug_assertions) {
        DEV_HOST
    } else {
        PRODUCTION_HOST
    }
}

pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;

/// A share that ended stays in the list this long (so the person sees it ended), then it is dropped. The service
/// has long deleted its content by then.
pub const ENDED_KEPT_MS: i64 = 7 * DAY_MS;

/// The longest a title is when it is made from a note's first line.
const TITLE_CHARS: usize = 120;

/// What can be shared.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ShareKind {
    Doc,
    Note,
}

impl ShareKind {
    /// How it is written in the database and in the payload.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Doc => "doc",
            Self::Note => "note",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "doc" => Some(Self::Doc),
            "note" => Some(Self::Note),
            _ => None,
        }
    }
}

/// How long a link lives (D-078): one day, a week (the default) or a month.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Expiry {
    Day,
    Week,
    Month,
}

impl Expiry {
    pub fn from_days(days: u32) -> Option<Self> {
        match days {
            1 => Some(Self::Day),
            7 => Some(Self::Week),
            30 => Some(Self::Month),
            _ => None,
        }
    }

    pub fn days(self) -> u32 {
        match self {
            Self::Day => 1,
            Self::Week => 7,
            Self::Month => 30,
        }
    }
}

/// What the database stores of a share's life: it is live, or its removal is waiting for the service to be
/// reached.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stored {
    Active,
    Removing,
}

impl Stored {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Removing => "removing",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "active" => Some(Self::Active),
            "removing" => Some(Self::Removing),
            _ => None,
        }
    }
}

/// What the person sees of a share.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum ShareState {
    /// The link works.
    Active,
    /// Its time is over; the service no longer has it.
    Expired,
    /// Taken back, and the service has not confirmed yet (no connection); it is retried.
    Removing,
}

pub fn state_of(stored: Stored, expires_at: i64, now_ms: i64) -> ShareState {
    match stored {
        Stored::Removing => ShareState::Removing,
        Stored::Active if expires_at <= now_ms => ShareState::Expired,
        Stored::Active => ShareState::Active,
    }
}

/// A share as the UI sees it. The key and the delete token never leave Rust except in the link the person
/// copies.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Share {
    pub id: String,
    pub kind: ShareKind,
    pub item_id: String,
    /// The title when it was last shared or updated.
    pub title: String,
    #[ts(type = "number")]
    pub expires_at: i64,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
    pub state: ShareState,
}

/// What the service answers to a new share. Checked before it is trusted.
pub fn is_valid_id(id: &str) -> bool {
    share_crypto::from_base64url(id).is_ok_and(|bytes| bytes.len() == 16)
}

pub fn is_valid_token(token: &str) -> bool {
    share_crypto::from_base64url(token).is_ok_and(|bytes| bytes.len() == 32)
}

/// `https://host/d/<id>#<key>`.
pub fn build_link(host: &str, id: &str, key_b64: &str) -> String {
    format!("{}/d/{id}#{key_b64}", host.trim_end_matches('/'))
}

/// The id and the key of a link, or `None` when it is not a well-formed share link. Pewit only ever builds links;
/// this is how the tests check what it built.
#[cfg(test)]
pub fn parse_link(link: &str) -> Option<(String, String)> {
    let rest = link.trim().strip_prefix("https://")?;
    let (address, key) = rest.split_once('#')?;
    let (_host, path) = address.split_once('/')?;
    let id = path.strip_prefix("d/")?;
    let key_ok = share_crypto::from_base64url(key).is_ok_and(|bytes| bytes.len() == 32);
    (is_valid_id(id) && key_ok).then(|| (id.to_owned(), key.to_owned()))
}

/// What names a note when it has no title: its first line, without heading marks.
pub fn note_title(title: &str, body: &str) -> String {
    let title = title.trim();
    if !title.is_empty() {
        return title.to_owned();
    }
    body.lines()
        .map(|line| line.trim().trim_start_matches('#').trim())
        .find(|line| !line.is_empty())
        .unwrap_or_default()
        .chars()
        .take(TITLE_CHARS)
        .collect()
}

/// The text inside the encrypted blob. The viewer reads exactly these fields (`services/share/viewer/render.ts`).
#[derive(Serialize)]
struct Payload<'a> {
    v: u8,
    kind: &'a str,
    title: &'a str,
    markdown: &'a str,
    #[serde(rename = "sharedAt")]
    shared_at: i64,
}

/// The payload as JSON bytes, or `TooLarge` when it is over the 1 MiB limit (counted after encoding).
pub fn payload(
    kind: ShareKind,
    title: &str,
    markdown: &str,
    now_ms: i64,
) -> Result<Vec<u8>, ShareCryptoError> {
    // A cheap check first, so a huge doc is not encoded only to be refused.
    if markdown.len() > MAX_PLAINTEXT {
        return Err(ShareCryptoError::TooLarge);
    }
    let bytes = serde_json::to_vec(&Payload {
        v: 1,
        kind: kind.as_str(),
        title,
        markdown,
        shared_at: now_ms,
    })
    .map_err(|_| ShareCryptoError::BadEncoding)?;
    if bytes.len() > MAX_PLAINTEXT {
        return Err(ShareCryptoError::TooLarge);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "AAAAAAAAAAAAAAAAAAAAAA";
    const KEY: &str = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

    #[test]
    fn only_the_three_expiries_exist() {
        assert_eq!(Expiry::from_days(1), Some(Expiry::Day));
        assert_eq!(Expiry::from_days(7), Some(Expiry::Week));
        assert_eq!(Expiry::from_days(30), Some(Expiry::Month));
        for days in [0, 2, 6, 8, 29, 31, 365, u32::MAX] {
            assert_eq!(Expiry::from_days(days), None, "{days}");
        }
        assert_eq!(Expiry::Week.days(), 7);
    }

    #[test]
    fn kinds_and_stored_states_round_trip_through_text() {
        for kind in [ShareKind::Doc, ShareKind::Note] {
            assert_eq!(ShareKind::parse(kind.as_str()), Some(kind));
        }
        for stored in [Stored::Active, Stored::Removing] {
            assert_eq!(Stored::parse(stored.as_str()), Some(stored));
        }
        assert_eq!(ShareKind::parse("todo"), None);
        assert_eq!(Stored::parse(""), None);
    }

    #[test]
    fn a_share_is_active_until_its_end_and_removing_wins() {
        assert_eq!(state_of(Stored::Active, 1_000, 999), ShareState::Active);
        assert_eq!(state_of(Stored::Active, 1_000, 1_000), ShareState::Expired);
        assert_eq!(state_of(Stored::Active, 1_000, 5_000), ShareState::Expired);
        assert_eq!(state_of(Stored::Removing, 9_000, 1), ShareState::Removing);
        assert_eq!(state_of(Stored::Removing, 1, 9_000), ShareState::Removing);
    }

    #[test]
    fn a_link_is_built_and_parsed_back() {
        let link = build_link("https://share.pewit.my.id", ID, KEY);
        assert_eq!(link, format!("https://share.pewit.my.id/d/{ID}#{KEY}"));
        assert_eq!(parse_link(&link), Some((ID.to_owned(), KEY.to_owned())));
        // A trailing slash on the host does not double up, and whitespace around a pasted link is ignored.
        assert_eq!(
            build_link("https://h.example/", ID, KEY),
            format!("https://h.example/d/{ID}#{KEY}")
        );
        assert_eq!(
            parse_link(&format!("  {link}\n")),
            Some((ID.to_owned(), KEY.to_owned()))
        );
    }

    #[test]
    fn a_malformed_link_is_not_parsed() {
        let bad = [
            "",
            "https://h.example/d/AAAAAAAAAAAAAAAAAAAAAA", // no key
            "https://h.example/d/AAAAAAAAAAAAAAAAAAAAAA#", // empty key
            "https://h.example/d/AAAAAAAAAAAAAAAAAAAAAA#short", // short key
            "http://h.example/d/AAAAAAAAAAAAAAAAAAAAAA#AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8", // not https
            "https://h.example/x/AAAAAAAAAAAAAAAAAAAAAA#AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8", // not /d/
            "https://h.example/d/short#AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8", // short id
            "https://h.example/d/AAAAAAAAAAAAAAAAAAAAAA/extra#AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
        ];
        for link in bad {
            assert_eq!(parse_link(link), None, "{link}");
        }
    }

    #[test]
    fn ids_and_tokens_are_checked_by_their_length() {
        assert!(is_valid_id(ID));
        assert!(!is_valid_id(KEY)); // 32 bytes is a token, not an id
        assert!(is_valid_token(KEY));
        assert!(!is_valid_token(ID));
        assert!(!is_valid_id("not base64 !"));
        assert!(!is_valid_token(""));
    }

    #[test]
    fn a_note_without_a_title_is_named_by_its_first_line() {
        assert_eq!(note_title("Plan", "x"), "Plan");
        assert_eq!(note_title("  ", "\n\n## Groceries\nmilk"), "Groceries");
        assert_eq!(note_title("", "   \n\t\n"), "");
        let long = "a".repeat(500);
        assert_eq!(note_title("", &long).chars().count(), TITLE_CHARS);
    }

    /// The viewer's test vector (`services/share/vectors/v1.json`) was made from this payload by WebCrypto's
    /// side; the Rust payload must be the same bytes, or the viewer would read something else.
    #[test]
    fn the_payload_is_the_exact_text_the_viewer_is_tested_with() {
        let vector: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../services/share/vectors/v1.json"
        ))
        .unwrap();
        let expected = vector["plaintext"].as_str().unwrap();
        let made = payload(
            ShareKind::Note,
            "Catatan harian 📝",
            "# Hari ini\n\n- beli kopi ☕\n- **telepon** ibu\n",
            1_797_500_000_000,
        )
        .unwrap();
        assert_eq!(String::from_utf8(made).unwrap(), expected);
    }

    #[test]
    fn a_payload_over_a_mebibyte_is_refused_before_and_after_encoding() {
        let big = "a".repeat(MAX_PLAINTEXT + 1);
        assert_eq!(
            payload(ShareKind::Doc, "t", &big, 0),
            Err(ShareCryptoError::TooLarge)
        );
        // Under the limit as text, over it once the quotes are escaped.
        let quotes = "\"".repeat(MAX_PLAINTEXT / 2 + 1);
        assert_eq!(
            payload(ShareKind::Doc, "t", &quotes, 0),
            Err(ShareCryptoError::TooLarge)
        );
        let fits = "a".repeat(MAX_PLAINTEXT - 200);
        assert!(payload(ShareKind::Doc, "t", &fits, 0).is_ok());
    }
}
