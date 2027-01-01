//! "Prayed Asr yet?": when to ask before the time of a prayer ends (21J, D-177, D-191). Pure: it is told the times, what was
//! chosen, what was asked and marked, and works out what to ask now and when to look again.
//!
//! It keeps no record: what is remembered is about one day, and goes when the next Subuh begins.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::day::{PrayerDay, wall};
use super::place::PrayerZone;
use super::prefs::PrayerPrefs;
use super::remind::{clock_text, minutes_until};
use super::{Minute, Prayer, TimeName};
use crate::domain::civil::{Date, Shift, format_date, parse_date};

const MINUTE_MS: i64 = 60_000;
/// With less than this left nothing is asked any more.
const LEAST_LEFT_MS: i64 = 5 * MINUTE_MS;
/// Two messages about prayers are never closer than this.
const APART_MS: i64 = 5 * MINUTE_MS;
/// "Later" asks again after this.
const AGAIN_MS: i64 = 10 * MINUTE_MS;
/// Asked once, and twice more after "Later".
const MOST: u8 = 3;
/// An end this close to the one that was asked about is that one: the time was corrected, or the city is one nearby.
const SAME_MS: i64 = 30 * MINUTE_MS;
/// How many days a pause can last.
pub const PAUSE_DAYS: i64 = 15;
/// A city further east can be a day ahead of the one the pause was made in.
const PAUSE_SLACK: i64 = 1;

/// The minute an instant is in. The scheduler wakes a few milliseconds late, which must not cost a question at a limit.
fn minute_of(ms: i64) -> i64 {
    ms - ms.rem_euclid(MINUTE_MS)
}

/// What ends the time of a prayer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum AskEnd {
    /// Sunrise ends Subuh.
    Terbit,
    Ashar,
    Maghrib,
    Isya,
    /// Isya: the hour the person set. Pewit does not say when its time is over.
    Hour,
}

/// The time of one prayer: from its beginning until Pewit has nothing more to ask about it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Window {
    pub prayer: Prayer,
    pub name: TimeName,
    /// The day it began, where the city is. After midnight Isya is still yesterday's.
    pub date: Date,
    pub begins: i64,
    pub ends: i64,
    pub end: AskEnd,
    /// The end on the clock of the city, to say it.
    pub minute: Minute,
    pub estimate: bool,
}

/// The five prayers of a day with their ends. One without any time left between is not there.
pub fn windows(
    date: Date,
    day: PrayerDay,
    zone: PrayerZone,
    isya_until: Minute,
    jumat: bool,
) -> impl Iterator<Item = Window> {
    let times = day.times;
    // An hour before noon is after midnight.
    let hour = if isya_until < 720 {
        isya_until + 1440
    } else {
        isya_until
    };
    [
        (Prayer::Subuh, times.subuh, AskEnd::Terbit, times.terbit),
        (Prayer::Dzuhur, times.dzuhur, AskEnd::Ashar, times.ashar),
        (Prayer::Ashar, times.ashar, AskEnd::Maghrib, times.maghrib),
        (Prayer::Maghrib, times.maghrib, AskEnd::Isya, times.isya),
        (Prayer::Isya, times.isya, AskEnd::Hour, hour),
    ]
    .into_iter()
    .map(move |(prayer, from, end, until)| Window {
        prayer,
        name: TimeName::of(prayer, date, jumat),
        date,
        begins: zone.instant_of(wall(date, from)),
        ends: zone.instant_of(wall(date, until)),
        end,
        minute: until % 1440,
        estimate: day.estimate,
    })
    .filter(|window| window.begins < window.ends)
}

