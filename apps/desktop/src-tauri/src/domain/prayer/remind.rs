//! When to say that a prayer is near or has begun (Phase 20E, D-169). Pure: it is told the instants of the prayers, what was
//! chosen and what was already said, and works out what to say now and when to look again. Never twice, never late.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::day::{PrayerDay, wall};
use super::place::PrayerZone;
use super::prefs::PrayerPrefs;
use super::{Minute, Prayer, PrayerTimes, TimeName};
use crate::domain::civil::Date;

const MINUTE_MS: i64 = 60_000;
/// After a sleep or a start, a prayer that began longer ago than this is not announced any more.
pub const LATE_MS: i64 = 10 * MINUTE_MS;
/// The same prayer this close to one that was announced is that one: its time was corrected, the city changed to one nearby, or
/// the clock was set back.
const SAME_MS: i64 = 30 * MINUTE_MS;
/// How much is remembered: two messages for five prayers and the two of a day of fasting, over two days.
const KEPT: usize = 24;

/// One prayer as an instant.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slot {
    pub prayer: Prayer,
    pub name: TimeName,
    /// On the clock of the place, to say it.
    pub minute: Minute,
    pub at: i64,
    pub estimate: bool,
}

/// Whether it is said that a time has begun.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Begun {
    Said,
    /// Only when the message before it was slept through.
    WhenMissed,
    /// Another message says it in the same minute.
    Elsewhere,
    /// It is only worth knowing before.
    Never,
}

/// A time with messages: which ones, and what they say.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Call {
    pub name: TimeName,
    /// On the clock of the place, to say it.
    pub minute: Minute,
    pub at: i64,
    pub estimate: bool,
    /// How many minutes before it is said; 0 is not at all.
    lead: u8,
    begun: Begun,
}

impl Call {
    fn lead_ms(&self) -> i64 {
        i64::from(self.lead) * MINUTE_MS
    }
}

/// The prayers that remind.
pub fn prayers(slots: &[Slot], prefs: &PrayerPrefs) -> Vec<Call> {
    slots
        .iter()
        .filter(|slot| prefs.remind.contains(&slot.prayer))
        .map(|slot| Call {
            name: slot.name,
            minute: slot.minute,
            at: slot.at,
            estimate: slot.estimate,
            lead: prefs.lead_minutes,
            begun: if prefs.at_time || prefs.lead_minutes == 0 {
                Begun::Said
            } else {
                Begun::WhenMissed
            },
        })
        .collect()
}

/// What a day of fasting adds to the prayers that remind: a while before imsak, and when it is time to break the fast. That
/// message says that it is Maghrib too, so the one about the prayer does not come beside it.
pub fn add_fast(
    calls: &mut Vec<Call>,
    date: Date,
    day: PrayerDay,
    zone: PrayerZone,
    prefs: &PrayerPrefs,
) {
    let call = |name, minute, lead, begun| Call {
        name,
        minute,
        at: zone.instant_of(wall(date, minute)),
        estimate: day.estimate,
        lead,
        begun,
    };
    let PrayerTimes { imsak, maghrib, .. } = day.times;
    if prefs.imsak_minutes > 0 {
        calls.push(call(
            TimeName::Imsak,
            imsak,
            prefs.imsak_minutes,
            Begun::Never,
        ));
    }
    if prefs.iftar {
        let iftar = call(TimeName::Iftar, maghrib, 0, Begun::Said);
        for prayer in calls.iter_mut() {
            if prayer.name == TimeName::Maghrib && prayer.at == iftar.at {
                prayer.begun = Begun::Elsewhere;
            }
        }
        calls.push(iftar);
    }
    calls.sort_by_key(|call| call.at);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Before,
    Begun,
}

