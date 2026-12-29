//! The rules of sharing a doc, note or todo list as a link (D-078). Pure: no network, no database, no clock of its own.
//!
//! A share is a doc or note encrypted with a random key and stored on the share service; the link carries the
//! service's id and, after the `#`, the key. This module knows the expiry choices, the link format (build and
//! parse), what goes inside the encrypted payload, and what state a share is in. The encryption itself is
//! `share_crypto`; the talking to the service is `services/share.rs`.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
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
    /// A list of a Space's todos, as a checklist (13E); the item is the Space.
    Todos,
    /// Every finding of a Space (D-157); the item is the Space.
    Findings,
    /// The findings of one project; the item is the project.
    Project,
}

impl ShareKind {
    /// How it is written in the database and in the payload.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Doc => "doc",
            Self::Note => "note",
            Self::Todos => "todos",
            Self::Findings => "findings",
            Self::Project => "project",
        }
    }

    /// Whether the link shows findings, which are made and kept in their own way (`services/share_findings.rs`).
    pub fn shows_findings(self) -> bool {
        matches!(self, Self::Findings | Self::Project)
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "doc" => Some(Self::Doc),
            "note" => Some(Self::Note),
            "todos" => Some(Self::Todos),
            "findings" => Some(Self::Findings),
            "project" => Some(Self::Project),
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

/// What the database stores of a share's life: it is being made, it is live, or its removal is waiting for the service
/// to be reached.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stored {
    /// Its pictures are still being sent (D-157). Never shown; one found later was interrupted and is taken back.
    Preparing,
    Active,
    Removing,
}

impl Stored {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Preparing => "preparing",
            Self::Active => "active",
            Self::Removing => "removing",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "preparing" => Some(Self::Preparing),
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

/// A link is not updated by itself more often than this, however often the item is saved.
pub const SYNC_MIN_GAP_MS: i64 = 60_000;

/// Why the last automatic update did not go through.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SyncIssue {
    /// No connection, or the service is busy: it is tried again.
    Offline,
    /// The item is over the size limit: nothing is sent until it is smaller.
    TooLarge,
    /// The service did not accept the link's token: automatic updating is turned off.
    Refused,
}

impl SyncIssue {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Offline => "offline",
            Self::TooLarge => "too_large",
            Self::Refused => "refused",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "offline" => Some(Self::Offline),
            "too_large" => Some(Self::TooLarge),
            "refused" => Some(Self::Refused),
            _ => None,
        }
    }
}

/// What Settings says about keeping a link in sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum SyncState {
    /// The switch is off.
    Off,
    /// On, and the link shows the item as it is.
    UpToDate,
    /// On, the item changed, and the update is on its way.
    Pending,
    /// On, but there is no connection: it is retried.
    Offline,
    /// On, but the item is over the size limit: nothing is sent.
    TooLarge,
    /// The service refused it, so the switch was turned off.
    Stopped,
}

/// The sync state of a link from its switch, its last problem and whether the item changed.
pub fn sync_state(auto_sync: bool, issue: Option<SyncIssue>, changed: bool) -> SyncState {
    match (auto_sync, issue) {
        (_, Some(SyncIssue::Refused)) => SyncState::Stopped,
        (false, _) => SyncState::Off,
        (true, Some(SyncIssue::Offline)) => SyncState::Offline,
        (true, Some(SyncIssue::TooLarge)) => SyncState::TooLarge,
        (true, None) if changed => SyncState::Pending,
        (true, None) => SyncState::UpToDate,
    }
}

pub fn state_of(stored: Stored, expires_at: i64, now_ms: i64) -> ShareState {
    match stored {
        // One that is being prepared is no link yet, and nobody can do anything with it.
        Stored::Preparing | Stored::Removing => ShareState::Removing,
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
    /// The doc or note was edited after the link last showed it (so Update link would change what it shows).
    pub changed: bool,
    /// How many docs travel with this one (13D).
    pub docs: u32,
    /// How many todos or findings a list shows; 0 for a doc or note.
    pub items: u32,
    /// Whether the link is updated by itself when the item is saved.
    pub auto_sync: bool,
    pub sync: SyncState,
    /// Whether readers can mark a finding as fixed (D-157).
    pub answers: bool,
    /// Whether they may also write (D-179). Says nothing while `answers` is off.
    pub writing: bool,
    /// Whether Pewit keeps moving the end while a finding is not done.
    pub until_done: bool,
    /// The service does not have the newest states yet; they are sent again by themselves.
    pub waiting: bool,
    /// A picture in the link still shows what was covered later.
    pub uncovered: bool,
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
    /// The docs that travel with the first one (version 2 only; 13D). Left out when there are none, so a link
    /// without them is byte for byte what version 1 made.
    #[serde(skip_serializing_if = "<[PayloadDoc]>::is_empty")]
    docs: &'a [PayloadDoc<'a>],
}

/// One doc of a bundle. `id` is its number on the page (`?doc=<id>`), 1 up; the first doc is 0 and is not listed.
#[derive(Serialize)]
pub struct PayloadDoc<'a> {
    pub id: String,
    pub title: &'a str,
    pub markdown: &'a str,
}

