//! Ramadan (22I, D-205, D-213): the days of fasting, what they count down to, and the one question about when they begin. Pure:
//! macOS gives a day, the person says whether it is that one. Without their answer nothing about Ramadan is shown or said.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::TimeName;
use super::day::{PrayerDay, wall};
use super::place::PrayerZone;
use crate::domain::civil::{Date, DateTime, Shift, Weekday, format_date, parse_date};

/// The question comes this many days before the first day of the calendar.
const ASK_BEFORE: i64 = 5;
/// The first day can be chosen from one day before the calendar's to two days after it.
const EARLIER: i64 = 1;
const LATER: i64 = 2;
/// How long after the last day of the calendar the chosen one can still go on, and be changed.
pub const SLACK_DAYS: i64 = 3;
/// A month has 29 or 30 days, whoever decides.
const LENGTHS: [u8; 2] = [29, 30];
/// The question is said between these hours where the city is: a Mac that wakes at midnight does not ask.
const DAY_FROM: i8 = 9;
const DAY_TO: i8 = 21;

/// The days of fasting of one year.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ramadan {
    pub first: Date,
    pub days: u8,
}

impl Ramadan {
    pub fn last(self) -> Date {
        self.first.plus_days(i64::from(self.days) - 1)
    }

    pub fn has(self, date: Date) -> bool {
        (self.first..=self.last()).contains(&date)
    }

    /// The first days a person can choose, when this is what the calendar says.
    pub fn offered(self) -> impl Iterator<Item = Date> {
        (-EARLIER..=LATER).map(move |by| self.first.plus_days(by))
    }

    /// Another first day. The last one stays where the calendar has it, unless the month would be too short or too long.
    pub fn starting(self, first: Date) -> Self {
        Self::until(first, self.last())
    }

    /// From one day to another, as near as a month of 29 or 30 days comes to it.
    fn until(first: Date, last: Date) -> Self {
        let [short, long] = LENGTHS;
        let short = Self { first, days: short };
        if short.last() >= last {
            short
        } else {
            Self { first, days: long }
        }
    }

    /// Whether another one is about the same Ramadan. The next one is 11 months away.
    fn is_same(self, other: Self) -> bool {
        self.offered().any(|first| first == other.first)
    }
}

/// What was asked and answered. Kept in the settings; a new Ramadan takes its place.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    /// The first day of the calendar that was asked about in a message, `YYYY-MM-DD`.
    asked: Option<String>,
    /// The first day the person said, and how many days there are.
    first: Option<String>,
    days: u8,
    /// The last day, when they chose it themselves: another first day does not take it away.
    last: Option<String>,
}

impl Kept {
    /// Reads a stored value; anything broken is nothing asked and nothing answered.
    pub fn parse(stored: Option<&str>) -> Self {
        stored
            .and_then(|text| serde_json::from_str(text).ok())
            .unwrap_or_default()
    }

    /// What the person said, of whatever year.
    pub fn chosen(&self) -> Option<Ramadan> {
        let first = self.first.as_deref().and_then(parse_date)?;
        LENGTHS.contains(&self.days).then_some(Ramadan {
            first,
            days: self.days,
        })
    }

    /// Takes an answer that is possible by the calendar, and says whether it was. Without a length the last day stays the one that
    /// was chosen, or that of the calendar.
    #[must_use]
    pub fn answer(&mut self, calendar: Ramadan, first: &str, days: Option<u8>) -> bool {
        let Some(first) =
            parse_date(first).filter(|first| calendar.offered().any(|one| one == *first))
        else {
            return false;
        };
        if self.answer_about(calendar).is_none() {
            self.last = None;
        }
        let chosen = match days {
            Some(days) if LENGTHS.contains(&days) => {
                let chosen = Ramadan { first, days };
                self.last = Some(format_date(chosen.last()));
                chosen
            }
            Some(_) => return false,
            None => match self.last.as_deref().and_then(parse_date) {
                Some(last) => Ramadan::until(first, last),
                None => calendar.starting(first),
            },
        };
        self.first = Some(format_date(chosen.first));
        self.days = chosen.days;
        true
    }

    pub fn told(&mut self, calendar: Ramadan) {
        self.asked = Some(format_date(calendar.first));
    }

    fn answer_about(&self, calendar: Ramadan) -> Option<Ramadan> {
        self.chosen().filter(|chosen| calendar.is_same(*chosen))
    }

    fn was_told(&self, calendar: Ramadan) -> bool {
        let asked = self.asked.as_deref().and_then(parse_date);
        asked.is_some_and(|first| calendar.first == first)
    }
}

