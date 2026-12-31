//! A meeting that falls over a prayer: which ones do, when to say so, and in which words (21K, D-178, D-192). Pure: it is told
//! the events, the times of the prayers, what was chosen and what was already said. It names both and suggests nothing.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::remind::{Slot, clock_text};
use super::{Prayer, TimeName};
use crate::domain::calendar::RawEvent;
use crate::domain::findings::talk::is_unseen;
use crate::domain::island::one_line;

const MINUTE_MS: i64 = 60_000;
const HOUR_MS: i64 = 60 * MINUTE_MS;
/// It is said this long before the meeting starts.
pub const LEAD_MS: i64 = 10 * MINUTE_MS;
/// Anything longer is a trip, a conference or a day off, which has its own breaks.
const LONGEST_MS: i64 = 4 * HOUR_MS;
/// One event with a start this close to the one that was announced is that one, moved. A repeating one comes back after a day.
const SAME_MS: i64 = 12 * HOUR_MS;
/// How long an announced one is remembered.
const KEPT_MS: i64 = 24 * HOUR_MS;
/// The most that is remembered.
const KEPT: usize = 40;
/// The most of its title a message has room for, so its times are never cut.
const TITLE_MAX: usize = 36;
/// As wide as the first line of a message is.
const LINE_MAX: usize = 40;

/// The event an occurrence belongs to: its id without the start, and without the mark of an occurrence that was changed apart
/// from its series.
fn event_of(raw: &RawEvent) -> &str {
    let id = raw.id.rsplit_once('|').map_or("", |(id, _)| id);
    id.split_once("/RID=").map_or(id, |(series, _)| series)
}

/// The chosen prayers that begin while this event is on. None for whole days, long ones, and those that were cancelled or
/// declined.
pub fn over(event: &RawEvent, slots: &[Slot], chosen: &[Prayer]) -> Vec<Slot> {
    let long = event.end_ms.saturating_sub(event.start_ms) > LONGEST_MS;
    if event.all_day || event.off || long {
        return Vec::new();
    }
    slots
        .iter()
        .copied()
        .filter(|slot| chosen.contains(&slot.prayer))
        .filter(|slot| event.start_ms < slot.at && slot.at < event.end_ms)
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Said {
    /// The id macOS gives it. Neither its title nor when it ends.
    id: String,
    start: i64,
}

/// The meetings that were announced. Kept in the settings, so a restart does not say it again.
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

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    fn has(&self, event: &RawEvent) -> bool {
        let id = event_of(event);
        self.0.iter().any(|said| {
            let apart = said.start.abs_diff(event.start_ms);
            // Without an id only the time tells them apart.
            said.id == id && (apart == 0 || (!id.is_empty() && apart < SAME_MS.unsigned_abs()))
        })
    }

    fn add(&mut self, event: &RawEvent) {
        self.0.push(Said {
            id: event_of(event).to_owned(),
            start: event.start_ms,
        });
        let over = self.0.len().saturating_sub(KEPT);
        self.0.drain(..over);
    }

    /// Forgets the ones of another day. Says whether there were any.
    pub fn forget(&mut self, now_ms: i64) -> bool {
        let before = self.0.len();
        self.0
            .retain(|said| said.start.abs_diff(now_ms) < KEPT_MS.unsigned_abs());
        self.0.len() != before
    }
}

/// A meeting to announce, and the prayers in it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub event: RawEvent,
    pub prayers: Vec<Slot>,
}

/// What to say now, and remembers it. One meeting on two calendars is said once.
pub fn take_due(
    events: &[RawEvent],
    slots: &[Slot],
    chosen: &[Prayer],
    now_ms: i64,
    told: &mut Told,
) -> Vec<Notice> {
    let mut found: Vec<Notice> = Vec::new();
    for event in events {
        let left = event.start_ms.saturating_sub(now_ms);
        if left <= 0 || left > LEAD_MS || told.has(event) {
            continue;
        }
        let prayers = over(event, slots, chosen);
        if prayers.is_empty() {
            continue;
        }
        told.add(event);
        let twice = found.iter().any(|one| {
            one.event.title.trim() == event.title.trim()
                && one.event.start_ms == event.start_ms
                && one.event.end_ms == event.end_ms
        });
        if !twice {
            found.push(Notice {
                event: event.clone(),
                prayers,
            });
        }
    }
    found.sort_by_key(|one| one.event.start_ms);
    found
}

/// When there is something to say next, as far as these events tell.
pub fn next_look(
    events: &[RawEvent],
    slots: &[Slot],
    chosen: &[Prayer],
    now_ms: i64,
    told: &Told,
) -> Option<i64> {
    events
        .iter()
        .filter(|event| event.start_ms > now_ms && !told.has(event))
        .filter(|event| !over(event, slots, chosen).is_empty())
        .map(|event| event.start_ms.saturating_sub(LEAD_MS))
        .min()
}