/// The day that began with the last Subuh: before it, it is still yesterday.
pub fn prayer_day(today: Date, windows: &[Window], now_ms: i64) -> Date {
    let begun = windows.iter().any(|window| {
        window.prayer == Prayer::Subuh && window.date == today && window.begins <= now_ms
    });
    if begun { today } else { today.plus_days(-1) }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Entry {
    prayer: Prayer,
    /// `YYYY-MM-DD`: a person who flew has prayed the same Ashar.
    day: String,
    #[serde(default)]
    done: bool,
    /// How often it was asked about the end below.
    #[serde(default)]
    said: u8,
    #[serde(default)]
    ends: i64,
    /// "Later": when to ask again.
    #[serde(default)]
    again: Option<i64>,
}

/// What was asked and marked since the last Subuh. Kept in the settings, so a restart does not ask again.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Asked(Vec<Entry>);

impl Asked {
    /// Reads a stored value; anything broken is nothing asked.
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    fn find(&self, window: &Window) -> Option<&Entry> {
        let day = format_date(window.date);
        self.0
            .iter()
            .find(|entry| entry.prayer == window.prayer && entry.day == day)
    }

    /// The entry to change. What was asked about another end (the city is another one) does not count for this one.
    fn entry(&mut self, window: &Window) -> &mut Entry {
        let day = format_date(window.date);
        let at = self
            .0
            .iter()
            .position(|entry| entry.prayer == window.prayer && entry.day == day)
            .unwrap_or_else(|| {
                self.0.push(Entry {
                    prayer: window.prayer,
                    day,
                    done: false,
                    said: 0,
                    ends: window.ends,
                    again: None,
                });
                self.0.len() - 1
            });
        let entry = &mut self.0[at];
        if !same_end(entry, window) {
            entry.said = 0;
            entry.again = None;
        }
        entry.ends = window.ends;
        entry
    }

    pub fn is_done(&self, window: &Window) -> bool {
        self.find(window).is_some_and(|entry| entry.done)
    }

    /// Marks it as prayed, or takes that back.
    pub fn mark(&mut self, window: &Window, done: bool) {
        self.entry(window).done = done;
    }

    /// Remembers that it was asked.
    pub fn told(&mut self, window: &Window) {
        let entry = self.entry(window);
        entry.said = entry.said.saturating_add(1);
        entry.again = None;
    }

    /// "Later". Says whether it will ask again.
    pub fn later(&mut self, window: &Window, now_ms: i64) -> bool {
        // On the minute, and a slow click does not cost the question that was promised.
        let at = (minute_of(now_ms) + AGAIN_MS).min(window.ends - LEAST_LEFT_MS);
        let (said, _) = self.count(window);
        if self.is_done(window) || said == 0 || said >= MOST || at - now_ms < APART_MS {
            return false;
        }
        self.entry(window).again = Some(at);
        true
    }

    /// How often it was asked about this end, and when to ask again.
    fn count(&self, window: &Window) -> (u8, Option<i64>) {
        self.find(window)
            .filter(|entry| same_end(entry, window))
            .map_or((0, None), |entry| (entry.said, entry.again))
    }

    /// Whether something in it is about another day than this one or, for a person who flew west, the next.
    pub fn is_stale(&self, day: Date) -> bool {
        self.0.iter().any(|entry| !is_kept(entry, day))
    }

    pub fn forget(&mut self, day: Date) {
        self.0.retain(|entry| is_kept(entry, day));
    }
}

fn same_end(entry: &Entry, window: &Window) -> bool {
    entry.ends.abs_diff(window.ends) < SAME_MS.unsigned_abs()
}

fn is_kept(entry: &Entry, day: Date) -> bool {
    parse_date(&entry.day).is_some_and(|at| (day..=day.plus_days(1)).contains(&at))
}

/// The first day with questions again. A pause that is over, or longer than one can be (a clock that was years ahead), is none.
pub fn pause_of(stored: Option<&str>, day: Date) -> Option<Date> {
    stored
        .and_then(parse_date)
        .filter(|until| *until > day && *until <= day.plus_days(PAUSE_DAYS + 1 + PAUSE_SLACK))
}

/// Whether a pause until this day can be chosen today.
pub fn can_pause(until: Date, today: Date) -> bool {
    until > today && until <= today.plus_days(PAUSE_DAYS)
}

/// A question, and what its message needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Question {
    pub window: Window,
    /// Whole minutes that are left, rounded up.
    pub minutes: i64,
    /// Whether "Later" would ask again.
    pub later: bool,
}

/// All that decides when to ask.
#[derive(Debug)]
pub struct Rules<'a> {
    pub prefs: &'a PrayerPrefs,
    /// The first day with questions again.
    pub paused_until: Option<Date>,
    /// When the reminders about prayers come.
    pub reminders: &'a [i64],
    /// When the last reminder went out.
    pub last_reminder: Option<i64>,
    pub asked: &'a Asked,
}

