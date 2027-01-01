//! The times to show for a day, and the prayer that comes next.

use serde::Serialize;
use ts_rs::TS;

use super::place::PrayerZone;
use super::remind::Slot;
use super::{Minute, Prayer, PrayerTimes, TimeName};
use crate::domain::civil::{self, Date, DateTime, Shift};

/// The times of a day and whether they are the official ones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PrayerDay {
    pub times: PrayerTimes,
    /// Worked out from an earlier year, a minute to the careful side.
    pub estimate: bool,
}

/// The same date a year earlier; for 29 February the 28th.
pub fn same_day_before(date: Date) -> Date {
    same_day_in(date, date.year().saturating_sub(1))
}

/// The same date in another year. It is always the 28th for 29 February, in a leap year too.
pub fn same_day_in(date: Date, year: i16) -> Date {
    let day = if (date.month(), date.day()) == (2, 29) {
        28
    } else {
        date.day()
    };
    Date::new(year, date.month(), day).unwrap_or(date)
}

/// What to show for a day: its own times, else those of the same date in an earlier year as an estimate, else nothing.
pub fn day_of(official: Option<PrayerTimes>, earlier: Option<PrayerTimes>) -> Option<PrayerDay> {
    match (official, earlier) {
        (Some(times), _) => Some(PrayerDay {
            times,
            estimate: false,
        }),
        (None, Some(times)) => Some(PrayerDay {
            times: times.careful(),
            estimate: true,
        }),
        (None, None) => None,
    }
}

/// The prayer that comes next, on the clock of the place.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Upcoming {
    pub prayer: Prayer,
    pub at: DateTime,
    pub estimate: bool,
}

/// What a clock shows this many minutes after midnight; more than a day is the next one.
pub fn wall(date: Date, minute: Minute) -> DateTime {
    civil::shifted(
        date.to_datetime(jiff::civil::Time::midnight()),
        civil::minutes(i64::from(minute)),
    )
}

/// The five prayers of a day as instants. `jumat`: Dzuhur is called that on a Friday.
pub fn slots(
    date: Date,
    day: PrayerDay,
    zone: PrayerZone,
    jumat: bool,
) -> impl Iterator<Item = Slot> {
    day.times
        .prayers()
        .into_iter()
        .map(move |(prayer, minute)| Slot {
            prayer,
            name: TimeName::of(prayer, date, jumat),
            minute,
            at: zone.instant_of(wall(date, minute)),
            estimate: day.estimate,
        })
}

/// The first of the five prayers after `now`; after Isya it is tomorrow's Subuh. None when the day it is on is not known:
/// it is not guessed.
pub fn next(
    now: DateTime,
    today: Option<PrayerDay>,
    tomorrow: Option<PrayerDay>,
) -> Option<Upcoming> {
    let on = |date: Date, day: PrayerDay| {
        day.times
            .prayers()
            .into_iter()
            .map(move |(prayer, minute)| Upcoming {
                prayer,
                at: wall(date, minute),
                estimate: day.estimate,
            })
    };
    // A prayer whose minute has come has begun, so the next one is after it.
    on(now.date(), today?)
        .find(|upcoming| upcoming.at > now)
        .or_else(|| on(now.date().plus_days(1), tomorrow?).next())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::civil::{at, date};

    const TIMES: PrayerTimes = PrayerTimes::from_array([249, 259, 338, 367, 719, 925, 1093, 1169]);

    fn official() -> Option<PrayerDay> {
        day_of(Some(TIMES), None)
    }

    #[test]
    fn the_own_times_of_a_day_win_and_an_earlier_year_is_an_estimate() {
        assert_eq!(
            day_of(Some(TIMES), Some(TIMES.careful())),
            Some(PrayerDay {
                times: TIMES,
                estimate: false
            })
        );
        assert_eq!(
            day_of(None, Some(TIMES)),
            Some(PrayerDay {
                times: TIMES.careful(),
                estimate: true
            })
        );
        assert_eq!(day_of(None, None), None);
    }

    #[test]
    fn the_29th_of_february_uses_the_28th() {
        let leap = date(2028, 2, 29).unwrap();
        assert_eq!(same_day_before(leap), date(2027, 2, 28).unwrap());
        assert_eq!(same_day_in(leap, 2024), date(2024, 2, 28).unwrap());
        assert_eq!(
            same_day_before(date(2028, 3, 1).unwrap()),
            date(2027, 3, 1).unwrap()
        );
    }

    #[test]
    fn the_next_prayer_is_the_first_after_now() {
        let next_at = |hour, minute| {
            let next = next(at(2026, 12, 31, hour, minute), official(), official()).unwrap();
            (next.prayer, next.at)
        };
        assert_eq!(next_at(0, 0), (Prayer::Subuh, at(2026, 12, 31, 4, 19)));
        // Sunrise and Dhuha are not prayers.
        assert_eq!(next_at(5, 0), (Prayer::Dzuhur, at(2026, 12, 31, 11, 59)));
        assert_eq!(next_at(15, 24), (Prayer::Ashar, at(2026, 12, 31, 15, 25)));
        assert_eq!(next_at(15, 25), (Prayer::Maghrib, at(2026, 12, 31, 18, 13)));
        // After Isya: tomorrow, which is another year here.
        assert_eq!(next_at(19, 29), (Prayer::Subuh, at(2027, 1, 1, 4, 19)));
        assert_eq!(next_at(23, 59), (Prayer::Subuh, at(2027, 1, 1, 4, 19)));
    }

    #[test]
    fn a_day_that_is_not_known_is_not_skipped_or_guessed() {
        assert_eq!(next(at(2026, 12, 31, 10, 0), None, official()), None);
        assert_eq!(next(at(2026, 12, 31, 20, 0), official(), None), None);
        assert!(next(at(2026, 12, 31, 10, 0), official(), None).is_some());
    }

    #[test]
    fn an_estimate_for_tomorrow_is_said() {
        let next = next(
            at(2026, 12, 31, 20, 0),
            official(),
            day_of(None, Some(TIMES)),
        )
        .unwrap();
        assert!(next.estimate);
        assert_eq!(next.at, at(2027, 1, 1, 4, 20));
    }
}
