//! A link that shows a list of findings (D-157), payload version 4. Pure: what goes inside the encrypted list, what binds
//! its pictures and answers to it, and the token that lets a developer answer. The service is `services/share`; both sides
//! are checked against `vectors/v4.json` and `vectors/parts.json`.
//!
//! The list names each picture by the id of its own encrypted file, so one new finding does not send all pictures again.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::findings::FindingKind;
use super::findings::state::Answer;
use super::share::DAY_MS;
use super::share_crypto::{KEY_LENGTH, MAX_PLAINTEXT, ShareCryptoError, to_base64url};
use super::share_list::public_key;

/// The most findings one link shows; the service takes as many answers.
pub const MAX_ITEMS: usize = 500;
/// The most pictures one link has; the service takes no more.
pub const MAX_PICTURES: usize = 200;

/// The payload version of a list of findings (1 is a doc or note, 2 a bundle of docs, 3 a list of todos).
const FINDINGS_VERSION: u8 = 4;
const KIND: &str = "findings";

/// The service keeps a link for at most this long after it was last asked to.
pub const MAX_DAYS: u32 = 30;
/// A link that works until everything is done gets a new end when less than this is left.
const MOVE_END_MS: i64 = 15 * DAY_MS;
/// The bucket removes a picture 31 days after it was written, whatever the link says. So it is sent again after 20 days, and
/// when that cannot be done, the list stops naming it before it is gone.
const SEND_AGAIN_MS: i64 = 20 * DAY_MS;
const LAST_DAY_MS: i64 = 29 * DAY_MS;

/// How often answers are asked for when nothing happens (D-159), and the least time between two times the person asks.
const ASK_EVERY_MS: i64 = 5 * 60 * 1000;
const ASK_AGAIN_MS: i64 = 15 * 1000;
/// Without a connection it is asked less and less often, but at least this often.
const ASK_AT_LEAST_MS: i64 = 60 * 60 * 1000;

/// How long until the answers of a link are asked for, in milliseconds; 0 is now. `asked` when the person looks at the
/// findings: then failures before do not count. A clock that was set back does not make it wait.
pub fn wait_to_ask(last: Option<i64>, now_ms: i64, failures: u32, asked: bool) -> i64 {
    let every = if asked {
        ASK_AGAIN_MS
    } else {
        (ASK_EVERY_MS << failures.min(4)).min(ASK_AT_LEAST_MS)
    };
    match last {
        Some(last) if last <= now_ms => (last + every - now_ms).max(0),
        _ => 0,
    }
}

/// What an uploaded picture needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PictureAge {
    /// Nothing: it outlives the link, or is young.
    Fine,
    /// To be sent again.
    Old,
    /// To be sent again now, or to leave the list.
    LastDay,
}

/// How a picture that arrived at `sent_at` stands; one that never surely arrived counts as old.
pub fn picture_age(sent_at: Option<i64>, link_ends: i64, now_ms: i64) -> PictureAge {
    let Some(sent_at) = sent_at else {
        return PictureAge::Old;
    };
    let age = now_ms - sent_at;
    if age <= SEND_AGAIN_MS || link_ends <= sent_at + i64::from(MAX_DAYS) * DAY_MS {
        PictureAge::Fine
    } else if age < LAST_DAY_MS {
        PictureAge::Old
    } else {
        PictureAge::LastDay
    }
}

/// Whether the end of a link that works until everything is done has to move now.
pub fn end_must_move(expires_at: i64, now_ms: i64) -> bool {
    expires_at - now_ms < MOVE_END_MS
}

/// What a developer sees of a state. A finding that was returned is `Open` with a round over 1; a draft is never sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SharedState {
    Open,
    Fixed,
    Done,
}

/// The picture of a finding: the copy with its marks and covers drawn in, never the original.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SharedPicture {
    /// The id of its encrypted file: 16 random bytes, base64url. New whenever the picture is.
    pub file: String,
    pub width: u32,
    pub height: u32,
}