impl Rules<'_> {
    /// Whether this prayer is one to ask about.
    fn asks(&self, window: &Window) -> bool {
        self.prefs.ask.contains(&window.prayer)
            && self.paused_until.is_none_or(|until| window.date >= until)
    }

    /// When it is asked first: the chosen minutes before the end, or a little earlier when a reminder comes then.
    fn opens(&self, window: &Window) -> i64 {
        let from = window.ends - i64::from(self.prefs.ask_minutes) * MINUTE_MS;
        let from = self
            .reminders
            .iter()
            .find(|at| at.abs_diff(from) < APART_MS.unsigned_abs())
            .map_or(from, |at| at - APART_MS);
        from.max(window.begins + APART_MS)
    }

    /// The end of the quiet around a reminder, when it is now.
    fn quiet_until(&self, now_ms: i64) -> Option<i64> {
        let now = minute_of(now_ms);
        let after = self
            .last_reminder
            .map(minute_of)
            .filter(|at| (0..APART_MS).contains(&(now - at)));
        let before = self
            .reminders
            .iter()
            .copied()
            .filter(|at| (1..APART_MS).contains(&(at - now)))
            .max();
        before.or(after).map(|at| at + APART_MS)
    }

    /// When it wants to be asked next, if it does.
    fn wanted_at(&self, window: &Window) -> Option<i64> {
        if !self.asks(window) || self.asked.is_done(window) {
            return None;
        }
        let (said, again) = self.asked.count(window);
        let at = if said == 0 {
            self.opens(window)
        } else {
            again?
        };
        (at <= window.ends - LEAST_LEFT_MS).then_some(at)
    }

    fn can_ask_again(&self, window: &Window, now_ms: i64) -> bool {
        let at = minute_of(now_ms) + AGAIN_MS;
        let (said, _) = self.asked.count(window);
        said + 1 < MOST
            && at <= window.ends - LEAST_LEFT_MS
            && !self
                .reminders
                .iter()
                .any(|one| one.abs_diff(at) < APART_MS.unsigned_abs())
    }

    /// The prayer that is on now, if it is one to ask about: it can be marked. Two are never on at once.
    pub fn on(&self, windows: &[Window], now_ms: i64) -> Option<Window> {
        windows
            .iter()
            .copied()
            .find(|window| (window.begins..window.ends).contains(&now_ms) && self.asks(window))
    }

    /// The question that waits for an answer: from when it is asked until it is answered or over.
    pub fn open(&self, windows: &[Window], now_ms: i64) -> Option<Window> {
        self.on(windows, now_ms).filter(|window| {
            !self.asked.is_done(window)
                && (now_ms >= self.opens(window) || self.asked.count(window).0 > 0)
        })
    }

    /// What to ask now.
    pub fn due(&self, windows: &[Window], now_ms: i64) -> Option<Question> {
        let window = self.on(windows, now_ms)?;
        let due = self.wanted_at(&window)? <= now_ms
            && minute_of(now_ms) <= window.ends - LEAST_LEFT_MS
            && self.quiet_until(now_ms).is_none();
        due.then(|| Question {
            window,
            minutes: minutes_until(window.ends, now_ms),
            later: self.can_ask_again(&window, now_ms),
        })
    }

    /// When there may be something to ask next, or something to forget.
    pub fn next_look(&self, windows: &[Window], now_ms: i64) -> Option<i64> {
        let asks = windows.iter().filter_map(|window| {
            let at = self.wanted_at(window)?;
            if at > now_ms {
                return Some(at);
            }
            self.quiet_until(now_ms)
                .filter(|quiet| *quiet <= window.ends - LEAST_LEFT_MS)
        });
        let kept = !self.asked.is_empty() || self.paused_until.is_some();
        let forgets = windows
            .iter()
            .filter(|window| kept && window.prayer == Prayer::Subuh && window.begins > now_ms)
            .map(|window| window.begins);
        asks.chain(forgets).min()
    }
}

/// The prayer a question or a mark is about, for the windows. The page words it, since the minutes that are left change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerAsk {
    pub prayer: Prayer,
    /// What it is called today.
    pub name: TimeName,
    pub end: AskEnd,
    /// The instant its time ends.
    #[ts(type = "number")]
    pub ends_at: i64,
    /// The end on the clock of the city; with the zone when this Mac shows another one.
    pub time: String,
    pub estimate: bool,
}