/// A prayer in a meeting, for Home.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct MeetingPrayer {
    pub name: TimeName,
    /// On the clock of the city; with the zone when this Mac shows another one.
    pub time: String,
}

impl MeetingPrayer {
    pub fn of(slot: &Slot, zone: Option<&str>) -> Self {
        let clock = clock_text(slot.minute);
        Self {
            name: slot.name,
            time: zone.map_or_else(|| clock.clone(), |zone| format!("{clock} {zone}")),
        }
    }
}

/// The meeting a message is about, so a page that held it back can tell whether it is still true.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IslandMeeting {
    /// As in `CalendarEvent`.
    pub id: String,
    #[ts(type = "number")]
    pub starts_at: i64,
    /// When the last prayer it names begins: a meeting that ends before that was made shorter.
    #[ts(type = "number")]
    pub last_at: i64,
}

/// The words of a message. `from` and `to` are on the clock of this Mac; `zone` is named when the city has another one.
pub fn words(
    language: &str,
    notice: &Notice,
    from: &str,
    to: &str,
    zone: Option<&str>,
) -> (String, String) {
    let indonesian = language.starts_with("id");
    let list = |with_time: bool| {
        let parts: Vec<String> = notice
            .prayers
            .iter()
            .map(|slot| {
                let name = slot.name.text(indonesian);
                if with_time {
                    format!("{name} {}", clock_text(slot.minute))
                } else {
                    name.to_owned()
                }
            })
            .collect();
        parts.join(", ")
    };
    let mut title = list(true);
    if let Some(zone) = zone {
        title = format!("{title} {zone}");
    }
    if notice.prayers.iter().any(|slot| slot.estimate) {
        title += if indonesian {
            " (perkiraan)"
        } else {
            " (estimate)"
        };
    }
    if title.chars().count() > LINE_MAX {
        // Three prayers in one meeting: rather no times than one that is cut.
        title = list(false);
    }
    // Anyone can send an invitation: nothing in its title may turn the line around.
    let shown = notice.event.title.replace(is_unseen, " ");
    let meeting = one_line(&shown, TITLE_MAX);
    let detail = match (meeting.is_empty(), indonesian) {
        (false, true) => format!("Saat {meeting}, {from} sampai {to}"),
        (false, false) => format!("During {meeting}, {from} to {to}"),
        (true, true) => format!("Saat acara tanpa judul, {from} sampai {to}"),
        (true, false) => format!("During an untitled event, {from} to {to}"),
    };
    (title, detail)
}

#[cfg(test)]
mod tests {
    use super::*;

    const MIN: i64 = MINUTE_MS;
    /// Midnight: a minute of the day is a minute of these tests.
    const DAY: i64 = 1_000 * 24 * HOUR_MS;
    const ALL: [Prayer; 5] = [
        Prayer::Subuh,
        Prayer::Dzuhur,
        Prayer::Ashar,
        Prayer::Maghrib,
        Prayer::Isya,
    ];

    fn at(hour: i64, minute: i64) -> i64 {
        DAY + hour * HOUR_MS + minute * MIN
    }

    fn slots() -> Vec<Slot> {
        [
            (Prayer::Subuh, 252),
            (Prayer::Dzuhur, 714),
            (Prayer::Ashar, 920),
            (Prayer::Maghrib, 1094),
            (Prayer::Isya, 1165),
        ]
        .into_iter()
        .map(|(prayer, minute)| Slot {
            prayer,
            name: TimeName::of(prayer, crate::domain::civil::Date::ZERO, false),
            minute,
            at: DAY + i64::from(minute) * MIN,
            estimate: false,
        })
        .collect()
    }

    fn event(id: &str, start: i64, end: i64) -> RawEvent {
        RawEvent {
            id: format!("{id}|{start}"),
            title: "Rapat mingguan".into(),
            start_ms: start,
            end_ms: end,
            all_day: false,
            off: false,
            texts: vec![],
        }
    }

    fn inside(event: &RawEvent, chosen: &[Prayer]) -> Vec<Prayer> {
        over(event, &slots(), chosen)
            .into_iter()
            .map(|slot| slot.prayer)
            .collect()
    }

    /// Looks every minute, with the calendar as it is at that minute, and says when it spoke and about what.
    fn day(calendar: impl Fn(i64) -> Vec<RawEvent>, from: i64, to: i64) -> Vec<(i64, Vec<Prayer>)> {
        let mut told = Told::default();
        let mut said = Vec::new();
        for step in 0..=(to - from) / MIN {
            let now = from + step * MIN;
            for notice in take_due(&calendar(now), &slots(), &ALL, now, &mut told) {
                let prayers = notice.prayers.iter().map(|slot| slot.prayer).collect();
                said.push((now, prayers));
            }
        }
        said
    }

