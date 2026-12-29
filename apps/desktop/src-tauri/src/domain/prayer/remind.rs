//! When to say that a prayer is near or has begun (Phase 20E, D-169). Pure: it is told the instants of the prayers, what was
//! chosen and what was already said, and works out what to say now and when to look again. Never twice, never late.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::prefs::PrayerPrefs;
use super::{Minute, Prayer};

const MINUTE_MS: i64 = 60_000;
/// After a sleep or a start, a prayer that began longer ago than this is not announced any more.
pub const LATE_MS: i64 = 10 * MINUTE_MS;
/// The same prayer this close to one that was announced is that one: its time was corrected, the city changed to one nearby, or
/// the clock was set back.
const SAME_MS: i64 = 30 * MINUTE_MS;
/// How much is remembered: two messages for five prayers, over two days.
const KEPT: usize = 20;

/// One prayer as an instant.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Slot {
    pub prayer: Prayer,
    /// On the clock of the place, to say it.
    pub minute: Minute,
    pub at: i64,
    pub estimate: bool,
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
    pub prayer: Prayer,
    /// The instant it begins.
    #[ts(type = "number")]
    pub at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Notice {
    pub slot: Slot,
    pub stage: Stage,
    /// Whole minutes until it begins, rounded up; none left once it has begun.
    pub minutes: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Said {
    prayer: Prayer,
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

    fn has(&self, slot: Slot, stage: Stage) -> bool {
        self.0.iter().any(|said| {
            said.prayer == slot.prayer
                && said.stage == stage
                && said.at.abs_diff(slot.at) < SAME_MS.unsigned_abs()
        })
    }

    /// Remembers it, and when it was said: not at all when it is passed over in silence.
    pub fn add(&mut self, notice: &Notice, told: Option<i64>) {
        self.0.push(Said {
            prayer: notice.slot.prayer,
            stage: notice.stage,
            at: notice.slot.at,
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

fn lead_ms(prefs: &PrayerPrefs) -> i64 {
    i64::from(prefs.lead_minutes) * MINUTE_MS
}

/// Whether the beginning itself is announced.
fn says_begun(prefs: &PrayerPrefs) -> bool {
    prefs.at_time || prefs.lead_minutes == 0
}

/// Whole minutes until an instant, rounded up.
pub(super) fn minutes_until(at: i64, now_ms: i64) -> i64 {
    at.saturating_sub(now_ms)
        .max(0)
        .saturating_add(MINUTE_MS - 1)
        / MINUTE_MS
}

fn notice_of(slot: Slot, now_ms: i64, prefs: &PrayerPrefs, told: &Told) -> Option<Notice> {
    // Whatever is said about a prayer that was already announced is said twice.
    if !prefs.remind.contains(&slot.prayer) || told.has(slot, Stage::Begun) {
        return None;
    }
    let was_near = told.has(slot, Stage::Before);
    let left = slot.at.saturating_sub(now_ms);
    let stage = if left <= 0 {
        // Slept through the message before it: that it has begun is what there is to say now.
        let wanted = says_begun(prefs) || !was_near;
        (wanted && left >= -LATE_MS).then_some(Stage::Begun)
    } else {
        // Within its last minute the other message is about to come: one is enough.
        let doubled = says_begun(prefs) && left <= MINUTE_MS;
        (left <= lead_ms(prefs) && !was_near && !doubled).then_some(Stage::Before)
    }?;
    Some(Notice {
        slot,
        stage,
        minutes: minutes_until(slot.at, now_ms),
    })
}

/// What to say now.
pub fn due(slots: &[Slot], now_ms: i64, prefs: &PrayerPrefs, told: &Told) -> Vec<Notice> {
    slots
        .iter()
        .filter_map(|slot| notice_of(*slot, now_ms, prefs, told))
        .collect()
}

/// When messages come, said or not: a question about a prayer keeps away from them (`ask.rs`).
pub fn planned(slots: &[Slot], prefs: &PrayerPrefs) -> Vec<i64> {
    slots
        .iter()
        .filter(|slot| prefs.remind.contains(&slot.prayer))
        .flat_map(|slot| {
            let before = (prefs.lead_minutes > 0).then(|| slot.at.saturating_sub(lead_ms(prefs)));
            [before, says_begun(prefs).then_some(slot.at)]
        })
        .flatten()
        .collect()
}

/// When there may be something to say next.
pub fn next_look(slots: &[Slot], now_ms: i64, prefs: &PrayerPrefs, told: &Told) -> Option<i64> {
    slots
        .iter()
        .filter(|slot| prefs.remind.contains(&slot.prayer) && !told.has(**slot, Stage::Begun))
        .filter_map(|slot| {
            let before = slot.at.saturating_sub(lead_ms(prefs));
            if before > now_ms && !told.has(*slot, Stage::Before) {
                Some(before)
            } else {
                (slot.at > now_ms && says_begun(prefs)).then_some(slot.at)
            }
        })
        .min()
}

/// The prayer that leads Home: from its reminder until it begins.
pub fn near(slots: &[Slot], now_ms: i64, prefs: &PrayerPrefs) -> Option<Slot> {
    slots.iter().copied().find(|slot| {
        let left = slot.at.saturating_sub(now_ms);
        prefs.remind.contains(&slot.prayer) && left > 0 && left <= lead_ms(prefs)
    })
}

/// What a message calls it.
pub(super) const fn name(prayer: Prayer, indonesian: bool) -> &'static str {
    match (prayer, indonesian) {
        (Prayer::Subuh, true) => "Subuh",
        (Prayer::Subuh, false) => "Fajr",
        (Prayer::Dzuhur, true) => "Dzuhur",
        (Prayer::Dzuhur, false) => "Dhuhr",
        (Prayer::Ashar, true) => "Ashar",
        (Prayer::Ashar, false) => "Asr",
        (Prayer::Maghrib, _) => "Maghrib",
        (Prayer::Isya, true) => "Isya",
        (Prayer::Isya, false) => "Isha",
    }
}

/// The words of a message. `zone` is named when this Mac shows another time than the place.
pub fn words(language: &str, notice: &Notice, place: &str, zone: Option<&str>) -> (String, String) {
    let indonesian = language.starts_with("id");
    let name = name(notice.slot.prayer, indonesian);
    let title = match (notice.stage, notice.minutes, indonesian) {
        (Stage::Begun, _, true) => format!("Waktunya {name}"),
        (Stage::Begun, _, false) => format!("It is time for {name}"),
        (Stage::Before, minutes, true) => format!("{name} {minutes} menit lagi"),
        (Stage::Before, 1, false) => format!("{name} in 1 minute"),
        (Stage::Before, minutes, false) => format!("{name} in {minutes} minutes"),
    };
    let mut detail = clock_text(notice.slot.minute);
    if let Some(zone) = zone {
        detail = format!("{detail} {zone}");
    }
    detail = format!("{detail}, {place}");
    if notice.slot.estimate {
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

    /// Looks at each of these instants, and says what was said when.
    fn play(looks: &[i64], prefs: &PrayerPrefs) -> Vec<(i64, Stage, i64)> {
        let mut told = Told::default();
        let mut said = Vec::new();
        for now in looks {
            for notice in due(&day(), *now, prefs, &told) {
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
        while let Some(next) = next_look(&day(), now, prefs, &told) {
            assert!(next > now, "it moves on");
            now = next;
            let notices = due(&day(), now, prefs, &told);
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
            next_look(&day(), last, &prefs(10, true), &Told::default()),
            Some(ASHAR)
        );
    }

    #[test]
    fn a_clock_set_back_or_a_corrected_time_does_not_say_it_again() {
        let prefs = prefs(10, true);
        let mut told = Told::default();
        for now in [ASHAR - 10 * MINUTE_MS, ASHAR] {
            for notice in due(&day(), now, &prefs, &told) {
                told.add(&notice, Some(now));
            }
        }
        // An hour back, over the same minutes again.
        for minute in -60..=15 {
            assert_eq!(due(&day(), ASHAR + minute * MINUTE_MS, &prefs, &told), []);
        }
        assert_eq!(next_look(&day(), 0, &prefs, &told), None);
        let corrected = [slot(Prayer::Ashar, ASHAR + 3 * MINUTE_MS)];
        assert_eq!(due(&corrected, corrected[0].at, &prefs, &told), []);
        // Two hours on is the same prayer somewhere else.
        let elsewhere = [slot(Prayer::Ashar, ASHAR + 120 * MINUTE_MS)];
        assert_eq!(due(&elsewhere, elsewhere[0].at, &prefs, &told).len(), 1);
        // And so is tomorrow's.
        let tomorrow = [slot(Prayer::Ashar, ASHAR + 1440 * MINUTE_MS)];
        assert_eq!(
            next_look(&tomorrow, ASHAR, &prefs, &told),
            Some(tomorrow[0].at - 10 * MINUTE_MS)
        );
    }

    #[test]
    fn what_was_said_is_remembered_and_does_not_grow() {
        let mut told = Told::default();
        for day in 0..30_i64 {
            told.add(
                &Notice {
                    slot: Slot {
                        at: day * 1440 * MINUTE_MS,
                        ..slot(Prayer::Isya, 0)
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
        assert_eq!(planned(&day(), &prefs(10, false)), [ten]);
        assert_eq!(planned(&day(), &prefs(10, true)), [ten, ASHAR]);
        assert_eq!(planned(&day(), &prefs(0, false)), [ASHAR]);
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
            slot: Slot {
                estimate,
                ..slot(Prayer::Ashar, ASHAR)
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
}
