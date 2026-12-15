//! Calendar dates and wall-clock times, on top of `jiff`'s civil types (D-044).
//!
//! The domain talks in wall-clock terms: "16 December, 9:00", with no zone attached. This module
//! is the one place that knows how `jiff` spells that, so the rest of the code reads the same as
//! before and a limit of the library (a year outside +-9999, a month 13) shows up here as `None`
//! instead of a panic.

pub use jiff::SignedDuration;
pub use jiff::civil::{Date, DateTime, Time, Weekday};

/// A calendar date, or `None` for one that does not exist (31 February, month 13).
pub fn date(year: i32, month: u32, day: u32) -> Option<Date> {
    Date::new(
        i16::try_from(year).ok()?,
        i8::try_from(month).ok()?,
        i8::try_from(day).ok()?,
    )
    .ok()
}

/// A time of day, or `None` for one that does not exist (25:00).
pub fn time(hour: u32, minute: u32, second: u32) -> Option<Time> {
    Time::new(
        i8::try_from(hour).ok()?,
        i8::try_from(minute).ok()?,
        i8::try_from(second).ok()?,
        0,
    )
    .ok()
}

/// A length of time, for moving a wall-clock time forward or back.
pub fn minutes(n: i64) -> SignedDuration {
    SignedDuration::from_secs(n.saturating_mul(60))
}

pub fn hours(n: i64) -> SignedDuration {
    SignedDuration::from_secs(n.saturating_mul(3600))
}

pub fn days(n: i64) -> SignedDuration {
    SignedDuration::from_secs(n.saturating_mul(86_400))
}

/// Days from Monday: 0 for Monday up to 6 for Sunday.
pub fn days_from_monday(weekday: Weekday) -> i64 {
    i64::from(weekday.to_monday_zero_offset())
}

/// The ISO year and week a date is in. (`ISOWeekDate` itself also holds the weekday, so two days of
/// one week are not equal.)
pub fn iso_week(date: Date) -> (i16, i8) {
    let week = date.iso_week_date();
    (week.year(), week.week())
}

/// Moving a date or a date with a time by whole days, never panicking: past the end of the
/// calendar it stays at the end.
pub trait Shift: Sized {
    fn plus_days(self, n: i64) -> Self;
}

impl Shift for Date {
    fn plus_days(self, n: i64) -> Date {
        match jiff::Span::new().try_days(n) {
            Ok(span) => self.saturating_add(span),
            Err(_) if n < 0 => Date::MIN,
            Err(_) => Date::MAX,
        }
    }
}

impl Shift for DateTime {
    fn plus_days(self, n: i64) -> DateTime {
        self.date().plus_days(n).to_datetime(self.time())
    }
}

/// The wall-clock time `by` later (or earlier), or the same time when that leaves the calendar.
pub fn shifted(at: DateTime, by: SignedDuration) -> DateTime {
    at.checked_add(by).unwrap_or(at)
}

/// Milliseconds since the Unix epoch of a wall-clock time read as UTC.
pub fn utc_millis(at: DateTime) -> i64 {
    jiff::tz::TimeZone::UTC
        .to_timestamp(at)
        .map_or(0, |ts| ts.as_millisecond())
}

/// The wall-clock time of a count of milliseconds since the epoch, read as UTC.
#[cfg(test)]
pub fn from_utc_millis(ms: i64) -> Option<DateTime> {
    jiff::Timestamp::from_millisecond(ms)
        .ok()
        .map(|ts| jiff::tz::TimeZone::UTC.to_datetime(ts))
}

/// `YYYY-MM-DD`, as the database and the page store dates.
pub fn parse_date(text: &str) -> Option<Date> {
    Date::strptime("%Y-%m-%d", text).ok()
}

/// `HH:MM`, as the database and the page store times.
pub fn parse_hm(text: &str) -> Option<Time> {
    Time::strptime("%H:%M", text).ok()
}

/// A date as `YYYY-MM-DD`.
pub fn format_date(date: Date) -> String {
    date.strftime("%Y-%m-%d").to_string()
}

/// A time as `HH:MM`.
pub fn format_hm(time: Time) -> String {
    time.strftime("%H:%M").to_string()
}

/// A wall-clock time for tests: `at(2026, 12, 16, 9, 30)`.
#[cfg(test)]
pub fn at(year: i32, month: u32, day: u32, hour: u32, minute: u32) -> DateTime {
    date(year, month, day)
        .unwrap()
        .to_datetime(time(hour, minute, 0).unwrap())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_that_do_not_exist_are_none() {
        assert!(date(2026, 2, 29).is_none());
        assert!(date(2026, 13, 1).is_none());
        assert!(date(2028, 2, 29).is_some());
        assert!(date(100_000, 1, 1).is_none());
        assert!(time(25, 0, 0).is_none());
    }

    #[test]
    fn moving_by_days_never_panics() {
        let d = date(2026, 12, 31).unwrap();
        assert_eq!(d.plus_days(1), date(2027, 1, 1).unwrap());
        assert_eq!(d.plus_days(-365), date(2025, 12, 31).unwrap());
        assert_eq!(d.plus_days(i64::MAX), Date::MAX);
        assert_eq!(d.plus_days(i64::MIN), Date::MIN);
    }

    #[test]
    fn utc_milliseconds_round_trip() {
        let at = date(2026, 12, 16).unwrap().at(9, 30, 0, 0);
        assert_eq!(from_utc_millis(utc_millis(at)), Some(at));
        assert_eq!(utc_millis(date(1970, 1, 1).unwrap().at(0, 0, 1, 0)), 1000);
    }

    #[test]
    fn stored_text_is_read_back() {
        assert_eq!(parse_date("2026-12-16"), date(2026, 12, 16));
        assert!(parse_date("2026-12-32").is_none());
        assert_eq!(parse_hm("09:05"), time(9, 5, 0));
        assert!(parse_hm("9am").is_none());
        assert_eq!(format_date(date(2026, 1, 5).unwrap()), "2026-01-05");
        assert_eq!(format_hm(time(9, 5, 0).unwrap()), "09:05");
    }

    #[test]
    fn two_days_of_one_week_share_it_across_the_new_year() {
        // Monday 28 December 2026 and Friday 1 January 2027 are in the same ISO week (2026-W53).
        assert_eq!(
            iso_week(date(2026, 12, 28).unwrap()),
            iso_week(date(2027, 1, 1).unwrap())
        );
        assert_ne!(
            iso_week(date(2026, 12, 28).unwrap()),
            iso_week(date(2027, 1, 4).unwrap())
        );
    }

    #[test]
    fn weekdays_count_from_monday() {
        assert_eq!(days_from_monday(Weekday::Monday), 0);
        assert_eq!(days_from_monday(Weekday::Sunday), 6);
    }
}
