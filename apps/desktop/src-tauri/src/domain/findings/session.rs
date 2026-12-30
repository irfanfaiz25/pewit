//! A testing session (21I, D-190): where the next findings go, chosen once. Pure.
//!
//! It is one setting, not a record of work: it keeps no hours and no history. It says until when it is on, so that a
//! session somebody forgot does not take the findings of next week.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

const HOUR_MS: i64 = 60 * 60 * 1000;
/// It ends by itself after this long without a finding.
pub const QUIET_MS: i64 = 4 * HOUR_MS;
/// How long its end is shown when nobody puts it away.
pub const SHOW_END_MS: i64 = 24 * HOUR_MS;
/// An open card keeps it on, but it is not worth writing that down more often than this.
const TOUCH_MS: i64 = 60 * 1000;

/// As stored.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Stored {
    pub space_id: String,
    pub project_id: Option<String>,
    pub started_at: i64,
    /// The last finding, or the last time a card was open.
    pub last_at: i64,
    #[serde(default)]
    pub ended_at: Option<i64>,
}

impl Stored {
    pub fn new(space_id: String, project_id: Option<String>, now: i64) -> Self {
        Self {
            space_id,
            project_id,
            started_at: now,
            last_at: now,
            ended_at: None,
        }
    }

    pub fn is_on(&self) -> bool {
        self.ended_at.is_none()
    }

    /// When it ends if nothing happens.
    pub fn due_at(&self) -> Option<i64> {
        self.is_on().then_some(self.last_at + QUIET_MS)
    }

    /// What has become of it by now. `None`: it is over and forgotten.
    ///
    /// `place_exists`: its Space and its project are still there. It never ends while a card is open.
    pub fn settled(mut self, now: i64, card_open: bool, place_exists: bool) -> Option<Self> {
        if !place_exists {
            return None;
        }
        match self.ended_at {
            Some(ended) => return (now < ended + SHOW_END_MS).then_some(self),
            None if card_open => {
                if now - self.last_at >= TOUCH_MS {
                    self.last_at = now;
                }
            }
            None if now - self.last_at >= QUIET_MS => self.ended_at = Some(now),
            None => {}
        }
        Some(self)
    }
}

/// How many findings a session has where it puts them. One that was moved elsewhere does not count.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Tally {
    /// Without the drafts.
    pub findings: u32,
    /// Those that cannot wait and are not done.
    pub urgent: u32,
    pub drafts: u32,
}

impl Tally {
    pub fn is_empty(self) -> bool {
        self.findings == 0 && self.drafts == 0
    }
}

/// The session as the pages show it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TestingSession {
    pub space_id: String,
    pub space_name: String,
    pub project_id: Option<String>,
    pub project_name: Option<String>,
    #[ts(type = "number")]
    pub started_at: i64,
    /// Set once it is over: the next findings do not go there any more.
    #[ts(type = "number | null")]
    pub ended_at: Option<i64>,
    pub findings: u32,
    pub urgent: u32,
    pub drafts: u32,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> Stored {
        Stored::new("work".into(), Some("checkout".into()), 0)
    }

    #[test]
    fn it_ends_after_four_quiet_hours() {
        let on = session().settled(QUIET_MS - 1, false, true).unwrap();
        assert_eq!(on, session());
        assert_eq!(on.due_at(), Some(QUIET_MS));
        let over = on.settled(QUIET_MS, false, true).unwrap();
        assert_eq!((over.ended_at, over.due_at()), (Some(QUIET_MS), None));
    }

    #[test]
    fn an_open_card_keeps_it_on() {
        let on = session().settled(QUIET_MS * 3, true, true).unwrap();
        assert!(on.is_on());
        assert_eq!(on.due_at(), Some(QUIET_MS * 4), "counted from the card");
        let same = session().settled(TOUCH_MS - 1, true, true).unwrap();
        assert_eq!(same, session(), "nothing to write");
    }

    #[test]
    fn a_card_does_not_bring_back_one_that_is_over() {
        let over = session().settled(QUIET_MS, false, true).unwrap();
        assert_eq!(over.clone().settled(QUIET_MS + 1, true, true), Some(over));
    }

    #[test]
    fn its_end_is_shown_for_a_day() {
        let over = session().settled(QUIET_MS, false, true).unwrap();
        let day_later = QUIET_MS + SHOW_END_MS;
        assert!(over.clone().settled(day_later - 1, false, true).is_some());
        assert_eq!(over.settled(day_later, false, true), None);
    }

    #[test]
    fn it_goes_with_its_place() {
        assert_eq!(session().settled(1, true, false), None);
    }

    #[test]
    fn a_clock_that_was_set_back_does_not_end_it() {
        let on = session().settled(-QUIET_MS * 5, false, true).unwrap();
        assert!(on.is_on());
    }
}
