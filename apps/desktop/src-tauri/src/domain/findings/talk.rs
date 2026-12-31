//! What developers and the tester write to each other about a finding (D-179). Pure. A message is only ever text: never a
//! link, Markdown or something to do. What a developer wrote comes from a page anybody with the link can open.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::state::{FindingState, SayKind};
use crate::domain::error::{AppError, Field, Reason};

/// The most messages kept of one finding; the oldest go first.
pub const MAX_MESSAGES: u32 = 50;
/// The most characters of a developer's name and of a text.
const MAX_NAME: usize = 60;
pub const MAX_TEXT: usize = 400;

/// Who wrote a message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, rename = "MessageSender")]
pub enum Sender {
    Developer,
    Tester,
}

impl Sender {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Developer => "developer",
            Self::Tester => "tester",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [Self::Developer, Self::Tester]
            .into_iter()
            .find(|sender| sender.as_str() == text)
    }
}

/// What a message is: a developer's text, or the tester's reply to one.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum MessageKind {
    Question,
    /// "This is intended": an opinion, the finding stays open.
    Intended,
    Reply,
}

impl MessageKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Question => "question",
            Self::Intended => "intended",
            Self::Reply => "reply",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [Self::Question, Self::Intended, Self::Reply]
            .into_iter()
            .find(|kind| kind.as_str() == text)
    }
}

impl From<SayKind> for MessageKind {
    fn from(kind: SayKind) -> Self {
        match kind {
            SayKind::Question => Self::Question,
            SayKind::Intended => Self::Intended,
        }
    }
}

/// One message, as it is stored, exported and shown.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, rename = "FindingMessage")]
pub struct Message {
    pub id: String,
    pub from: Sender,
    pub kind: MessageKind,
    /// The name a developer typed: a label, not proof. For a reply the agent that wrote it, or empty when the person did
    /// (D-212).
    pub by: String,
    pub text: String,
    /// The round the finding was in when it arrived.
    pub round: u32,
    #[ts(type = "number")]
    pub at: i64,
}

/// Whether a developer waits for an answer: theirs is the last word, and the finding was neither marked, closed nor
/// returned after it. No state of its own (D-179), so nothing can disagree with it.
pub fn waits(state: FindingState, round: u32, talk: &[Message]) -> bool {
    state == FindingState::Open
        && talk
            .last()
            .is_some_and(|last| last.from == Sender::Developer && last.round == round)
}

/// Whether the tester can reply: there is something to reply to, and the finding is not closed.
pub fn can_reply(state: FindingState, talk: &[Message]) -> bool {
    matches!(state, FindingState::Open | FindingState::Fixed)
        && talk.iter().any(|one| one.from == Sender::Developer)
}

/// What is never shown: control characters, those that turn the text around them, and those nobody sees, in which a stranger
/// could hide words for an AI agent. The page has the same list (`UNSEEN`).
pub fn is_unseen(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{061c}'
                | '\u{200b}'
                | '\u{200e}'
                | '\u{200f}'
                | '\u{202a}'..='\u{202e}'
                | '\u{2060}'..='\u{2064}'
                | '\u{2066}'..='\u{2069}'
                | '\u{feff}'
                | '\u{e0000}'..='\u{e007f}'
        )
}

/// What stays because emoji and some scripts are written with it, but is nothing to read by itself.
fn is_filler(c: char) -> bool {
    c.is_whitespace()
        || matches!(
            c,
            '\u{ad}'
                | '\u{34f}'
                | '\u{115f}'
                | '\u{1160}'
                | '\u{180b}'..='\u{180e}'
                | '\u{200c}'
                | '\u{200d}'
                | '\u{3164}'
                | '\u{fe00}'..='\u{fe0f}'
                | '\u{ffa0}'
        )
}

fn cut(text: &str, most: usize) -> String {
    if text.chars().all(is_filler) {
        return String::new();
    }
    let cut: String = text.trim().chars().take(most).collect();
    cut.trim_end().to_owned()
}

/// A name as one line of visible text: no control characters, and none that turn the text around them.
pub fn clean_name(raw: &str) -> String {
    let visible = raw.replace(is_unseen, " ");
    let line = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    cut(&line, MAX_NAME)
}

