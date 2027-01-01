//! The data the app is about, as it crosses the IPC boundary.
//!
//! These types are serialized to the UI (camelCase) and exported to TypeScript by `ts-rs`; running
//! `cargo test` rewrites `src/lib/ipc/generated/*.ts`, and CI fails if they changed without being
//! committed. Times are UTC milliseconds; due dates are wall-clock text (`2026-12-17`, `09:00`).

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::error::Entity;

/// One of the eight Space colors from DESIGN.md.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SpaceColor {
    Sage,
    Butter,
    Lilac,
    Peach,
    Sky,
    Rose,
    Teal,
    #[default]
    Stone,
}

impl SpaceColor {
    pub const ALL: [Self; 8] = [
        Self::Sage,
        Self::Butter,
        Self::Lilac,
        Self::Peach,
        Self::Sky,
        Self::Rose,
        Self::Teal,
        Self::Stone,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Sage => "sage",
            Self::Butter => "butter",
            Self::Lilac => "lilac",
            Self::Peach => "peach",
            Self::Sky => "sky",
            Self::Rose => "rose",
            Self::Teal => "teal",
            Self::Stone => "stone",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|color| color.as_str() == value)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Space {
    pub id: String,
    pub name: String,
    pub color: SpaceColor,
    #[ts(type = "number")]
    pub position: i64,
    pub archived: bool,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewSpace {
    pub name: String,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub color: Option<SpaceColor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SpacePatch {
    #[serde(default)]
    #[ts(optional = nullable)]
    pub name: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub color: Option<SpaceColor>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Todo {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub notes: String,
    /// When it was completed; `null` while open.
    #[ts(type = "number | null")]
    pub done_at: Option<i64>,
    /// `YYYY-MM-DD`.
    pub due_date: Option<String>,
    /// `HH:MM`, only together with a due date.
    pub due_time: Option<String>,
    /// Planned for today (the Plan section of a check-in).
    #[serde(default)]
    pub up_next: bool,
    /// Waiting on something (the Blockers section of a check-in).
    #[serde(default)]
    pub blocked: bool,
    /// Marked important (a star); the "Starred" filter and sort use it.
    #[serde(default)]
    pub starred: bool,
    /// The repeat series this todo is one occurrence of, if any.
    #[serde(default)]
    pub series_id: Option<String>,
    #[ts(type = "number")]
    pub position: i64,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewTodo {
    pub space_id: String,
    pub title: String,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub notes: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub due_date: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub due_time: Option<String>,
}

/// A partial update. Absent fields stay as they are. `clearDue` removes the due date and time.
#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoPatch {
    #[serde(default)]
    #[ts(optional = nullable)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub notes: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub due_date: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub due_time: Option<String>,
    #[serde(default)]
    pub clear_due: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TodoView {
    /// Open items due today or earlier.
    Today,
    /// Open items due after today.
    Upcoming,
    /// Everything, in the user's own order.
    All,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoQuery {
    /// One Space, or all of them when absent.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub space_id: Option<String>,
    pub view: TodoView,
    #[serde(default)]
    pub include_done: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoCounts {
    #[ts(type = "number")]
    pub today: i64,
    #[ts(type = "number")]
    pub upcoming: i64,
    /// Open items due before today (the morning offer to move them to today).
    #[ts(type = "number")]
    pub overdue: i64,
    /// Open items.
    #[ts(type = "number")]
    pub open: i64,
    #[ts(type = "number")]
    pub done: i64,
}

/// What a quick-add line means, before it is saved (for a live preview).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ParsedTodo {
    pub title: String,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    /// A reminder would be made at the time (the setting "Remind me at a todo's time"), so the
    /// preview can show the bell on or off.
    pub remind: bool,
    /// "every monday": the days of the week it repeats on (Monday is bit 0), D-072.
    #[ts(optional = nullable)]
    pub repeat_days: Option<u8>,
}

/// One line of a pasted list, as the preview shows it (smart paste, D-067).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PastedLine {
    /// The line without its list marker, as it will be saved (and read again) when added.
    pub text: String,
    /// What quick add makes of it: the title and the due it found.
    pub title: String,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    /// Indented under the line above: a step of that task.
    pub step: bool,
    /// Ticked in the source (`[x]`), so offered but off by default.
    pub done: bool,
}

/// What a paste would become: its lines, or none when it is not a list (one line or less).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PastePreview {
    pub lines: Vec<PastedLine>,
    /// Some lines were left out or cut (more than 100 lines, or a line over 1,000 characters).
    pub truncated: bool,
    /// Whether a task with a time would get a reminder ("Remind me at a todo's time").
    pub remind: bool,
}

/// One task to make from a paste: a quick-add line (its date and time are read again) and the
/// titles of its steps.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewTaskLine {
    pub text: String,
    #[serde(default)]
    pub steps: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Note {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub body: String,
    pub pinned: bool,
    /// The note's paper colour.
    #[serde(default)]
    pub color: NoteColor,
    /// Shown in its own floating window.
    #[serde(default)]
    pub popped: bool,
    /// Only for the person: no agent, link or doc gets it (D-199).
    #[serde(default)]
    pub private: bool,
    /// The ids of its secrets: `{{secret:<id>}}` in the body is one only for these (D-200). Never their values.
    #[serde(default)]
    pub secrets: Vec<String>,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// A note's paper colour: one of the eight note colours of DESIGN.md (the Space colours), or none.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum NoteColor {
    #[default]
    None,
    Sage,
    Butter,
    Lilac,
    Peach,
    Sky,
    Rose,
    Teal,
    Stone,
}

impl NoteColor {
    pub const ALL: [Self; 9] = [
        Self::None,
        Self::Sage,
        Self::Butter,
        Self::Lilac,
        Self::Peach,
        Self::Sky,
        Self::Rose,
        Self::Teal,
        Self::Stone,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Sage => "sage",
            Self::Butter => "butter",
            Self::Lilac => "lilac",
            Self::Peach => "peach",
            Self::Sky => "sky",
            Self::Rose => "rose",
            Self::Teal => "teal",
            Self::Stone => "stone",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|color| color.as_str() == value)
    }
}

/// How far along a todo's checklist is, for the "2/3" on its row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct StepCount {
    pub todo_id: String,
    pub done: u32,
    pub total: u32,
}

/// One step of a todo's checklist.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoStep {
    pub id: String,
    pub todo_id: String,
    pub title: String,
    /// When it was ticked; `null` while open.
    #[ts(type = "number | null")]
    pub done_at: Option<i64>,
    #[ts(type = "number")]
    pub position: i64,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// A todo with all that is edited with it, as it was at one moment: what the open todo shows, and what its Undo brings
/// back (D-198).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoSnapshot {
    pub todo: Todo,
    /// Its repeat series, while it has one.
    pub series: Option<TodoSeries>,
    pub steps: Vec<TodoStep>,
    /// Its open reminder; none for a todo that is done.
    pub reminder: Option<Reminder>,
    #[ts(type = "number")]
    pub taken_at: i64,
}

/// When a weekly or monthly series stops.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum SeriesEnd {
    /// The last date an occurrence may fall on (`YYYY-MM-DD`).
    On(String),
    /// How many occurrences there are in all.
    After(u32),
}