impl PrayerAsk {
    pub fn of(window: &Window, zone: Option<&str>) -> Self {
        let clock = clock_text(window.minute);
        Self {
            prayer: window.prayer,
            name: window.name,
            end: window.end,
            ends_at: window.ends,
            time: match zone {
                Some(zone) => format!("{clock} {zone}"),
                None => clock,
            },
            estimate: window.estimate,
        }
    }
}

/// The words of a question. `renew.ts` says the same when a message had to wait.
pub fn words(language: &str, ask: &PrayerAsk, minutes: i64) -> (String, String) {
    let indonesian = language.starts_with("id");
    let prayer = ask.name.text(indonesian);
    let title = if indonesian {
        format!("Sudah sholat {prayer}?")
    } else {
        format!("Prayed {prayer} yet?")
    };
    let time = &ask.time;
    let end = match ask.end {
        AskEnd::Terbit if indonesian => Some("Terbit"),
        AskEnd::Terbit => Some("Sunrise"),
        AskEnd::Ashar => Some(TimeName::Ashar.text(indonesian)),
        AskEnd::Maghrib => Some(TimeName::Maghrib.text(indonesian)),
        AskEnd::Isya => Some(TimeName::Isya.text(indonesian)),
        AskEnd::Hour => None,
    };
    let unit = if minutes == 1 { "minute" } else { "minutes" };
    let mut detail = match (end, indonesian) {
        (Some(end), true) => format!("{end} {time}, {minutes} menit lagi"),
        (Some(end), false) => format!("{end} at {time}, in {minutes} {unit}"),
        (None, true) => format!("Sampai {time}, {minutes} menit lagi"),
        (None, false) => format!("Until {time}, {minutes} {unit} left"),
    };
    if ask.estimate {
        detail += if indonesian {
            ", perkiraan"
        } else {
            ", estimate"
        };
    }
    (title, detail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::date;
    use crate::domain::prayer::PrayerTimes;

    /// Subuh 04:16, Terbit 05:36, Dzuhur 11:56, Ashar 15:21, Maghrib 18:14, Isya 19:29: the day of the preview.
    const TIMES: PrayerTimes = PrayerTimes::from_array([246, 256, 336, 364, 716, 921, 1094, 1169]);

    fn today() -> Date {
        date(2026, 12, 31).unwrap()
    }

    /// The instant a clock in the city shows this; more than 24 hours is tomorrow.
    fn at(hour: i64, minute: i64) -> i64 {
        let midnight = wall(today(), 0);
        PrayerZone::Wib.instant_of(midnight) + (hour * 60 + minute) * MINUTE_MS
    }

    fn clock(ms: i64) -> String {
        let minutes = (ms - at(0, 0)).div_euclid(MINUTE_MS);
        format!("{:02}:{:02}", minutes / 60, minutes % 60)
    }

    fn all(prefs: &PrayerPrefs) -> Vec<Window> {
        let day = PrayerDay {
            times: TIMES,
            estimate: false,
        };
        (-1..=1)
            .flat_map(|by| {
                windows(
                    today().plus_days(by),
                    day,
                    PrayerZone::Wib,
                    prefs.isya_until,
                    prefs.jumat,
                )
            })
            .collect()
    }

    fn asking(ask: &[Prayer]) -> PrayerPrefs {
        PrayerPrefs {
            enabled: true,
            ask: ask.to_vec(),
            ..PrayerPrefs::default()
        }
    }

    const EVERY: [Prayer; 5] = [
        Prayer::Subuh,
        Prayer::Dzuhur,
        Prayer::Ashar,
        Prayer::Maghrib,
        Prayer::Isya,
    ];

    /// A day with a false clock.
    #[derive(Clone)]
    struct Day {
        prefs: PrayerPrefs,
        reminders: Vec<i64>,
        paused_until: Option<Date>,
        asked: Asked,
        now: i64,
    }

    impl Day {
        fn new(prefs: PrayerPrefs) -> Self {
            Self {
                prefs,
                reminders: Vec::new(),
                paused_until: None,
                asked: Asked::default(),
                now: at(4, 0),
            }
        }

        fn rules(&self) -> Rules<'_> {
            Rules {
                prefs: &self.prefs,
                paused_until: self.paused_until,
                reminders: &self.reminders,
                last_reminder: self
                    .reminders
                    .iter()
                    .copied()
                    .filter(|one| *one <= self.now)
                    .max(),
                asked: &self.asked,
            }
        }

        fn look(&mut self) -> Option<Question> {
            let question = self.rules().due(&all(&self.prefs), self.now)?;
            self.asked.told(&question.window);
            Some(question)
        }

        /// Follows its own timer until then, as the scheduler does.
        fn run(&mut self, until: i64) -> Vec<(String, Prayer, i64, bool)> {
            let said = self.clone().run_late(until, 0);
            // A timer is never exact, and that changes nothing.
            assert_eq!(self.run_late(until, 40), said);
            said
        }

        fn run_late(&mut self, until: i64, late: i64) -> Vec<(String, Prayer, i64, bool)> {
            let mut said = Vec::new();
            loop {
                if let Some(question) = self.look() {
                    let Question {
                        window,
                        minutes,
                        later,
                    } = question;
                    said.push((clock(self.now), window.prayer, minutes, later));
                    assert_eq!(self.look(), None, "never twice");
                }
                match self.rules().next_look(&all(&self.prefs), self.now) {
                    Some(next) if next <= until => {
                        assert!(next > self.now, "it moves on");
                        self.now = next + late;
                    }
                    _ => {
                        self.now = until;
                        return said;
                    }
                }
            }
        }

        fn window(&self) -> Window {
            self.rules().on(&all(&self.prefs), self.now).unwrap()
        }

        fn mark(&mut self, done: bool) {
            let window = self.window();
            self.asked.mark(&window, done);
        }

        fn later(&mut self) -> bool {
            let window = self.window();
            self.asked.later(&window, self.now)
        }
    }

    fn said(list: &[(&str, Prayer, i64, bool)]) -> Vec<(String, Prayer, i64, bool)> {
        list.iter()
            .map(|(at, prayer, left, later)| ((*at).to_owned(), *prayer, *left, *later))
            .collect()
    }

    #[test]
    fn a_day_asks_once_before_each_end_and_only_what_was_chosen() {
        assert_eq!(Day::new(asking(&[])).run(at(27, 0)), []);
        let expected = said(&[
            ("05:06", Prayer::Subuh, 30, true),
            ("14:51", Prayer::Dzuhur, 30, true),
            ("17:44", Prayer::Ashar, 30, true),
            ("18:59", Prayer::Maghrib, 30, true),
            ("21:30", Prayer::Isya, 30, true),
        ]);
        assert_eq!(Day::new(asking(&EVERY)).run(at(27, 0)), expected);
        let short = PrayerPrefs {
            ask_minutes: 15,
            ..asking(&[Prayer::Ashar])
        };
        assert_eq!(
            Day::new(short).run(at(27, 0)),
            said(&[("17:59", Prayer::Ashar, 15, true)])
        );
    }

    #[test]
    fn done_early_is_never_asked_and_can_be_taken_back() {
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.now = at(15, 21);
        day.mark(true);
        assert_eq!(day.run(at(18, 0)), []);
        assert!(day.rules().open(&all(&day.prefs), day.now).is_none());
        // Taken back before it is asked: it is asked as if nothing had been marked.
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.now = at(15, 30);
        day.mark(true);
        day.mark(false);
        assert_eq!(day.run(at(18, 0)).len(), 1);
        // And after: the question is there again, without another message.
        day.mark(true);
        day.mark(false);
        assert_eq!(day.run(at(18, 10)), []);
        assert!(day.rules().open(&all(&day.prefs), day.now).is_some());
    }

    #[test]
    fn later_asks_twice_more_and_never_in_the_last_five_minutes() {
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        assert_eq!(day.run(at(17, 44)).len(), 1);
        day.now += 20_000;
        assert!(day.later());
        assert_eq!(
            day.run(at(17, 54)),
            said(&[("17:54", Prayer::Ashar, 20, true)])
        );
        assert!(day.later());
        assert_eq!(
            day.run(at(18, 4)),
            said(&[("18:04", Prayer::Ashar, 10, false)]),
            "the third one is the last"
        );
        assert!(!day.later());
        assert_eq!(day.run(at(19, 0)), []);

        let mut day = Day::new(PrayerPrefs {
            ask_minutes: 15,
            ..asking(&[Prayer::Ashar])
        });
        day.run(at(17, 59));
        // A click over a minute after the message still gets what its button promised.
        day.now += 70_000;
        assert!(day.later());
        assert_eq!(
            day.run(at(18, 13)),
            said(&[("18:09", Prayer::Ashar, 5, false)])
        );
        // Nothing was asked: there is no "later".
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.now = at(16, 0);
        assert!(!day.later());
    }

    #[test]
    fn after_a_sleep_it_asks_with_the_minutes_that_are_left_or_not_at_all() {
        for (wakes, expected) in [
            (at(17, 58), said(&[("17:58", Prayer::Ashar, 16, true)])),
            (at(18, 9), said(&[("18:09", Prayer::Ashar, 5, false)])),
            (at(18, 10), vec![]),
            (at(18, 14), vec![]),
        ] {
            let mut day = Day::new(asking(&[Prayer::Ashar]));
            day.now = wakes;
            assert_eq!(day.run(at(18, 30)), expected);
        }
        // Too late for a message, but it still waits on Home until its time is over.
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.now = at(18, 12);
        assert!(day.rules().open(&all(&day.prefs), day.now).is_some());
        day.now = at(18, 14);
        assert!(day.rules().open(&all(&day.prefs), day.now).is_none());
    }

    #[test]
    fn isya_can_end_after_midnight_and_is_still_of_the_day_before() {
        let mut day = Day::new(PrayerPrefs {
            isya_until: 30,
            ..asking(&[Prayer::Isya])
        });
        assert_eq!(
            day.run(at(24, 0)),
            said(&[("24:00", Prayer::Isya, 30, true)])
        );
        assert_eq!(day.window().date, today());
        day.mark(true);
        assert_eq!(day.run(at(25, 0)), []);
        // Marked after midnight, and the next evening it is asked again.
        assert_eq!(day.run(at(47, 0)), []);
        day.asked.forget(today().plus_days(1));
        assert!(day.asked.is_empty());
        assert_eq!(
            day.run(at(48, 0)),
            said(&[("48:00", Prayer::Isya, 30, true)])
        );
    }

    #[test]
    fn a_question_keeps_five_minutes_from_a_reminder() {
        // The reminder of Maghrib in the very minute of the question: the question comes before it.
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.reminders = vec![at(17, 44)];
        assert_eq!(day.run(at(18, 0))[0].0, "17:39");
        // Ten minutes before Maghrib: the second question has no place any more.
        let mut day = Day::new(asking(&[Prayer::Ashar]));
        day.reminders = vec![at(18, 4)];
        assert!(day.run(at(17, 44))[0].3);
        assert!(day.later());
        assert!(!day.run(at(17, 54))[0].3, "no later");
        // Awake again right before or after a reminder: it waits for its turn.
        for minute in [0, 4, 6] {
            let mut day = Day::new(asking(&[Prayer::Ashar]));
            day.reminders = vec![at(18, 4)];
            day.now = at(18, minute);
            assert_eq!(
                day.run(at(18, 14)),
                said(&[("18:09", Prayer::Ashar, 5, false)]),
                "18:{minute:02}"
            );
        }
        // A short evening: not before the prayer, nor on top of its own message.
        let mut day = Day::new(PrayerPrefs {
            isya_until: 1185,
            ..asking(&[Prayer::Isya])
        });
        day.reminders = vec![at(19, 29)];
        assert_eq!(
            day.run(at(20, 0)),
            said(&[("19:34", Prayer::Isya, 11, false)])
        );
    }

    #[test]
    fn a_pause_asks_nothing_until_its_day() {
        let mut day = Day::new(PrayerPrefs {
            isya_until: 30,
            ..asking(&EVERY)
        });
        day.paused_until = Some(today().plus_days(1));
        assert_eq!(
            day.run(at(28, 0)),
            [],
            "Isya after midnight is still paused"
        );
        assert!(day.rules().on(&all(&day.prefs), at(12, 0)).is_none());
        assert_eq!(day.run(at(29, 6)).len(), 1);

        let first = |text| pause_of(Some(text), today());
        assert_eq!(first("2027-01-01"), Some(today().plus_days(1)));
        assert_eq!(first("2026-12-31"), None, "over");
        assert_eq!(first("2036-12-31"), None, "made by a clock years ahead");
        assert_eq!(first("soon"), None);
        assert!(can_pause(today().plus_days(PAUSE_DAYS), today()));
        assert!(!can_pause(today().plus_days(PAUSE_DAYS + 1), today()));
        assert!(!can_pause(today(), today()));
    }

    #[test]
    fn a_mark_is_about_the_day_and_a_question_about_its_end() {
        let ashar = |ends| Window {
            prayer: Prayer::Ashar,
            name: TimeName::Ashar,
            date: today(),
            begins: at(15, 21),
            ends,
            end: AskEnd::Maghrib,
            minute: 1094,
            estimate: false,
        };
        let (here, corrected, elsewhere) =
            (ashar(at(18, 14)), ashar(at(18, 17)), ashar(at(16, 14)));
        let mut asked = Asked::default();
        asked.told(&here);
        assert_eq!(asked.count(&corrected).0, 1);
        assert_eq!(asked.count(&elsewhere).0, 0, "two hours apart are two ends");
        asked.mark(&here, true);
        assert!(asked.is_done(&elsewhere), "it was prayed all the same");
    }

    #[test]
    fn what_is_kept_is_about_one_day_and_goes_at_subuh() {
        let mut day = Day::new(asking(&EVERY));
        day.now = at(15, 30);
        day.mark(true);
        let windows = all(&day.prefs);
        let of = |now| prayer_day(today(), &windows, now);
        assert_eq!(of(at(4, 15)), today().plus_days(-1));
        assert_eq!(of(at(4, 16)), today());
        assert!(!day.asked.is_stale(today()));
        assert!(!day.asked.is_stale(today().plus_days(-1)), "flown west");
        assert!(day.asked.is_stale(today().plus_days(1)));
        // It wakes to forget, also with nothing to ask.
        let nothing = PrayerPrefs::default();
        let rules = Rules {
            prefs: &nothing,
            ..day.rules()
        };
        assert_eq!(rules.next_look(&windows, at(20, 0)), Some(at(28, 16)));
        day.asked.forget(today().plus_days(1));
        assert!(day.asked.is_empty());

        for broken in [None, Some(""), Some("{}"), Some("[1]")] {
            assert_eq!(Asked::parse(broken), Asked::default());
        }
    }

    #[test]
    fn the_words_are_in_the_language_of_the_person() {
        let windows = all(&asking(&EVERY));
        let ask = |prayer, zone| {
            let window = windows
                .iter()
                .find(|window| window.prayer == prayer)
                .unwrap();
            PrayerAsk::of(window, zone)
        };
        let ashar = ask(Prayer::Ashar, None);
        assert_eq!(
            words("id-ID", &ashar, 30),
            (
                "Sudah sholat Ashar?".into(),
                "Maghrib 18:14, 30 menit lagi".into()
            )
        );
        assert_eq!(
            words("en", &ashar, 30),
            (
                "Prayed Asr yet?".into(),
                "Maghrib at 18:14, in 30 minutes".into()
            )
        );
        let isya = ask(Prayer::Isya, None);
        assert_eq!(words("id", &isya, 5).1, "Sampai 22:00, 5 menit lagi");
        assert_eq!(words("en", &isya, 1).1, "Until 22:00, 1 minute left");
        let friday = PrayerAsk {
            name: TimeName::Jumat,
            ..ask(Prayer::Dzuhur, None)
        };
        assert_eq!(words("id", &friday, 5).0, "Sudah sholat Jumat?");
        assert_eq!(words("en", &friday, 5).0, "Prayed Jumuah yet?");
        let subuh = PrayerAsk {
            estimate: true,
            ..ask(Prayer::Subuh, Some("WIT"))
        };
        assert_eq!(
            words("id", &subuh, 9).1,
            "Terbit 05:36 WIT, 9 menit lagi, perkiraan"
        );
        assert_eq!(
            words("en", &subuh, 9).1,
            "Sunrise at 05:36 WIT, in 9 minutes, estimate"
        );
    }
}