/// Ramadan as the windows see it, from five days before until it is over.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerRamadan {
    /// The person has not said yet when it begins: `first` is what the calendar of macOS says.
    pub open: bool,
    /// The first day of fasting, `YYYY-MM-DD`.
    pub first: String,
    /// How many days: 29 or 30.
    pub days: u8,
    /// The first days there are to choose from.
    pub offered: Vec<String>,
}

/// Whether there is something to ask or to change on this day.
fn is_near(calendar: Ramadan, today: Date) -> bool {
    (calendar.first.plus_days(-ASK_BEFORE)..=calendar.last().plus_days(SLACK_DAYS)).contains(&today)
}

/// Whether the question waits for an answer on this day.
fn is_open(calendar: Ramadan, kept: &Kept, today: Date) -> bool {
    is_near(calendar, today) && today <= calendar.last() && kept.answer_about(calendar).is_none()
}

pub fn view(calendar: Ramadan, kept: &Kept, today: Date) -> Option<PrayerRamadan> {
    let open = is_open(calendar, kept, today);
    let answer = kept.answer_about(calendar);
    if !is_near(calendar, today) || (!open && answer.is_none()) {
        return None;
    }
    let shown = answer.unwrap_or(calendar);
    Some(PrayerRamadan {
        open,
        first: format_date(shown.first),
        days: shown.days,
        offered: calendar.offered().map(format_date).collect(),
    })
}

/// Whether to ask in a message now: once for each Ramadan, by day.
pub fn asks_now(calendar: Ramadan, kept: &Kept, now: DateTime) -> bool {
    is_open(calendar, kept, now.date())
        && !kept.was_told(calendar)
        && (DAY_FROM..DAY_TO).contains(&now.hour())
}

/// When to ask, when that is later today. Any other day is found by looking now and then.
pub fn asks_at(calendar: Ramadan, kept: &Kept, now: DateTime) -> Option<DateTime> {
    let morning = wall(now.date(), u16::from(DAY_FROM.unsigned_abs()) * 60);
    (now < morning && asks_now(calendar, kept, morning)).then_some(morning)
}

/// What a day of fasting counts down to: imsak in the night before it, Maghrib while it lasts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FastGoal {
    /// `imsak` or `iftar`.
    pub name: TimeName,
    #[ts(type = "number")]
    pub at: i64,
    pub estimate: bool,
}

/// The goal now. None on days without fasting, and when the times are not known: they are not guessed.
pub fn goal(
    ramadan: Ramadan,
    now: DateTime,
    today: Option<PrayerDay>,
    tomorrow: Option<PrayerDay>,
    zone: PrayerZone,
) -> Option<FastGoal> {
    let date = now.date();
    let goal = |name, date, minute, day: PrayerDay| FastGoal {
        name,
        at: zone.instant_of(wall(date, minute)),
        estimate: day.estimate,
    };
    let day = today?;
    if ramadan.has(date) {
        if now < wall(date, day.times.imsak) {
            return Some(goal(TimeName::Imsak, date, day.times.imsak, day));
        }
        if now < wall(date, day.times.maghrib) {
            return Some(goal(TimeName::Iftar, date, day.times.maghrib, day));
        }
    }
    // The night belongs to the day after it, and begins at Maghrib.
    let next = date.plus_days(1);
    if !ramadan.has(next) || now < wall(date, day.times.maghrib) {
        return None;
    }
    let day = tomorrow?;
    Some(goal(TimeName::Imsak, next, day.times.imsak, day))
}

const fn weekday(day: Weekday, indonesian: bool) -> &'static str {
    match (day, indonesian) {
        (Weekday::Monday, true) => "Senin",
        (Weekday::Monday, false) => "Monday",
        (Weekday::Tuesday, true) => "Selasa",
        (Weekday::Tuesday, false) => "Tuesday",
        (Weekday::Wednesday, true) => "Rabu",
        (Weekday::Wednesday, false) => "Wednesday",
        (Weekday::Thursday, true) => "Kamis",
        (Weekday::Thursday, false) => "Thursday",
        (Weekday::Friday, true) => "Jumat",
        (Weekday::Friday, false) => "Friday",
        (Weekday::Saturday, true) => "Sabtu",
        (Weekday::Saturday, false) => "Saturday",
        (Weekday::Sunday, true) => "Minggu",
        (Weekday::Sunday, false) => "Sunday",
    }
}