/// A text of a few lines: cleaned like a name, but its line breaks stay, with at most one empty line between two others.
pub fn tidy(raw: &str) -> String {
    let raw = raw
        .replace("\r\n", "\n")
        .replace(['\r', '\u{2028}', '\u{2029}'], "\n");
    let mut clean = String::new();
    let mut empty = 0;
    for line in raw.split('\n') {
        let line = line.replace(is_unseen, " ");
        let line = line.trim_end();
        empty = if line.is_empty() { empty + 1 } else { 0 };
        if empty < 2 {
            clean.push_str(line);
            clean.push('\n');
        }
    }
    if clean.chars().all(is_filler) {
        return String::new();
    }
    clean.trim().to_owned()
}

/// A developer's text, cut where it is too long. The page has the same rule (`cleanText`).
pub fn clean_text(raw: &str) -> String {
    cut(&tidy(raw), MAX_TEXT)
}

/// The tester's reply. One that is too long is refused and not cut: the person is here to shorten it.
pub fn reply_text(raw: &str) -> Result<String, AppError> {
    let text = tidy(raw);
    if text.is_empty() {
        return Err(AppError::invalid(Field::Body, Reason::Empty));
    }
    if text.chars().count() > MAX_TEXT {
        return Err(AppError::invalid(Field::Body, Reason::TooLong));
    }
    Ok(text)
}

/// A message of an export, or `None` when it is not one.
pub fn checked(message: Message) -> Option<Message> {
    let fits = match message.from {
        Sender::Developer => message.kind != MessageKind::Reply,
        Sender::Tester => message.kind == MessageKind::Reply,
    };
    let text = clean_text(&message.text);
    (fits
        && !message.id.is_empty()
        && message.id.len() <= 64
        && message.round >= 1
        && !text.is_empty())
    .then(|| Message {
        by: clean_name(&message.by),
        text,
        ..message
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn from(from: Sender, round: u32) -> Message {
        Message {
            id: "a".into(),
            from,
            kind: if from == Sender::Tester {
                MessageKind::Reply
            } else {
                MessageKind::Question
            },
            by: "Budi".into(),
            text: "Which card?".into(),
            round,
            at: 1,
        }
    }

    #[test]
    fn a_developer_waits_only_while_theirs_is_the_last_word_in_this_round() {
        use FindingState::{Done, Draft, Fixed, Open};
        let asked = vec![from(Sender::Developer, 2)];
        let replied = vec![from(Sender::Developer, 2), from(Sender::Tester, 2)];
        let again = [replied.clone(), asked.clone()].concat();
        for (state, round, talk, waiting, reply) in [
            (Open, 2, &asked, true, true),
            (Open, 2, &replied, false, true),
            (Open, 2, &again, true, true),
            (Open, 3, &asked, false, true),
            (Fixed, 2, &asked, false, true),
            (Done, 2, &asked, false, false),
            (Draft, 2, &asked, false, false),
            (Open, 2, &vec![], false, false),
        ] {
            let said = format!("{state:?} {round} {talk:?}");
            assert_eq!(waits(state, round, talk), waiting, "{said}");
            assert_eq!(can_reply(state, talk), reply, "{said}");
        }
    }

    #[test]
    fn a_reply_is_cleaned_but_never_cut() {
        assert_eq!(reply_text(" a\r\n\n\n\nb\u{202e} ").unwrap(), "a\n\nb");
        assert_eq!(
            reply_text(" \n\u{feff}"),
            Err(AppError::invalid(Field::Body, Reason::Empty))
        );
        assert!(reply_text(&"🛠".repeat(MAX_TEXT)).is_ok());
        assert_eq!(
            reply_text(&"🛠".repeat(MAX_TEXT + 1)),
            Err(AppError::invalid(Field::Body, Reason::TooLong))
        );
    }

    #[test]
    fn a_message_of_an_export_is_checked() {
        let good = from(Sender::Developer, 1);
        assert_eq!(checked(good.clone()), Some(good.clone()));
        for bad in [
            Message {
                id: String::new(),
                ..good.clone()
            },
            Message {
                text: " ".into(),
                ..good.clone()
            },
            Message {
                round: 0,
                ..good.clone()
            },
            Message {
                kind: MessageKind::Reply,
                ..good.clone()
            },
            Message {
                from: Sender::Tester,
                ..good.clone()
            },
        ] {
            assert_eq!(checked(bad.clone()), None, "{bad:?}");
        }
    }

    #[test]
    fn the_stored_words_are_read_back() {
        for sender in [Sender::Developer, Sender::Tester] {
            assert_eq!(Sender::parse(sender.as_str()), Some(sender));
        }
        for kind in [
            MessageKind::Question,
            MessageKind::Intended,
            MessageKind::Reply,
        ] {
            assert_eq!(MessageKind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(MessageKind::parse("x"), None);
    }
}
