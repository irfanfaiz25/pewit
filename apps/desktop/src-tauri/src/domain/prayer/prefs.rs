//! What the person chose about prayer times. Off until wanted.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::{Minute, Prayer, place};

/// The waits offered before a prayer, in minutes; 0 is "at the time".
pub const LEADS: [u8; 5] = [0, 5, 10, 15, 30];

/// How long before the time of a prayer ends it can be asked about, in minutes.
pub const ASK_WAITS: [u8; 3] = [15, 30, 45];

/// The waits offered before imsak, in minutes; 0 is no reminder.
pub const IMSAK_WAITS: [u8; 4] = [0, 10, 30, 60];

/// The hours offered for Isya: every half hour from 20:30 to 03:00.
fn is_isya_hour(minute: Minute) -> bool {
    minute.is_multiple_of(30) && (minute <= 180 || (1230..1440).contains(&minute))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct PrayerPrefs {
    pub enabled: bool,
    /// The city, by its id in the list. Nothing is asked for without one.
    pub place_id: Option<String>,
    /// The prayers that remind.
    pub remind: Vec<Prayer>,
    /// How many minutes before (0, 5, 10, 15 or 30).
    pub lead_minutes: u8,
    /// Also say when it begins. With 0 minutes before that is the only message.
    pub at_time: bool,
    /// Pins on the day line of Home, and its headline when a prayer is near.
    pub on_home: bool,
    /// The last 10 minutes before a prayer in the closed notch.
    pub in_notch: bool,
    /// The prayers to ask about before their time ends (D-177).
    pub ask: Vec<Prayer>,
    /// How many minutes before that (15, 30 or 45).
    pub ask_minutes: u8,
    /// Isya is asked about before this hour, in minutes from midnight. The person sets it.
    pub isya_until: Minute,
    /// The prayers to name when a meeting falls over them (D-178). Only while the calendar is on.
    pub meetings: Vec<Prayer>,
    /// Dzuhur is called Jumat on Fridays (D-213).
    pub jumat: bool,
    /// Ask when Ramadan begins, and count down to imsak and Maghrib in it (D-205).
    pub ramadan: bool,
    /// How many minutes before imsak to say so (10, 30 or 60); 0 is not at all.
    pub imsak_minutes: u8,
    /// Say when it is time to break the fast.
    pub iftar: bool,
}

impl Default for PrayerPrefs {
    fn default() -> Self {
        Self {
            enabled: false,
            place_id: None,
            remind: Vec::new(),
            lead_minutes: 10,
            at_time: false,
            on_home: true,
            in_notch: true,
            ask: Vec::new(),
            ask_minutes: 30,
            isya_until: 1320,
            meetings: Vec::new(),
            jumat: true,
            ramadan: true,
            imsak_minutes: 0,
            iftar: false,
        }
    }
}

impl PrayerPrefs {
    /// Reads a stored value; anything broken is the default (off).
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str::<Self>(text).ok())
            .unwrap_or_default()
            .cleaned()
    }

    /// Without what no longer exists: a place that left the list, a prayer twice, a wait that is not offered.
    pub fn cleaned(mut self) -> Self {
        self.place_id = self.place_id.filter(|id| place::find(id).is_some());
        self.remind.sort_unstable();
        self.remind.dedup();
        self.ask.sort_unstable();
        self.ask.dedup();
        self.meetings.sort_unstable();
        self.meetings.dedup();
        if !ASK_WAITS.contains(&self.ask_minutes) {
            self.ask_minutes = Self::default().ask_minutes;
        }
        if !IMSAK_WAITS.contains(&self.imsak_minutes) {
            self.imsak_minutes = Self::default().imsak_minutes;
        }
        if !is_isya_hour(self.isya_until) {
            self.isya_until = Self::default().isya_until;
        }
        if !LEADS.contains(&self.lead_minutes) {
            self.lead_minutes = Self::default().lead_minutes;
        }
        self
    }

    /// Whether anything about prayers or fasting is said by itself.
    pub fn reminds(&self) -> bool {
        !self.remind.is_empty() || (self.ramadan && (self.imsak_minutes > 0 || self.iftar))
    }

    /// The place to ask for, or none while it is off.
    pub fn wanted(&self) -> Option<&'static place::PrayerPlace> {
        self.place_id
            .as_deref()
            .filter(|_| self.enabled)
            .and_then(place::find)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_is_off_without_a_place_until_chosen() {
        for stored in [
            None,
            Some(""),
            Some("[]"),
            Some("{\"enabled\":7}"),
            Some("{}"),
        ] {
            let prefs = PrayerPrefs::parse(stored);
            assert_eq!(prefs, PrayerPrefs::default(), "{stored:?}");
            assert_eq!(prefs.wanted(), None);
        }
    }

    #[test]
    fn a_choice_comes_back_as_it_was_saved() {
        let prefs = PrayerPrefs {
            enabled: true,
            place_id: Some(place::all()[0].id.clone()),
            remind: vec![Prayer::Subuh, Prayer::Maghrib],
            lead_minutes: 15,
            at_time: true,
            on_home: false,
            in_notch: true,
            ask: vec![Prayer::Ashar, Prayer::Isya],
            ask_minutes: 45,
            isya_until: 30,
            meetings: vec![Prayer::Maghrib],
            jumat: false,
            ramadan: false,
            imsak_minutes: 60,
            iftar: true,
        };
        let text = serde_json::to_string(&prefs).unwrap();
        assert_eq!(PrayerPrefs::parse(Some(&text)), prefs);
        assert_eq!(prefs.wanted(), Some(&place::all()[0]));
        let off = PrayerPrefs {
            enabled: false,
            ..prefs
        };
        assert_eq!(off.wanted(), None);
    }

    #[test]
    fn what_does_not_exist_is_dropped() {
        let prefs = PrayerPrefs::parse(Some(
            r#"{"enabled":true,"placeId":"gone","remind":["isya","subuh","isya"],"leadMinutes":7,
                "ask":["isya","ashar","isya"],"askMinutes":5,"isyaUntil":1000,"meetings":["isya","ashar","isya"],"imsakMinutes":20}"#,
        ));
        assert_eq!(prefs.place_id, None);
        assert_eq!(prefs.remind, [Prayer::Subuh, Prayer::Isya]);
        assert_eq!(prefs.lead_minutes, 10);
        assert_eq!(prefs.ask, [Prayer::Ashar, Prayer::Isya]);
        assert_eq!(prefs.meetings, [Prayer::Ashar, Prayer::Isya]);
        assert_eq!((prefs.ask_minutes, prefs.isya_until), (30, 1320));
        assert_eq!(prefs.imsak_minutes, 0);
        assert!(prefs.jumat && prefs.ramadan && !prefs.iftar, "from beta.24");
        assert!(!prefs.at_time, "saved before there was such a choice");
        assert!(prefs.enabled);
    }
}
