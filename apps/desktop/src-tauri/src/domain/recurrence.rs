//! When a reminder comes again: every day, on weekdays, or on chosen days of the week.
//!
//! Everything here is on the wall clock (dates and times as the user reads them, no time zone), so
//! "every day at 9:00" stays 9:00 across daylight saving time. Turning a wall-clock time into an
//! instant is `zone::instant_of`'s job.

use chrono::{Datelike, Duration, NaiveDateTime, NaiveTime, Weekday};

/// A set of days of the week. Bit 0 is Monday, bit 6 is Sunday.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WeekdaySet(u8);

impl WeekdaySet {
    pub const WORKDAYS: Self = Self(0b001_1111);
    #[cfg(test)]
    pub const EVERY_DAY: Self = Self(0b111_1111);

    pub fn from_bits(bits: u8) -> Option<Self> {
        (bits != 0 && bits <= 0b111_1111).then_some(Self(bits))
    }

    #[cfg(test)]
    pub fn new(days: &[Weekday]) -> Option<Self> {
        Self::from_bits(
            days.iter()
                .fold(0, |bits, day| bits | (1 << day.num_days_from_monday())),
        )
    }

    #[cfg(test)]
    pub fn bits(self) -> u8 {
        self.0
    }

    pub fn contains(self, day: Weekday) -> bool {
        self.0 & (1 << day.num_days_from_monday()) != 0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Repeat {
    /// Once.
    None,
    Daily,
    /// Monday to Friday.
    Weekdays,
    /// On the chosen days of the week.
    Weekly(WeekdaySet),
}

impl Repeat {
    fn includes(self, day: Weekday) -> bool {
        match self {
            Self::None => false,
            Self::Daily => true,
            Self::Weekdays => WeekdaySet::WORKDAYS.contains(day),
            Self::Weekly(days) => days.contains(day),
        }
    }

    pub fn repeats(self) -> bool {
        self != Self::None
    }
}

/// The first time at `time` on a day the repeat includes that is **after** `after`. None for a
/// reminder that does not repeat.
pub fn next_occurrence(
    repeat: Repeat,
    time: NaiveTime,
    after: NaiveDateTime,
) -> Option<NaiveDateTime> {
    if !repeat.repeats() {
        return None;
    }
    // A week is enough to meet every allowed day once (and a day later, for "after" itself).
    (0..=8).find_map(|ahead| {
        let day = after.date().checked_add_signed(Duration::days(ahead))?;
        let candidate = day.and_time(time);
        (candidate > after && repeat.includes(day.weekday())).then_some(candidate)
    })
}

#[cfg(test)]
mod tests {
    use chrono::NaiveDate;

    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(y, m, d)
            .unwrap()
            .and_hms_opt(h, min, 0)
            .unwrap()
    }

    fn nine() -> NaiveTime {
        NaiveTime::from_hms_opt(9, 0, 0).unwrap()
    }

    // 2026-12-16 is a Wednesday.

    #[test]
    fn a_reminder_that_does_not_repeat_has_no_next_time() {
        assert_eq!(
            next_occurrence(Repeat::None, nine(), at(2026, 12, 16, 8, 0)),
            None
        );
    }

    #[test]
    fn daily_is_today_if_the_time_is_still_ahead_else_tomorrow() {
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2026, 12, 16, 8, 0)),
            Some(at(2026, 12, 16, 9, 0))
        );
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2026, 12, 16, 9, 0)),
            Some(at(2026, 12, 17, 9, 0)),
            "strictly after: now is not next"
        );
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2026, 12, 16, 23, 59)),
            Some(at(2026, 12, 17, 9, 0))
        );
    }

    #[test]
    fn weekdays_skip_the_weekend() {
        // Friday evening goes to Monday.
        assert_eq!(
            next_occurrence(Repeat::Weekdays, nine(), at(2026, 12, 18, 10, 0)),
            Some(at(2026, 12, 21, 9, 0))
        );
        // Saturday and Sunday too.
        assert_eq!(
            next_occurrence(Repeat::Weekdays, nine(), at(2026, 12, 19, 7, 0)),
            Some(at(2026, 12, 21, 9, 0))
        );
        assert_eq!(
            next_occurrence(Repeat::Weekdays, nine(), at(2026, 12, 20, 12, 0)),
            Some(at(2026, 12, 21, 9, 0))
        );
        // Thursday morning stays Thursday.
        assert_eq!(
            next_occurrence(Repeat::Weekdays, nine(), at(2026, 12, 17, 8, 0)),
            Some(at(2026, 12, 17, 9, 0))
        );
    }

    #[test]
    fn weekly_uses_the_chosen_days() {
        let days = WeekdaySet::new(&[Weekday::Mon, Weekday::Thu]).unwrap();
        let repeat = Repeat::Weekly(days);
        assert_eq!(
            next_occurrence(repeat, nine(), at(2026, 12, 16, 12, 0)),
            Some(at(2026, 12, 17, 9, 0)),
            "Wednesday to Thursday"
        );
        assert_eq!(
            next_occurrence(repeat, nine(), at(2026, 12, 17, 9, 30)),
            Some(at(2026, 12, 21, 9, 0)),
            "Thursday to Monday"
        );
        let one_day = Repeat::Weekly(WeekdaySet::new(&[Weekday::Wed]).unwrap());
        assert_eq!(
            next_occurrence(one_day, nine(), at(2026, 12, 16, 9, 0)),
            Some(at(2026, 12, 23, 9, 0)),
            "the same weekday next week"
        );
    }

    #[test]
    fn it_crosses_months_years_and_leap_days() {
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2026, 12, 31, 10, 0)),
            Some(at(2027, 1, 1, 9, 0))
        );
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2028, 2, 28, 10, 0)),
            Some(at(2028, 2, 29, 9, 0))
        );
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), at(2027, 2, 28, 10, 0)),
            Some(at(2027, 3, 1, 9, 0))
        );
    }

    #[test]
    fn the_end_of_the_calendar_gives_none_instead_of_panicking() {
        assert_eq!(
            next_occurrence(Repeat::Daily, nine(), NaiveDateTime::MAX),
            None
        );
    }

    #[test]
    fn weekday_sets_are_validated_and_read_back() {
        assert_eq!(
            WeekdaySet::from_bits(0),
            None,
            "no day at all is not a repeat"
        );
        assert_eq!(WeekdaySet::from_bits(0b1000_0000), None);
        assert_eq!(WeekdaySet::new(&[]), None);
        let set = WeekdaySet::new(&[Weekday::Sun, Weekday::Mon]).unwrap();
        assert_eq!(set.bits(), 0b100_0001);
        assert!(
            set.contains(Weekday::Sun) && set.contains(Weekday::Mon) && !set.contains(Weekday::Tue)
        );
        assert_eq!(WeekdaySet::from_bits(set.bits()), Some(set));
        assert!(WeekdaySet::EVERY_DAY.contains(Weekday::Wed));
    }

    #[test]
    fn every_repeat_finds_a_next_time_for_every_start() {
        let sets = [
            Repeat::Daily,
            Repeat::Weekdays,
            Repeat::Weekly(WeekdaySet::new(&[Weekday::Sat]).unwrap()),
            Repeat::Weekly(WeekdaySet::EVERY_DAY),
        ];
        for repeat in sets {
            for day in 0..14 {
                for hour in [0, 8, 9, 10, 23] {
                    let after = at(2026, 12, 14, hour, 0) + Duration::days(day);
                    let next = next_occurrence(repeat, nine(), after).unwrap();
                    assert!(
                        next > after && next - after <= Duration::days(8),
                        "{repeat:?} {after}"
                    );
                    assert_eq!(next.time(), nine());
                }
            }
        }
    }
}
