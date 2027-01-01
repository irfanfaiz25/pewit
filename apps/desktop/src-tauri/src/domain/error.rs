//! The one error type that crosses the IPC boundary.
//!
//! It carries a stable code and the field involved, never free text, so the UI can show a
//! translated, friendly message (`errors.*` in the i18n files) and nothing private leaks.

use std::fmt;

use serde::Serialize;
use ts_rs::TS;

use super::secret_seal::SealError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Entity {
    Space,
    Todo,
    Note,
    Doc,
    Reminder,
    /// A check-in or one of its templates.
    Checkin,
    /// A link to a shared doc or note (D-078).
    Share,
    /// An AI agent allowed to read Pewit (D-094).
    Agent,
    /// Something wrong on the screen, noted with a picture (D-155).
    Finding,
    /// A piece of work in a Space, for its findings.
    Project,
    /// A piece of secret text in a note (D-200).
    Secret,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Field {
    Name,
    Title,
    Notes,
    Body,
    Query,
    Due,
    Space,
    Position,
    Repeat,
    /// The notes popped out into windows of their own.
    Popped,
    /// How long a shared link lives.
    Expiry,
    /// An item's shared link.
    Link,
    /// A log folder added to the agent usage reader (D-122).
    Folder,
    /// The island's timer (D-138).
    Timer,
    /// The picture of a finding (D-156).
    Picture,
    /// The recording of a finding (D-204).
    Recording,
    /// What is drawn on that picture.
    Marks,
    /// What a finding is asked to do next (D-155).
    State,
    /// The project of a finding.
    Project,
    /// The city for prayer times (D-168).
    Place,
    /// How long the questions about prayers rest (D-177).
    Pause,
    /// The first and the last day of Ramadan (D-213).
    Ramadan,
    /// A piece of secret text in a note (D-200).
    Secret,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Reason {
    Empty,
    TooLong,
    /// Not a value the field accepts (a bad date, an unknown color).
    Invalid,
    /// The last remaining Space cannot be archived.
    LastOne,
    /// More than the limit (for one, popped notes: `pop::MAX_POPPED`).
    TooMany,
    /// Sharing is turned off in Settings.
    Disabled,
    /// The item already has a live link.
    AlreadyShared,
    /// Another one has this name.
    Taken,
    /// The link's time is over; make a new one.
    Expired,
    /// The note is private: it does not leave Pewit (D-199).
    Private,
    /// It left the Mac, so it cannot be taken back (D-212).
    Sent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "code", rename_all = "snake_case")]
#[ts(export)]
pub enum AppError {
    NotFound {
        entity: Entity,
    },
    Invalid {
        field: Field,
        reason: Reason,
    },
    /// The file changed outside Pewit since it was opened; nothing was overwritten.
    Conflict {
        entity: Entity,
    },
    /// The database failed. Details go to the log, not to the UI.
    Storage,
    /// The share service could not be reached (no internet, or it did not answer in time).
    Offline,
    /// A piece of secret text could not be sealed or opened (D-210). It is kept as it is.
    Secret {
        why: SealError,
    },
    /// The share service answered, but refused or failed (too many requests, down, an unexpected answer).
    Service,
}

impl AppError {
    pub fn invalid(field: Field, reason: Reason) -> Self {
        Self::Invalid { field, reason }
    }

    pub fn not_found(entity: Entity) -> Self {
        Self::NotFound { entity }
    }

    /// Logs the details and returns the opaque storage error.
    pub fn storage(error: impl fmt::Display) -> Self {
        eprintln!("storage error: {error}");
        Self::Storage
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound { entity } => write!(f, "{entity:?} not found"),
            Self::Invalid { field, reason } => write!(f, "invalid {field:?}: {reason:?}"),
            Self::Conflict { entity } => write!(f, "{entity:?} changed elsewhere"),
            Self::Storage => write!(f, "storage error"),
            Self::Offline => write!(f, "share service unreachable"),
            Self::Secret { why } => write!(f, "secret text: {why:?}"),
            Self::Service => write!(f, "share service failed"),
        }
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(error: rusqlite::Error) -> Self {
        Self::storage(error)
    }
}

impl From<SealError> for AppError {
    fn from(why: SealError) -> Self {
        Self::Secret { why }
    }
}