/// What a message is about, so the page can say it anew when it was held back for a while.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IslandPrayer {
    pub name: TimeName,
    /// The instant it begins.
    #[ts(type = "number")]
    pub at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Notice {
    pub call: Call,
    pub stage: Stage,
    /// Whole minutes until it begins, rounded up; none left once it has begun.
    pub minutes: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Said {
    /// Dzuhur also when it was called Jumat.
    #[serde(rename = "prayer")]
    name: TimeName,
    stage: Stage,
    at: i64,
    /// When it was said; 0 when it was only passed over.
    #[serde(default)]
    told: i64,
}

/// What was already said, the last few. Kept in the settings, so a restart does not say it again.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Told(Vec<Said>);

impl Told {
    /// Reads a stored value; anything broken is nothing said.
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default()
    }

    fn has(&self, call: &Call, stage: Stage) -> bool {
        self.0.iter().any(|said| {
            said.name == call.name.plain()
                && said.stage == stage
                && said.at.abs_diff(call.at) < SAME_MS.unsigned_abs()
        })
    }

    /// Remembers it, and when it was said: not at all when it is passed over in silence.
    pub fn add(&mut self, notice: &Notice, told: Option<i64>) {
        self.0.push(Said {
            name: notice.call.name.plain(),
            stage: notice.stage,
            at: notice.call.at,
            told: told.unwrap_or_default(),
        });
        let over = self.0.len().saturating_sub(KEPT);
        self.0.drain(..over);
    }

    /// When the last message went out.
    pub fn last(&self) -> Option<i64> {
        self.0
            .iter()
            .map(|said| said.told)
            .filter(|told| *told > 0)
            .max()
    }
}

/// Whole minutes until an instant, rounded up.
pub(super) fn minutes_until(at: i64, now_ms: i64) -> i64 {
    at.saturating_sub(now_ms)
        .max(0)
        .saturating_add(MINUTE_MS - 1)
        / MINUTE_MS
}

fn notice_of(call: &Call, now_ms: i64, told: &Told) -> Option<Notice> {
    // Whatever is said about a time that was already announced is said twice.
    if told.has(call, Stage::Begun) {
        return None;
    }
    let was_near = told.has(call, Stage::Before);
    let left = call.at.saturating_sub(now_ms);
    let stage = if left <= 0 {
        let wanted = match call.begun {
            Begun::Said => true,
            // Slept through the message before it: that it has begun is what there is to say now.
            Begun::WhenMissed => !was_near,
            Begun::Elsewhere | Begun::Never => false,
        };
        (wanted && left >= -LATE_MS).then_some(Stage::Begun)
    } else {
        // Within its last minute the other message is about to come: one is enough.
        let doubled = matches!(call.begun, Begun::Said | Begun::Elsewhere) && left <= MINUTE_MS;
        (left <= call.lead_ms() && !was_near && !doubled).then_some(Stage::Before)
    }?;
    Some(Notice {
        call: *call,
        stage,
        minutes: minutes_until(call.at, now_ms),
    })
}

/// What to say now.
pub fn due(calls: &[Call], now_ms: i64, told: &Told) -> Vec<Notice> {
    calls
        .iter()
        .filter_map(|call| notice_of(call, now_ms, told))
        .collect()
}

/// When messages come, said or not: a question about a prayer keeps away from them (`ask.rs`).
pub fn planned(calls: &[Call]) -> Vec<i64> {
    calls
        .iter()
        .flat_map(|call| {
            let before = (call.lead > 0).then(|| call.at.saturating_sub(call.lead_ms()));
            [before, (call.begun == Begun::Said).then_some(call.at)]
        })
        .flatten()
        .collect()
}

/// When there may be something to say next.
pub fn next_look(calls: &[Call], now_ms: i64, told: &Told) -> Option<i64> {
    calls
        .iter()
        .filter(|call| !told.has(call, Stage::Begun))
        .filter_map(|call| {
            let before = call.at.saturating_sub(call.lead_ms());
            if call.lead > 0 && before > now_ms && !told.has(call, Stage::Before) {
                Some(before)
            } else {
                (call.at > now_ms && call.begun == Begun::Said).then_some(call.at)
            }
        })
        .min()
}