    #[test]
    fn a_prayer_counts_when_it_begins_while_the_meeting_is_on() {
        let maghrib = at(18, 14);
        assert_eq!(
            inside(&event("a", at(17, 30), at(18, 30)), &ALL),
            [Prayer::Maghrib]
        );
        // It ends as the prayer begins, or begins with it: nothing falls in it.
        assert_eq!(inside(&event("a", at(17, 30), maghrib), &ALL), []);
        assert_eq!(inside(&event("a", maghrib, at(18, 45)), &ALL), []);
        assert_eq!(
            inside(&event("a", at(17, 30), at(19, 45)), &ALL),
            [Prayer::Maghrib, Prayer::Isya]
        );
        assert_eq!(
            inside(&event("a", at(17, 30), at(19, 45)), &[Prayer::Isya]),
            [Prayer::Isya],
            "only the chosen ones"
        );
        assert_eq!(inside(&event("a", at(17, 30), at(18, 30)), &[]), []);
    }

    #[test]
    fn whole_days_long_cancelled_and_backward_events_do_not_count() {
        let four = event("a", at(15, 0), at(19, 0));
        assert_eq!(inside(&four, &ALL), [Prayer::Ashar, Prayer::Maghrib]);
        assert_eq!(inside(&event("a", at(15, 0), at(19, 1)), &ALL), []);
        let whole = RawEvent {
            all_day: true,
            ..four.clone()
        };
        assert_eq!(inside(&whole, &ALL), []);
        assert_eq!(inside(&RawEvent { off: true, ..four }, &ALL), []);
        assert_eq!(inside(&event("a", at(18, 30), at(17, 30)), &ALL), []);
    }

    #[test]
    fn it_is_said_once_ten_minutes_before() {
        let meeting = event("a", at(17, 30), at(18, 30));
        let said = day(|_| vec![meeting.clone()], at(12, 0), at(20, 0));
        assert_eq!(said, [(at(17, 20), vec![Prayer::Maghrib])]);
        assert_eq!(
            next_look(
                std::slice::from_ref(&meeting),
                &slots(),
                &ALL,
                at(12, 0),
                &Told::default()
            ),
            Some(at(17, 20))
        );
        // Opened, or put on the calendar, a little later: said then. Not once it has started.
        assert_eq!(
            day(|_| vec![meeting.clone()], at(17, 27), at(20, 0)).len(),
            1
        );
        assert_eq!(day(|_| vec![meeting.clone()], at(17, 30), at(20, 0)), []);
    }

    #[test]
    fn a_moved_meeting_is_said_once_or_not_at_all() {
        let first = event("a", at(17, 30), at(18, 30));
        // Moved before anything was said, off the prayer or further along it.
        for (start, end, expected) in [
            (at(16, 0), at(17, 0), vec![]),
            (at(18, 0), at(18, 30), vec![at(17, 50)]),
            (at(19, 0), at(20, 0), vec![at(18, 50)]),
        ] {
            let moved = event("a", start, end);
            let calendar = |now| vec![if now < at(17, 0) { &first } else { &moved }.clone()];
            let when: Vec<i64> = day(calendar, at(12, 0), at(21, 0))
                .into_iter()
                .map(|(now, _)| now)
                .collect();
            assert_eq!(when, expected);
        }
        // Moved after it was said, by a quarter of an hour or over the next prayer.
        for (start, end) in [(at(17, 45), at(18, 45)), (at(19, 0), at(20, 0))] {
            let moved = event("a", start, end);
            let calendar = |now| vec![if now < at(17, 25) { &first } else { &moved }.clone()];
            assert_eq!(day(calendar, at(12, 0), at(21, 0)).len(), 1);
        }
    }

    #[test]
    fn a_shortened_or_deleted_meeting_is_not_said() {
        let first = event("a", at(17, 30), at(18, 30));
        let short = event("a", at(17, 30), at(18, 10));
        let shortened = |now| vec![if now < at(17, 20) { &first } else { &short }.clone()];
        assert_eq!(day(shortened, at(12, 0), at(21, 0)), []);
        let deleted = |now| {
            if now < at(17, 20) {
                vec![first.clone()]
            } else {
                vec![]
            }
        };
        assert_eq!(day(deleted, at(12, 0), at(21, 0)), []);
        // Made longer until it reaches the prayer: said, since it is news now.
        let longer = |now| vec![if now < at(17, 24) { &short } else { &first }.clone()];
        assert_eq!(
            day(longer, at(12, 0), at(21, 0)),
            [(at(17, 24), vec![Prayer::Maghrib])]
        );
    }

