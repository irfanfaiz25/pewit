//! Findings (D-155): something wrong on the screen, with a picture and one sentence. The types and their rules; pure.
//! The design is in `docs/FINDINGS.md`.

pub mod card;
pub mod marks;
pub mod news;
pub mod page;
pub mod state;
pub mod talk;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use self::marks::Mark;
use self::state::FindingState;
use self::talk::Message;

/// Pictures of a finding that is done are kept this long.
pub const KEEP_DONE_PICTURES_MS: i64 = 30 * 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum FindingKind {
    /// Something is wrong.
    #[default]
    Issue,
    /// It could be better.
    Idea,
    /// It needs an answer.
    Question,
}

impl FindingKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Issue => "issue",
            Self::Idea => "idea",
            Self::Question => "question",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        [Self::Issue, Self::Idea, Self::Question]
            .into_iter()
            .find(|kind| kind.as_str() == text)
    }
}

/// The picture of a finding, as the page needs it. The picture itself comes from `findings_picture`.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FindingPicture {
    pub width: u32,
    pub height: u32,
    pub marks: Vec<Mark>,
    /// Which picture this is. It stays the same however it is drawn on; one taken anew has another.
    pub original: String,
    /// Changes whenever the drawn copy does, so the page knows when to ask for it again.
    pub version: String,
    /// The drawn copy on this Mac, for an agent that can read files here. Starts with `~` where it can.
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Finding {
    pub id: String,
    pub space_id: String,
    pub project_id: Option<String>,
    pub kind: FindingKind,
    /// The one sentence. Only a draft may have none.
    pub title: String,
    pub expected: String,
    /// The app that was in front, by name; may be empty.
    pub app: String,
    /// The address of the page, or what the person typed; may be empty (D-160).
    pub address: String,
    /// The title of the page or window; may be empty.
    pub page_title: String,
    /// The macOS version and the size of the display; may be empty.
    pub system: String,
    pub state: FindingState,
    pub round: u32,
    /// It cannot wait (D-175). Says nothing while the finding is done.
    pub urgent: bool,
    pub marked_by: Option<String>,
    #[ts(type = "number | null")]
    pub marked_at: Option<i64>,
    /// Why it was returned the last time; may be empty.
    pub return_note: String,
    /// What developers wrote and the tester replied, the oldest first (D-179).
    pub talk: Vec<Message>,
    /// A developer waits for a reply (`talk::waits`).
    pub waiting: bool,
    pub picture: Option<FindingPicture>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
    #[ts(type = "number | null")]
    pub done_at: Option<i64>,
}

/// What the card saves: the whole form at once.
#[derive(Debug, Clone, PartialEq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FindingInput {
    pub space_id: String,
    pub project_id: Option<String>,
    pub kind: FindingKind,
    pub urgent: bool,
    pub title: String,
    pub expected: String,
    pub address: String,
    pub page_title: String,
    pub system: String,
    pub marks: Vec<Mark>,
    /// The picture the marks were put on (`FindingPicture::original`).
    pub picture: Option<String>,
    /// Keep it as a draft: a title is not needed yet. Only for a finding that is one.
    pub draft: bool,
}

/// A piece of work in a Space, for its findings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Project {
    pub id: String,
    pub space_id: String,
    pub name: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// What makes two project names the same one.
pub fn name_key(name: &str) -> String {
    name.to_lowercase()
}