/// A doc that can travel with the one being shared, because that doc links to it (13D).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BundleCandidate {
    pub doc_id: String,
    pub title: String,
    /// Where it is, relative to the docs folder (for example `Work/api.md`).
    pub path: String,
    /// The size of its text, to tell whether it all fits in a link.
    #[ts(type = "number")]
    pub bytes: u64,
}

/// What the dialog offers when a doc is shared: the docs it links to, and how big the doc itself is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct BundleOffer {
    #[ts(type = "number")]
    pub main_bytes: u64,
    /// The most text one link holds, all docs together.
    #[ts(type = "number")]
    pub max_bytes: u64,
    pub docs: Vec<BundleCandidate>,
}

/// A QR code as a square of modules, row by row: `true` is a dark module. The UI draws it; it has no
/// quiet zone of its own.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ShareQr {
    /// Modules along one side.
    pub size: u32,
    /// `size * size` modules.
    pub modules: Vec<bool>,
}

/// The QR code of a link, to open it on a phone. `None` only if the text cannot be encoded (it always can for a
/// link Pewit made).
pub fn qr_of(link: &str) -> Option<ShareQr> {
    use qrcode::{Color, EcLevel, QrCode};
    let code = QrCode::with_error_correction_level(link.as_bytes(), EcLevel::M).ok()?;
    Some(ShareQr {
        size: u32::try_from(code.width()).ok()?,
        modules: code
            .to_colors()
            .into_iter()
            .map(|color| color == Color::Dark)
            .collect(),
    })
}

/// The link with the title in front, for a chat. A title that is only spaces, or has line breaks, is cleaned up.
pub fn link_with_title(title: &str, link: &str) -> String {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        link.to_owned()
    } else {
        format!("{title}: {link}")
    }
}

/// A fingerprint (SHA-256, hex) of what a link shows, to tell later whether the item has changed since. The
/// title and the text are length-prefixed so that moving a character between them changes the result. `more` is
/// the title and text of the docs that travel with it, in the order of their numbers; with none, the result is
/// the same as it was before bundles existed (so older links keep their mark right).
pub fn fingerprint(title: &str, markdown: &str, more: &[(&str, &str)]) -> String {
    let mut hash = Sha256::new();
    hash.update((title.len() as u64).to_be_bytes());
    hash.update(title.as_bytes());
    hash.update(markdown.as_bytes());
    for (title, markdown) in more {
        hash.update([0xFF]);
        hash.update((title.len() as u64).to_be_bytes());
        hash.update(title.as_bytes());
        hash.update((markdown.len() as u64).to_be_bytes());
        hash.update(markdown.as_bytes());
    }
    hash.finalize().iter().fold(String::new(), |mut hex, byte| {
        use std::fmt::Write;
        let _ = write!(hex, "{byte:02x}");
        hex
    })
}