/// One finding as the page sees it. What is empty is left out. The app keeps the published one in the same form.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SharedFinding {
    /// See [`finding_key`].
    pub key: String,
    pub kind: FindingKind,
    pub title: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub expected: String,
    /// What the tester wrote when it was returned.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub project: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub app: String,
    /// Where it was seen (D-160).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub address: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub page: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub system: String,
    #[serde(rename = "foundAt")]
    pub found_at: i64,
    pub state: SharedState,
    pub round: u32,
    /// Who marked it as fixed.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub by: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub picture: Option<SharedPicture>,
    /// The version of the last answer this state already takes in (D-164). Filled in when the list is sent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seen: Option<String>,
}

impl SharedFinding {
    /// This finding with the state of `now`: its state, round, the note it was returned with and who marked it. The words
    /// and the picture stay as they were published.
    pub fn with_state_of(&self, now: &Self) -> Self {
        Self {
            state: now.state,
            round: now.round,
            note: now.note.clone(),
            by: now.by.clone(),
            ..self.clone()
        }
    }

    /// Whether both say the same, whatever their picture. That is compared by the file it was made from.
    pub fn says_the_same(&self, other: &Self) -> bool {
        let words = |one: &Self| Self {
            picture: None,
            ..one.clone()
        };
        words(self) == words(other)
    }
}

/// The name of a finding in a link, under which its answer is kept. The same finding keeps it across updates; its id
/// never leaves Pewit.
pub fn finding_key(finding_id: &str) -> String {
    public_key("pewit.share.finding:", finding_id)
}

/// Binds a picture to its file id.
pub fn file_aad(file: &str) -> Vec<u8> {
    format!("pewit-share-file-v1:{file}").into_bytes()
}

/// Binds an answer to its link and its finding.
pub fn answer_aad(share: &str, finding: &str) -> Vec<u8> {
    format!("pewit-share-answer-v1:{share}:{finding}").into_bytes()
}

/// The most characters of a developer's name.
const MAX_NAME: usize = 60;

/// A name as one line of visible text: no control characters, and none that turn the text around them. It was typed on a
/// page anybody with the link can open.
fn clean_name(raw: &str) -> String {
    let visible: String = raw
        .chars()
        .map(|c| match c {
            '\u{200e}'
            | '\u{200f}'
            | '\u{202a}'..='\u{202e}'
            | '\u{2066}'..='\u{2069}'
            | '\u{feff}' => ' ',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    let cut: String = line.chars().take(MAX_NAME).collect();
    cut.trim_end().to_owned()
}

/// An answer as it was decrypted, or `None` when it is not one this Pewit knows.
pub fn read_answer(plain: &[u8]) -> Option<Answer> {
    #[derive(Deserialize)]
    #[serde(rename_all = "snake_case")]
    enum State {
        Fixed,
        Open,
    }
    #[derive(Deserialize)]
    struct Body {
        v: u8,
        round: u32,
        state: State,
        by: String,
    }
    let body: Body = serde_json::from_slice(plain).ok()?;
    (body.v == 1 && body.round >= 1).then(|| Answer {
        round: body.round,
        fixed: matches!(body.state, State::Fixed),
        by: clean_name(&body.by),
    })
}

/// The token that lets somebody answer: made from the key, so whoever has the full link has it, and the key cannot be
/// worked out from it.
pub fn mark_token(key: &[u8]) -> Result<String, ShareCryptoError> {
    if key.len() != KEY_LENGTH {
        return Err(ShareCryptoError::BadKey);
    }
    let mut hash = Sha256::new();
    hash.update(b"pewit-share-mark-v1:");
    hash.update(key);
    Ok(to_base64url(&hash.finalize()))
}

/// What the service is told of the mark token (`X-Pewit-Mark-Hash`), so it can check one but not make one.
pub fn mark_hash(token: &str) -> String {
    to_base64url(&Sha256::digest(token.as_bytes()))
}

/// Why findings cannot become a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FindingsError {
    /// More than `MAX_ITEMS` findings.
    TooMany,
    /// More than `MAX_PICTURES` pictures.
    TooManyPictures,
    /// Over the 1 MiB limit once encoded, or it could not be encoded.
    Crypto(ShareCryptoError),
}

#[derive(Serialize)]
struct FindingsPayload<'a> {
    v: u8,
    kind: &'a str,
    title: &'a str,
    #[serde(rename = "sharedAt")]
    shared_at: i64,
    /// Whether the page offers "Mark as fixed".
    answers: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    preparing: bool,
    items: &'a [SharedFinding],
}