/// The dates of a repeat series. Chosen dates are a finite list; weekly and monthly rules run
/// until their end, or for ever.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "lowercase")]
#[ts(export)]
pub enum SeriesRule {
    /// Chosen dates, `YYYY-MM-DD`, in order.
    Dates { dates: Vec<String> },
    /// Days of the week as a bit mask, Monday is bit 0.
    Weekly {
        days: u8,
        /// The first date the series may fall on (`YYYY-MM-DD`); "after n times" counts from it.
        start: String,
        #[serde(default)]
        end: Option<SeriesEnd>,
    },
    /// Days of the month (1 to 31; a day a month does not have falls on its last day).
    Monthly {
        days: Vec<u8>,
        /// The first date the series may fall on (`YYYY-MM-DD`); "after n times" counts from it.
        start: String,
        #[serde(default)]
        end: Option<SeriesEnd>,
    },
}

impl SeriesRule {
    /// The kind, as stored in `todo_series.rule_kind`.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Dates { .. } => "dates",
            Self::Weekly { .. } => "weekly",
            Self::Monthly { .. } => "monthly",
        }
    }
}

/// One task on a set of dates: only its next open occurrence is a todo in the list (10H).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoSeries {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub notes: String,
    /// `HH:MM` for every occurrence, or none.
    pub due_time: Option<String>,
    pub rule: SeriesRule,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// Where an occurrence stands in its series, for the list's badge: "2 of 3", or a repeat mark when