/// The prayer that leads Home: from its reminder until it begins.
pub fn near(slots: &[Slot], now_ms: i64, prefs: &PrayerPrefs) -> Option<Slot> {
    slots.iter().copied().find(|slot| {
        let left = slot.at.saturating_sub(now_ms);
        prefs.remind.contains(&slot.prayer)
            && left > 0
            && left <= i64::from(prefs.lead_minutes) * MINUTE_MS
    })
}

/// The words of a message. `zone` is named when this Mac shows another time than the place.
pub fn words(language: &str, notice: &Notice, place: &str, zone: Option<&str>) -> (String, String) {
    let indonesian = language.starts_with("id");
    let Call {
        name,
        minute,
        estimate,
        ..
    } = notice.call;
    let is_iftar = name == TimeName::Iftar;
    let name = name.text(indonesian);
    let title = match (notice.stage, notice.minutes, indonesian) {
        (Stage::Begun, _, true) if is_iftar => "Waktunya buka puasa".to_owned(),
        (Stage::Begun, _, false) if is_iftar => "Time to break the fast".to_owned(),
        (Stage::Begun, _, true) => format!("Waktunya {name}"),
        (Stage::Begun, _, false) => format!("It is time for {name}"),
        (Stage::Before, minutes, true) => format!("{name} {minutes} menit lagi"),
        (Stage::Before, 1, false) => format!("{name} in 1 minute"),
        (Stage::Before, minutes, false) => format!("{name} in {minutes} minutes"),
    };
    let mut detail = clock_text(minute);
    if is_iftar {
        detail = format!("Maghrib {detail}");
    }
    if let Some(zone) = zone {
        detail = format!("{detail} {zone}");
    }
    detail = format!("{detail}, {place}");
    if estimate {
        detail += if indonesian {
            ", perkiraan"
        } else {
            ", estimate"
        };
    }
    (title, detail)
}

