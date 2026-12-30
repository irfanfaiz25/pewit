//! What the windows are told about prayer times.

use serde::Serialize;
use ts_rs::TS;

use super::Prayer;
use super::ask::PrayerAsk;
use super::day::PrayerDay;
use super::place::PrayerPlace;
use super::prefs::PrayerPrefs;

/// Why times are not coming in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum PrayerProblem {
    /// No connection, or no answer in time.
    Offline,
    /// The service answered, but not with times.
    Service,
    /// The service sent times that cannot be right. They were not taken.
    Wrong,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NextPrayer {
    pub prayer: Prayer,
    /// The instant it begins, for a countdown that is right in any time zone.
    #[ts(type = "number")]
    pub at: i64,
    pub estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerState {
    pub prefs: PrayerPrefs,
    /// The place the times are of. Null while it is off or none was picked.
    pub place: Option<PrayerPlace>,
    /// The place that takes over as soon as its first months are here.
    pub pending: Option<PrayerPlace>,
    /// Today where the place is, `YYYY-MM-DD`.
    pub date: Option<String>,
    /// Null: nothing is downloaded for today.
    pub today: Option<PrayerDay>,
    pub next: Option<NextPrayer>,
    /// The prayer that is on now, when it is one to ask about (D-177): it can be marked as prayed.
    pub ask: Option<PrayerAsk>,
    /// Whether that one was marked.
    pub prayed: bool,
    /// The first day with questions again, `YYYY-MM-DD`, while they are paused.
    pub paused_until: Option<String>,
    /// The last day with official times, without a gap from today.
    pub stored_until: Option<String>,
    /// When this year was downloaded whole.
    #[ts(type = "number | null")]
    pub updated_at: Option<i64>,
    pub downloading: bool,
    pub problem: Option<PrayerProblem>,
}
