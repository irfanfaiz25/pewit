//! Business rules that know nothing about AppKit, Tauri or the file system. Pure and unit tested.

pub mod archive;
pub mod backups;
pub mod checkin;
pub mod civil;
pub mod clock;
pub mod dates;
pub mod docmove;
pub mod docpath;
pub mod error;
pub mod island;
pub mod model;
pub mod ordering;
pub mod paste;
pub mod placement;
pub mod pop;
pub mod postpone;
pub mod promote;
pub mod recurrence;
pub mod reminders;
pub mod search;
pub mod series;
pub mod share;
pub mod share_bundle;
pub mod share_crypto;
pub mod validation;
pub mod zone;