/// the series has no end (`total` is `None`). `index` is `None` for a date moved off the rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SeriesBadge {
    pub todo_id: String,
    pub series_id: String,
    pub index: Option<u32>,
    pub total: Option<u32>,
}

/// A skipped occurrence and the one made in its place (none when the series is over); both are
/// needed to undo the skip.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SkippedTodo {
    pub skipped: Todo,
    #[ts(optional = nullable)]
    pub next: Option<Todo>,
}

/// The marks of a todo that are switched on and off; `None` leaves one as it is.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct TodoFlags {
    pub up_next: Option<bool>,
    pub blocked: Option<bool>,
    pub starred: Option<bool>,
}

/// How a list of todos is ordered. The sorting itself is done by the UI (it needs the user's
/// locale); Rust only remembers the choice per Space and view.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TodoSort {
    /// The user's own order (drag and drop).
    #[default]
    Manual,
    Starred,
    Alphabetical,
    Due,
    Created,
}

/// Where one todo stood: what undoing a move puts back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TodoPlace {
    pub id: String,
    pub space_id: String,
    #[ts(type = "number")]
    pub position: i64,
}

/// One change to many todos at once (the selection bar, and its undo). A todo it does not apply
/// to (gone meanwhile, or already in that state) is left alone, so a list that is a moment out of
/// date never fails the whole change.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "action", rename_all = "camelCase")]
#[ts(export)]
pub enum TodoBulk {
    SetDone {
        ids: Vec<String>,
        done: bool,
    },
    SetStarred {
        ids: Vec<String>,
        starred: bool,
    },
    Delete {
        ids: Vec<String>,
    },
    Restore {
        ids: Vec<String>,
    },
    /// To the end of another Space, in the order given; steps and reminders follow the todo.
    Move {
        ids: Vec<String>,
        #[serde(rename = "spaceId")]
        space_id: String,
    },
    /// Back to where they stood (the undo of a move).
    Place {
        places: Vec<TodoPlace>,
    },
}

impl TodoBulk {
    /// How many todos the change names.
    pub fn len(&self) -> usize {
        match self {
            Self::SetDone { ids, .. }
            | Self::SetStarred { ids, .. }
            | Self::Delete { ids }
            | Self::Restore { ids }
            | Self::Move { ids, .. } => ids.len(),
            Self::Place { places } => places.len(),
        }
    }
}

/// What a deleted item was, in Settings → Data → Recently deleted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TrashKind {
    Todo,
    Note,
    Doc,
    Finding,
}

/// A deleted item that can still be brought back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TrashItem {
    pub kind: TrashKind,
    pub id: String,
    pub space_id: String,
    /// The title, or for an untitled note its first line; may be empty.
    pub title: String,
    #[ts(type = "number")]
    pub deleted_at: i64,
    /// When it goes for good unless restored.
    #[ts(type = "number")]
    pub purge_at: i64,
}

/// A markdown doc. The text lives in a `.md` file the user can open in any editor; the database
/// only indexes it. `content_hash` is the SHA-256 of the file as Pewit last saw it, and is what a
/// save has to quote to prove nothing else changed the file meanwhile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Doc {
    pub id: String,
    pub space_id: String,
    pub title: String,
    /// Where it is, relative to the docs folder (for example `Work/plan.md`), to show to the user.
    pub path: String,
    pub content_hash: String,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