fn encode(payload: &FindingsPayload<'_>) -> Result<Vec<u8>, FindingsError> {
    let bytes = serde_json::to_vec(payload)
        .map_err(|_| FindingsError::Crypto(ShareCryptoError::BadEncoding))?;
    if bytes.len() > MAX_PLAINTEXT {
        return Err(FindingsError::Crypto(ShareCryptoError::TooLarge));
    }
    Ok(bytes)
}

/// The payload of a list of findings as JSON bytes. A list may become empty after it was shared; a new link never is
/// (checked where it is made).
pub fn findings_payload(
    title: &str,
    items: &[SharedFinding],
    answers: bool,
    now_ms: i64,
) -> Result<Vec<u8>, FindingsError> {
    if items.len() > MAX_ITEMS {
        return Err(FindingsError::TooMany);
    }
    if items.iter().filter(|item| item.picture.is_some()).count() > MAX_PICTURES {
        return Err(FindingsError::TooManyPictures);
    }
    encode(&FindingsPayload {
        v: FINDINGS_VERSION,
        kind: KIND,
        title,
        shared_at: now_ms,
        answers,
        preparing: false,
        items,
    })
}

/// The list a new link starts with, while its pictures are being sent: it names none of them.
pub fn preparing_payload(title: &str, now_ms: i64) -> Result<Vec<u8>, FindingsError> {
    encode(&FindingsPayload {
        v: FINDINGS_VERSION,
        kind: KIND,
        title,
        shared_at: now_ms,
        answers: false,
        preparing: true,
        items: &[],
    })
}

#[cfg(test)]
mod tests {
    use super::super::share_crypto::{from_base64url, open_as, seal_as};
    use super::*;

    fn vector(text: &str) -> serde_json::Value {
        serde_json::from_str(text).unwrap()
    }

    fn parts() -> serde_json::Value {
        vector(include_str!(
            "../../../../../services/share/vectors/parts.json"
        ))
    }

    fn bytes(value: &serde_json::Value) -> Vec<u8> {
        from_base64url(value.as_str().unwrap()).unwrap()
    }

    fn item(title: &str) -> SharedFinding {
        SharedFinding {
            key: "0f1e2d3c4b5a6978".into(),
            kind: FindingKind::Idea,
            title: title.into(),
            expected: String::new(),
            note: String::new(),
            project: String::new(),
            app: String::new(),
            address: String::new(),
            page: String::new(),
            system: String::new(),
            found_at: 1_797_300_000_000,
            state: SharedState::Fixed,
            round: 1,
            by: "Budi".into(),
            picture: None,
            seen: None,
        }
    }

    fn picture() -> SharedPicture {
        SharedPicture {
            file: "EBESExQVFhcYGRobHB0eHw".into(),
            width: 1600,
            height: 900,
        }
    }

    /// Made by the Node side; the page is tested with the same text.
    #[test]
    fn a_payload_is_the_exact_text_of_the_vector() {
        let full = SharedFinding {
            key: "a1b2c3d4e5f60718".into(),
            kind: FindingKind::Issue,
            title: "Totalnya salah ☕".into(),
            expected: "With tax".into(),
            note: "Still without tax".into(),
            project: "New checkout".into(),
            app: "Chrome".into(),
            address: "https://shop.test/#/cart".into(),
            page: "Cart".into(),
            system: "macOS 26.2, 1512 × 982 @2x".into(),
            found_at: 1_797_400_000_000,
            state: SharedState::Open,
            round: 2,
            by: String::new(),
            picture: Some(picture()),
            seen: None,
        };
        let made = findings_payload(
            "Office / New checkout",
            &[full, item("Remember the address")],
            true,
            1_797_500_000_000,
        )
        .unwrap();
        let expected = vector(include_str!(
            "../../../../../services/share/vectors/v4.json"
        ));
        assert_eq!(
            String::from_utf8(made).unwrap(),
            expected["plaintext"].as_str().unwrap()
        );
    }