/// The payload as JSON bytes, or `TooLarge` when it is over the 1 MiB limit (counted after encoding).
pub fn payload(
    kind: ShareKind,
    title: &str,
    markdown: &str,
    now_ms: i64,
    docs: &[PayloadDoc<'_>],
) -> Result<Vec<u8>, ShareCryptoError> {
    // A cheap check first, so a huge doc is not encoded only to be refused.
    let raw = markdown.len() + docs.iter().map(|doc| doc.markdown.len()).sum::<usize>();
    if raw > MAX_PLAINTEXT {
        return Err(ShareCryptoError::TooLarge);
    }
    let bytes = serde_json::to_vec(&Payload {
        v: if docs.is_empty() { 1 } else { 2 },
        kind: kind.as_str(),
        title,
        markdown,
        shared_at: now_ms,
        docs,
    })
    .map_err(|_| ShareCryptoError::BadEncoding)?;
    if bytes.len() > MAX_PLAINTEXT {
        return Err(ShareCryptoError::TooLarge);
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_sync_state_follows_the_switch_the_problem_and_the_change() {
        use super::{SyncIssue::*, SyncState, sync_state};
        assert_eq!(sync_state(false, None, true), SyncState::Off);
        assert_eq!(sync_state(true, None, false), SyncState::UpToDate);
        assert_eq!(sync_state(true, None, true), SyncState::Pending);
        assert_eq!(sync_state(true, Some(Offline), true), SyncState::Offline);
        assert_eq!(sync_state(true, Some(TooLarge), true), SyncState::TooLarge);
        assert_eq!(sync_state(false, Some(Refused), false), SyncState::Stopped);
        assert_eq!(super::SyncIssue::parse("too_large"), Some(TooLarge));
        assert_eq!(super::SyncIssue::parse("x"), None);
    }

    #[test]
    fn the_link_with_a_title_reads_like_a_chat_line() {
        use super::link_with_title;
        assert_eq!(
            link_with_title("Plan", "https://x/d/1#k"),
            "Plan: https://x/d/1#k"
        );
        assert_eq!(link_with_title("  A\n b  ", "L"), "A b: L");
        assert_eq!(link_with_title("   ", "L"), "L");
    }

    #[test]
    fn a_qr_is_a_square_that_has_the_three_finder_corners() {
        let link = build_link(
            PRODUCTION_HOST,
            "AAAAAAAAAAAAAAAAAAAAAA",
            "k".repeat(43).as_str(),
        );
        let qr = super::qr_of(&link).unwrap();
        let side = qr.size as usize;
        assert!(side >= 21 && side % 4 == 1);
        assert_eq!(qr.modules.len(), side * side);
        let at = |row: usize, col: usize| qr.modules[row * side + col];
        // The 7x7 finder pattern: a dark ring, a light ring, a dark 3x3 centre, in three corners.
        for (row, col) in [(0, 0), (0, side - 7), (side - 7, 0)] {
            assert!(at(row, col) && at(row + 6, col + 6) && at(row + 3, col + 3));
            assert!(!at(row + 1, col + 1));
        }
        assert_eq!(super::qr_of(&link), Some(qr));
    }

    #[test]
    fn a_fingerprint_changes_with_the_title_or_the_text_and_not_otherwise() {
        use super::fingerprint;
        let base = fingerprint("Plan", "one", &[]);
        assert_eq!(base, fingerprint("Plan", "one", &[]));
        assert_eq!(base.len(), 64);
        assert_ne!(base, fingerprint("Plan", "two", &[]));
        assert_ne!(base, fingerprint("Plans", "one", &[]));
        // A character moved from the text into the title is a different fingerprint.
        assert_ne!(fingerprint("ab", "c", &[]), fingerprint("a", "bc", &[]));
    }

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
        for kind in [ShareKind::Doc, ShareKind::Note, ShareKind::Todos] {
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

    /// The bundle vector (`services/share/vectors/v2.json`), made by the Node side, must be the same bytes as the
    /// Rust payload of a doc with other docs, or the viewer would read something else.
    #[test]
    fn a_bundle_payload_is_the_exact_text_the_viewer_is_tested_with() {
        let vector: serde_json::Value = serde_json::from_str(include_str!(
            "../../../../../services/share/vectors/v2.json"
        ))
        .unwrap();
        let docs = [
            PayloadDoc {
                id: "1".into(),
                title: "API",
                markdown: "# API\n\nBack to the [cart](?doc=0).\n",
            },
            PayloadDoc {
                id: "2".into(),
                title: "Setup ☕",
                markdown: "- [x] plug in\n- [ ] test\n",
            },
        ];
        let made = payload(
            ShareKind::Doc,
            "Wi-Fi cart",
            "# Wi-Fi cart\n\nSee the [API](?doc=1) and the [setup](?doc=2).\n",
            1_797_500_000_000,
            &docs,
        )
        .unwrap();
        assert_eq!(
            String::from_utf8(made).unwrap(),
            vector["plaintext"].as_str().unwrap()
        );
    }

    #[test]
    fn the_size_limit_counts_every_doc_of_a_bundle() {
        let big = "x".repeat(MAX_PLAINTEXT / 2 + 1);
        let docs = [PayloadDoc {
            id: "1".into(),
            title: "b",
            markdown: &big,
        }];
        assert_eq!(
            payload(ShareKind::Doc, "a", &big, 0, &docs),
            Err(ShareCryptoError::TooLarge)
        );
        assert!(payload(ShareKind::Doc, "a", &big, 0, &[]).is_ok());
    }

    #[test]
    fn a_fingerprint_counts_the_docs_that_travel_and_their_order() {
        let alone = fingerprint("A", "a", &[]);
        let with_b = fingerprint("A", "a", &[("B", "b")]);
        assert_ne!(alone, with_b);
        assert_ne!(with_b, fingerprint("A", "a", &[("B", "c")]));
        assert_ne!(
            fingerprint("A", "a", &[("B", "b"), ("C", "c")]),
            fingerprint("A", "a", &[("C", "c"), ("B", "b")])
        );
        // Text moved from the first doc into the next is a different fingerprint.
        assert_ne!(
            fingerprint("A", "ab", &[("B", "")]),
            fingerprint("A", "a", &[("B", "b")])
        );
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
            &[],
        )
        .unwrap();
        assert_eq!(String::from_utf8(made).unwrap(), expected);
    }

    #[test]
    fn a_payload_over_a_mebibyte_is_refused_before_and_after_encoding() {
        let big = "a".repeat(MAX_PLAINTEXT + 1);
        assert_eq!(
            payload(ShareKind::Doc, "t", &big, 0, &[]),
            Err(ShareCryptoError::TooLarge)
        );
        // Under the limit as text, over it once the quotes are escaped.
        let quotes = "\"".repeat(MAX_PLAINTEXT / 2 + 1);
        assert_eq!(
            payload(ShareKind::Doc, "t", &quotes, 0, &[]),
            Err(ShareCryptoError::TooLarge)
        );
        let fits = "a".repeat(MAX_PLAINTEXT - 200);
        assert!(payload(ShareKind::Doc, "t", &fits, 0, &[]).is_ok());
    }
}