    #[test]
    fn one_meeting_on_two_calendars_is_said_once_and_two_meetings_twice() {
        let mine = event("a", at(17, 30), at(18, 30));
        let same = event("b", at(17, 30), at(18, 30));
        assert_eq!(
            day(|_| vec![mine.clone(), same.clone()], at(12, 0), at(20, 0)).len(),
            1
        );
        let other = RawEvent {
            title: "Lain".into(),
            ..same.clone()
        };
        assert_eq!(
            day(|_| vec![mine.clone(), other.clone()], at(12, 0), at(20, 0)).len(),
            2
        );
    }

    #[test]
    fn an_occurrence_is_told_apart_by_its_day_and_not_by_a_change() {
        let mut told = Told::default();
        told.add(&event("a", at(17, 30), at(18, 30)));
        assert!(told.has(&event("a", at(17, 30), at(18, 30))));
        assert!(
            told.has(&event("a/RID=12", at(18, 0), at(19, 0))),
            "moved apart"
        );
        assert!(!told.has(&event("a", at(17, 30) + 24 * HOUR_MS, at(18, 30))));
        assert!(!told.has(&event("b", at(17, 30), at(18, 30))));
        // macOS gave it no id.
        told.add(&event("", at(9, 0), at(10, 0)));
        assert!(told.has(&event("", at(9, 0), at(10, 0))));
        assert!(!told.has(&event("", at(9, 30), at(10, 0))));
        assert!(!told.forget(at(20, 0)));
        assert!(told.forget(at(17, 29) + 24 * HOUR_MS));
        assert!(!told.is_empty());
        assert!(told.forget(at(17, 31) + 24 * HOUR_MS));
        assert!(told.is_empty());
    }

    #[test]
    fn what_is_kept_is_the_id_and_the_start_and_a_broken_value_is_nothing() {
        let mut told = Told::default();
        told.add(&event("a", at(17, 30), at(18, 30)));
        let text = serde_json::to_string(&told).unwrap();
        assert_eq!(text, format!(r#"[{{"id":"a","start":{}}}]"#, at(17, 30)));
        assert_eq!(Told::parse(Some(&text)), told);
        assert!(Told::parse(Some("{")).is_empty());
        for n in 0..100 {
            told.add(&event(&n.to_string(), at(9, 0), at(10, 0)));
        }
        assert_eq!(told.0.len(), KEPT);
    }

    fn said(
        language: &str,
        event: RawEvent,
        prayers: &[Prayer],
        zone: Option<&str>,
    ) -> (String, String) {
        let prayers = slots()
            .into_iter()
            .filter(|slot| prayers.contains(&slot.prayer))
            .collect();
        words(language, &Notice { event, prayers }, "17:30", "18:30", zone)
    }

    #[test]
    fn it_names_the_prayer_and_the_meeting_and_suggests_nothing() {
        let meeting = event("a", at(17, 30), at(18, 30));
        let pair = |a: &str, b: &str| (a.to_owned(), b.to_owned());
        assert_eq!(
            said("id-ID", meeting.clone(), &[Prayer::Maghrib], None),
            pair("Maghrib 18:14", "Saat Rapat mingguan, 17:30 sampai 18:30")
        );
        assert_eq!(
            said(
                "en",
                meeting.clone(),
                &[Prayer::Maghrib, Prayer::Isya],
                Some("WIB")
            ),
            pair(
                "Maghrib 18:14, Isha 19:25 WIB",
                "During Rapat mingguan, 17:30 to 18:30"
            )
        );
        let many = [Prayer::Ashar, Prayer::Maghrib, Prayer::Isya];
        assert_eq!(
            said("id", meeting.clone(), &many, Some("WITA")).0,
            "Ashar, Maghrib, Isya"
        );
        let untitled = RawEvent {
            title: " ".into(),
            ..meeting
        };
        assert_eq!(
            said("en", untitled, &[Prayer::Maghrib], None).1,
            "During an untitled event, 17:30 to 18:30"
        );
    }

    #[test]
    fn a_long_or_tricky_title_never_costs_the_times() {
        let mut meeting = event("a", at(17, 30), at(18, 30));
        meeting.title = format!("\u{202e}Quarterly\n{}", "x".repeat(200));
        for language in ["id", "en"] {
            let (_, detail) = said(language, meeting.clone(), &[Prayer::Maghrib], None);
            assert!(detail.chars().count() <= 70, "{detail}");
            assert!(detail.ends_with("18:30") && detail.contains("Quarterly x"));
            assert!(!detail.contains('\u{202e}'));
        }
    }
}