    #[test]
    fn a_state_is_one_the_page_knows() {
        for (state, text) in [
            (SharedState::Open, "open"),
            (SharedState::Fixed, "fixed"),
            (SharedState::Done, "done"),
        ] {
            assert_eq!(serde_json::to_value(state).unwrap(), text);
        }
    }

    #[test]
    fn a_list_being_prepared_names_nothing() {
        assert_eq!(
            String::from_utf8(preparing_payload("Office", 7).unwrap()).unwrap(),
            r#"{"v":4,"kind":"findings","title":"Office","sharedAt":7,"answers":false,"preparing":true,"items":[]}"#
        );
    }

    #[test]
    fn a_picture_and_an_answer_agree_with_the_page_and_open_only_as_what_they_are() {
        let parts = parts();
        let key = bytes(&parts["key"]);
        let nonce = bytes(&parts["nonce"]).try_into().unwrap();
        let (file, answer) = (&parts["file"], &parts["answer"]);
        let id = file["id"].as_str().unwrap();
        let (share, finding) = (
            answer["share"].as_str().unwrap(),
            answer["finding"].as_str().unwrap(),
        );
        for (part, aad) in [(file, file_aad(id)), (answer, answer_aad(share, finding))] {
            let plain = part["plaintext"].as_str().unwrap().as_bytes();
            assert_eq!(
                seal_as(&key, &nonce, plain, &aad).unwrap(),
                bytes(&part["blob"])
            );
            assert_eq!(open_as(&key, &bytes(&part["blob"]), &aad).unwrap(), plain);
        }
        for aad in [
            answer_aad(share, "0f1e2d3c4b5a6978"),
            answer_aad(id, finding),
            file_aad(share),
        ] {
            assert_eq!(
                open_as(&key, &bytes(&answer["blob"]), &aad),
                Err(ShareCryptoError::Decrypt)
            );
        }
    }

    #[test]
    fn the_mark_token_agrees_with_the_page() {
        let parts = parts();
        let key = bytes(&parts["key"]);
        let token = mark_token(&key).unwrap();
        assert_eq!(token, parts["mark"]["token"].as_str().unwrap());
        assert_eq!(mark_hash(&token), parts["mark"]["hash"].as_str().unwrap());
        assert_ne!(token, to_base64url(&key));
        assert_eq!(mark_token(&key[..16]), Err(ShareCryptoError::BadKey));
    }