/// A doc together with its text, as read from the file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct DocContent {
    pub doc: Doc,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewDoc {
    pub space_id: String,
    pub title: String,
    /// Absent: the doc starts with its title as a heading.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub content: Option<String>,
}

/// A note that became a doc: the note as it was (now deleted, and restorable) and the new doc.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PromotedNote {
    pub note: Note,
    pub doc: Doc,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewNote {
    pub space_id: String,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub body: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NotePatch {
    #[serde(default)]
    #[ts(optional = nullable)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub body: Option<String>,
    /// Move the note to another Space.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub space_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SearchKind {
    Todo,
    Note,
    Doc,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SearchHit {
    pub kind: SearchKind,
    pub id: String,
    pub space_id: String,
    pub title: String,
    /// The words around the match. Empty for a private note, which shows only its title.
    pub snippet: String,
    /// A private note (D-199).
    pub private: bool,
}

/// What a reminder is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum TargetKind {
    Todo,
    Note,
    Doc,
}

impl TargetKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Todo => "todo",
            Self::Note => "note",
            Self::Doc => "doc",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "todo" => Some(Self::Todo),
            "note" => Some(Self::Note),
            "doc" => Some(Self::Doc),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReminderTarget {
    pub kind: TargetKind,
    pub id: String,
}

/// How a reminder comes again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum RepeatKind {
    None,
    Daily,
    /// Monday to Friday.
    Weekdays,
    /// On the days in `repeatDays`.
    Weekly,
}

impl RepeatKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Daily => "daily",
            Self::Weekdays => "weekdays",
            Self::Weekly => "weekly",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "none" => Some(Self::None),
            "daily" => Some(Self::Daily),
            "weekdays" => Some(Self::Weekdays),
            "weekly" => Some(Self::Weekly),
            _ => None,
        }
    }
}

/// Where a reminder is in its life.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum ReminderState {
    /// Waiting for its time.
    Scheduled,
    /// It fired and waits for the user to snooze it or mark it done.
    Notified,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct Reminder {
    pub id: String,
    /// `null` for a standalone reminder.
    pub target: Option<ReminderTarget>,
    /// Its own title when standalone, the title of the todo, note or doc when linked.
    pub title: String,
    /// The Space of the target; `null` for a standalone reminder.
    pub space_id: Option<String>,
    /// `YYYY-MM-DD`, local calendar date of the next time it fires.
    pub date: String,
    /// `HH:MM`, local wall clock.
    pub time: String,
    pub repeat: RepeatKind,
    /// Days of the week of a weekly repeat: bit 0 is Monday, bit 6 is Sunday; 0 otherwise.
    pub repeat_days: u8,
    /// When the next notification is due (a snooze counts), in UTC milliseconds.
    #[ts(type = "number")]
    pub due_at: i64,
    pub state: ReminderState,
    #[ts(type = "number")]
    pub created_at: i64,
    #[ts(type = "number")]
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewReminder {
    /// Leave out for a standalone reminder.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub target: Option<ReminderTarget>,
    /// Required for a standalone reminder, ignored for a linked one.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub title: Option<String>,
    pub date: String,
    pub time: String,
    #[serde(default = "RepeatKind::none")]
    pub repeat: RepeatKind,
    #[serde(default)]
    pub repeat_days: u8,
}

impl RepeatKind {
    fn none() -> Self {
        Self::None
    }
}

/// Fields to change; a field left out stays as it is. Changing when it fires or how it repeats
/// cancels a snooze and arms it again.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ReminderPatch {
    #[serde(default)]
    #[ts(optional = nullable)]
    pub title: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub date: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub time: Option<String>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub repeat: Option<RepeatKind>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub repeat_days: Option<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum SnoozePreset {
    TenMinutes,
    OneHour,
    /// Tomorrow at 09:00, local time.
    Tomorrow,
}

/// What a quick-add line means when it starts with "remind me ..." (or "ingatkan ...").
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
#[ts(export)]
pub enum ReminderLine {
    /// An ordinary todo line.
    NotAReminder,
    /// It asks for a reminder but says no day or time.
    NeedsTime,
    Reminder {
        title: String,
        /// `YYYY-MM-DD`.
        date: String,
        /// `HH:MM`.
        time: String,
    },
}

/// A reminder that just fired.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FiredReminder {
    pub reminder: Reminder,
    /// It fired well after its time (the Mac was asleep or Pewit was closed).
    pub late: bool,
}