fn month(date: Date, indonesian: bool) -> &'static str {
    const NAMES: [(&str, &str); 12] = [
        ("Januari", "January"),
        ("Februari", "February"),
        ("Maret", "March"),
        ("April", "April"),
        ("Mei", "May"),
        ("Juni", "June"),
        ("Juli", "July"),
        ("Agustus", "August"),
        ("September", "September"),
        ("Oktober", "October"),
        ("November", "November"),
        ("Desember", "December"),
    ];
    let at = usize::from(date.month().unsigned_abs()).saturating_sub(1);
    NAMES
        .get(at)
        .map_or("", |(id, en)| if indonesian { id } else { en })
}

/// The words of the question, true before and after that day. They have little room beside two buttons.
pub fn words(language: &str, first: Date) -> (String, String) {
    let indonesian = language.starts_with("id");
    let day = weekday(first.weekday(), indonesian);
    let title = if indonesian {
        format!("Puasa mulai {day}?")
    } else {
        format!("Fasting {day}?")
    };
    let month = month(first, indonesian);
    let detail = if indonesian {
        format!("Ramadan {} {month}, menurut kalender Mac", first.day())
    } else {
        format!("Ramadan {} {month}, by the Mac's calendar", first.day())
    };
    (title, detail)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{at, date};
    use crate::domain::prayer::testing::times_of;

    /// What macOS says about 2027.
    fn calendar() -> Ramadan {
        Ramadan {
            first: date(2027, 2, 8).unwrap(),
            days: 29,
        }
    }

    fn answered(first: &str, days: Option<u8>) -> Kept {
        let mut kept = Kept::default();
        assert!(kept.answer(calendar(), first, days));
        kept
    }

    #[test]
    fn a_later_start_keeps_the_end_but_never_a_month_that_does_not_exist() {
        let starting = |day| {
            let one = calendar().starting(date(2027, 2, day).unwrap());
            (one.days, format_date(one.last()))
        };
        assert_eq!(starting(7), (30, "2027-03-08".into()));
        assert_eq!(starting(8), (29, "2027-03-08".into()));
        assert_eq!(starting(9), (29, "2027-03-09".into()));
        let long = Ramadan {
            days: 30,
            ..calendar()
        };
        assert_eq!(long.starting(date(2027, 2, 9).unwrap()).days, 29);
        assert_eq!(long.starting(date(2027, 2, 7).unwrap()).days, 30);
    }

    #[test]
    fn only_days_near_the_calendar_and_real_months_are_taken() {
        for first in ["2027-02-06", "2027-02-11", "2028-02-08", "", "soon"] {
            let mut kept = Kept::default();
            assert!(!kept.answer(calendar(), first, None), "{first}");
            assert_eq!(kept, Kept::default());
        }
        for days in [0, 28, 31, 255] {
            let mut kept = answered("2027-02-09", None);
            assert!(!kept.answer(calendar(), "2027-02-08", Some(days)));
            assert_eq!(kept, answered("2027-02-09", None), "nothing changed");
        }
        assert_eq!(
            answered("2027-02-08", Some(30)).chosen().unwrap().last(),
            date(2027, 3, 9).unwrap()
        );
    }

    #[test]
    fn a_last_day_the_person_chose_outlives_another_first_day() {
        let mut kept = answered("2027-02-08", Some(30));
        for (first, days) in [("2027-02-09", 29), ("2027-02-08", 30)] {
            assert!(kept.answer(calendar(), first, None));
            let chosen = kept.chosen().unwrap();
            assert_eq!(
                (chosen.days, format_date(chosen.last())),
                (days, "2027-03-09".into())
            );
        }
        // One they did not choose goes with the calendar, there and back.
        let mut kept = answered("2027-02-09", None);
        assert!(kept.answer(calendar(), "2027-02-08", None));
        assert_eq!(kept.chosen(), Some(calendar()));
        // That of another year says nothing about this one.
        let mut old = Kept {
            first: Some("2026-02-18".into()),
            days: 30,
            last: Some("2026-03-19".into()),
            ..Kept::default()
        };
        assert!(old.answer(calendar(), "2027-02-08", None));
        assert_eq!(old.chosen(), Some(calendar()));
    }

    #[test]
    fn it_is_asked_from_five_days_before_until_it_is_answered_or_over() {
        let open = |kept: &Kept, month, day| {
            view(calendar(), kept, date(2027, month, day).unwrap()).map(|view| view.open)
        };
        let nothing = Kept::default();
        assert_eq!(open(&nothing, 2, 2), None);
        assert_eq!(open(&nothing, 2, 3), Some(true));
        assert_eq!(open(&nothing, 3, 8), Some(true));
        assert_eq!(open(&nothing, 3, 9), None, "over: there is nothing to ask");
        let said = answered("2027-02-09", None);
        assert_eq!(open(&said, 2, 3), Some(false));
        // The last evening somebody may decide on another day of fasting.
        assert_eq!(open(&said, 3, 11), Some(false));
        assert_eq!(open(&said, 3, 12), None);
        // The answer of a year before is not one for this year.
        let mut old = Kept::default();
        let before = Ramadan {
            first: date(2026, 2, 18).unwrap(),
            days: 30,
        };
        assert!(old.answer(before, "2026-02-19", None));
        assert_eq!(open(&old, 2, 3), Some(true));
    }

    #[test]
    fn it_is_said_once_and_by_day() {
        let mut kept = Kept::default();
        let asks = |kept: &Kept, day, hour| asks_now(calendar(), kept, at(2027, 2, day, hour, 0));
        assert!(!asks(&kept, 2, 12));
        assert!(!asks(&kept, 3, 8) && !asks(&kept, 3, 21));
        assert!(asks(&kept, 3, 9) && asks(&kept, 20, 20));
        assert_eq!(
            asks_at(calendar(), &kept, at(2027, 2, 3, 0, 5)),
            Some(at(2027, 2, 3, 9, 0))
        );
        assert_eq!(asks_at(calendar(), &kept, at(2027, 2, 3, 22, 0)), None);
        kept.told(calendar());
        assert!(!asks(&kept, 3, 9));
        assert_eq!(asks_at(calendar(), &kept, at(2027, 2, 4, 0, 5)), None);
        let text = serde_json::to_string(&kept).unwrap();
        assert_eq!(Kept::parse(Some(&text)), kept);
        for broken in [None, Some(""), Some("[]"), Some("{\"days\":-1}")] {
            assert_eq!(Kept::parse(broken), Kept::default());
        }
        let odd = Kept::parse(Some(r#"{"first":"2027-02-08","days":3}"#));
        assert_eq!(odd.chosen(), None);
    }

    #[test]
    fn it_counts_down_to_imsak_in_the_night_and_to_maghrib_in_the_day() {
        let day = |date| {
            Some(PrayerDay {
                times: times_of(date),
                estimate: false,
            })
        };
        let goal_at = |month, day_of, hour| {
            let now = at(2027, month, day_of, hour, 0);
            let date = now.date();
            let goal = goal(
                calendar(),
                now,
                day(date),
                day(date.plus_days(1)),
                PrayerZone::Wib,
            )?;
            Some((goal.name, PrayerZone::Wib.local_of(goal.at)))
        };
        let imsak = |month, day| {
            let date = date(2027, month, day).unwrap();
            Some((TimeName::Imsak, wall(date, times_of(date).imsak)))
        };
        let iftar = |month, day| {
            let date = date(2027, month, day).unwrap();
            Some((TimeName::Iftar, wall(date, times_of(date).maghrib)))
        };
        assert_eq!(goal_at(2, 6, 23), None);
        assert_eq!(goal_at(2, 7, 12), None, "the day before is not fasted");
        assert_eq!(goal_at(2, 7, 20), imsak(2, 8));
        assert_eq!(goal_at(2, 8, 0), imsak(2, 8), "the same one after midnight");
        assert_eq!(goal_at(2, 8, 5), iftar(2, 8));
        assert_eq!(goal_at(2, 8, 20), imsak(2, 9));
        assert_eq!(goal_at(2, 28, 23), imsak(3, 1));
        assert_eq!(goal_at(3, 8, 12), iftar(3, 8));
        assert_eq!(goal_at(3, 8, 20), None, "no fasting on the day after");
        assert_eq!(goal_at(3, 9, 3), None);
        // A day that is not known is not guessed.
        let now = at(2027, 2, 9, 20, 0);
        assert_eq!(
            goal(calendar(), now, None, day(now.date()), PrayerZone::Wib),
            None
        );
        assert_eq!(
            goal(calendar(), now, day(now.date()), None, PrayerZone::Wib),
            None
        );
    }

    #[test]
    fn the_question_is_in_the_language_of_the_person_and_fits() {
        let first = calendar().first;
        assert_eq!(
            words("id", first),
            (
                "Puasa mulai Senin?".into(),
                "Ramadan 8 Februari, menurut kalender Mac".into()
            )
        );
        assert_eq!(words("en", first).0, "Fasting Monday?");
        // As wide as a message is, on any day of any year.
        for by in 0..370 {
            for language in ["id", "en"] {
                let (title, detail) = words(language, first.plus_days(by));
                assert!(title.chars().count() <= 40, "{title}");
                assert!(detail.chars().count() <= 70, "{detail}");
            }
        }
    }
}