    #[test]
    fn a_key_is_stable_and_not_the_one_of_a_todo() {
        let id = "0193f3c2-7b1e-7000-8000-000000000001";
        let key = finding_key(id);
        assert_eq!(key.len(), 16);
        assert!(key.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f')));
        assert_eq!(key, finding_key(id));
        assert_ne!(key, super::super::share_list::item_key(id));
    }

    #[test]
    fn a_list_over_a_limit_or_empty_is_refused() {
        let make = |items: &[SharedFinding]| findings_payload("x", items, true, 0).map(|_| ());
        assert!(make(&[]).is_ok());
        let mut items = vec![item("a"); MAX_ITEMS];
        assert_eq!(make(&items), Ok(()));
        for item in items.iter_mut().take(MAX_PICTURES) {
            item.picture = Some(picture());
        }
        assert_eq!(make(&items), Ok(()));
        items[MAX_PICTURES].picture = Some(picture());
        assert_eq!(make(&items), Err(FindingsError::TooManyPictures));
        assert_eq!(
            make(&vec![item("a"); MAX_ITEMS + 1]),
            Err(FindingsError::TooMany)
        );
        assert_eq!(
            make(&[item(&"a".repeat(MAX_PLAINTEXT))]),
            Err(FindingsError::Crypto(ShareCryptoError::TooLarge))
        );
    }

    #[test]
    fn a_picture_is_sent_again_when_the_bucket_would_drop_it_before_the_link_ends() {
        let day = |n: i64| n * DAY_MS;
        for (now, ends, expected) in [
            (day(20), day(60), PictureAge::Fine),
            (day(20) + 1, day(60), PictureAge::Old),
            (day(29) - 1, day(60), PictureAge::Old),
            (day(29), day(60), PictureAge::LastDay),
            // The link ends before the picture goes: nothing to do.
            (day(29), day(30), PictureAge::Fine),
        ] {
            assert_eq!(picture_age(Some(0), ends, now), expected, "{now} {ends}");
        }
        assert_eq!(picture_age(None, day(1), 0), PictureAge::Old);
    }

    #[test]
    fn the_end_moves_when_less_than_fifteen_days_are_left() {
        assert!(!end_must_move(15 * DAY_MS, 0));
        assert!(end_must_move(15 * DAY_MS - 1, 0));
    }

    #[test]
    fn a_published_finding_takes_a_new_state_and_nothing_else() {
        let mut shown = item("Before");
        shown.picture = Some(picture());
        let now = SharedFinding {
            state: SharedState::Open,
            round: 2,
            note: "No".into(),
            by: String::new(),
            ..item("After")
        };
        let sent = shown.with_state_of(&now);
        assert_eq!((sent.state, sent.round), (SharedState::Open, 2));
        assert_eq!((sent.note.as_str(), sent.by.as_str()), ("No", ""));
        assert_eq!(
            (sent.title.as_str(), &sent.picture),
            ("Before", &shown.picture)
        );
        assert!(!sent.says_the_same(&now));
        // Read back from the database it is the same.
        let text = serde_json::to_string(&sent).unwrap();
        assert_eq!(serde_json::from_str::<SharedFinding>(&text).unwrap(), sent);
    }

    #[test]
    fn a_list_says_which_answer_it_takes_in() {
        let mut one = item("a");
        one.seen = Some("00112233445566778899aabbccddeeff".into());
        let text = serde_json::to_value(&one).unwrap();
        assert_eq!(text["seen"], "00112233445566778899aabbccddeeff");
        assert_eq!(serde_json::to_value(item("a")).unwrap().get("seen"), None);
    }

    #[test]
    fn an_answer_is_read_and_its_name_is_one_visible_line() {
        let parts = parts();
        let plain = parts["answer"]["plaintext"].as_str().unwrap();
        let answer = read_answer(plain.as_bytes()).unwrap();
        assert_eq!(answer.fixed, plain.contains(r#""state":"fixed""#));

        let by = |name: &str| {
            let text = serde_json::json!({"v": 1, "round": 1, "state": "open", "by": name});
            read_answer(text.to_string().as_bytes()).unwrap().by
        };
        assert_eq!(by("  Budi\n\u{202e}Santoso\u{0}  "), "Budi Santoso");
        assert_eq!(by(&"é".repeat(80)).chars().count(), 60);
        assert_eq!(by(" \u{2066} "), "");
        for not_one in [
            r#"{"v":2,"round":1,"state":"fixed","by":""}"#,
            r#"{"v":1,"round":0,"state":"fixed","by":""}"#,
            r#"{"v":1,"round":1,"state":"done","by":""}"#,
            r#"{"v":1,"round":1,"state":"fixed"}"#,
            "[]",
            "",
        ] {
            assert_eq!(read_answer(not_one.as_bytes()), None, "{not_one}");
        }
    }

    #[test]
    fn answers_are_asked_for_every_five_minutes_and_less_often_without_a_connection() {
        let minute = 60_000;
        let now = 1_000 * minute;
        assert_eq!(wait_to_ask(None, now, 0, false), 0);
        assert_eq!(wait_to_ask(Some(now), now, 0, false), 5 * minute);
        assert_eq!(wait_to_ask(Some(now - 5 * minute), now, 0, false), 0);
        for (failures, minutes) in [(1, 10), (2, 20), (3, 40), (4, 60), (99, 60)] {
            assert_eq!(
                wait_to_ask(Some(now), now, failures, false),
                minutes * minute
            );
        }
        // The person looks: at once, but not twice in a moment.
        assert_eq!(wait_to_ask(Some(now - minute), now, 4, true), 0);
        assert_eq!(wait_to_ask(Some(now - 5_000), now, 0, true), 10_000);
        // The clock was set back.
        assert_eq!(wait_to_ask(Some(now + minute), now, 0, false), 0);
    }
}