/// Sent to every window after a change (the `items:changed` event), so lists can refresh.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ItemsChanged {
    pub entity: Entity,
    pub ids: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colors_round_trip_through_their_names() {
        for color in SpaceColor::ALL {
            assert_eq!(SpaceColor::parse(color.as_str()), Some(color));
        }
        assert_eq!(SpaceColor::parse("purple"), None);
        assert_eq!(SpaceColor::parse("Sage"), None, "names are lowercase");
    }

    #[test]
    fn the_ui_sends_camel_case_and_may_leave_fields_out() {
        let patch: TodoPatch =
            serde_json::from_str(r#"{"dueDate":"2026-12-17","clearDue":false}"#).unwrap();
        assert_eq!(patch.due_date.as_deref(), Some("2026-12-17"));
        assert_eq!(patch.title, None);
        let empty: TodoPatch = serde_json::from_str("{}").unwrap();
        assert_eq!(empty, TodoPatch::default());
        let new: NewTodo = serde_json::from_str(r#"{"spaceId":"s","title":"x"}"#).unwrap();
        assert_eq!(new.due_time, None);
    }

    #[test]
    fn what_goes_to_the_ui_is_camel_case() {
        let todo = Todo {
            id: "t".into(),
            space_id: "s".into(),
            title: "x".into(),
            notes: String::new(),
            done_at: None,
            due_date: Some("2026-12-17".into()),
            due_time: None,
            up_next: false,
            blocked: false,
            starred: true,
            series_id: None,
            position: 1024,
            created_at: 1,
            updated_at: 2,
        };
        let json = serde_json::to_value(&todo).unwrap();
        assert_eq!(json["spaceId"], "s");
        assert_eq!(json["starred"], true);
        assert!(json["seriesId"].is_null());
        assert_eq!(json["dueDate"], "2026-12-17");
        assert!(json["doneAt"].is_null());
        assert_eq!(json["createdAt"], 1);
    }

    #[test]
    fn unknown_fields_in_a_request_are_ignored_but_wrong_types_are_refused() {
        assert!(serde_json::from_str::<NewSpace>(r#"{"name":"A","extra":1}"#).is_ok());
        assert!(serde_json::from_str::<NewSpace>(r#"{"name":5}"#).is_err());
        assert!(serde_json::from_str::<NewSpace>(r#"{"name":"A","color":"purple"}"#).is_err());
    }

    #[test]
    fn records_written_before_beta6_still_read_with_the_new_fields_off() {
        let todo: Todo = serde_json::from_str(
            r#"{"id":"t","spaceId":"s","title":"x","notes":"","doneAt":null,"dueDate":null,"dueTime":null,"position":1,"createdAt":0,"updatedAt":0}"#,
        )
        .unwrap();
        assert!(!todo.starred);
        assert_eq!(todo.series_id, None);
        let note: Note = serde_json::from_str(
            r#"{"id":"n","spaceId":"s","title":"","body":"","pinned":false,"createdAt":0,"updatedAt":0}"#,
        )
        .unwrap();
        assert_eq!(note.color, NoteColor::None);
        assert!(!note.popped);
    }

    #[test]
    fn note_colours_round_trip_through_their_stored_names() {
        for color in NoteColor::ALL {
            assert_eq!(NoteColor::parse(color.as_str()), Some(color));
        }
        assert_eq!(NoteColor::parse("purple"), None);
        assert_eq!(serde_json::to_string(&NoteColor::Sky).unwrap(), r#""sky""#);
    }
}