/// `HH:MM`.
pub fn clock_text(minute: Minute) -> String {
    format!("{:02}:{:02}", minute / 60, minute % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Ashar at 15:20 and Maghrib at 18:14, on a day that starts at 0.
    const ASHAR: i64 = 920 * MINUTE_MS;
    const MAGHRIB: i64 = 1094 * MINUTE_MS;

    fn slot(prayer: Prayer, at: i64) -> Slot {
        Slot {
            prayer,
            name: TimeName::of(prayer, Date::ZERO, true),
            minute: Minute::try_from(at / MINUTE_MS).unwrap(),
            at,
            estimate: false,
        }
    }

    fn day() -> [Slot; 2] {
        [slot(Prayer::Ashar, ASHAR), slot(Prayer::Maghrib, MAGHRIB)]
    }

    fn prefs(lead_minutes: u8, at_time: bool) -> PrayerPrefs {
        PrayerPrefs {
            enabled: true,
            remind: vec![Prayer::Ashar],
            lead_minutes,
            at_time,
            ..PrayerPrefs::default()
        }
    }

    fn calls(prefs: &PrayerPrefs) -> Vec<Call> {
        prayers(&day(), prefs)
    }

    /// Looks at each of these instants, and says what was said when.
    fn play(looks: &[i64], prefs: &PrayerPrefs) -> Vec<(i64, Stage, i64)> {
        let mut told = Told::default();
        let mut said = Vec::new();
        for now in looks {
            for notice in due(&calls(prefs), *now, &told) {
                told.add(&notice, Some(*now));
                said.push(((*now - ASHAR) / MINUTE_MS, notice.stage, notice.minutes));
            }
        }
        said
    }

    /// Follows its own timer from midnight, as the scheduler does.
    fn follow(prefs: &PrayerPrefs) -> Vec<(i64, Stage, i64)> {
        let mut told = Told::default();
        let mut said = Vec::new();
        let mut now = 0;
        while let Some(next) = next_look(&calls(prefs), now, &told) {
            assert!(next > now, "it moves on");
            now = next;
            let notices = due(&calls(prefs), now, &told);
            assert!(!notices.is_empty(), "it never wakes for nothing");
            for notice in notices {
                told.add(&notice, Some(now));
                said.push(((now - ASHAR) / MINUTE_MS, notice.stage, notice.minutes));
            }
        }
        said
    }

    #[test]
    fn it_says_what_was_chosen_at_its_minute_and_nothing_else() {
        use Stage::{Before, Begun};
        assert_eq!(follow(&prefs(10, false)), [(-10, Before, 10)]);
        assert_eq!(follow(&prefs(30, true)), [(-30, Before, 30), (0, Begun, 0)]);
        assert_eq!(follow(&prefs(0, false)), [(0, Begun, 0)]);
        let nothing = PrayerPrefs {
            remind: Vec::new(),
            ..prefs(10, true)
        };
        assert_eq!(follow(&nothing), []);
        // Looked at every half minute it is the same.
        let ticks: Vec<i64> = (0..2880).map(|tick| tick * 30_000).collect();
        assert_eq!(play(&ticks, &prefs(5, true)), follow(&prefs(5, true)));
    }

    #[test]
    fn after_a_sleep_it_says_what_is_still_true_and_nothing_late() {
        use Stage::{Before, Begun};
        let at = |minutes: i64| ASHAR + minutes * MINUTE_MS;
        // Awake again 4 minutes before: the minutes that are left.
        assert_eq!(play(&[0, at(-4)], &prefs(10, true)), [(-4, Before, 4)]);
        // Slept over the message before it: it has begun, said once, chosen or not.
        assert_eq!(play(&[0, at(3), at(4)], &prefs(10, false)), [(3, Begun, 0)]);
        assert_eq!(play(&[at(10)], &prefs(10, false)), [(10, Begun, 0)]);
        assert_eq!(play(&[at(11)], &prefs(10, true)), []);
        // It was said before the sleep, and the beginning was not wanted.
        assert_eq!(
            play(&[at(-10), at(3)], &prefs(10, false)),
            [(-10, Before, 10)]
        );
    }

    #[test]
    fn two_messages_in_one_minute_are_one() {
        use Stage::{Before, Begun};
        let last = ASHAR - 40_000;
        assert_eq!(play(&[last, ASHAR], &prefs(10, true)), [(0, Begun, 0)]);
        // Only the one before it was wanted: then it is that one.
        assert_eq!(play(&[last, ASHAR], &prefs(10, false)), [(0, Before, 1)]);
        assert_eq!(
            next_look(&calls(&prefs(10, true)), last, &Told::default()),
            Some(ASHAR)
        );
    }

    #[test]
    fn a_clock_set_back_or_a_corrected_time_does_not_say_it_again() {
        let prefs = prefs(10, true);
        let mut told = Told::default();
        for now in [ASHAR - 10 * MINUTE_MS, ASHAR] {
            for notice in due(&calls(&prefs), now, &told) {
                told.add(&notice, Some(now));
            }
        }
        // An hour back, over the same minutes again.
        for minute in -60..=15 {
            assert_eq!(due(&calls(&prefs), ASHAR + minute * MINUTE_MS, &told), []);
        }
        assert_eq!(next_look(&calls(&prefs), 0, &told), None);
        let moved = |by| prayers(&[slot(Prayer::Ashar, ASHAR + by * MINUTE_MS)], &prefs);
        let corrected = moved(3);
        assert_eq!(due(&corrected, corrected[0].at, &told), []);
        // Two hours on is the same prayer somewhere else.
        let elsewhere = moved(120);
        assert_eq!(due(&elsewhere, elsewhere[0].at, &told).len(), 1);
        // And so is tomorrow's.
        let tomorrow = moved(1440);
        assert_eq!(
            next_look(&tomorrow, ASHAR, &told),
            Some(tomorrow[0].at - 10 * MINUTE_MS)
        );
    }

    #[test]
    fn what_was_said_is_remembered_and_does_not_grow() {
        let mut told = Told::default();
        for day in 0..30_i64 {
            told.add(
                &Notice {
                    call: Call {
                        at: day * 1440 * MINUTE_MS,
                        ..calls(&prefs(10, true))[0]
                    },
                    stage: Stage::Begun,
                    minutes: 0,
                },
                None,
            );
        }
        assert_eq!(told.0.len(), KEPT);
        assert_eq!(told.last(), None, "passed over in silence");
        let before = r#"[{"prayer":"ashar","stage":"begun","at":5}]"#;
        assert_eq!(Told::parse(Some(before)).0.len(), 1, "from beta.20");
        let text = serde_json::to_string(&told).unwrap();
        assert_eq!(Told::parse(Some(&text)), told);
        for broken in [None, Some(""), Some("{}"), Some("[1]")] {
            assert_eq!(Told::parse(broken), Told::default());
        }
    }

    #[test]
    fn it_says_when_messages_come() {
        let ten = ASHAR - 10 * MINUTE_MS;
        assert_eq!(planned(&calls(&prefs(10, false))), [ten]);
        assert_eq!(planned(&calls(&prefs(10, true))), [ten, ASHAR]);
        assert_eq!(planned(&calls(&prefs(0, false))), [ASHAR]);
    }

    #[test]
    fn a_prayer_leads_home_from_its_reminder_until_it_begins() {
        let near_at = |now, prefs: &PrayerPrefs| near(&day(), now, prefs).map(|slot| slot.prayer);
        let ten = prefs(10, false);
        assert_eq!(near_at(ASHAR - 10 * MINUTE_MS - 1, &ten), None);
        assert_eq!(near_at(ASHAR - 10 * MINUTE_MS, &ten), Some(Prayer::Ashar));
        assert_eq!(near_at(ASHAR - 1, &ten), Some(Prayer::Ashar));
        assert_eq!(near_at(ASHAR, &ten), None);
        assert_eq!(near_at(MAGHRIB - 1, &ten), None, "not one that reminds");
        assert_eq!(near_at(ASHAR - 1, &prefs(0, true)), None);
    }

    #[test]
    fn the_words_are_in_the_language_of_the_person() {
        let notice = |stage, minutes, estimate| Notice {
            call: Call {
                estimate,
                ..calls(&prefs(10, true))[0]
            },
            stage,
            minutes,
        };
        let said = |language, notice: &Notice, zone| words(language, notice, "Kota Bandung", zone);
        let near = notice(Stage::Before, 10, false);
        assert_eq!(
            said("id-ID", &near, None),
            ("Ashar 10 menit lagi".into(), "15:20, Kota Bandung".into())
        );
        assert_eq!(said("en", &near, None).0, "Asr in 10 minutes");
        assert_eq!(
            said("en", &notice(Stage::Before, 1, false), None).0,
            "Asr in 1 minute"
        );
        let begun = notice(Stage::Begun, 0, true);
        assert_eq!(
            said("id", &begun, Some("WIB")),
            (
                "Waktunya Ashar".into(),
                "15:20 WIB, Kota Bandung, perkiraan".into()
            )
        );
        assert_eq!(said("en-US", &begun, None).0, "It is time for Asr");
    }

    /// 8 February 2027 in Jakarta, with these messages about fasting, from midnight there.
    fn fasting(prefs: &PrayerPrefs) -> (Vec<Call>, i64) {
        use crate::domain::prayer::day::slots;
        let date = crate::domain::civil::date(2027, 2, 8).unwrap();
        let day = PrayerDay {
            times: PrayerTimes::from_array([262, 272, 345, 374, 727, 923, 1098, 1168]),
            estimate: false,
        };
        let all: Vec<Slot> = slots(date, day, PrayerZone::Wib, true).collect();
        let mut calls = prayers(&all, prefs);
        add_fast(&mut calls, date, day, PrayerZone::Wib, prefs);
        (calls, PrayerZone::Wib.instant_of(wall(date, 0)))
    }

    /// What is said on that day when it is looked at in these minutes.
    fn fast_day(prefs: &PrayerPrefs, looks: impl Iterator<Item = i64>) -> Vec<(i64, String)> {
        let (calls, midnight) = fasting(prefs);
        let mut told = Told::default();
        let mut said = Vec::new();
        for minute in looks {
            for notice in due(&calls, midnight + minute * MINUTE_MS, &told) {
                told.add(&notice, Some(1));
                said.push((minute, words("id", &notice, "Kota Jakarta", None).0));
            }
        }
        said
    }

    #[test]
    fn a_day_of_fasting_says_imsak_before_and_maghrib_once() {
        let prefs = |remind: &[Prayer], imsak_minutes, iftar, at_time| PrayerPrefs {
            remind: remind.to_vec(),
            imsak_minutes,
            iftar,
            at_time,
            ..PrayerPrefs::default()
        };
        let all = |prefs: &PrayerPrefs| fast_day(prefs, 0..1440);
        assert_eq!(all(&prefs(&[], 0, false, false)), []);
        assert_eq!(
            all(&prefs(&[], 30, true, false)),
            [
                (232, "Imsak 30 menit lagi".to_owned()),
                (1098, "Waktunya buka puasa".to_owned())
            ]
        );
        // The prayer is said before, and the moment itself in one message.
        for at_time in [false, true] {
            assert_eq!(
                all(&prefs(&[Prayer::Maghrib], 0, true, at_time)),
                [
                    (1088, "Maghrib 10 menit lagi".to_owned()),
                    (1098, "Waktunya buka puasa".to_owned())
                ]
            );
        }
        let both = prefs(&[Prayer::Maghrib], 60, true, true);
        let at = |looks: &[i64]| fast_day(&both, looks.iter().copied());
        // Slept over imsak: it is over, so nothing. Slept over Maghrib: one message, and none when it is late.
        assert_eq!(at(&[100, 263]), []);
        assert_eq!(at(&[259]), [(259, "Imsak 3 menit lagi".to_owned())]);
        assert_eq!(at(&[1105]), [(1105, "Waktunya buka puasa".to_owned())]);
        assert_eq!(at(&[1097, 1098]).len(), 1);
        assert_eq!(at(&[1109]), []);
        // Its own timer finds the same minutes.
        let (calls, midnight) = fasting(&both);
        let next = |minute| {
            next_look(&calls, midnight + minute * MINUTE_MS, &Told::default())
                .map(|at| (at - midnight) / MINUTE_MS)
        };
        assert_eq!(
            [0, 202, 1088, 1098].map(next),
            [Some(202), Some(1088), Some(1098), None]
        );
    }

    #[test]
    fn the_words_about_fasting_are_in_both_languages() {
        let (calls, midnight) = fasting(&PrayerPrefs {
            imsak_minutes: 10,
            iftar: true,
            ..PrayerPrefs::default()
        });
        let said = |minute, language, zone| {
            let notices = due(&calls, midnight + minute * MINUTE_MS, &Told::default());
            words(language, &notices[0], "Kota Jakarta", zone)
        };
        assert_eq!(
            said(252, "en", None),
            ("Imsak in 10 minutes".into(), "04:22, Kota Jakarta".into())
        );
        assert_eq!(said(261, "en", None).0, "Imsak in 1 minute");
        assert_eq!(
            said(1098, "en", Some("WIB")),
            (
                "Time to break the fast".into(),
                "Maghrib 18:18 WIB, Kota Jakarta".into()
            )
        );
    }

    #[test]
    fn calling_it_jumat_does_not_say_it_again() {
        let friday = crate::domain::civil::date(2027, 2, 12).unwrap();
        let named = |jumat| {
            let slot = Slot {
                name: TimeName::of(Prayer::Dzuhur, friday, jumat),
                ..slot(Prayer::Dzuhur, 727 * MINUTE_MS)
            };
            let prefs = PrayerPrefs {
                remind: vec![Prayer::Dzuhur],
                ..PrayerPrefs::default()
            };
            prayers(&[slot], &prefs)
        };
        let mut told = Told::default();
        let now = 717 * MINUTE_MS;
        let said = due(&named(true), now, &told);
        assert_eq!(words("id", &said[0], "", None).0, "Jumat 10 menit lagi");
        assert_eq!(words("en", &said[0], "", None).0, "Jumuah in 10 minutes");
        told.add(&said[0], Some(now));
        assert_eq!(due(&named(false), now, &told), []);
    }
}
